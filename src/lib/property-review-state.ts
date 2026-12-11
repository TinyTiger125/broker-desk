import { PROPERTY_BUSINESS_FIELDS, PROPERTY_BUSINESS_GROUPS } from "./property-business-field-catalog";
import { normalizePropertyRoadRows, type PropertyRoadRow } from "./property-road-rows";

export type PropertyReviewState = {
  version: 1;
  roadRows?: PropertyRoadRow[];
  lockedByGroup: Record<string, boolean>;
  roadReviewed: Record<string, boolean>;
  reviewed: Record<string, boolean>;
};

const groups = new Set(PROPERTY_BUSINESS_GROUPS.map(group => group.id));
const fields = new Set([
  ...PROPERTY_BUSINESS_FIELDS.flatMap(field => [field.key, field.key + "__detail", ...(field.legacyKey ? [field.legacyKey] : [])]),
  "area", "furigana", "postalCode", "usage", "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee", "notes",
]);

function flags(input: unknown, allowed: Set<string>) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_property_review_flags");
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => allowed.has(key) && value === true).map(([key]) => [key, true]));
}

// A bad payload must never be accepted as a successful clear of the saved rows.
export function parsePropertyReviewState(input: unknown): PropertyReviewState {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_property_review_state");
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1) throw new Error("invalid_property_review_version");
  const rows = raw.roadRows === undefined ? undefined : normalizePropertyRoadRows(raw.roadRows);
  if (rows && (!Array.isArray(raw.roadRows) || raw.roadRows.length !== rows.length)) throw new Error("invalid_property_road_rows");
  const cells = new Set((rows ?? []).flatMap(row => Object.entries(row.fields).filter(([,cell]) => cell.value.trim()).map(([key]) => row.id + "." + key)));
  return { version: 1, ...(rows ? { roadRows: rows } : {}), lockedByGroup: flags(raw.lockedByGroup, groups),
    roadReviewed: flags(raw.roadReviewed, cells), reviewed: flags(raw.reviewed, fields) };
}

export function readSubmittedPropertyReview(form: FormData): PropertyReviewState | undefined {
  const review = form.get("propertyReviewState"), roads = form.get("roadRows");
  if (review === null && roads === null) return undefined;
  const raw = review === null ? { version: 1, lockedByGroup: {}, roadReviewed: {}, reviewed: {} } : JSON.parse(String(review));
  return parsePropertyReviewState({ ...raw, roadRows: roads === null ? undefined : JSON.parse(String(roads)) });
}
