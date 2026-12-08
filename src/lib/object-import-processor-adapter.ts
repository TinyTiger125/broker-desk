import { createHash } from "node:crypto";
import { listAttachments, readPrivateAttachmentContent, createObjectImportTarget, getObjectImportTargetByJob, upsertObjectImportCandidate, updateObjectImportTarget } from "@/lib/data";
import type { ImportJob } from "@/lib/data";
import type { ObjectImportCandidateRecord, ObjectImportRepository } from "@/lib/object-import-repository";
import { parseObjectImportNotes, normalizeObjectImportFieldKey } from "@/lib/object-import-contract";
import { selectSingleObjectReaderCandidates } from "@/lib/object-reader-attribution";
import { isPropertyBusinessNumberFieldKey, normalizeObjectReaderFieldKey, type ObjectReaderResponse, type ObjectReaderSourceLocation } from "@/lib/object-reader-contract";
import { customerIdentityFieldKey, hasExactPrintedIdentityEvidence, isCustomerGenderValue, isCustomerNameFieldKey, isCustomerNameRepresentationValue, isStandaloneCustomerTarget, normalizeCustomerIdentityValue } from "@/lib/customer-identity-field-catalog";
import { visibleClientNameFieldFromEvidence } from "@/lib/client-name-representation";
import type { InputFieldEvidenceAlternative, InputFieldUncertainty } from "@/lib/input-file-extractor";
import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics, isValidPropertyBooleanCandidate } from "@/lib/property-business-semantics";
import { isValidPropertyShareValue } from "@/lib/property-entry-review";

export type ExtractedObjectField = {
  fieldKey: string; value: string; normalizedValue?: string; rawValue?: string; confidence: number;
  sourceSheet?: string; sourceCell?: string; sourceRange?: string; method?: string;
  sourceFileHash?: string; templateVersion?: string;
  sourcePageNumber?: number; sourceText?: string; uncertainty?: InputFieldUncertainty;
  pageEvidenceVerified?: boolean;
  subjectKey?: string; subjectLabel?: string; alternatives?: InputFieldEvidenceAlternative[];
};

export type ExtractedObjectReaderField = {
  fieldKey: string;
  value: string;
  rawValue?: string;
  pageNumber: number;
  sourceText: string;
  uncertainty: "clear" | "unclear" | "conflict" | "not_found";
  subjectKey: string;
  subjectLabel: string;
  sourceLocation?: ObjectReaderSourceLocation;
};

const PROPERTY_MONEY_FIELDS = new Set(["property.listingPrice", "property.listingRent", "property.listingCommonFee", "property.managementFee", "property.repairFee"]);
const PROPERTY_SHARE_RATIO_FIELDS = new Set(["c3_029", "c3_105"]);

function normalizeJapaneseDigits(value: string) {
  return value
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - "０".charCodeAt(0) + "0".charCodeAt(0)))
    .replace(/[，,]/g, ",")
    .replace(/[．]/g, ".");
}

type ReaderCandidateUncertainty = ExtractedObjectReaderField["uncertainty"];
type NormalizedReaderCandidate = { value: string; uncertainty: ReaderCandidateUncertainty };

function normalizedNumber(token: string) {
  const value = Number(token.replaceAll(",", ""));
  return Number.isFinite(value) && Number.isSafeInteger(value) ? String(value) : null;
}

function normalizedDecimal(token: string) {
  const normalized = token.replaceAll(",", "").trim();
  const value = Number(normalized);
  if (!Number.isFinite(value) || !Number.isSafeInteger(Math.round(value * 100_000_000))) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const trimmedFraction = fraction.replace(/0+$/, "");
  return `${String(Number(whole))}${trimmedFraction ? `.${trimmedFraction}` : ""}`;
}

function normalizeMoneyCandidate(value: string): string | null {
  const text = normalizeJapaneseDigits(value).trim();
  if (/[~〜～\-−]/.test(text)) return null;
  const unitMatch = text.match(/^(?:(?:月額|金額|価格|売買代金|管理費|修繕積立金|賃料|家賃)\s*){0,2}(\d[\d,]*(?:\.\d+)?)\s*(億円?|万円?|円|JPY|yen)$/i);
  if (unitMatch) {
    const token = unitMatch[1];
    const base = Number(token.replaceAll(",", ""));
    const unit = unitMatch[2];
    const multiplier = unit.startsWith("億") ? 100_000_000 : unit.startsWith("万") ? 10_000 : 1;
    const amount = base * multiplier;
    return Number.isSafeInteger(amount) ? String(amount) : null;
  }
  if (/^\d[\d,]*(?:\.\d+)?$/.test(text)) return normalizedNumber(text);
  return null;
}

/**
 * C3 numeric rows arrive with their printed unit/label attached. Keep the raw
 * candidate in provenance but expose a number-input-safe value to review. A
 * range, ratio or multiple numeric tokens is deliberately left unresolved.
 */
function expectedNumberUnit(fieldKey: string): string | undefined {
  const field = PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.key === normalizeObjectReaderFieldKey(fieldKey));
  return field ? getPropertyFieldSemantics(field.sourceRow).unit : undefined;
}

function normalizeBusinessNumberCandidate(value: string, fieldKey?: string): string | null {
  const text = normalizeJapaneseDigits(value).trim();
  if (/[~〜～\-−:：/]/.test(text)) return null;
  // A single number embedded in a legal clause is not a numeric field value
  // (for example, "管理規約10条参照"). Do not extract that first/only number.
  if (!/^\d[\d,]*(?:\.\d+)?$/.test(text) && /(?:条|参照|規約|による|の場合|内容|条項)/.test(text)) return null;
  const expectedUnit = fieldKey ? expectedNumberUnit(fieldKey) : undefined;
  if (expectedUnit && !/^\d[\d,]*(?:\.\d+)?$/.test(text)) {
    const unitPattern = expectedUnit === "㎡"
      ? /(?:㎡|m²|m2|sqm|square\s+met(?:er|re)s?)/i
      : expectedUnit === "%"
        ? /%|％/
        : expectedUnit === "円"
          ? /(?:円|万円?|億円?|JPY|yen)/i
          : expectedUnit === "階"
            ? /階/
            : expectedUnit === "m"
              ? /(?:m|メートル)/i
              : expectedUnit === "持分"
                ? /持分/
                : undefined;
    const explicitUnit = /(?:㎡|m²|m2|sqm|square\s+met(?:er|re)s?|%|％|円|万円?|億円?|JPY|yen|階|m|メートル|持分)/i.test(text);
    if (explicitUnit && (!unitPattern || !unitPattern.test(text))) return null;
  }
  const matches = [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)];
  if (matches.length !== 1) return null;
  return normalizedDecimal(matches[0][0]);
}

function gcd(left: bigint, right: bigint): bigint {
  let a = left < BigInt(0) ? -left : left;
  let b = right < BigInt(0) ? -right : right;
  while (b !== BigInt(0)) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a || BigInt(1);
}

/**
 * Return a stable identity for printed ratios without pretending that a
 * repeating fraction is safe for an HTML number input. Japanese "B 分の A"
 * means A/B; both that spelling and A/B therefore compare as the same value.
 * The original text remains the candidate value and stays review-only unless
 * the destination control can represent it safely.
 */
function normalizeRatioIdentity(fieldKey: string, value: string): string | null {
  // Ratio equivalence is a legal meaning of the C3 "共有持分" field only.
  // Room numbers, parcel numbers, IDs and arbitrary prose must never be
  // collapsed merely because they contain two numbers separated by a slash
  // or the Japanese phrase 分の.
  if (!PROPERTY_SHARE_RATIO_FIELDS.has(normalizeObjectReaderFieldKey(fieldKey))) return null;
  const text = normalizeJapaneseDigits(value).normalize("NFKC").trim();
  let numerator: bigint;
  let denominator: bigint;
  const japanese = text.match(/^(?:(?:共有)?持分\s*[:：]?\s*)?(\d[\d,]*)\s*分の\s*(\d[\d,]*)$/);
  if (japanese) {
    denominator = BigInt(japanese[1].replaceAll(",", ""));
    numerator = BigInt(japanese[2].replaceAll(",", ""));
  } else {
    const slash = text.match(/^\s*(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s*$/);
    if (!slash) return null;
    numerator = BigInt(slash[1].replaceAll(",", ""));
    denominator = BigInt(slash[2].replaceAll(",", ""));
  }
  if (denominator === BigInt(0)) return null;
  const divisor = gcd(numerator, denominator);
  return `ratio:${numerator / divisor}/${denominator / divisor}`;
}

function canonicalCandidateText(value: string): string {
  return normalizeJapaneseDigits(value)
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Compare reader values by meaning, not by page-specific formatting. This is
 * deliberately narrower than fuzzy matching: only canonical numeric values,
 * explicit fractions, and Unicode/whitespace normalization are accepted.
 */
export function normalizeObjectReaderCandidateIdentityValue(fieldKey: string, value: string): string {
  const text = canonicalCandidateText(value);
  const canonicalKey = normalizeObjectReaderFieldKey(fieldKey);
  const ratio = normalizeRatioIdentity(canonicalKey, text);
  if (ratio) return ratio;
  if (isPropertyBusinessNumberFieldKey(canonicalKey)) {
    const normalized = normalizeObjectReaderCandidateValue(fieldKey, value, "clear").value;
    if (/^\d+(?:\.\d+)?$/.test(normalized)) {
      return `number:${normalizedDecimal(normalized) ?? normalized}`;
    }
  }
  return text;
}

export function sameObjectReaderCandidateValue(fieldKey: string, left: string, right: string): boolean {
  return normalizeObjectReaderCandidateIdentityValue(fieldKey, left) === normalizeObjectReaderCandidateIdentityValue(fieldKey, right);
}

function normalizeAreaCandidate(value: string): { value: string; ambiguous: boolean } | null {
  const text = normalizeJapaneseDigits(value).trim();
  const colonMatches = [...text.matchAll(/(\d[\d,]*)\s*[:：]\s*(\d[\d,]*)\s*(?:㎡|m²|m2)?/gi)];
  if (colonMatches.length === 1 && [...text.matchAll(/\d[\d,]*/g)].length === 2) {
    const left = normalizedDecimal(colonMatches[0][1]);
    const right = normalizedDecimal(colonMatches[0][2]);
    return left && right ? { value: `${left}.${right.padStart(2, "0")}`, ambiguous: true } : null;
  }
  const areaMatches = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:㎡|m²|m2|square\s+met(?:er|re)s?|sq\.?\s*m|sqm)/gi)];
  if (areaMatches.length === 1 && [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].length === 1) {
    const number = normalizedDecimal(areaMatches[0][1]);
    return number ? { value: number, ambiguous: false } : null;
  }
  if (/^\d[\d,]*(?:\.\d+)?$/.test(text)) {
    const number = normalizedDecimal(text);
    return number ? { value: number, ambiguous: false } : null;
  }
  return null;
}

/** Keep the model value in provenance while normalizing only existing numeric fields. */
export function normalizeObjectReaderCandidateValue(fieldKey: string, value: string, uncertainty: ReaderCandidateUncertainty): NormalizedReaderCandidate {
  if (!value || uncertainty === "not_found") return { value, uncertainty };
  const canonicalKey = normalizeObjectReaderFieldKey(fieldKey);
  if (!isValidPropertyBooleanCandidate(canonicalKey, value)) {
    return { value, uncertainty: uncertainty === "conflict" ? "conflict" : "unclear" };
  }
  if ((canonicalKey === "c3_029" || canonicalKey === "c3_105") && isValidPropertyShareValue(value)) {
    // Share-ratio fields are text controls by design: retain the printed fraction
    // for provenance and form round-tripping instead of sending it through the
    // generic numeric extractor, which sees two numbers and marks it unclear.
    return { value: value.trim(), uncertainty };
  }
  if (canonicalKey === "c3_176") {
    const text = canonicalCandidateText(value);
    const verifiedRatioMethod = "各専有部分の面積の専有部分の合計床面積に対する割合による";
    // The source sometimes abbreviates this exact choice on the printed row.
    // Canonicalize only that anchored phrase; a clause containing the phrase
    // or an unrelated neighboring note remains review-only and is never
    // borrowed into the choice field.
    if (text === "専有部分の床面積の割合による") return { value: verifiedRatioMethod, uncertainty };
    const semantics = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === canonicalKey);
    const options = semantics ? getPropertyFieldSemantics(semantics.sourceRow).options : undefined;
    const matchedOption = options?.find((option) => canonicalCandidateText(option) === text);
    if (matchedOption) return { value: matchedOption, uncertainty };
    return { value, uncertainty: uncertainty === "conflict" ? "conflict" : "unclear" };
  }
  if (fieldKey === "property.sizeSqm") {
    const area = normalizeAreaCandidate(value);
    return area ? { value: area.value, uncertainty: area.ambiguous && uncertainty === "clear" ? "unclear" : uncertainty } : { value, uncertainty: "unclear" };
  }
  if (PROPERTY_MONEY_FIELDS.has(fieldKey)) {
    const amount = normalizeMoneyCandidate(value);
    return amount ? { value: amount, uncertainty } : { value, uncertainty: "unclear" };
  }
  if (isPropertyBusinessNumberFieldKey(fieldKey)) {
    const number = normalizeBusinessNumberCandidate(value, fieldKey);
    return number ? { value: number, uncertainty } : { value, uncertainty: "unclear" };
  }
  return { value, uncertainty };
}

/** Called only with the persisted, tenant-scoped import job; never browser metadata. */
export async function ensureObjectImportTask(job: ImportJob, scope: { tenantId: string; userId: string }) {
  const metadata = parseObjectImportNotes(job.notes);
  if (!metadata) return null;
  if (job.tenantId !== scope.tenantId || job.userId !== scope.userId) throw new Error("object_import_job_scope_mismatch");
  const sources = await listAttachments({ ...scope, targetType: "import_job", targetId: job.id, limit: 2 });
  if (sources.length !== 1) throw new Error("object_import_source_attachment_required");
  const source = sources[0];
  if (metadata.sourceAttachmentId && metadata.sourceAttachmentId !== source.id) throw new Error("object_import_source_attachment_mismatch");
  const content = await readPrivateAttachmentContent({ ...scope, id: source.id });
  if (!content?.length) throw new Error("object_import_source_attachment_unreadable");
  const existing = await getObjectImportTargetByJob({ ...scope, importJobId: job.id });
  if (existing) {
    // Object metadata is immutable once the upload target exists. Generic
    // import-center mapping actions may edit job notes, so fail closed if the
    // persisted job no longer describes the original target. A completed
    // target is different: human review updates its current object-version
    // fingerprint, while the job notes intentionally retain the upload-time
    // snapshot. That version drift is safe after completion because completed
    // targets are not reprocessed; identity, type, case, and source scope
    // remain immutable checks.
    if (
      existing.caseId !== metadata.caseId ||
      existing.targetType !== metadata.targetObjectType ||
      existing.targetId !== metadata.targetObjectId ||
      (existing.status !== "completed" && existing.targetVersion !== metadata.targetVersion) ||
      existing.sourceAttachmentId !== source.id ||
      (metadata.documentType && existing.documentType && existing.documentType !== metadata.documentType)
    ) {
      throw new Error("object_import_metadata_mutated");
    }
    return existing;
  }
  const date = new Date();
  return createObjectImportTarget({
    ...scope, id: `object_${job.id}`, caseId: metadata.caseId, importJobId: job.id,
    targetType: metadata.targetObjectType, targetId: metadata.targetObjectId, targetVersion: metadata.targetVersion,
    ...(metadata.documentType ? { documentType: metadata.documentType } : {}),
    sourceAttachmentId: source.id, status: "queued", idempotencyKey: job.idempotencyKey ?? `job:${job.id}`,
    attemptCount: 0, createdAt: date, updatedAt: date,
  });
}

export async function persistObjectExtraction(input: { repository?: Pick<ObjectImportRepository, "upsertCandidate">; customerTarget?: boolean; target: { id: string; tenantId: string; sourceAttachmentId: string }; sourceFileHash: string; fields: ExtractedObjectField[] }) {
  if (!input.target.sourceAttachmentId || !input.sourceFileHash) throw new Error("object_import_source_attachment_required");
  const candidates = input.fields.map((field): ObjectImportCandidateRecord => {
    const identityKey = customerIdentityFieldKey(field.fieldKey);
    const rawValue = field.rawValue ?? field.value;
    const normalizedValue = identityKey ? normalizeCustomerIdentityValue(identityKey, rawValue) : (field.normalizedValue ?? field.value);
    const genderConflict = identityKey === "gender" && rawValue.trim().length > 0 && !isCustomerGenderValue(normalizedValue);
    const identityNameReview = input.customerTarget === true && identityKey !== null && isCustomerNameFieldKey(identityKey)
      && (field.pageEvidenceVerified !== true || !isCustomerNameRepresentationValue(identityKey, normalizedValue) || !hasExactPrintedIdentityEvidence(normalizedValue, field.sourceText));
    const identityAddressReview = input.customerTarget === true && identityKey === "currentAddress" && Boolean(normalizedValue.trim());
    const identityPageEvidenceReview = input.customerTarget === true && identityKey !== null && normalizedValue.length > 0 && field.pageEvidenceVerified !== true;
    const persistedField = identityKey
      ? {
        ...field,
        value: normalizedValue,
        normalizedValue,
        rawValue,
        ...((genderConflict || identityNameReview) ? { uncertainty: genderConflict ? "conflict" as const : "unclear" as const } : {}),
      }
      : field;
    // Any uncertainty or low-confidence result is evidence for review only.
    // Keeping it in final_value/model_draft made expired-document fields look
    // saved even though auto-save correctly skipped them. The candidate and
    // its original evidence remain durable, but no model final is written.
    const requiresExplicitReview = genderConflict || identityNameReview || identityAddressReview || identityPageEvidenceReview
      || (typeof persistedField.uncertainty === "string" && persistedField.uncertainty !== "clear")
      || (normalizedValue.length > 0 && typeof persistedField.confidence === "number" && persistedField.confidence < 0.8);
    return {
    id: `candidate_${input.target.id}_${field.fieldKey}`,
    tenantId: input.target.tenantId, targetId: input.target.id, fieldKey: field.fieldKey,
    candidateValue: normalizedValue, confidence: persistedField.confidence,
    provenance: {
      sourceAttachmentId: input.target.sourceAttachmentId,
      sourceSheet: persistedField.sourceSheet,
      sourceCell: persistedField.sourceCell,
      sourceRange: persistedField.sourceRange,
      method: persistedField.method,
      sourceFileHash: input.sourceFileHash,
      templateVersion: persistedField.templateVersion,
      ...(persistedField.sourcePageNumber !== undefined ? { pageNumber: persistedField.sourcePageNumber } : {}),
      ...(persistedField.sourceText ? { sourceText: persistedField.sourceText } : {}),
      ...(persistedField.pageEvidenceVerified !== undefined ? { pageEvidenceVerified: persistedField.pageEvidenceVerified } : {}),
      ...(persistedField.rawValue && (persistedField.rawValue !== normalizedValue || genderConflict) ? { rawCandidateValue: persistedField.rawValue } : {}),
      ...(persistedField.uncertainty ? { uncertainty: persistedField.uncertainty } : {}),
      ...(persistedField.subjectKey ? { subjectKey: persistedField.subjectKey } : {}),
      ...(persistedField.subjectLabel ? { subjectLabel: persistedField.subjectLabel } : {}),
      ...(persistedField.alternatives?.length ? { alternatives: persistedField.alternatives } : {}),
    },
    finalValue: requiresExplicitReview ? undefined : normalizedValue || undefined, finalSource: requiresExplicitReview ? undefined : normalizedValue ? "model_draft" : undefined,
    status: genderConflict ? "conflict" : identityNameReview ? "low_confidence" : identityAddressReview ? "draft" : identityPageEvidenceReview ? "low_confidence" : normalizedValue
      ? persistedField.uncertainty === "conflict" ? "conflict" : persistedField.uncertainty === "unclear" ? "low_confidence" : persistedField.confidence < 0.8 ? "low_confidence" : "draft"
      : persistedField.uncertainty === "conflict" ? "conflict" : persistedField.uncertainty === "unclear" ? "low_confidence" : "not_found",
    };
  });
  const saved = [];
  for (const candidate of candidates) saved.push(await (input.repository?.upsertCandidate(candidate) ?? upsertObjectImportCandidate(candidate)));
  return saved;
}

export async function persistObjectImportJobExtraction(input: { job: ImportJob; tenantId: string; userId: string; fields: ExtractedObjectField[] }) {
  const target = await ensureObjectImportTask(input.job, input);
  if (!target) return null; // Existing non-object imports retain their original path.
  if (!target.sourceAttachmentId) throw new Error("object_import_source_attachment_required");
  const content = await readPrivateAttachmentContent({ tenantId: input.tenantId, userId: input.userId, id: target.sourceAttachmentId });
  if (!content?.length) throw new Error("object_import_source_attachment_unreadable");
  const sourceFileHash = createHash("sha256").update(content).digest("hex");
  const selected = input.fields.flatMap((field) => {
    // A customer-profile source uses the existing Client field catalog only;
    // case-bound party sources retain their applicant.* compatibility path.
    if (target.targetType === "party" && isStandaloneCustomerTarget(target)) {
      const customerKey = customerIdentityFieldKey(field.fieldKey);
      if (!customerKey) return [];
      const rawValue = field.rawValue ?? field.value;
      const normalizedValue = normalizeCustomerIdentityValue(customerKey, rawValue);
      const explicitNameRepresentations = new Set(input.fields
        .map((candidate) => customerIdentityFieldKey(candidate.fieldKey))
        .filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate) && candidate !== "name"));
      const visibleNameKey = customerKey === "name"
        && field.uncertainty === "clear"
        && field.pageEvidenceVerified === true
        && hasExactPrintedIdentityEvidence(normalizedValue, field.sourceText)
        ? visibleClientNameFieldFromEvidence(customerKey, normalizedValue)
        : null;
      const persistedNameKey = visibleNameKey && !explicitNameRepresentations.has(visibleNameKey) ? visibleNameKey : customerKey;
      return [{ ...field, fieldKey: persistedNameKey, value: normalizedValue, normalizedValue, rawValue }];
    }
    // A document may contain several people. Only applicant fields belong to this identity source.
    const prefix = field.fieldKey.includes(".") ? field.fieldKey.split(".")[0] : null;
    if (prefix && prefix !== (target.targetType === "party" ? "applicant" : "property")) return [];
    try { return [{ ...field, fieldKey: normalizeObjectImportFieldKey(target.targetType, field.fieldKey) }]; } catch { return []; }
  });
  if (new Set(selected.map((field) => field.fieldKey)).size !== selected.length) throw new Error("object_import_ambiguous_fields");
  // The processor claims the attempt before invoking the provider. This
  // persistence helper may also be used to replay an already obtained result,
  // so it must not increment the execution budget a second time.
  await updateObjectImportTarget({ tenantId: input.tenantId, userId: input.userId, id: target.id, status: "processing" });
  const candidates = await persistObjectExtraction({ customerTarget: isStandaloneCustomerTarget(target), target: { ...target, sourceAttachmentId: target.sourceAttachmentId }, sourceFileHash, fields: selected });
  // The identity reader may return placeholders for every catalog field. Nine
  // empty placeholders are still zero extracted values, never a successful read.
  const hasReadableCandidate = candidates.some((field) => Boolean(field.candidateValue?.trim()) && field.provenance.uncertainty !== "not_found");
  const terminal = hasReadableCandidate && candidates.every((field) => field.finalSource === "human" || ["not_found", "confirmed", "rejected"].includes(field.status));
  const noReadableErrorCode = isStandaloneCustomerTarget(target) ? "identity_no_supported_fields" : "object_import_no_supported_fields";
  const noReadableErrorSummary = isStandaloneCustomerTarget(target)
    ? "No readable supported identity fields were extracted; customer record was not updated."
    : "No readable supported fields were extracted.";
  await updateObjectImportTarget({ tenantId: input.tenantId, userId: input.userId, id: target.id, status: hasReadableCandidate ? terminal ? "completed" : "needs_review" : "failed", errorCode: hasReadableCandidate ? undefined : noReadableErrorCode, errorSummary: hasReadableCandidate ? undefined : noReadableErrorSummary });
  return candidates;
}

/** Persist the guarded PDF/image object-reader result without routing it through identity fields. */
export async function persistObjectReaderJobExtraction(input: {
  job: ImportJob;
  tenantId: string;
  userId: string;
  response: ObjectReaderResponse;
}) {
  const target = await ensureObjectImportTask(input.job, input);
  if (!target) return null;
  if (target.targetType !== "property") throw new Error("object_reader_target_must_be_property");
  if (!target.sourceAttachmentId) throw new Error("object_import_source_attachment_required");
  const content = await readPrivateAttachmentContent({ tenantId: input.tenantId, userId: input.userId, id: target.sourceAttachmentId });
  if (!content?.length) throw new Error("object_import_source_attachment_unreadable");
  const sourceFileHash = createHash("sha256").update(content).digest("hex");
  const attribution = selectSingleObjectReaderCandidates(input.response.candidates);
  // An empty model response is also a no-readable-fields result. It must not
  // be classified as an attribution conflict or later reported as mapped.
  const allNotFound = input.response.candidates.length === 0 || input.response.candidates.every((field) => field.uncertainty === "not_found");
  if (attribution.status !== "single_object" && !allNotFound) {
    await updateObjectImportTarget({ tenantId: input.tenantId, userId: input.userId, id: target.id, status: "conflict", errorCode: "object_reader_ambiguous_subject", errorSummary: "资料中存在多个物件或无法确认物件归属。" });
    return { target: await getObjectImportTargetByJob({ ...input, importJobId: input.job.id }), candidates: [], attribution: attribution.status };
  }
  const fields: ExtractedObjectReaderField[] = (allNotFound ? input.response.candidates : attribution.candidates)
    .filter((field) => target.caseId || !field.fieldKey.startsWith("lease."));
  const extracted = fields.map((field) => {
    const normalized = normalizeObjectReaderCandidateValue(field.fieldKey, field.uncertainty === "not_found" ? "" : field.value, field.uncertainty);
    return {
    fieldKey: field.fieldKey,
    value: normalized.value,
    rawValue: field.value,
    normalizedValue: normalized.value,
    confidence: normalized.uncertainty === "clear" ? 0.95 : normalized.uncertainty === "unclear" ? 0.55 : normalized.uncertainty === "conflict" ? 0.2 : 0,
    sourceFileHash,
    method: "object_reader",
    pageNumber: field.pageNumber,
    sourceText: field.sourceText,
    uncertainty: normalized.uncertainty,
    subjectKey: field.subjectKey,
    subjectLabel: field.subjectLabel,
    sourceLocation: field.sourceLocation,
    };
  });
  await updateObjectImportTarget({
    tenantId: input.tenantId,
    userId: input.userId,
    id: target.id,
    status: "processing",
    errorCode: undefined,
    errorSummary: undefined,
    documentType: input.response.documentType,
    processingMetadata: input.response.processingMetadata,
  });
  const candidates = await persistObjectReaderExtraction({ target: { ...target, sourceAttachmentId: target.sourceAttachmentId }, sourceFileHash, fields: extracted });
  const hasReadableCandidate = extracted.some((field) => field.uncertainty !== "not_found" && field.value.trim());
  await updateObjectImportTarget({ tenantId: input.tenantId, userId: input.userId, id: target.id, status: candidates.length && hasReadableCandidate ? "needs_review" : "failed", errorCode: candidates.length && hasReadableCandidate ? undefined : "object_reader_no_readable_fields", errorSummary: candidates.length && hasReadableCandidate ? undefined : "No readable object fields were extracted." });
  return { target: await getObjectImportTargetByJob({ ...input, importJobId: input.job.id }), candidates, attribution: attribution.status };
}

async function persistObjectReaderExtraction(input: {
  target: { id: string; tenantId: string; sourceAttachmentId: string };
  sourceFileHash: string;
  fields: Array<ExtractedObjectReaderField & { normalizedValue: string; confidence: number; method: string }>;
  repository?: Pick<ObjectImportRepository, "upsertCandidate">;
}) {
  const grouped = new Map<string, typeof input.fields>();
  for (const field of input.fields) grouped.set(field.fieldKey, [...(grouped.get(field.fieldKey) ?? []), field]);
  const candidates = [...grouped.entries()].map(([fieldKey, fields]): ObjectImportCandidateRecord => {
    const first = fields[0];
    const alternatives = fields.map((field) => ({
      value: field.normalizedValue || undefined,
      rawValue: field.rawValue,
      pageNumber: field.pageNumber,
      sourceText: field.sourceText,
      uncertainty: field.uncertainty,
      sourceLocation: field.sourceLocation,
    }));
    const distinctValues = new Set(fields
      .map((field) => field.normalizedValue.trim())
      .filter(Boolean)
      .map((value) => normalizeObjectReaderCandidateIdentityValue(fieldKey, value)));
    const hasConflict = distinctValues.size > 1 || fields.some((field) => field.uncertainty === "conflict");
    const status = hasConflict
      ? "conflict"
      : fields.some((field) => field.uncertainty === "unclear")
        ? "low_confidence"
        : fields.every((field) => field.uncertainty === "not_found")
          ? "not_found"
          : "draft";
    return {
    id: `candidate_${input.target.id}_${fieldKey}`,
    tenantId: input.target.tenantId,
    targetId: input.target.id,
    fieldKey,
    candidateValue: first.normalizedValue || undefined,
    confidence: hasConflict ? Math.min(...fields.map((field) => field.confidence)) : first.confidence,
    provenance: {
      sourceAttachmentId: input.target.sourceAttachmentId,
      sourceFileHash: input.sourceFileHash,
      method: first.method,
      pageNumber: first.pageNumber,
      sourceText: first.sourceText,
      ...(first.rawValue && first.rawValue !== first.value ? { rawCandidateValue: first.rawValue } : {}),
      uncertainty: hasConflict ? "conflict" : first.uncertainty,
      subjectKey: first.subjectKey,
      subjectLabel: first.subjectLabel,
      ...(first.sourceLocation ? { sourceLocation: first.sourceLocation } : {}),
      ...(fields.length > 1 ? { alternatives } : {}),
    },
    finalValue: first.normalizedValue || undefined,
    // Absence is terminal evidence, not a failed model attempt and not a
    // human confirmation. Keep final_source NULL so the review record says
    // exactly what happened without inventing a value.
    ...(status === "not_found" ? {} : { finalSource: "model_draft" as const }),
    status,
    };
  });
  const saved = [];
  for (const candidate of candidates) saved.push(await (input.repository?.upsertCandidate(candidate) ?? upsertObjectImportCandidate(candidate)));
  return saved;
}

export async function markObjectImportJobFailed(input: { tenantId: string; userId: string; jobId: string }, errorCode: string, errorSummary: string) {
  const target = await getObjectImportTargetByJob({ ...input, importJobId: input.jobId });
  if (target) await updateObjectImportTarget({ tenantId: input.tenantId, userId: input.userId, id: target.id, status: "failed", errorCode, errorSummary });
}
