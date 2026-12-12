"use server";

import { requireTenantSession, TenantSessionError } from "@/lib/tenant-session";
import { standardPropertyReaderEnabled } from "@/lib/property-quick-fields";
import { getLocale } from "@/lib/locale";
import type { Locale } from "@/lib/locale";
import { validateEntryUploads } from "@/lib/entry-upload-validation";
import { entryFileKey, requiresCrossFileIdentityReview, safeEntryPreviewCandidates, type EntryPreviewCandidate, type EntryPreviewCandidateAudit, type EntryPreviewSourceEvidence, type EntryPreviewState } from "@/lib/entry-preview";
import { readIdentityDocumentWithOpenAi } from "@/lib/openai-identity-reader";
import { ENTRY_PROPERTY_READER_BUDGET_MS, readObjectDocumentWithOpenAi } from "@/lib/openai-object-reader";
import { selectPrimaryIdentityReaderCandidates } from "@/lib/identity-reader-attribution";
import { selectSingleObjectReaderCandidates } from "@/lib/object-reader-attribution";
import { customerIdentityFieldKey, customerIdentityFieldLabel, hasExactPrintedIdentityEvidence, hasPrintedIdentityPageEvidence, hasStrictPrintedAddressPageEvidence, isCustomerNameFieldKey, isCustomerNameRepresentationValue, normalizeCustomerGenderValue, normalizeCustomerIdentityValue } from "@/lib/customer-identity-field-catalog";
import { toObjectRecordFieldKey } from "@/lib/object-import-contract";
import { normalizeObjectReaderCandidateIdentityValue, normalizeObjectReaderCandidateValue } from "@/lib/object-import-processor-adapter";
import { OBJECT_READER_FIELD_LABELS, objectReaderCandidateFieldKey, isObjectReaderNumericFieldKey } from "@/lib/object-reader-mapping";
import { readExcelWorkbook } from "@/lib/excel-workbook";
import { extractInputFileFromWorkbook } from "@/lib/input-file-extractor";
import { CASE_FIELD_KEY_SET, getCaseFieldLabel } from "@/lib/case-field-catalog";
import { createHash, randomUUID } from "node:crypto";
import { signEntryPreviewProof } from "@/lib/entry-preview-proof";
import { RemoteDocumentReaderError } from "@/lib/identity-reader-contract";
import { inferPropertyDocumentType, ObjectReaderContractError } from "@/lib/object-reader-contract";
import { parseEntryUploadStagedRefs, readEntryUploadStagedFiles } from "@/lib/entry-upload-staging";
import { assessIdentityDocumentValidity } from "@/lib/identity-document-validity";
import { aggregateEntryReaderDiagnostics, filterEntryReaderFieldsByDiagnostics, summarizeEntryReaderPages, type EntryPreviewFileDiagnostics } from "@/lib/entry-preview-diagnostics";
import { logOperationalEvent } from "@/lib/operational-logging";
import { resolveObjectReaderModeForSubject } from "@/lib/object-reader-canary";
import { isValidPropertyShareValue } from "@/lib/property-entry-review";
import { parsePropertyRoadReviewKey, PROPERTY_ROAD_FIELD_DEFINITIONS } from "@/lib/property-road-rows";
import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";
import { localPropertyReaderFixtureWithDiagnostics } from "@/lib/local-property-reader-fixture";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";

const PROPERTY_NUMERIC_PREVIEW_KEYS = new Set(["sizeSqm", "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee"]);
const PROPERTY_ROAD_READER_KEYS = new Set(["c3_077", "c3_078", "c3_079", "c3_080", "c3_081", "c3_082", "c3_083", "c3_084", "c3_085"]);

type EntryReaderField = {
  fieldKey: string;
  value: string;
  confidence?: number;
  pageNumber?: number;
  sourceText?: string;
  pageEvidenceVerified?: boolean;
  uncertainty: "clear" | "unclear" | "conflict" | "not_found";
  reviewOnly?: boolean;
  sourceLocation?: { lineIndex?: number; x?: number; y?: number; width?: number; height?: number };
  sourceRow?: { id: string; label: string; pageNumber: number; tableKey: string; rowKey: string };
};

function readerRoadRow(field: Pick<EntryReaderField, "fieldKey" | "sourceRow">): EntryReaderField["sourceRow"] {
  const canonicalKey = objectReaderCandidateFieldKey(field.fieldKey);
  if (!PROPERTY_ROAD_READER_KEYS.has(canonicalKey) || !field.sourceRow) return undefined;
  return field.sourceRow;
}

function hasCustomerIdentityAnchor(
  fields: Array<{ fieldKey: string; value: string; uncertainty: "clear" | "unclear" | "conflict" | "not_found"; pageNumber?: number; sourceText?: string }>,
  pages: readonly { pageNumber: number; lines: readonly string[] }[] | undefined,
) {
  return fields.some((field) =>
    (field.fieldKey === "applicant.name"
      || field.fieldKey === "applicant.nameLatin"
      || field.fieldKey === "applicant.nameKanji"
      || field.fieldKey === "applicant.nameKatakana"
      )
    && field.value.trim()
    && field.uncertainty === "clear"
    && hasPrintedIdentityPageEvidence(field.value, field.sourceText, pages, field.pageNumber),
  );
}

function validPropertyNumericPreview(key: string, value: string): boolean {
  if (!PROPERTY_NUMERIC_PREVIEW_KEYS.has(key) && !isObjectReaderNumericFieldKey(key)) return true;
  if (key === "c3_029" || key === "c3_105") return isValidPropertyShareValue(value);
  if (!/^\d+(?:\.\d+)?$/.test(value)) return false;
  const number = Number(value);
  if (key === "sizeSqm") return Number.isFinite(number) && number > 0 && number <= 1_000_000;
  // Legacy money controls remain integer yen. C3 catalog numeric rows include
  // areas and percentages, so rejecting every decimal here silently drops
  // valid source candidates before the reviewer can inspect them.
  if (isObjectReaderNumericFieldKey(key)) return Number.isFinite(number) && number >= 0 && number <= 1_000_000_000_000;
  return Number.isSafeInteger(number) && number <= 2_147_483_647 && (key === "listingPrice" ? number > 0 : number >= 0);
}

function normalizeRoadPreviewValue(key: string, value: string): string {
  const road = parsePropertyRoadReviewKey(key);
  if (!road) return value.trim();
  const definition = PROPERTY_ROAD_FIELD_DEFINITIONS.find((candidate) => candidate.key === road.fieldKey);
  if (definition?.kind !== "number") return value.trim();
  return value.normalize("NFKC").replace(/約/g, "").replace(/\s*(?:m|㎡|平方メートル)\s*$/i, "").trim();
}

function sourceEvidence(candidate: EntryPreviewCandidate): EntryPreviewSourceEvidence {
  return {
    sourceId: candidate.id,
    value: candidate.value,
    ...(candidate.rawValue ? { rawValue: candidate.rawValue } : {}),
    fileName: candidate.fileName,
    ...(candidate.fileKey ? { fileKey: candidate.fileKey } : {}),
    ...(candidate.pageNumber !== undefined ? { pageNumber: candidate.pageNumber } : {}),
    ...(candidate.sourceText ? { sourceText: candidate.sourceText } : {}),
    ...(candidate.uncertainty ? { uncertainty: candidate.uncertainty } : {}),
  };
}

function propertyCandidateIdentity(key: string, value: string): string {
  // A few isolated contract tests replace the adapter with a minimal mock.
  // Keep the preview boundary compatible with that test seam while the real
  // runtime always uses the semantic normalizer.
  return typeof normalizeObjectReaderCandidateIdentityValue === "function"
    ? normalizeObjectReaderCandidateIdentityValue(key, value)
    : value;
}

function mergeEquivalentPropertyCandidates(candidates: readonly EntryPreviewCandidate[]): EntryPreviewCandidate[] {
  const merged: EntryPreviewCandidate[] = [];
  const indexByIdentity = new Map<string, number>();
  for (const candidate of candidates) {
    const identity = propertyCandidateIdentity(candidate.key, candidate.value);
    const indexKey = candidate.reviewOnly && PROPERTY_ROAD_READER_KEYS.has(candidate.key)
      ? candidate.id : `${candidate.key}\u0000${identity}`;
    const existingIndex = indexByIdentity.get(indexKey);
    if (existingIndex === undefined) {
      merged.push({ ...candidate, sourceAlternatives: [sourceEvidence(candidate)] });
      indexByIdentity.set(indexKey, merged.length - 1);
      continue;
    }
    const existing = merged[existingIndex];
    const alternatives = [...(existing.sourceAlternatives ?? [sourceEvidence(existing)]), sourceEvidence(candidate)];
    const uncertainty = [existing.uncertainty, candidate.uncertainty].includes("conflict")
      ? "conflict"
      : [existing.uncertainty, candidate.uncertainty].includes("unclear")
        ? "unclear"
        : existing.uncertainty ?? candidate.uncertainty;
    merged[existingIndex] = {
      ...existing,
      ...(uncertainty ? { uncertainty } : {}),
      ...(typeof existing.confidence === "number" && typeof candidate.confidence === "number" ? { confidence: Math.min(existing.confidence, candidate.confidence) } : {}),
      sourceAlternatives: alternatives,
    };
  }
  return merged;
}

function readerFailureMessage(locale: Locale, errorCode: string) {
  if (locale === "zh") {
    if (errorCode === "remote_document_reader_file_upload_failed") return "资料已保留，但无法上传到临时读取服务。尚未创建档案，请重试或手动填写。";
    if (errorCode === "remote_document_reader_file_cleanup_failed") return "读取完成后，临时文件清理未得到确认。尚未创建档案，请重试；如仍失败请联系管理员。";
    if (errorCode === "remote_document_reader_timeout") return "资料读取超时。原件未丢失，尚未创建档案，请重试或手动填写。";
    if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "远程资料读取服务失败。原件未丢失，尚未创建档案，请重试或手动填写。";
  }
  if (locale === "ko") {
    if (errorCode === "remote_document_reader_file_upload_failed") return "자료는 보존되었지만 임시 읽기 서비스로 업로드하지 못했습니다. 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
    if (errorCode === "remote_document_reader_file_cleanup_failed") return "읽기 후 임시 파일 삭제를 확인하지 못했습니다. 기록은 만들지 않았습니다. 다시 시도하고 계속되면 관리자에게 문의해 주세요.";
    if (errorCode === "remote_document_reader_timeout") return "자료 읽기 시간이 초과되었습니다. 원본은 보존되며 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
    if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "원격 자료 읽기 서비스에 실패했습니다. 원본은 보존되며 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
  }
  if (errorCode === "remote_document_reader_file_upload_failed") return "資料は保持されていますが、一時読み取りサービスへのアップロードに失敗しました。記録はまだ作成していません。再試行するか手動で入力してください。";
  if (errorCode === "remote_document_reader_file_cleanup_failed") return "読み取り後の一時ファイル削除を確認できませんでした。記録はまだ作成していません。再試行し、続く場合は管理者に連絡してください。";
  if (errorCode === "remote_document_reader_timeout") return "資料の読み取りがタイムアウトしました。原本は保持され、記録はまだ作成していません。再試行するか手動で入力してください。";
  if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "遠隔読み取りサービスに失敗しました。原本は保持され、記録はまだ作成していません。再試行するか手動で入力してください。";
  return undefined;
}

/** Ephemeral suggestions only: this action never creates a record, job, or attachment. */
async function previewEntryDocumentsActionImpl(formData: FormData): Promise<EntryPreviewState> {
  const requestId = randomUUID();
  const startedAt = Date.now();
  const kind = String(formData.get("previewKind") ?? "");
  const caseContext = formData.get("previewContext") === "case";
  logOperationalEvent({ event: "entry_preview_invoked", requestId, detail: { kind, context: caseContext ? "case" : "entry" } });
  let session;
  try {
    session = await requireTenantSession({ permission: "source.upload" });
  } catch (error) {
    logOperationalEvent({
      event: "entry_preview_rejected",
      requestId,
      outcome: "failed",
      detail: {
        durationMs: Date.now() - startedAt,
        failureStage: "tenant_session",
        failureCode: error instanceof TenantSessionError ? `tenant_${error.code}` : "tenant_session_failed",
      },
    });
    throw error;
  }
  // The reader variant is resolved only from the authenticated server session.
  // No form field, URL parameter or client state can enable the canary.
  const objectReaderMode = resolveObjectReaderModeForSubject(session.externalAuthSubject);
  const locale = await getLocale();
  const rawFiles = formData.getAll("uploadFile").filter((value): value is File => value instanceof File && value.size > 0);
  let files = rawFiles;
  try {
    const refs = parseEntryUploadStagedRefs(formData.get("entryStagedFiles"));
    if (refs.length) {
      const staged = await readEntryUploadStagedFiles({ refs, tenantId: session.tenant.id, userId: session.user.id });
      files = [...rawFiles, ...staged.files];
    }
  } catch {
    return { status: "error", candidates: [], readFileKeys: [], errorCode: "entry_upload_staging_reference_invalid", message: locale === "zh" ? "临时上传引用已失效或不匹配。请重新选择资料；尚未创建档案。" : locale === "ko" ? "임시 업로드 참조가 만료되었거나 일치하지 않습니다. 자료를 다시 선택해 주세요. 기록은 생성되지 않았습니다." : "一時アップロードの参照が失効したか一致しません。資料を選び直してください。記録はまだ作成していません。" };
  }
  const quickMode = kind === "property" && !caseContext && standardPropertyReaderEnabled();
  const quickSources: NonNullable<EntryPreviewState["quickSources"]> = [];
  const candidates: EntryPreviewCandidate[] = [];
  const readFileKeys: string[] = [];
  const readProofs: Record<string, string> = {};
  const readFileDigests = new Map<string, string>();
  const fileReadDiagnostics: EntryPreviewFileDiagnostics[] = [];
  const candidateAudit: EntryPreviewCandidateAudit[] = [];
  const audit = (item: EntryPreviewCandidateAudit) => { candidateAudit.push(item); };
  const invalid = locale === "zh" ? "请选择有效的 PDF、PNG、JPEG 或单独一份 XLSX。尚未创建档案。" : locale === "ko" ? "유효한 PDF, PNG, JPEG 또는 XLSX 한 개를 선택해 주세요. 아직 기록을 만들지 않았습니다." : "有効な PDF・PNG・JPEG、または XLSX を単独で選択してください。記録はまだ作成されていません。";
  if (new Set(files.map(entryFileKey)).size !== files.length) return { status: "error", candidates, readFileKeys, message: locale === "zh" ? "本次资料中存在同名且同大小的文件，请重命名后重新选择。尚未读取或创建档案。" : locale === "ko" ? "이름과 크기가 같은 파일이 있습니다. 이름을 바꾸고 다시 선택해 주세요. 읽기나 기록 생성은 시작되지 않았습니다." : "同名・同サイズのファイルがあります。名前を変更して選び直してください。読取や記録作成はまだ行っていません。" };
  const uploadsValid = ["customer", "property"].includes(kind) && files.length > 0 && await validateEntryUploads(files);
  logOperationalEvent({ event: "entry_preview_upload_validation", requestId, detail: { kind, fileCount: files.length, totalBytes: files.reduce((total, file) => total + file.size, 0), valid: uploadsValid } });
  if (!uploadsValid) return { status: "error", candidates, readFileKeys, errorCode: "entry_upload_invalid", message: invalid };
  let failed = false;
  let failedFiles = 0;
  let failureCode: string | undefined;
  logOperationalEvent({ event: "entry_preview_started", requestId, tenantId: session.tenant.id, userId: session.user.id, detail: { kind, context: caseContext ? "case" : "entry", fileCount: files.length, totalBytes: files.reduce((total, file) => total + file.size, 0) } });
  for (const [fileIndex, file] of files.entries()) {
    const fileKey = entryFileKey(file);
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const fileScope = createHash("sha256").update(buffer).digest("hex").slice(0, 12);
      let fields: EntryReaderField[];

      let fileDiagnostic: EntryPreviewFileDiagnostics | undefined;
      let validityReviewRequired = false;
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const extracted = extractInputFileFromWorkbook(await readExcelWorkbook(buffer), file.name);
        fields = extracted.fields.map((field) => ({ fieldKey: field.fieldKey, value: field.normalizedValue || field.value, pageNumber: field.sourcePageNumber, sourceText: field.sourceText || [field.sourceSheet, field.sourceCell || field.sourceRange].filter(Boolean).join(" / "), uncertainty: field.uncertainty ?? "unclear" }));
      } else if (kind === "customer") {
        const result = await readIdentityDocumentWithOpenAi({ buffer, filename: file.name, scope: "customer", customerMode: "direct" });
        const validity = assessIdentityDocumentValidity({ documentType: result.documentType, pages: result.pages ?? [] });
        validityReviewRequired = validity.status === "expired" || validity.status === "unclear";
        // Keep the supported customer document list closed. An unclassified
        // image may still be archived for human inspection, but its model
        // fields must never silently become formal customer values.
        const selected = selectPrimaryIdentityReaderCandidates(result.candidates, { scope: "customer" }).candidates;
        // An address/contact-only response is not enough to identify the
        // customer. This also fails closed when vision misses the printed
        // marker on an unsupported card: never surface a plausible address as
        // a customer field without a holder identity anchor.
        fields = result.documentType === "unknown_identity_scan" || !hasCustomerIdentityAnchor(selected, result.pages)
          ? []
          : selected.map((field) => {
            const pageEvidenceMissing = field.fieldKey === "applicant.currentAddress"
              ? !hasStrictPrintedAddressPageEvidence(field.value, field.sourceText, result.pages, field.pageNumber)
              : !hasPrintedIdentityPageEvidence(field.value, field.sourceText, result.pages, field.pageNumber);
            return {
              ...field,
              pageEvidenceVerified: !pageEvidenceMissing,
              ...(validityReviewRequired || pageEvidenceMissing
                ? { reviewOnly: true, uncertainty: field.uncertainty === "conflict" ? "conflict" as const : "unclear" as const }
                : {}),
            };
          });
      } else if (quickMode) {
        // A missing text layer or unsupported form never triggers a paid fallback.
        const { readQuickPropertyPdf } = await import("@/lib/property-quick-reader");
        const result = file.name.toLowerCase().endsWith(".pdf")
          ? await readQuickPropertyPdf(buffer)
          : { facts: [], noTextPages: [], template: "unsupported" as const, evidence: {} };
        fields = result.facts;
        quickSources.push({ fileKey, fileName: file.name, template: result.template, noTextPages: result.noTextPages, evidence: result.evidence });
      } else {
        const localFixture = localPropertyReaderFixtureWithDiagnostics(buffer, file.name);
        if (localFixture) {
          fields = localFixture.fields;
          fileDiagnostic = localFixture.diagnostics;
        }
        else {
          const result = await readObjectDocumentWithOpenAi({ buffer, filename: file.name, documentType: inferPropertyDocumentType(file.name), diagnostics: { requestId, fileIndex }, mode: objectReaderMode, deadlineAt: startedAt + ENTRY_PROPERTY_READER_BUDGET_MS });
          fields = selectSingleObjectReaderCandidates(result.candidates).candidates;
          fileDiagnostic = summarizeEntryReaderPages({ fileName: file.name, pages: result.pages, candidates: result.candidates });
        }
      }
      if (quickMode && files.length > 1) {
        fields = fields.map(field => ({ ...field, uncertainty: "unclear" }));
      }
      const fieldOrdinals = new Map(fields.map((field, index) => [field, index]));
      // R6 page diagnostics are authoritative. Do not let a stale/incorrect
      // candidate attached to a failed or physical-white page reach the
      // normal auto-apply/confirmation path.
      const fieldsBeforePageFilter = fields;
      fields = filterEntryReaderFieldsByDiagnostics(fields, fileDiagnostic);
      for (const [rawIndex, rawField] of fieldsBeforePageFilter.entries()) {
        if (!fields.includes(rawField)) {
          const sourceIndex = fieldOrdinals.get(rawField) ?? rawIndex;
          audit({ id: `${fileKey}:${sourceIndex}`, fileKey, sourceKey: rawField.fieldKey, ...(rawField.pageNumber !== undefined ? { pageNumber: rawField.pageNumber } : {}), stage: "filtered", reason: "page_diagnostics_non_readable" });
        }
      }
      for (const [index, field] of fields.entries()) {
        const sourceIndex = fieldOrdinals.get(field) ?? index;
        const candidateId = `${fileKey}:${sourceIndex}`;
        const rawAuditId = `${fileKey}:${sourceIndex}`;
        const reject = (reason: string) => audit({ id: rawAuditId, fileKey, sourceKey: field.fieldKey, ...(field.pageNumber !== undefined ? { pageNumber: field.pageNumber } : {}), stage: "filtered", reason });
        if (!field.value.trim() || field.uncertainty === "not_found") { reject(field.uncertainty === "not_found" ? "reader_not_found" : "empty_value"); continue; }
        let key: string;
        let label: string;
        let value: string;
        let uncertainty: EntryPreviewCandidate["uncertainty"] = field.uncertainty;
        let roadIdentityMissing = false;
        if (caseContext) {
          if (!CASE_FIELD_KEY_SET.has(field.fieldKey)) { reject("case_field_not_writable"); continue; }
          key = field.fieldKey;
          label = getCaseFieldLabel(key);
          value = normalizeObjectReaderCandidateValue(field.fieldKey, field.value, field.uncertainty).value;
        } else if (kind === "customer") {
          const customerKey = customerIdentityFieldKey(field.fieldKey);
          if (!customerKey) { reject("customer_field_not_writable"); continue; }
          key = customerKey;
          label = customerIdentityFieldLabel(field.fieldKey);
          value = normalizeCustomerIdentityValue(customerKey, field.value);
          if (customerKey === "gender" && !normalizeCustomerGenderValue(field.value)) {
            // Contradictory/unknown gender evidence is review-only and must
            // never qualify for automatic form persistence.
            uncertainty = uncertainty === "conflict" ? "conflict" : "unclear";
          }
          if (isCustomerNameFieldKey(customerKey)
            && (!isCustomerNameRepresentationValue(customerKey, value) || !hasExactPrintedIdentityEvidence(value, field.sourceText))) {
            // Preserve the model/OCR candidate for human inspection, but do
            // not expose it as a writable selection when script or printed
            // source evidence does not match the destination field.
            uncertainty = uncertainty === "conflict" ? "conflict" : "unclear";
          }
        } else {
          const canonicalKey = objectReaderCandidateFieldKey(field.fieldKey);
          const roadKey = parsePropertyRoadReviewKey(canonicalKey);
          // C3 business keys are already writable catalog keys. Legacy
          // profile keys still pass through the existing object-field adapter.
          if (roadKey) {
            key = canonicalKey;
            label = `${roadKey.rowId}｜${PROPERTY_ROAD_FIELD_DEFINITIONS.find((definition) => definition.key === roadKey.fieldKey)?.label ?? roadKey.fieldKey}`;
            value = normalizeRoadPreviewValue(canonicalKey, field.value);
          } else if (quickMode && PROPERTY_ROAD_READER_KEYS.has(canonicalKey)) {
            const sourceRow = readerRoadRow({ fieldKey: canonicalKey, sourceRow: field.sourceRow });
            if (sourceRow) {
              // The model's row id is stable only within one source. Scope it
              // by the immutable file digest so page/row labels from two
              // uploads can never merge accidentally.
              const rowIdentityDigest = createHash("sha256").update(`${sourceRow.pageNumber}\u0000${sourceRow.tableKey}\u0000${sourceRow.rowKey}`).digest("hex").slice(0, 16);
              const scopedRowId = `reader-${fileScope}-${rowIdentityDigest}`;
              key = `roadRows.${scopedRowId}.${canonicalKey}`;
              label = `${sourceRow.label}｜${PROPERTY_ROAD_FIELD_DEFINITIONS.find((definition) => definition.key === canonicalKey)?.label ?? canonicalKey}`;
              value = normalizeRoadPreviewValue(key, field.value);
            } else {
              // A flat road key has no safe row identity. Retain it only as a
              // review-only diagnostic candidate; it must not be auto-applied
              // or persisted as a shared property field.
              key = canonicalKey;
              label = OBJECT_READER_FIELD_LABELS[canonicalKey] ?? canonicalKey;
              value = field.value.trim();
              roadIdentityMissing = true;
            }
          } else {
            const detailBaseKey = canonicalKey.endsWith("__detail") ? canonicalKey.slice(0, -"__detail".length) : "";
            const detailField = detailBaseKey ? PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.key === detailBaseKey) : undefined;
            const quickDetail = quickMode && detailField ? (await import("@/lib/property-quick-fields")).quickDetailLabel(detailBaseKey) : undefined;
            const writableCatalogKey = /^c3_\d+$/.test(canonicalKey)
              || Boolean(quickDetail || (detailField && getPropertyFieldSemantics(detailField.sourceRow).detailLabel));
            try { key = writableCatalogKey ? canonicalKey : toObjectRecordFieldKey("property", field.fieldKey); } catch { reject("property_field_not_writable"); continue; }
            label = detailField
              ? `${detailField.label}｜${getPropertyFieldSemantics(detailField.sourceRow).detailLabel ?? quickDetail ?? "補足"}`
              : OBJECT_READER_FIELD_LABELS[canonicalKey] ?? OBJECT_READER_FIELD_LABELS[field.fieldKey] ?? key;
            const normalized = normalizeObjectReaderCandidateValue(field.fieldKey, field.value, field.uncertainty);
            value = normalized.value;
            uncertainty = normalized.uncertainty;
            // An invalid number would appear accepted while an HTML number input submits an empty value.
            if (!validPropertyNumericPreview(key, value)) { reject("invalid_numeric_value"); continue; }
          }
        }
        candidates.push({
          id: candidateId,
          key,
          sourceKey: field.fieldKey,
          label,
          value,
          ...(value !== field.value ? { rawValue: field.value } : {}),
          fileName: file.name,
          fileKey,
          ...(typeof field.confidence === "number" ? { confidence: field.confidence } : {}),
          pageNumber: field.pageNumber,
          sourceText: field.sourceText,
          ...(kind === "customer" ? { pageEvidenceVerified: field.pageEvidenceVerified } : {}),
          uncertainty,
          ...(field.reviewOnly || roadIdentityMissing ? { reviewOnly: true } : {}),
        });
        audit({ id: candidateId, fileKey, sourceKey: field.fieldKey, key, ...(field.pageNumber !== undefined ? { pageNumber: field.pageNumber } : {}), stage: "produced", reason: roadIdentityMissing ? "road_row_identity_missing" : "candidate_mapped" });
      }
      if (fileDiagnostic) {
        fileReadDiagnostics.push(fileDiagnostic);
        const hasPageFailure = fileDiagnostic.status === "failed" || fileDiagnostic.failedPages.length > 0;
        if (hasPageFailure) {
          failed = true;
          failedFiles += 1;
          failureCode ??= fileDiagnostic.errorCode ?? `reader_${fileDiagnostic.status}`;
        } else {
          readFileKeys.push(entryFileKey(file));
        }
      } else {
        readFileKeys.push(entryFileKey(file));
      }
      readFileDigests.set(entryFileKey(file), createHash("sha256").update(buffer).digest("hex"));
      logOperationalEvent({ event: "entry_preview_file_completed", requestId, tenantId: session.tenant.id, userId: session.user.id, outcome: "ready", detail: { fileIndex, sourceBytes: buffer.byteLength, candidateCount: fields.length } });
    } catch (error) {
      failed = true;
      failedFiles += 1;
      if (error instanceof RemoteDocumentReaderError) failureCode ??= `remote_document_reader_${error.code}`;
      // Keep provider/contract failures inside the per-file preview boundary.
      // Only low-cardinality codes are returned/logged; provider bodies and
      // document values never cross this diagnostic boundary.
      if (error instanceof ObjectReaderContractError) {
        const reason = error.reason.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
        failureCode ??= reason ? `object_reader_${reason}` : "object_reader_failed";
      }
      // Keep every per-file failure distinguishable at the safe client
      // boundary, including unexpected provider/transport errors that do not
      // implement one of the typed error contracts above.
      failureCode ??= "preview_failed";
      fileReadDiagnostics.push(summarizeEntryReaderPages({ fileName: file.name, failureCode }));
      audit({ id: `${fileKey}:reader`, fileKey, stage: "filtered", reason: failureCode ?? "reader_failed" });
      logOperationalEvent({ event: "entry_preview_file_failed", requestId, tenantId: session.tenant.id, userId: session.user.id, outcome: "failed", detail: { fileIndex, sourceBytes: file.size, failureStage: error instanceof ObjectReaderContractError ? "property_reader" : error instanceof RemoteDocumentReaderError ? "identity_reader" : "preview_action", failureCode: failureCode ?? "preview_failed" } });
    }
  }
  // Property documents may repeat one fact on several pages. Merge only
  // semantically identical values, retaining every source occurrence for
  // audit/review. Customer batches deliberately stay unmerged because their
  // cross-file identity guard depends on per-file anchors.
  const reviewCandidates = kind === "property" && !caseContext
    ? mergeEquivalentPropertyCandidates(candidates)
    : candidates;
  // Multiple sources may disagree; preserve all alternatives for explicit review.
  for (const candidate of reviewCandidates) {
    const candidateIdentity = kind === "property"
      ? propertyCandidateIdentity(candidate.key, candidate.value)
      : candidate.value;
    if (reviewCandidates.some((other) => other !== candidate
      && other.key === candidate.key
      && (kind === "property" ? propertyCandidateIdentity(other.key, other.value) : other.value) !== candidateIdentity)) {
      candidate.uncertainty = "conflict";
      audit({ id: candidate.id, fileKey: candidate.fileKey ?? "", sourceKey: candidate.sourceKey, key: candidate.key, ...(candidate.pageNumber !== undefined ? { pageNumber: candidate.pageNumber } : {}), stage: "conflict", reason: "same_field_different_value" });
    }
  }
  const safeIds = new Set(safeEntryPreviewCandidates(reviewCandidates).map((candidate) => candidate.id));
  for (const candidate of reviewCandidates) {
    if (candidate.uncertainty !== "conflict" && !safeIds.has(candidate.id)) {
      audit({ id: candidate.id, fileKey: candidate.fileKey ?? "", sourceKey: candidate.sourceKey, key: candidate.key, ...(candidate.pageNumber !== undefined ? { pageNumber: candidate.pageNumber } : {}), stage: "pending", reason: candidate.reviewOnly ? "review_only" : "review_required" });
    }
    if ((candidate.sourceAlternatives?.length ?? 0) > 1) {
      for (const alternative of candidate.sourceAlternatives ?? []) {
        if (!alternative.sourceId || alternative.sourceId === candidate.id) continue;
        audit({ id: alternative.sourceId, fileKey: alternative.fileKey ?? candidate.fileKey ?? "", key: candidate.key, ...(alternative.pageNumber !== undefined ? { pageNumber: alternative.pageNumber } : {}), stage: "merged", reason: "equivalent_source_occurrences", mergedInto: candidate.id });
      }
    }
  }
  for (const fileKey of readFileKeys) {
    const fileCandidates = reviewCandidates.filter((candidate) => candidate.fileKey === fileKey
      || candidate.sourceAlternatives?.some((source) => source.fileKey === fileKey));
    const digest = readFileDigests.get(fileKey);
    if (digest) {
      readProofs[fileKey] = signEntryPreviewProof({ tenantId: session.tenant.id, userId: session.user.id, fileKey, digest, kind: kind as "customer" | "property", context: caseContext ? "case" : "entry", candidates: fileCandidates, candidateAudit: candidateAudit.filter((item) => item.fileKey === fileKey) });
    }
  }
  const crossFileIdentityReviewRequired = kind === "customer" && requiresCrossFileIdentityReview(reviewCandidates);
  const validityReviewRequired = kind === "customer" && reviewCandidates.some((candidate) => candidate.reviewOnly);
  const readDiagnostics = aggregateEntryReaderDiagnostics(fileReadDiagnostics);
  const message = failed
    ? (failureCode ? readerFailureMessage(locale, failureCode) : undefined) ?? (locale === "zh" ? "部分或全部资料未能读取。已完成的候选保留；未创建档案，可重试失败资料或继续手动填写。" : locale === "ko" ? "일부 자료를 읽지 못했습니다. 완료된 후보는 보존되며 기록은 생성되지 않았습니다. 실패한 자료를 다시 읽거나 직접 입력하세요." : "一部の資料を読み取れませんでした。完了した候補は保持され、記録はまだ作成されていません。失敗した資料を再試行するか手入力してください。")
    : crossFileIdentityReviewRequired ? locale === "zh" ? "多份资料无法确认属于同一人。候选仅供人工核对，不会自动合并或建档；请手动填写或重新选择同一人的资料。" : locale === "ko" ? "여러 자료가 같은 사람의 것인지 확인할 수 없습니다. 후보는 수동 확인용으로만 보관되며 자동 병합·저장되지 않습니다. 직접 입력하거나 같은 사람의 자료만 다시 선택해 주세요." : "複数資料が同一人物のものか確認できません。候補は手動確認用に保持し、自動統合・登録しません。手入力するか、同一人物の資料だけを選び直してください。" : validityReviewRequired ? locale === "zh" ? "证件有效期无法确认或已过期。候选仅供人工核对，不会自动保存；请核对原件后手动处理。" : locale === "ko" ? "문서의 유효기간을 확인할 수 없거나 만료되었습니다. 후보는 수동 확인용으로만 보관되며 자동 저장되지 않습니다. 원본을 확인해 직접 처리해 주세요." : "証明書の有効期限を確認できないか、期限切れです。候補は手動確認用に保持し、自動保存しません。原本を確認して手動で処理してください。" : reviewCandidates.length === 0 ? locale === "zh" ? "没有可确认的现有字段候选，或资料对象归属不明确。请手动填写；原件将在最终保存时归档。" : locale === "ko" ? "확인 가능한 기존 항목이 없거나 대상이 불명확합니다. 직접 입력해 주세요. 원본은 최종 저장 시 보관됩니다." : "確認できる既存項目がないか、対象が不明確です。手入力してください。原本は最終保存時に保管します。" : undefined;
  logOperationalEvent({ event: "entry_preview_completed", requestId, tenantId: session.tenant.id, userId: session.user.id, outcome: failed ? "failed" : "ready", detail: { durationMs: Date.now() - startedAt, candidateCount: reviewCandidates.length, filesRead: readFileKeys.length, failedFiles, ...(failureCode ? { failureCode } : {}) } });
  return { status: failed ? "error" : "ready", ...(quickSources.length ? { quickSources } : {}), candidates: reviewCandidates, readFileKeys, readProofs, ...(candidateAudit.length ? { candidateAudit } : {}), ...(readDiagnostics ? { readDiagnostics } : {}), ...(failureCode ? { errorCode: failureCode } : {}), message };
}

function safePreviewBoundaryErrorCode(error: unknown) {
  if (error instanceof TenantSessionError) return `tenant_${error.code}`;
  if (error instanceof ObjectReaderContractError) {
    const reason = error.reason.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
    return reason ? `object_reader_${reason}` : "object_reader_failed";
  }
  return "entry_preview_boundary_failed";
}

/**
 * Keep unexpected Server Action failures observable without exposing provider
 * bodies or document values. The client receives a safe code in the state so
 * QA can distinguish a returned per-file failure from a thrown boundary error.
 */
export async function previewEntryDocumentsAction(formData: FormData): Promise<EntryPreviewState> {
  const requestId = randomUUID();
  const startedAt = Date.now();
  try {
    return await previewEntryDocumentsActionImpl(formData);
  } catch (error) {
    const errorCode = safePreviewBoundaryErrorCode(error);
    logOperationalEvent({
      event: "entry_preview_boundary_failed",
      requestId,
      outcome: "failed",
      detail: { durationMs: Date.now() - startedAt, failureStage: "server_action_boundary", failureCode: errorCode },
    });
    return {
      status: "error",
      candidates: [],
      readFileKeys: [],
      errorCode,
      message: "資料を読み取れませんでした。ファイルを確認して再試行してください。",
    };
  }
}
