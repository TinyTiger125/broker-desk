/**
 * Local, reversible representation for repeated 接道状況 rows.
 *
 * The normal businessFields map remains untouched. Each road owns its own
 * field cells and source evidence, so two roads cannot overwrite or borrow a
 * value from one another. This adapter is intentionally a client/local
 * preview contract until the upstream reader emits the same shape.
 */
export type PropertyRoadFieldKey = "c3_077" | "c3_078" | "c3_079" | "c3_080" | "c3_081" | "c3_082" | "c3_083" | "c3_084" | "c3_085";

export type PropertyRoadCell = {
  value: string;
  sourceText?: string;
  pageNumber?: number;
  unit?: string;
  approximate?: boolean;
};

export type PropertyRoadRow = {
  id: string;
  label: string;
  fields: Partial<Record<PropertyRoadFieldKey, PropertyRoadCell>>;
};

export const PROPERTY_ROAD_FIELD_DEFINITIONS: readonly { key: PropertyRoadFieldKey; label: string; kind: "text" | "textarea" | "number"; unit?: string }[] = [
  { key: "c3_077", label: "接道方向", kind: "text" },
  { key: "c3_078", label: "公・私道の別", kind: "text" },
  { key: "c3_079", label: "接面道路の種類", kind: "textarea" },
  { key: "c3_080", label: "幅員", kind: "number", unit: "m" },
  { key: "c3_081", label: "接道長さ", kind: "number", unit: "m" },
  { key: "c3_082", label: "指定番号（年月日）", kind: "text" },
  { key: "c3_083", label: "指定番号（第　号）", kind: "text" },
  { key: "c3_084", label: "道路中心線からの後退距離", kind: "number", unit: "m" },
  { key: "c3_085", label: "私道の変更・廃止", kind: "text" },
];

const ROAD_KEYS = new Set<PropertyRoadFieldKey>(PROPERTY_ROAD_FIELD_DEFINITIONS.map((field) => field.key));

export function parsePropertyRoadReviewKey(key: string): { rowId: string; fieldKey: PropertyRoadFieldKey } | undefined {
  const match = key.match(/^roadRows\.([A-Za-z0-9_-]{1,80})\.(c3_077|c3_078|c3_079|c3_080|c3_081|c3_082|c3_083|c3_084|c3_085)$/);
  return match ? { rowId: match[1], fieldKey: match[2] as PropertyRoadFieldKey } : undefined;
}

export function isPropertyRoadReviewKey(key: string): boolean {
  return Boolean(parsePropertyRoadReviewKey(key));
}

function normalizeCell(value: unknown): PropertyRoadCell | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.value !== "string") return undefined;
  return {
    value: raw.value,
    ...(typeof raw.sourceText === "string" && raw.sourceText ? { sourceText: raw.sourceText } : {}),
    ...(typeof raw.pageNumber === "number" && Number.isInteger(raw.pageNumber) && raw.pageNumber > 0 ? { pageNumber: raw.pageNumber } : {}),
    ...(typeof raw.unit === "string" && raw.unit ? { unit: raw.unit } : {}),
    ...(raw.approximate === true ? { approximate: true } : {}),
  };
}

export function normalizePropertyRoadRows(value: unknown): PropertyRoadRow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : "";
    if (!id || !label || seen.has(id) || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return [];
    seen.add(id);
    const rawFields = raw.fields && typeof raw.fields === "object" ? raw.fields as Record<string, unknown> : {};
    const fields: Partial<Record<PropertyRoadFieldKey, PropertyRoadCell>> = {};
    for (const [key, cell] of Object.entries(rawFields)) {
      if (!ROAD_KEYS.has(key as PropertyRoadFieldKey)) continue;
      const normalized = normalizeCell(cell);
      if (normalized) fields[key as PropertyRoadFieldKey] = normalized;
    }
    return [{ id, label, fields }];
  });
}

export function serializePropertyRoadRows(rows: readonly PropertyRoadRow[]): string {
  return JSON.stringify(normalizePropertyRoadRows(rows));
}

export function parsePropertyRoadRows(serialized: string): PropertyRoadRow[] {
  try {
    return normalizePropertyRoadRows(JSON.parse(serialized));
  } catch {
    return [];
  }
}
