import type { EntryPreviewCandidate } from "@/lib/entry-preview";
import { isValidJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";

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
  ...PROPERTY_BUSINESS_FIELDS.filter((field) => !field.duplicateOf).map((field) => field.key),
]);

const PROPERTY_BUSINESS_NUMBER_FIELDS = new Set(
  PROPERTY_BUSINESS_FIELDS.filter((field) => field.kind === "number").map((field) => field.key),
);

export function groupPropertyReviewCandidates(candidates: readonly EntryPreviewCandidate[]) {
  const rows = new Map<string, EntryPreviewCandidate[]>();
  for (const candidate of candidates) {
    if (!PROPERTY_REVIEW_FIELDS.has(candidate.key) || !candidate.value.trim() || candidate.uncertainty === "not_found") continue;
    const row = rows.get(candidate.key) ?? [];
    row.push(candidate);
    rows.set(candidate.key, row);
  }
  return [...rows].map(([key, options]) => ({ key, label: options[0].label, options }));
}

export function validatePropertyReviewValue(key: string, value: string): boolean {
  if (!PROPERTY_REVIEW_FIELDS.has(key) || !value.trim()) return false;
  if (key === "postalCode") return isValidJapanesePostalCode(value);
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
