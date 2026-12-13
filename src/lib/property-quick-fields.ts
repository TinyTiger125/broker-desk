// Catalog keys identify controls. The four frontage fields repeat per source row.
function fieldKeys(numbers: number[]) {
  return new Set(numbers.map((id) => "c3_" + String(id).padStart(3, "0")));
}

export const QUICK_AUTO_KEYS = fieldKeys([
  1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28, 29, 30, 31, 33, 36, 38,
  39, 50, 55, 56, 61, 63, 65, 66, 67, 68, 69, 73, 77, 78, 80, 81, 84, 103, 105, 107, 108, 109, 111, 113, 114, 116, 117,
  119, 120, 124, 126, 128, 131, 135, 136, 138, 139, 144, 145, 146, 153, 154, 157, 158, 168, 171, 174, 175, 176, 178,
  179, 180, 185, 186, 193, 194, 195, 198, 200, 201, 202, 203, 204, 205, 206, 208, 209, 211,
]);
export const QUICK_CHECK_KEYS = fieldKeys([37, 46, 47, 59, 79, 86, 181, 182, 183, 189]);
export const QUICK_MANUAL_KEYS = fieldKeys([48, 49, 87, 147, 163, 165, 184, 187, 188, 190, 197]);

// Applies only in the local reader and on records that carry its extra evidence.
export function quickDetailLabel(key: string): string | undefined {
  return (
    { c3_055: "都市計画区域の内外", c3_144: "定期調査報告の対象", c3_176: "管理規約の参照条文" } as Record<
      string,
      string
    >
  )[key];
}

// These records must carry their supporting detail, including on a re-read.
export const QUICK_PAIRED_KEYS = fieldKeys([55, 144, 176]);
export const QUICK_LAND_NOTE_KEYS = fieldKeys([46, 47]);
export const QUICK_RULE_KEYS = fieldKeys([181, 182, 183]);
export function quickBaseKey(key: string) {
  return key.replace(/__detail$/u, "");
}

// Both server entry points must select the same reader. The original trial
// flag stays development-only. An optimized build requires explicit opt-in.
export function standardPropertyReaderEnabled() {
  const mode = process.env.BROKER_DESK_PROPERTY_QUICK_READ;
  return mode === "standard" || (mode === "1" && process.env.NODE_ENV === "development");
}

// A land registry annotation is not an owner's name or address. Only the
// printed owner fields of the spread form can be confirmed as actual data.
export function isLandNote(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, "").includes("建物と一体");
}

export const QUICK_MAP_NAMES = fieldKeys([114, 117, 120]);
export const QUICK_FEE_NOTES = fieldKeys([197, 200]);
export const QUICK_REGISTRY = fieldKeys([23, 37]);

// Only these two sets of plain-text fields can be accepted as a batch.
// Fees have independent citations on successive pages of one document.
export function sameTextBatch(
  items: readonly { key: string; pageNumber?: number; sourceText?: string; fileKey?: string; uncertainty?: string }[],
) {
  const first = items[0];
  if (
    !first?.fileKey ||
    !first.pageNumber ||
    !first.sourceText ||
    new Set(items.map((c) => c.key)).size !== items.length ||
    items.some((c) => c.fileKey !== first.fileKey || !c.pageNumber || !c.sourceText || c.uncertainty !== "unclear")
  )
    return false;
  if (items.length === QUICK_MAP_NAMES.size && items.every((c) => QUICK_MAP_NAMES.has(c.key)))
    return items.every((c) => c.sourceText === first.sourceText && c.pageNumber === first.pageNumber);
  return (
    items.length === 2 &&
    items[0].key === "c3_197" &&
    items[1].key === "c3_200" &&
    items[1].pageNumber === first.pageNumber + 1
  );
}
