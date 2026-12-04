import type { ExtractedInputField } from "@/lib/input-file-extractor";
import { selectSingleObjectReaderCandidates } from "@/lib/object-reader-attribution";
import {
  normalizeObjectReaderFieldKey,
  PROPERTY_BUSINESS_FIELD_LABELS,
  PROPERTY_BUSINESS_NUMBER_FIELD_KEYS,
  type ObjectReaderCandidate,
} from "@/lib/object-reader-contract";

const FIELD_LABELS: Record<string, string> = {
  "property.furigana": "物件フリガナ",
  "property.name": "物件名",
  "property.roomNumber": "部屋番号・号室",
  "property.postalCode": "物件郵便番号",
  "property.address": "物件所在地",
  "property.usage": "物件用途",
  "lease.contractType": "契約形態",
  "lease.contractStartDate": "契約期間開始日",
  "lease.contractEndDate": "契約期間終了日",
  "lease.moveInDate": "入居予定日",
  "lease.rent": "賃料・家賃",
  "lease.commonFee": "共益費・管理費",
  "lease.parkingFee": "駐車場代",
  "lease.waterTownFee": "水道料・町費",
  "lease.otherMonthlyFee": "その他月額費用",
  "lease.monthlyRentTotal": "月額賃料合計",
  "lease.deposit": "敷金・保証金",
  "lease.keyMoney": "礼金",
  "lease.insuranceFee": "保険料",
  "lease.keyExchangeFee": "鍵交換代",
  "lease.cancellationDeduction": "敷引・解約引",
  "lease.initialCostTotal": "初回費用合計",
  "lease.paymentMethod": "賃料支払方法",
  "lease.rentPaymentDay": "賃料支払日",
  "property.area": "エリア",
  "property.sizeSqm": "専有面積",
  "property.listingPrice": "価格",
  "property.listingRent": "参考月額賃料",
  "property.listingCommonFee": "参考共益費",
  "property.managementFee": "管理費",
  "property.repairFee": "修繕積立金",
  // Notes is an existing field, but the model prompt explicitly forbids using
  // it as a catch-all for source clauses.
  "property.notes": "備考",
  ...PROPERTY_BUSINESS_FIELD_LABELS,
};

/** Canonical key consumed by the property business-field form. */
export function objectReaderCandidateFieldKey(fieldKey: string): string {
  return normalizeObjectReaderFieldKey(fieldKey);
}

export function isObjectReaderNumericFieldKey(fieldKey: string): boolean {
  return PROPERTY_BUSINESS_NUMBER_FIELD_KEYS.has(objectReaderCandidateFieldKey(fieldKey));
}

export type ObjectReaderMappingDecision = {
  fieldKey: ObjectReaderCandidate["fieldKey"];
  action: "suggest" | "preserve_existing";
  value?: string;
  uncertainty: ObjectReaderCandidate["uncertainty"];
  sourceRange: string;
};

export type ObjectReaderMappingResult = {
  status: "mapped" | "ambiguous_objects" | "no_object";
  decisions: ObjectReaderMappingDecision[];
  preservedFieldKeys: string[];
};

function hasValue(field?: ExtractedInputField) {
  return Boolean(field?.normalizedValue?.trim() || field?.value?.trim());
}

/**
 * Returns reviewable suggestions only. It never writes facts and never lets a
 * deterministic parser bypass attribution blocking.
 */
export function mapObjectReaderCandidates(input: {
  candidates: ObjectReaderCandidate[];
  existingFields?: ExtractedInputField[];
}): ObjectReaderMappingResult {
  const attribution = selectSingleObjectReaderCandidates(input.candidates);
  if (attribution.status !== "single_object") {
    return { status: attribution.status, decisions: [], preservedFieldKeys: [] };
  }
  const existing = new Map(input.existingFields?.map((field) => [objectReaderCandidateFieldKey(field.fieldKey), field]) ?? []);
  const decisions: ObjectReaderMappingDecision[] = [];
  const preservedFieldKeys: string[] = [];
  for (const candidate of attribution.candidates) {
    if (!FIELD_LABELS[candidate.fieldKey] || candidate.uncertainty === "not_found" || !candidate.value) continue;
    const fieldKey = objectReaderCandidateFieldKey(candidate.fieldKey);
    const sourceRange = `page ${candidate.pageNumber}; evidence=${candidate.sourceText}; uncertainty=${candidate.uncertainty}`;
    const current = existing.get(fieldKey);
    if (hasValue(current)) {
      preservedFieldKeys.push(fieldKey);
      decisions.push({ fieldKey, action: "preserve_existing", uncertainty: candidate.uncertainty, sourceRange });
      continue;
    }
    decisions.push({ fieldKey, action: "suggest", value: candidate.value, uncertainty: candidate.uncertainty, sourceRange });
  }
  return { status: "mapped", decisions, preservedFieldKeys };
}

export { FIELD_LABELS as OBJECT_READER_FIELD_LABELS };
