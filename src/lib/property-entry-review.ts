import type { EntryPreviewCandidate } from "@/lib/entry-preview";
import { isValidJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";
import { isPropertyRoadReviewKey, parsePropertyRoadReviewKey, PROPERTY_ROAD_FIELD_DEFINITIONS } from "@/lib/property-road-rows";

const LEGACY_PROPERTY_REVIEW_FIELDS = [
  "name", "furigana", "area", "postalCode", "address", "roomNumber", "usage",
  "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee", "sizeSqm", "notes",
];

// The normal property upload path emits canonical C3 keys. Keep the legacy
// profile keys for older documents, but make the business catalog reviewable
// through this same candidate-confirmation UI. Duplicate source rows are not
// writable form controls and must not create a second confirmation row.
export const PROPERTY_REVIEW_FIELDS = new Set([
  ...LEGACY_PROPERTY_REVIEW_FIELDS,
  ...PROPERTY_BUSINESS_FIELDS.filter((field) => !field.duplicateOf).flatMap((field) => getPropertyFieldSemantics(field.sourceRow).detailLabel ? [field.key, `${field.key}__detail`] : [field.key]),
]);

const PROPERTY_BUSINESS_NUMBER_FIELDS = new Set(
  PROPERTY_BUSINESS_FIELDS.filter((field) => field.kind === "number").map((field) => field.key),
);

function parseNonNegativeShareNumber(value: string): number | null {
  const normalized = value.normalize("NFKC").replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0)).replaceAll(",", "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

/** Share-ratio fields keep legacy numeric values or an explicit fraction. */
export function isValidPropertyShareValue(value: string): boolean {
  const text = value.normalize("NFKC").trim();
  if (parseNonNegativeShareNumber(text) !== null) return true;
  const slash = text.match(/^(\d[\d,]*(?:\.\d+)?)\s*\/\s*(\d[\d,]*(?:\.\d+)?)$/);
  if (slash) {
    return parseNonNegativeShareNumber(slash[1]) !== null && (parseNonNegativeShareNumber(slash[2]) ?? 0) > 0;
  }
  // Japanese B 分の A is the same fraction as A/B. Keep the grammar
  // complete and anchored so prose containing a fraction is rejected.
  const japanese = text.match(/^(?:(?:共有)?持分\s*[:：]?\s*)?(\d[\d,]*(?:\.\d+)?)\s*分の\s*(\d[\d,]*(?:\.\d+)?)$/);
  if (!japanese) return false;
  return (parseNonNegativeShareNumber(japanese[1]) ?? -1) > 0 && parseNonNegativeShareNumber(japanese[2]) !== null;
}

export function groupPropertyReviewCandidates(candidates: readonly EntryPreviewCandidate[]) {
  const rows = new Map<string, EntryPreviewCandidate[]>();
  for (const candidate of candidates) {
    if (candidate.reviewOnly) continue;
    if ((!PROPERTY_REVIEW_FIELDS.has(candidate.key) && !isPropertyRoadReviewKey(candidate.key)) || !candidate.value.trim() || candidate.uncertainty === "not_found") continue;
    const row = rows.get(candidate.key) ?? [];
    row.push(candidate);
    rows.set(candidate.key, row);
  }
  return [...rows].map(([key, options]) => ({ key, label: options[0].label, options }));
}

export function validatePropertyReviewValue(key: string, value: string): boolean {
  const road = parsePropertyRoadReviewKey(key);
  if (road) {
    if (!value.trim()) return false;
    const definition = PROPERTY_ROAD_FIELD_DEFINITIONS.find((field) => field.key === road.fieldKey);
    if (definition?.kind !== "number") return true;
    const amount = Number(value.trim());
    return /^\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000;
  }
  const detailBaseKey = key.endsWith("__detail") ? key.slice(0, -"__detail".length) : "";
  if (detailBaseKey) {
    const detailField = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === detailBaseKey);
    return Boolean(detailField && getPropertyFieldSemantics(detailField.sourceRow).detailLabel && value.trim());
  }
  if (!PROPERTY_REVIEW_FIELDS.has(key) || !value.trim()) return false;
  if (key === "postalCode") return isValidJapanesePostalCode(value);
  if (key === "c3_029" || key === "c3_105") return isValidPropertyShareValue(value);
  const businessField = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === key);
  const semantics = businessField ? getPropertyFieldSemantics(businessField.sourceRow) : undefined;
  if (key === "c3_176" && semantics?.options?.length) {
    // Existing records may have stored the old numeric representation before
    // this source row was corrected to a choice. Keep those values reversible;
    // new reader candidates must use one of the verified source options.
    return semantics.options.includes(value.trim())
      || (key === "c3_176" && (value.trim() === "専有部分の床面積の割合による" || /^\d+(?:\.\d+)?$/.test(value.trim())));
  }
  if (PROPERTY_BUSINESS_NUMBER_FIELDS.has(key)) {
    if (!/^\d+(?:\.\d+)?$/.test(value.trim())) return false;
    const amount = Number(value);
    return Number.isFinite(amount) && amount <= 2_147_483_647;
  }
  if (["listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee", "sizeSqm"].includes(key)) {
    if (!/^\d+(?:\.\d+)?$/.test(value.trim())) return false;
    const amount = Number(value);
    if (key === "sizeSqm") return Number.isFinite(amount) && amount > 0 && amount <= 1_000_000;
    return Number.isSafeInteger(amount) && amount <= 2_147_483_647 && (key === "listingPrice" ? amount > 0 : amount >= 0);
  }
  return true;
}
