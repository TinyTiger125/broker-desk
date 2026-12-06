"use server";

import { requireTenantSession, TenantSessionError } from "@/lib/tenant-session";
import { getLocale } from "@/lib/locale";
import type { Locale } from "@/lib/locale";
import { validateEntryUploads } from "@/lib/entry-upload-validation";
import { entryFileKey, requiresCrossFileIdentityReview, type EntryPreviewCandidate, type EntryPreviewState } from "@/lib/entry-preview";
import { readIdentityDocumentWithOpenAi } from "@/lib/openai-identity-reader";
import { readObjectDocumentWithOpenAi } from "@/lib/openai-object-reader";
import { selectPrimaryIdentityReaderCandidates } from "@/lib/identity-reader-attribution";
import { selectSingleObjectReaderCandidates } from "@/lib/object-reader-attribution";
import { customerIdentityFieldKey, customerIdentityFieldLabel, hasExactPrintedIdentityEvidence, hasPrintedIdentityPageEvidence, hasStrictPrintedAddressPageEvidence, isCustomerNameFieldKey, isCustomerNameRepresentationValue, normalizeCustomerGenderValue, normalizeCustomerIdentityValue } from "@/lib/customer-identity-field-catalog";
import { toObjectRecordFieldKey } from "@/lib/object-import-contract";
import { normalizeObjectReaderCandidateValue } from "@/lib/object-import-processor-adapter";
import { OBJECT_READER_FIELD_LABELS, objectReaderCandidateFieldKey, isObjectReaderNumericFieldKey } from "@/lib/object-reader-mapping";
import { readExcelWorkbook } from "@/lib/excel-workbook";
import { extractInputFileFromWorkbook } from "@/lib/input-file-extractor";
import { CASE_FIELD_KEY_SET, getCaseFieldLabel } from "@/lib/case-field-catalog";
import { createHash, randomUUID } from "node:crypto";
import { signEntryPreviewProof, verifyEntryPreviewProofToken, type EntryPreviewChunkManifestItem } from "@/lib/entry-preview-proof";
import { RemoteDocumentReaderError } from "@/lib/identity-reader-contract";
import { inferPropertyDocumentType, ObjectReaderContractError } from "@/lib/object-reader-contract";
import { parseEntryUploadStagedRefs, readEntryUploadStagedFiles } from "@/lib/entry-upload-staging";
import { assessIdentityDocumentValidity } from "@/lib/identity-document-validity";
import { localPropertyReaderFixture } from "@/lib/local-property-reader-fixture";
import { logOperationalEvent } from "@/lib/operational-logging";

const PROPERTY_NUMERIC_PREVIEW_KEYS = new Set(["sizeSqm", "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee"]);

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
  if (!/^\d+(?:\.\d+)?$/.test(value)) return false;
  const number = Number(value);
  if (key === "sizeSqm") return Number.isFinite(number) && number > 0 && number <= 1_000_000;
  return Number.isSafeInteger(number) && number <= 2_147_483_647 && (key === "listingPrice" ? number > 0 : number >= 0);
}

function readerFailureMessage(locale: Locale, errorCode: string) {
  if (locale === "zh") {
    if (errorCode === "object_reader_partial") return "部分页面读取成功，但仍有页面未完成。候选仅供核对，不会按完整资料处理；请重试原件或手动补齐。";
    if (errorCode === "remote_document_reader_file_upload_failed") return "资料已保留，但无法上传到临时读取服务。尚未创建档案，请重试或手动填写。";
    if (errorCode === "remote_document_reader_file_cleanup_failed") return "读取完成后，临时文件清理未得到确认。尚未创建档案，请重试；如仍失败请联系管理员。";
    if (errorCode === "remote_document_reader_timeout") return "资料读取超时。原件未丢失，尚未创建档案，请重试或手动填写。";
    if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "远程资料读取服务失败。原件未丢失，尚未创建档案，请重试或手动填写。";
  }
  if (locale === "ko") {
    if (errorCode === "object_reader_partial") return "일부 페이지만 읽혔고 완료되지 않은 페이지가 있습니다. 후보는 검토용이며 전체 자료로 처리되지 않습니다. 원본을 다시 읽거나 직접 보완해 주세요.";
    if (errorCode === "remote_document_reader_file_upload_failed") return "자료는 보존되었지만 임시 읽기 서비스로 업로드하지 못했습니다. 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
    if (errorCode === "remote_document_reader_file_cleanup_failed") return "읽기 후 임시 파일 삭제를 확인하지 못했습니다. 기록은 만들지 않았습니다. 다시 시도하고 계속되면 관리자에게 문의해 주세요.";
    if (errorCode === "remote_document_reader_timeout") return "자료 읽기 시간이 초과되었습니다. 원본은 보존되며 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
    if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "원격 자료 읽기 서비스에 실패했습니다. 원본은 보존되며 기록은 만들지 않았습니다. 다시 시도하거나 직접 입력해 주세요.";
  }
  if (errorCode === "object_reader_partial") return "一部のページだけ読み取られ、未完了のページがあります。候補は確認用で、資料全体としては処理されません。原本を再読取するか手入力で補ってください。";
  if (errorCode === "remote_document_reader_file_upload_failed") return "資料は保持されていますが、一時読み取りサービスへのアップロードに失敗しました。記録はまだ作成していません。再試行するか手動で入力してください。";
  if (errorCode === "remote_document_reader_file_cleanup_failed") return "読み取り後の一時ファイル削除を確認できませんでした。記録はまだ作成していません。再試行し、続く場合は管理者に連絡してください。";
  if (errorCode === "remote_document_reader_timeout") return "資料の読み取りがタイムアウトしました。原本は保持され、記録はまだ作成していません。再試行するか手動で入力してください。";
  if (errorCode === "remote_document_reader_http_error" || errorCode === "remote_document_reader_request_failed") return "遠隔読み取りサービスに失敗しました。原本は保持され、記録はまだ作成していません。再試行するか手動で入力してください。";
  return undefined;
}

function parseEntryPreviewChunkProofs(value: FormDataEntryValue | null): Record<string, string[]> {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    const result: Record<string, string[]> = {};
    for (const [fileKey, tokens] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof fileKey !== "string" || fileKey.length > 400 || !Array.isArray(tokens) || tokens.length > 16
        || tokens.some((token) => typeof token !== "string" || token.length > 200_000)) throw new Error("invalid");
      result[fileKey] = tokens as string[];
    }
    return result;
  } catch {
    throw new Error("entry_preview_chunk_proof_invalid");
  }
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
  const rawFileIndex = formData.get("entryPreviewFileIndex");
  const rawChunkIndex = formData.get("entryPreviewChunkIndex");
  const hasChunkRequest = rawFileIndex !== null || rawChunkIndex !== null;
  const requestedFileIndex = rawFileIndex === null ? undefined : Number(rawFileIndex);
  const requestedChunkIndex = rawChunkIndex === null ? undefined : Number(rawChunkIndex);
  if (hasChunkRequest && (!Number.isInteger(requestedFileIndex) || requestedFileIndex! < 0 || requestedFileIndex! >= files.length
    || !Number.isInteger(requestedChunkIndex) || requestedChunkIndex! < 0)) {
    return { status: "error", candidates: [], readFileKeys: [], errorCode: "entry_preview_chunk_invalid", message: "资料读取分片参数无效，请重新选择资料。" };
  }
  const chunkProofTokens = parseEntryPreviewChunkProofs(formData.get("entryPreviewChunkProofs"));
  const priorCandidatesByFile = new Map<string, EntryPreviewCandidate[]>();
  const priorChunkManifestByFile = new Map<string, EntryPreviewChunkManifestItem[]>();
  try {
    for (const [fileKey, tokens] of Object.entries(chunkProofTokens)) {
      const matching = files.filter((file) => entryFileKey(file) === fileKey);
      if (matching.length !== 1) throw new Error("entry_preview_chunk_proof_invalid");
      const prior: EntryPreviewCandidate[] = [];
      const priorChunks: EntryPreviewChunkManifestItem[] = [];
      for (const token of tokens) {
        const proof = await verifyEntryPreviewProofToken({ token, fileKey, file: matching[0], session, kind: kind as "customer" | "property", context: caseContext ? "case" : "entry" });
        prior.push(...proof.candidates);
        if (proof.chunk) priorChunks.push(proof.chunk);
      }
      if (kind === "property" && (priorChunks.length !== tokens.length || priorChunks.some((chunk, index) => chunk.chunkIndex !== index))) {
        throw new Error("entry_preview_chunk_manifest_invalid");
      }
      priorCandidatesByFile.set(fileKey, prior);
      if (priorChunks.length) priorChunkManifestByFile.set(fileKey, priorChunks);
    }
  } catch {
    return { status: "error", candidates: [], readFileKeys: [], errorCode: "entry_preview_chunk_proof_invalid", message: "资料读取分片的核验信息已失效，请重新选择资料。" };
  }
  const candidates: EntryPreviewCandidate[] = [...priorCandidatesByFile.values()].flat();
  if (hasChunkRequest) {
    const selectedFileKey = entryFileKey(files[requestedFileIndex!]);
    const priorChunkCount = chunkProofTokens[selectedFileKey]?.length ?? 0;
    if (priorChunkCount !== requestedChunkIndex) {
      return { status: "error", candidates, readFileKeys: [], errorCode: "entry_preview_chunk_sequence_invalid", message: "资料读取分片顺序无效，请重新选择资料。" };
    }
  }
  const readFileKeys: string[] = [];
  const readProofs: Record<string, string> = {};
  const nextChunkProofTokens: Record<string, string[]> = { ...chunkProofTokens };
  let chunkProgress: EntryPreviewState["chunkProgress"];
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
    if (hasChunkRequest && fileIndex !== requestedFileIndex) continue;
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      let fields: Array<{ fieldKey: string; value: string; confidence?: number; pageNumber?: number; sourceText?: string; pageEvidenceVerified?: boolean; subjectKey?: string; subjectLabel?: string; uncertainty: "clear" | "unclear" | "conflict" | "not_found"; reviewOnly?: boolean }>;
      let readerChunking: NonNullable<EntryPreviewState["chunkProgress"]> | undefined;
      let readerChunkingIncomplete = false;
      let readerSubjectKey: string | undefined;
      let readerSubjectLabel: string | undefined;
      let readerChunkManifestItem: EntryPreviewChunkManifestItem | undefined;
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
      } else {
        const localFixture = localPropertyReaderFixture(buffer, file.name);
        if (localFixture) fields = localFixture;
        else {
          const result = await readObjectDocumentWithOpenAi({ buffer, filename: file.name, documentType: inferPropertyDocumentType(file.name), diagnostics: { requestId, fileIndex }, ...(hasChunkRequest ? { chunkIndex: requestedChunkIndex } : {}) });
          if (result.processingMetadata?.chunking?.failedChunks) {
            failed = true;
            failedFiles += 1;
            failureCode ??= "object_reader_partial";
            logOperationalEvent({
              event: "entry_preview_file_partial",
              requestId,
              tenantId: session.tenant.id,
              userId: session.user.id,
              outcome: "failed",
              detail: {
                fileIndex,
                sourceBytes: buffer.byteLength,
                pageCount: result.processingMetadata.chunking.pageCount,
                chunkCount: result.processingMetadata.chunking.chunkCount,
                completedChunks: result.processingMetadata.chunking.completedChunks,
                failedChunks: result.processingMetadata.chunking.failedChunks,
              },
            });
          }
          readerChunkingIncomplete = result.processingMetadata?.chunking?.complete === false;
          if (result.processingMetadata?.chunking?.chunkIndex !== undefined) {
            const chunking = result.processingMetadata.chunking;
            const chunkIndex = chunking.chunkIndex;
            if (chunkIndex === undefined) throw new ObjectReaderContractError("chunk_metadata_missing");
            if (kind === "property") {
              const selected = selectSingleObjectReaderCandidates(result.candidates);
              if (selected.status !== "single_object" || !selected.subjectKey) throw new ObjectReaderContractError("ambiguous_subject");
              readerSubjectKey = selected.subjectKey;
              readerSubjectLabel = result.candidates.find((candidate) => candidate.subjectKey === selected.subjectKey)?.subjectLabel;
              readerChunkManifestItem = {
                pageCount: chunking.pageCount,
                chunkCount: chunking.chunkCount,
                chunkPages: chunking.chunkPages,
                chunkIndex,
                pageStart: chunking.pageStart ?? 0,
                pageEnd: chunking.pageEnd ?? 0,
                subjectKey: readerSubjectKey,
                ...(readerSubjectLabel ? { subjectLabel: readerSubjectLabel } : {}),
              };
              const priorChunks = priorChunkManifestByFile.get(entryFileKey(file)) ?? [];
              if (priorChunks.some((chunk) => chunk.pageCount !== readerChunkManifestItem?.pageCount
                || chunk.chunkCount !== readerChunkManifestItem?.chunkCount
                || chunk.chunkPages !== readerChunkManifestItem?.chunkPages
                || chunk.subjectKey !== readerSubjectKey)) {
                throw new ObjectReaderContractError("chunk_subject_mismatch");
              }
            }
            readerChunking = {
              fileIndex,
              chunkIndex,
              chunkCount: chunking.chunkCount,
              pageCount: chunking.pageCount,
              pageStart: chunking.pageStart ?? 0,
              pageEnd: chunking.pageEnd ?? 0,
              complete: chunking.complete === true,
            };
            chunkProgress = readerChunking;
          }
          fields = selectSingleObjectReaderCandidates(result.candidates).candidates;
        }
      }
      const currentCandidateIds: string[] = [];
      for (const [index, field] of fields.entries()) {
        if (!field.value.trim() || field.uncertainty === "not_found") continue;
        let key: string;
        let label: string;
        let value: string;
        let uncertainty: EntryPreviewCandidate["uncertainty"] = field.uncertainty;
        if (caseContext) {
          if (!CASE_FIELD_KEY_SET.has(field.fieldKey)) continue;
          key = field.fieldKey;
          label = getCaseFieldLabel(key);
          value = normalizeObjectReaderCandidateValue(field.fieldKey, field.value, field.uncertainty).value;
        } else if (kind === "customer") {
          const customerKey = customerIdentityFieldKey(field.fieldKey);
          if (!customerKey) continue;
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
          // C3 business keys are already writable catalog keys. Legacy
          // profile keys still pass through the existing object-field adapter.
          try { key = /^c3_\d+$/.test(canonicalKey) ? canonicalKey : toObjectRecordFieldKey("property", field.fieldKey); } catch { continue; }
          label = OBJECT_READER_FIELD_LABELS[canonicalKey] ?? OBJECT_READER_FIELD_LABELS[field.fieldKey] ?? key;
          const normalized = normalizeObjectReaderCandidateValue(field.fieldKey, field.value, field.uncertainty);
          value = normalized.value;
          uncertainty = normalized.uncertainty;
          // An invalid number would appear accepted while an HTML number input submits an empty value.
          if (!validPropertyNumericPreview(key, value)) continue;
        }
        const fileKey = entryFileKey(file);
        const candidateId = `${fileKey}:${hasChunkRequest ? `${requestedChunkIndex}:` : ""}${index}`;
        candidates.push({
          id: candidateId,
          key,
          sourceKey: field.fieldKey,
          label,
          value,
          ...(kind === "customer" && value !== field.value ? { rawValue: field.value } : {}),
          fileName: file.name,
          fileKey,
          ...(typeof field.confidence === "number" ? { confidence: field.confidence } : {}),
          pageNumber: field.pageNumber,
          sourceText: field.sourceText,
          ...(kind === "customer" ? { pageEvidenceVerified: field.pageEvidenceVerified } : {}),
          ...(kind === "property" ? { subjectKey: field.subjectKey, subjectLabel: field.subjectLabel } : {}),
          uncertainty,
          ...(field.reviewOnly || (kind === "property" && readerChunkingIncomplete) ? { reviewOnly: true } : {}),
        });
        currentCandidateIds.push(candidateId);
      }
      const fileKey = entryFileKey(file);
      let fileCandidates = candidates.filter((candidate) => candidate.fileKey === fileKey);
      const propertyLongPdf = kind === "property" && readerChunkManifestItem !== undefined;
      if (readerChunkingIncomplete) {
        if (readerChunking && !readerChunking.complete && readerChunkManifestItem) {
          const chunkProof = signEntryPreviewProof({ tenantId: session.tenant.id, userId: session.user.id, fileKey, digest: createHash("sha256").update(buffer).digest("hex"), kind: kind as "customer" | "property", context: caseContext ? "case" : "entry", candidates: fileCandidates.filter((candidate) => currentCandidateIds.includes(candidate.id)), chunk: readerChunkManifestItem, subjectKey: readerSubjectKey, subjectLabel: readerSubjectLabel });
          nextChunkProofTokens[fileKey] = [...(nextChunkProofTokens[fileKey] ?? []), chunkProof];
        }
      } else {
        if (propertyLongPdf) {
          const manifest = [...(priorChunkManifestByFile.get(fileKey) ?? []), readerChunkManifestItem!];
          if (manifest.length !== readerChunkManifestItem!.chunkCount || manifest.some((chunk, index) => chunk.chunkIndex !== index)) {
            throw new ObjectReaderContractError("chunk_manifest_incomplete");
          }
          // Only a complete, single-subject document can leave review-only mode.
          fileCandidates = fileCandidates.map((candidate) => ({ ...candidate, reviewOnly: false }));
          for (const candidate of candidates) {
            if (candidate.fileKey === fileKey) {
              candidate.reviewOnly = false;
              candidate.subjectKey = readerSubjectKey;
              candidate.subjectLabel = readerSubjectLabel;
            }
          }
          readProofs[fileKey] = signEntryPreviewProof({ tenantId: session.tenant.id, userId: session.user.id, fileKey, digest: createHash("sha256").update(buffer).digest("hex"), kind: kind as "customer" | "property", context: caseContext ? "case" : "entry", candidates: fileCandidates, chunkManifest: manifest, subjectKey: readerSubjectKey, subjectLabel: readerSubjectLabel });
        } else {
          readProofs[fileKey] = signEntryPreviewProof({ tenantId: session.tenant.id, userId: session.user.id, fileKey, digest: createHash("sha256").update(buffer).digest("hex"), kind: kind as "customer" | "property", context: caseContext ? "case" : "entry", candidates: fileCandidates });
        }
        readFileKeys.push(fileKey);
        delete nextChunkProofTokens[fileKey];
      }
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
      logOperationalEvent({ event: "entry_preview_file_failed", requestId, tenantId: session.tenant.id, userId: session.user.id, outcome: "failed", detail: { fileIndex, sourceBytes: file.size, failureStage: error instanceof ObjectReaderContractError ? "property_reader" : error instanceof RemoteDocumentReaderError ? "identity_reader" : "preview_action", failureCode: failureCode ?? "preview_failed" } });
    }
  }
  // Multiple sources may disagree; preserve all alternatives for explicit review.
  for (const candidate of candidates) {
    if (candidates.some((other) => other.key === candidate.key && other.value !== candidate.value)) candidate.uncertainty = "conflict";
  }
  const crossFileIdentityReviewRequired = kind === "customer" && requiresCrossFileIdentityReview(candidates);
  const validityReviewRequired = candidates.some((candidate) => candidate.reviewOnly);
  const message = failed
    ? (failureCode ? readerFailureMessage(locale, failureCode) : undefined) ?? (locale === "zh" ? "部分或全部资料未能读取。已完成的候选保留；未创建档案，可重试失败资料或继续手动填写。" : locale === "ko" ? "일부 자료를 읽지 못했습니다. 완료된 후보는 보존되며 기록은 생성되지 않았습니다. 실패한 자료를 다시 읽거나 직접 입력하세요." : "一部の資料を読み取れませんでした。完了した候補は保持され、記録はまだ作成されていません。失敗した資料を再試行するか手入力してください。")
    : crossFileIdentityReviewRequired ? locale === "zh" ? "多份资料无法确认属于同一人。候选仅供人工核对，不会自动合并或建档；请手动填写或重新选择同一人的资料。" : locale === "ko" ? "여러 자료가 같은 사람의 것인지 확인할 수 없습니다. 후보는 수동 확인용으로만 보관되며 자동 병합·저장되지 않습니다. 직접 입력하거나 같은 사람의 자료만 다시 선택해 주세요." : "複数資料が同一人物のものか確認できません。候補は手動確認用に保持し、自動統合・登録しません。手入力するか、同一人物の資料だけを選び直してください。" : validityReviewRequired ? locale === "zh" ? "证件有效期无法确认或已过期。候选仅供人工核对，不会自动保存；请核对原件后手动处理。" : locale === "ko" ? "문서의 유효기간을 확인할 수 없거나 만료되었습니다. 후보는 수동 확인용으로만 보관되며 자동 저장되지 않습니다. 원본을 확인해 직접 처리해 주세요." : "証明書の有効期限を確認できないか、期限切れです。候補は手動確認用に保持し、自動保存しません。原本を確認して手動で処理してください。" : candidates.length === 0 ? locale === "zh" ? "没有可确认的现有字段候选，或资料对象归属不明确。请手动填写；原件将在最终保存时归档。" : locale === "ko" ? "확인 가능한 기존 항목이 없거나 대상이 불명확합니다. 직접 입력해 주세요. 원본은 최종 저장 시 보관됩니다." : "確認できる既存項目がないか、対象が不明確です。手入力してください。原本は最終保存時に保管します。" : undefined;
  logOperationalEvent({ event: "entry_preview_completed", requestId, tenantId: session.tenant.id, userId: session.user.id, outcome: failed ? "failed" : "ready", detail: { durationMs: Date.now() - startedAt, candidateCount: candidates.length, filesRead: readFileKeys.length, failedFiles, ...(failureCode ? { failureCode } : {}) } });
  return {
    status: failed ? "error" : "ready",
    candidates,
    readFileKeys,
    readProofs,
    ...(Object.keys(nextChunkProofTokens).length ? { chunkProofs: nextChunkProofTokens } : {}),
    ...(chunkProgress ? { chunkProgress } : {}),
    ...(failureCode ? { errorCode: failureCode } : {}),
    message,
  };
}

function safePreviewBoundaryErrorCode(error: unknown) {
  if (error instanceof TenantSessionError) return `tenant_${error.code}`;
  if (error instanceof Error && /^entry_preview_chunk_(?:proof_)?/.test(error.message)) return error.message;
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
