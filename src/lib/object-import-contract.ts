import { createHash } from "node:crypto";
import { PROPERTY_BUSINESS_FIELDS, normalizePropertyBusinessFields, type PropertyBusinessField } from "@/lib/property-business-field-catalog";
import { PROPERTY_BUSINESS_FIELD_KEYS, type PropertyBusinessFieldKey, type PropertyDocumentType } from "@/lib/object-reader-contract";

export const OBJECT_IMPORT_TARGET_TYPES = ["party", "property"] as const;
export type ObjectImportTargetType = (typeof OBJECT_IMPORT_TARGET_TYPES)[number];
export type ObjectImportStatus = "queued" | "processing" | "needs_review" | "completed" | "failed" | "conflict";
export type ObjectImportFeatureReadiness =
  | { ready: true }
  | { ready: false; reason: "migration_required" | "schema_incomplete" | "permissions_incomplete" };

export function resolveObjectImportFeatureReadiness(input: {
  migrationApplied: boolean;
  targetsTablePresent: boolean;
  fieldsTablePresent: boolean;
  targetsTableWritable?: boolean;
  fieldsTableWritable?: boolean;
}): ObjectImportFeatureReadiness {
  if (!input.migrationApplied) return { ready: false, reason: "migration_required" };
  if (!input.targetsTablePresent || !input.fieldsTablePresent) return { ready: false, reason: "schema_incomplete" };
  if (input.targetsTableWritable === false || input.fieldsTableWritable === false) return { ready: false, reason: "permissions_incomplete" };
  return { ready: true };
}

export function isObjectImportStatusTransitionAllowed(from: ObjectImportStatus, to: ObjectImportStatus) {
  return from === to || (from === "queued" && to === "processing") || (from === "processing" && ["needs_review", "completed", "failed", "conflict"].includes(to)) || (from === "failed" && to === "queued");
}
export type ObjectImportFieldStatus = "draft" | "confirmed" | "rejected" | "low_confidence" | "conflict" | "failed" | "not_found";

export type ObjectImportMetadata = {
  /** Optional for standalone property and customer-profile intake. */
  caseId?: string;
  targetObjectType: ObjectImportTargetType;
  targetObjectId: string;
  targetVersion: string;
  sourceAttachmentId?: string;
  documentType?: PropertyDocumentType;
};

export type ObjectImportFieldCandidate = {
  fieldKey: string;
  modelValue?: string;
  modelConfidence?: number;
  modelSource: Record<string, unknown>;
  finalValue?: string;
  finalSource?: "model_draft" | "human";
  status: ObjectImportFieldStatus;
};
export const OBJECT_IMPORT_WRITABLE_FIELDS = {
  party: new Set(["name", "phone", "email"]),
  property: new Set([
    "name", "furigana", "area", "address", "roomNumber", "postalCode", "usage", "sizeSqm",
    "listing_price", "listingRent", "listingCommonFee", "managementFee", "repairFee", "notes",
    ...PROPERTY_BUSINESS_FIELD_KEYS,
  ]),
} as const;
export function normalizeObjectImportFieldKey(targetType: ObjectImportTargetType, fieldKey: string): string {
  const key = targetType === "property" && fieldKey === "property_name"
    ? "name"
    : fieldKey.includes(".") ? fieldKey.split(".").at(-1) ?? "" : fieldKey;
  const normalized = targetType === "property" && ["listingPrice", "listing_price"].includes(key) ? "listing_price" : key;
  if (!OBJECT_IMPORT_WRITABLE_FIELDS[targetType].has(normalized as never)) throw new Error("object_import_field_not_writable");
  return normalized;
}
export function toObjectRecordFieldKey(targetType: ObjectImportTargetType, fieldKey: string): string {
  const key = normalizeObjectImportFieldKey(targetType, fieldKey);
  return targetType === "property" && key === "listing_price" ? "listingPrice" : key;
}

/** C3 fields are stored in the JSON business-field map, with legacy aliases
 * mirrored to their existing columns for old readers and forms. */
export function getObjectImportPropertyBusinessField(fieldKey: string): PropertyBusinessField | undefined {
  return PROPERTY_BUSINESS_FIELDS.find((field) => field.key === fieldKey);
}

export function getObjectImportPropertyRecordValue(record: Record<string, unknown>, fieldKey: string): unknown {
  const field = getObjectImportPropertyBusinessField(fieldKey);
  if (!field) return record[fieldKey];
  const values = normalizePropertyBusinessFields(record.businessFields);
  return values[field.key] ?? (field.legacyKey ? record[field.legacyKey] : undefined);
}

export function writeObjectImportPropertyBusinessField(record: Record<string, unknown>, fieldKey: PropertyBusinessFieldKey, value: string | number): void {
  const field = getObjectImportPropertyBusinessField(fieldKey);
  if (!field) throw new Error("object_import_property_business_field_invalid");
  record.businessFields = normalizePropertyBusinessFields({
    ...normalizePropertyBusinessFields(record.businessFields),
    [field.key]: String(value),
  });
  if (field.legacyKey) record[field.legacyKey] = field.kind === "number" ? Number(value) : String(value);
}

export function assertObjectImportMetadata(value: Partial<ObjectImportMetadata>): ObjectImportMetadata {
  if (value.targetObjectType !== "party" && value.targetObjectType !== "property") {
    throw new Error("object_import_target_type_invalid");
  }
  const targetObjectId = value.targetObjectId?.trim();
  const targetVersion = value.targetVersion?.trim();
  if (!targetObjectId || !targetVersion) throw new Error("object_import_target_required");
  const caseId = value.caseId?.trim();
  const allowedDocumentTypes = new Set<PropertyDocumentType>([
    "registry", "important_matters", "sale_contract", "seller_disclosure",
    "property_lease_document", "unknown_property_document",
  ]);
  const documentType = typeof value.documentType === "string" && allowedDocumentTypes.has(value.documentType as PropertyDocumentType)
    ? value.documentType as PropertyDocumentType
    : undefined;
  return { ...(caseId ? { caseId } : {}), targetObjectType: value.targetObjectType, targetObjectId, targetVersion, sourceAttachmentId: value.sourceAttachmentId?.trim() || undefined, ...(documentType ? { documentType } : {}) };
}

export function buildObjectImportIdempotencyKey(input: {
  tenantId: string;
  target: ObjectImportMetadata;
  sourceHash: string;
}): string {
  const target = assertObjectImportMetadata(input.target);
  const scope = target.caseId ?? (target.targetObjectType === "party" ? "customer-profile" : "property-profile");
  return `object:${input.tenantId}:${scope}:${target.targetObjectType}:${target.targetObjectId}:${input.sourceHash}:${target.targetVersion}`;
}

export function buildObjectImportSourceHash(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

export function buildObjectVersionFingerprint(record: Record<string, unknown>): string {
  const stable = Object.fromEntries(Object.entries(record).filter(([key]) => !["createdAt", "updatedAt"].includes(key)).sort(([a], [b]) => a.localeCompare(b)));
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

export function serializeObjectImportNotes(metadata: ObjectImportMetadata): string {
  return JSON.stringify({ objectImport: assertObjectImportMetadata(metadata) });
}

export function parseObjectImportNotes(notes?: string): ObjectImportMetadata | null {
  if (!notes) return null;
  try {
    const parsed = JSON.parse(notes) as { objectImport?: Partial<ObjectImportMetadata> };
    return parsed.objectImport ? assertObjectImportMetadata(parsed.objectImport) : null;
  } catch {
    return null;
  }
}

/** Model output is always a draft. Human confirmed values are never overwritten. */
export function resolveObjectImportFieldValue(input: {
  existingFinalValue?: string;
  existingFinalSource?: "model_draft" | "human";
  modelValue?: string;
  modelConfidence?: number;
  objectVersionAtStart: string;
  currentObjectVersion: string;
}): { finalValue?: string; status: ObjectImportFieldStatus } {
  if (input.existingFinalSource === "human") return { finalValue: input.existingFinalValue, status: "confirmed" };
  if (input.objectVersionAtStart !== input.currentObjectVersion) return { finalValue: input.existingFinalValue, status: "conflict" };
  if (!input.modelValue?.trim()) return { finalValue: input.existingFinalValue, status: "failed" };
  if (typeof input.modelConfidence === "number" && input.modelConfidence < 0.8) return { finalValue: input.existingFinalValue, status: "low_confidence" };
  return { finalValue: input.modelValue, status: "draft" };
}
