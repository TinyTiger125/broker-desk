/**
 * Narrow adapter for the three R8 object-table multi-select fields.
 *
 * The PDF reader is responsible for selecting labels and proving a checked
 * glyph in the same bounded row. This adapter only converts that candidate
 * into the persistence format already consumed by the property form:
 * JSON.stringify(string[]) for a visible checkbox group and a sibling
 * `${key}__detail` candidate for text that is not one of the catalog options.
 * It never manufactures the catalog's "その他" option.
 */

export type PropertyBusinessMultiSelectSemantics = {
  multiple?: boolean;
  options?: readonly string[];
  detailLabel?: string;
};

export type PropertyBusinessMultiSelectCandidate = {
  fieldKey: string;
  value: string;
  sourceText?: string;
  uncertainty?: "clear" | "unclear" | string;
};

const MULTI_SELECT_KEYS = new Set(["c3_059", "c3_073", "c3_086"]);

function normalizeKey(value: string): string {
  return value.replace(/^businessFields\./u, "").replace(/\[\]$/u, "").trim();
}

function compactText(value: string): string {
  return value.normalize("NFKC").replace(/[「」]/gu, "").replace(/\s+/gu, "").trim();
}

function splitValue(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed.map((item) => item.trim()).filter(Boolean);
    }
  } catch {
    // Older reader output uses a delimiter-joined string.
  }
  return trimmed.split(/[、,，;；\n]+/u).map((item) => item.trim()).filter(Boolean);
}

function optionForToken(token: string, options: readonly string[]): string | undefined {
  const tokenNorm = compactText(token);
  if (!tokenNorm) return undefined;
  const ordered = [...options].sort((left, right) => right.length - left.length);
  for (const option of ordered) {
    const optionNorm = compactText(option);
    if (tokenNorm === optionNorm) return option;
    const optionBase = optionNorm.replace(/[（(].*$/u, "");
    if (optionBase && tokenNorm === optionBase) return option;
  }
  return undefined;
}

function hasCheckedGlyph(sourceText: string): boolean {
  // Empty boxes are not a negative answer.
  return /[☑☒✓✔■]/u.test(sourceText);
}

function cloneWithKey<T extends PropertyBusinessMultiSelectCandidate>(candidate: T, fieldKey: string, value: string): T {
  return { ...candidate, fieldKey, value };
}

export function mapPropertyBusinessMultiSelectCandidates<T extends PropertyBusinessMultiSelectCandidate>(
  fields: readonly T[],
  getSemantics: (key: string) => PropertyBusinessMultiSelectSemantics | undefined,
): T[] {
  const output: T[] = [];
  const detailIndexes = new Map<string, number>();

  const pushDetail = (candidate: T, key: string, value: string): void => {
    const detailKey = `${key}__detail`;
    const clean = value.trim();
    if (!clean) return;
    const index = detailIndexes.get(detailKey);
    if (index === undefined) {
      detailIndexes.set(detailKey, output.length);
      output.push(cloneWithKey(candidate, detailKey, clean));
      return;
    }
    const existing = output[index];
    const values = new Set(existing.value.split("\n").map((item) => item.trim()).filter(Boolean));
    if (!values.has(clean)) output[index] = cloneWithKey(existing, detailKey, `${existing.value}\n${clean}`);
  };

  for (const candidate of fields) {
    const key = normalizeKey(candidate.fieldKey);
    const baseKey = key.endsWith("__detail") ? key.slice(0, -"__detail".length) : key;
    if (!MULTI_SELECT_KEYS.has(baseKey) || key.endsWith("__detail")) {
      output.push(candidate);
      continue;
    }

    const semantics = getSemantics(baseKey);
    if (!semantics?.multiple || !semantics.options?.length || !semantics.detailLabel) {
      output.push(candidate);
      continue;
    }

    const sourceText = String(candidate.sourceText ?? "");
    const rawTokens = splitValue(candidate.value);
    const selected: string[] = [];
    const unsupported: string[] = [];
    for (const token of rawTokens) {
      const option = optionForToken(token, semantics.options);
      if (option && !selected.includes(option)) selected.push(option);
      else if (!option && !unsupported.includes(token)) unsupported.push(token);
    }

    if (candidate.uncertainty !== undefined && candidate.uncertainty !== "clear") {
      pushDetail(candidate, baseKey, candidate.value);
      continue;
    }

    if (!hasCheckedGlyph(sourceText)) {
      pushDetail(candidate, baseKey, candidate.value);
      continue;
    }

    if (selected.length > 0) output.push(cloneWithKey(candidate, baseKey, JSON.stringify(selected)));
    if (unsupported.length > 0) pushDetail(candidate, baseKey, unsupported.join("\n"));
  }

  return output;
}
