export type PropertySearchSource = {
  name?: string | null;
  furigana?: string | null;
  address?: string | null;
  area?: string | null;
  postalCode?: string | null;
  roomNumber?: string | null;
  usage?: string | null;
  /** Only use an explicit persisted property kind; never infer it from usage. */
  kind?: string | null;
  businessFields?: Record<string, unknown> | null;
};

export type PropertyIdentity = {
  title: string;
  unit: string;
  location: string;
  kind: string;
  /** Non-visible search projection; display fields above remain source text. */
  searchText: string;
};

function cleanValue(value: unknown): string {
  return String(value ?? "").trim();
}

function joinUnique(values: unknown[]): string {
  const seen = new Set<string>();
  return values
    .map(cleanValue)
    .filter((value) => {
      const key = normalizePropertySearchText(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(" ");
}

function withUnit(value: unknown, suffix: string): string {
  const text = cleanValue(value);
  if (!text || text.endsWith(suffix) || (suffix === "階" && /[0-9]f$/i.test(text.normalize("NFKC")))) return text;
  return /^[A-Za-z0-9０-９一二三四五六七八九十]+$/u.test(text) ? `${text}${suffix}` : text;
}

/** Keep display values independent from the normalized search index. */
export function buildPropertyIdentity(source: PropertySearchSource): PropertyIdentity {
  const businessFields = source.businessFields ?? {};
  const address = cleanValue(source.address);
  const buildingAddress = cleanValue(businessFields.c3_005);
  const landLocation = cleanValue(businessFields.c3_024);
  const landParcel = cleanValue(businessFields.c3_025);
  const standaloneParcel = cleanValue(businessFields.c3_006);
  const area = cleanValue(source.area);
  // Display one canonical location in priority order. The remaining identity
  // values stay in searchText so a land record can still be found by parcel.
  const location = address
    || buildingAddress
    || joinUnique([landLocation, landParcel])
    || standaloneParcel
    || area;
  const furigana = cleanValue(source.furigana);
  const unit = joinUnique([
    withUnit(businessFields.c3_002, "棟"), // 棟
    withUnit(businessFields.c3_003, "階"), // 階
    withUnit(cleanValue(source.roomNumber) || businessFields.c3_004, "号室"), // 号室
  ]);
  const kind = cleanValue(source.kind);
  const title = cleanValue(source.name) || cleanValue(businessFields.c3_001) || location;
  const searchText = joinUnique([
    title,
    furigana,
    source.postalCode,
    ...postalSearchVariants(source.postalCode),
    address,
    buildingAddress,
    landLocation,
    landParcel,
    standaloneParcel,
    area,
    unit,
    kind,
    source.usage,
  ]);

  // Only identity/location fields are indexed. Prices, legal answers,
  // attachment text and catalog labels are deliberately excluded.
  return {
    title,
    unit,
    location,
    kind,
    searchText,
  };
}

function postalSearchVariants(value?: string | null): string[] {
  const digits = (value ?? "").normalize("NFKC").replace(/^[〒\s]+/u, "").replace(/[-‐‑−ー\s]/gu, "");
  return /^\d{7}$/u.test(digits) ? [digits, digits.slice(0, 3) + "-" + digits.slice(3)] : [];
}

export function normalizePropertySearchText(value: string): string {
  const normalized = value.normalize("NFKC").toLocaleLowerCase("ja-JP").replace(/\s+/gu, " ").trim();
  // Search should treat full/half-width katakana and hiragana as the same
  // Japanese reading while leaving the displayed source text untouched.
  return normalized.replace(/[ァ-ヶ]/gu, (character) => String.fromCharCode(character.charCodeAt(0) - 0x60));
}

/** All terms must match, so combined filters run before pagination. */
export function matchesPropertyQuery(identity: PropertyIdentity | undefined, query: string): boolean {
  const normalizedQuery = normalizePropertySearchText(query);
  if (!normalizedQuery) return true;
  const haystack = normalizePropertySearchText(identity?.searchText ?? "");
  return normalizedQuery.split(" ").filter(Boolean).every((term) => haystack.includes(term) || postalSearchVariants(term).some(alias => haystack.includes(alias)));
}
