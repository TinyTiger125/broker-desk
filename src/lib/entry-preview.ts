import { hasExactPrintedIdentityEvidence, isCustomerNameFieldKey, isCustomerNameRepresentationValue, normalizeCustomerGenderValue } from "@/lib/customer-identity-field-catalog";
import { visibleClientNameFieldFromEvidence } from "@/lib/client-name-representation";
import type { EntryPreviewReadDiagnostics } from "@/lib/entry-preview-diagnostics";
import { isValidPropertyBooleanCandidate } from "@/lib/property-business-semantics";

export type EntryPreviewCandidate = {
  id: string;
  key: string;
  sourceKey: string;
  label: string;
  value: string;
  /** Original model/OCR value when `value` is a canonical form value. */
  rawValue?: string;
  fileName: string;
  /** Stable per-upload file key used to prevent cross-file identity mixing. */
  fileKey?: string;
  pageNumber?: number;
  sourceText?: string;
  uncertainty?: string;
  /** Reader confidence is retained for the durable review candidate. */
  confidence?: number;
  /** Server-computed internal consistency check for sourceText/page lines. */
  pageEvidenceVerified?: boolean;
  /** Candidate is evidence-only until a person reviews the batch identity. */
  reviewOnly?: boolean;
  /** All source occurrences when equivalent values were merged across pages/files. */
  sourceAlternatives?: readonly EntryPreviewSourceEvidence[];
};

export type EntryPreviewSourceEvidence = {
  sourceId?: string;
  value: string;
  rawValue?: string;
  fileName: string;
  fileKey?: string;
  pageNumber?: number;
  sourceText?: string;
  uncertainty?: string;
};

/**
 * Server-owned lifecycle evidence for one reader output.  This intentionally
 * records keys and low-cardinality reasons, never an additional copy of the
 * document or provider response.
 */
export type EntryPreviewCandidateAudit = {
  id: string;
  fileKey: string;
  sourceKey?: string;
  key?: string;
  pageNumber?: number;
  stage: "produced" | "filtered" | "not_produced" | "merged" | "conflict" | "pending" | "applied" | "persisted";
  reason: string;
  mergedInto?: string;
};

export type EntryPreviewState = {
  quickIdentityMismatch?: boolean;
  quickSources?: {
    fileName: string;
    fileKey: string;
    template: "condo" | "unsupported" | "identity" | "noText";
    noTextPages: number[];
    evidence: Record<string, { pageNumber: number; sourceText: string }>;
  }[];
  status: "ready" | "error";
  candidates: EntryPreviewCandidate[];
  readFileKeys: string[];
  readProofs?: Record<string, string>;
  errorCode?: string;
  message?: string;
  /** Page-level reader outcome; values from readable pages remain reviewable. */
  readDiagnostics?: EntryPreviewReadDiagnostics;
  /** Signed with the per-file proof; not a client-authored decision. */
  candidateAudit?: EntryPreviewCandidateAudit[];
};

export type EntryDraftSuggestion = { key: string; value: string };

/** Fill only blank existing controls; a draft suggestion never replaces a value already present. */
export function fillEmptyEntryDraftSuggestions<T extends Record<string, string>>(current: T, suggestions: readonly EntryDraftSuggestion[]): T {
  const next = { ...current };
  for (const suggestion of suggestions) {
    const key = suggestion.key as keyof T;
    const value = suggestion.value.trim();
    if (!(key in next) || !value || String(next[key] ?? "").trim()) continue;
    next[key] = value as T[keyof T];
  }
  return next;
}

function isNonActualCurrentAddress(candidate: Pick<EntryPreviewCandidate, "key" | "value">) {
  if (candidate.key !== "currentAddress" && candidate.key !== "applicant.currentAddress") return false;
  const normalized = candidate.value.trim().replace(/\s+/g, "");
  return /^(?:住所|住居地)?(?:未定|未確認|不明|なし|n\/a|-)$/i.test(normalized);
}

/**
 * A document address is evidence for a human review, not a customer fact.
 * It may be wrong, stale, or an issuer/registered address, so it must never
 * enter the direct-entry form through either automatic or inline selection.
 */
function isDocumentCurrentAddress(candidate: Pick<EntryPreviewCandidate, "key">) {
  return candidate.key === "currentAddress" || candidate.key === "applicant.currentAddress";
}

const CROSS_FILE_IDENTITY_ANCHOR_KEYS = new Set(["name", "nameLatin", "nameKanji", "nameKatakana", "birthDate"]);

function crossFileIdentityAnchor(candidate: EntryPreviewCandidate): { family: "name" | "birthDate"; value: string } | undefined {
  if (!candidate.fileKey || !CROSS_FILE_IDENTITY_ANCHOR_KEYS.has(candidate.key) || !candidate.value.trim()
    || candidate.uncertainty !== "clear" || candidate.pageEvidenceVerified !== true) return undefined;
  const family = isCustomerNameFieldKey(candidate.key) ? "name" : candidate.key === "birthDate" ? "birthDate" : undefined;
  if (!family) return undefined;
  return { family, value: candidate.value.normalize("NFKC").trim().replace(/\s+/g, "").toUpperCase() };
}

/** Multiple uploaded files may merge only when every file has the same name and birth-date anchors. */
export function requiresCrossFileIdentityReview(candidates: readonly EntryPreviewCandidate[]): boolean {
  const fileKeys = [...new Set(candidates.map((candidate) => candidate.fileKey).filter((key): key is string => Boolean(key)))];
  if (fileKeys.length <= 1) return false;
  const anchorsByFile = fileKeys.map((fileKey) => {
    const names = new Set<string>();
    const birthDates = new Set<string>();
    for (const candidate of candidates) {
      if (candidate.fileKey !== fileKey || candidate.uncertainty === "not_found") continue;
      const anchor = crossFileIdentityAnchor(candidate);
      if (!anchor) continue;
      (anchor.family === "name" ? names : birthDates).add(anchor.value);
    }
    return { names, birthDates };
  });
  if (anchorsByFile.some(({ names, birthDates }) => names.size === 0 || birthDates.size === 0)) return true;
  const sharedName = [...anchorsByFile[0].names].some((anchor) => anchorsByFile.every(({ names }) => names.has(anchor)));
  const sharedBirthDate = [...anchorsByFile[0].birthDates].some((anchor) => anchorsByFile.every(({ birthDates }) => birthDates.has(anchor)));
  return !sharedName || !sharedBirthDate;
}

function isUnsafeCustomerNameCandidate(candidate: Pick<EntryPreviewCandidate, "key" | "value" | "sourceText" | "pageEvidenceVerified">): boolean {
  if (!isCustomerNameFieldKey(candidate.key)) return false;
  return candidate.pageEvidenceVerified !== true
    || !isCustomerNameRepresentationValue(candidate.key, candidate.value)
    || !hasExactPrintedIdentityEvidence(candidate.value, candidate.sourceText);
}

/** Only unambiguous values may enter a formal record without prior review. */
export function safeEntryPreviewCandidates(candidates: readonly EntryPreviewCandidate[]): EntryPreviewCandidate[] {
  if (requiresCrossFileIdentityReview(candidates)) return [];
  const byKey = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    if (!candidate.value.trim()) continue;
    const values = byKey.get(candidate.key) ?? new Set<string>();
    values.add(candidate.value.trim());
    byKey.set(candidate.key, values);
  }
  return candidates.filter((candidate) => candidate.uncertainty === "clear"
    && !candidate.reviewOnly
    && Boolean(candidate.value.trim())
    && !isDocumentCurrentAddress(candidate)
    && !isNonActualCurrentAddress(candidate)
    && !isUnsafeCustomerNameCandidate(candidate)
    && isValidPropertyBooleanCandidate(candidate.key, candidate.rawValue ?? candidate.value)
    && (candidate.key !== "gender"
      || normalizeCustomerGenderValue(candidate.rawValue ?? candidate.value) === candidate.value)
    && byKey.get(candidate.key)?.size === 1);
}

/** Candidates that may be chosen explicitly; conflicts require that choice. */
export function selectableEntryPreviewCandidates(candidates: readonly EntryPreviewCandidate[]): EntryPreviewCandidate[] {
  if (requiresCrossFileIdentityReview(candidates)) return [];
  return candidates.filter((candidate) => {
    if (candidate.reviewOnly) return false;
    if (!candidate.value.trim() || isNonActualCurrentAddress(candidate)) return false;
    if (isDocumentCurrentAddress(candidate)) return false;
    if (isUnsafeCustomerNameCandidate(candidate)) return false;
    if (!isValidPropertyBooleanCandidate(candidate.key, candidate.rawValue ?? candidate.value)) return false;
    if (candidate.key === "gender" && normalizeCustomerGenderValue(candidate.rawValue ?? candidate.value) !== candidate.value) return false;
    if (candidate.uncertainty === "clear") return true;
    return candidate.uncertainty === "conflict"
      && candidates.some((other) => other.id !== candidate.id && other.key === candidate.key && other.value.trim() !== candidate.value.trim());
  });
}

const CLIENT_NAME_PREVIEW_KEYS = new Set(["name", "nameLatin", "nameKanji", "nameKatakana"]);

/** A name conflict must stay in the preview until a person chooses an alternative. */
export function hasClientNameEntryPreviewConflict(candidates: readonly EntryPreviewCandidate[]): boolean {
  return candidates.some((candidate) => CLIENT_NAME_PREVIEW_KEYS.has(candidate.key) && candidate.uncertainty === "conflict");
}

export function fillAutoSavedEntryForm(formData: FormData, preview: EntryPreviewState): number {
  const selected = safeEntryPreviewCandidates(preview.candidates);
  const decisions: Record<string, "auto_saved"> = {};
  let applied = 0;
  for (const candidate of selected) {
    if (String(formData.get(candidate.key) ?? "").trim()) continue;
    formData.set(candidate.key, candidate.value);
    if (candidate.key === "name") {
      const visibleField = visibleClientNameFieldFromEvidence(candidate.key, candidate.value);
      if (visibleField && !String(formData.get(visibleField) ?? "").trim()) formData.set(visibleField, candidate.value);
    }
    decisions[candidate.id] = "auto_saved";
    applied += 1;
  }
  // The individual customer form keeps `name` as a hidden compatibility
  // column while exposing three exact-script fields. A model may legitimately
  // return only one of those representations; derive the compatibility value
  // from the same accepted printed evidence without transliteration.
  if (!String(formData.get("name") ?? "").trim()) {
    const nameRepresentation = ["nameKanji", "nameLatin", "nameKatakana"]
      .map((key) => selected.find((candidate) => candidate.key === key))
      .find(Boolean);
    if (nameRepresentation) formData.set("name", nameRepresentation.value);
  }
  formData.set("entryReadProofs", JSON.stringify(preview.readProofs ?? {}));
  formData.set("entryReadFileKeys", JSON.stringify(preview.readFileKeys));
  formData.set("entryPreviewDecisions", JSON.stringify(decisions));
  formData.set("entryAutoSave", "1");
  return applied;
}

/** Fill exactly one clear candidate after an explicit user selection. */
export function fillSelectedEntryCandidateForm(formData: FormData, preview: EntryPreviewState, candidate: EntryPreviewCandidate): boolean {
  const selected = selectableEntryPreviewCandidates(preview.candidates).find((item) => item.id === candidate.id);
  if (!selected || selected.key !== candidate.key || selected.value !== candidate.value) return false;
  const existing = String(formData.get(selected.key) ?? "").trim();
  if (existing && existing !== selected.value) return false;
  formData.set(selected.key, selected.value);
  formData.set("entryReadProofs", JSON.stringify(preview.readProofs ?? {}));
  formData.set("entryReadFileKeys", JSON.stringify(preview.readFileKeys));
  formData.set("entryPreviewDecisions", JSON.stringify({ [selected.id]: "confirmed" }));
  formData.set("entryAutoSave", "1");
  return true;
}

// Multipart uploads preserve name and size, but not browser lastModified.
export function entryFileKey(file: Pick<File, "name" | "size">): string {
  // Staging persists the server-normalized name. Keep browser-side identity
  // keys byte-for-byte equivalent for NFD/NFC and surrounding whitespace so a
  // large file can never fall back to multipart Server Action input.
  return `${file.name.normalize("NFC").trim()}:${file.size}`;
}

export function parseEntryReadFileKeys(value: FormDataEntryValue | null): Set<string> {
  try {
    const parsed: unknown = JSON.parse(typeof value === "string" ? value : "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string").slice(0, 6) : []);
  } catch { return new Set(); }
}
