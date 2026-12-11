import type { Locale } from "@/lib/locale";
import { formatJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { PROPERTY_BUSINESS_FIELDS, PROPERTY_BUSINESS_GROUPS, propertyBusinessFieldDetailValue, propertyBusinessFieldValue } from "@/lib/property-business-field-catalog";
import { PROPERTY_ROAD_FIELD_DEFINITIONS, type PropertyRoadRow } from "@/lib/property-road-rows";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";

type PropertyProfileReadOnlyProps = {
  locale: Locale;
  reason: "company_read" | "owner_read_only";
  property: {
    name: string;
    furigana?: string;
    area?: string;
    address?: string;
    roomNumber?: string;
    postalCode?: string;
    usage?: string;
    sizeSqm?: number;
    listingPrice: number;
    listingRent?: number;
    listingCommonFee?: number;
    managementFee?: number;
    repairFee?: number;
    notes?: string;
    businessFields?: Record<string, string>;
    roadRows?: PropertyRoadRow[];
  };
};

const copy = {
  ja: {
    companyRead: "会社メンバーに公開／読み取り専用",
    ownerReadOnly: "現在のアカウントは閲覧のみです。",
    name: "物件名",
    furigana: "物件名かな",
    area: "エリア",
    address: "住所",
    roomNumber: "部屋番号",
    postalCode: "郵便番号",
    usage: "用途",
    size: "専有面積（測定方法未確認）",
    price: "販売価格",
    listingRent: "参考月額賃料",
    listingCommonFee: "参考共益費",
    managementFee: "管理費",
    repairFee: "修繕費",
    notes: "メモ",
    yen: "円",
    unset: "未設定",
    otherInfo: "その他の物件情報",
    emptyGroup: "入力された項目はありません。",
    filledCount: (filled: number, total: number) => `入力済み ${filled}/${total} 項目`,
  },
  zh: {
    companyRead: "公司成员可见／只读",
    ownerReadOnly: "当前账号仅可查看。",
    name: "物件名称",
    furigana: "物件名拼音/假名",
    area: "区域",
    address: "地址",
    roomNumber: "房号",
    postalCode: "邮编",
    usage: "用途",
    size: "专有面积（测定方法未确认）",
    price: "售价",
    listingRent: "参考月租",
    listingCommonFee: "参考共益费",
    managementFee: "管理费",
    repairFee: "修缮费",
    notes: "备注",
    yen: "日元",
    unset: "未设置",
    otherInfo: "其他物件信息",
    emptyGroup: "没有已填写的项目。",
    filledCount: (filled: number, total: number) => `已填 ${filled}/${total} 项`,
  },
  ko: {
    companyRead: "회사 구성원 공개 / 읽기 전용",
    ownerReadOnly: "현재 계정은 보기 전용입니다.",
    name: "매물명",
    furigana: "매물명 후리가나",
    area: "지역",
    address: "주소",
    roomNumber: "호수",
    postalCode: "우편번호",
    usage: "용도",
    size: "전용 면적（측정 방법 미확인）",
    price: "판매 가격",
    listingRent: "참고 월세",
    listingCommonFee: "참고 공익비",
    managementFee: "관리비",
    repairFee: "수선비",
    notes: "메모",
    yen: "엔",
    unset: "미설정",
    otherInfo: "기타 매물 정보",
    emptyGroup: "입력된 항목이 없습니다.",
    filledCount: (filled: number, total: number) => `입력 ${filled}/${total}개`,
  },
} as const;

function formatNumber(value: number | undefined, unset: string): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : unset;
}

function formatBusinessValue(value: string, sourceRow: number, unset: string): string {
  if (!value) return unset;
  const semantics = getPropertyFieldSemantics(sourceRow);
  if (!semantics.multiple) return `${value}${semantics.unit ? ` ${semantics.unit}` : ""}`;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) return parsed.join("、");
  } catch {
    // Keep legacy values readable and reversible.
  }
  return value;
}

function isFilledValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed.length > 0;
  } catch {
    // Plain text, including "0" and "無", is a filled value.
  }
  return true;
}

export function PropertyProfileReadOnly({ locale, reason, property }: PropertyProfileReadOnlyProps) {
  const text = copy[locale];
  return (
    <section className="space-y-5 rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200/60" aria-label={reason === "company_read" ? text.companyRead : text.ownerReadOnly}>
      <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-900">
        {reason === "company_read" ? text.companyRead : text.ownerReadOnly}
      </p>
      <div className="space-y-3 border-t border-slate-200 pt-4" aria-label="重要事項説明書の物件項目">
        <div>
          <h2 className="text-base font-black text-slate-950">重要事項説明書の物件項目</h2>
        </div>
        {PROPERTY_BUSINESS_GROUPS.map((group) => {
          const roads = group.id === "接道状況" ? property.roadRows : undefined;
          const fields = PROPERTY_BUSINESS_FIELDS.filter((field) => field.groupId === group.id && !field.duplicateOf && !(roads && PROPERTY_ROAD_FIELD_DEFINITIONS.some(def => def.key === field.key)));
          const filledRoadCells = (roads ?? []).reduce((n, row) => n + Object.values(row.fields).filter(cell => isFilledValue(cell.value)).length, 0);
          const filledFields = fields.filter((field) => isFilledValue(propertyBusinessFieldValue(field, property.businessFields ?? {}, { name: property.name, roomNumber: property.roomNumber ?? "", address: property.address ?? "", sizeSqm: "" })) || isFilledValue(propertyBusinessFieldDetailValue(field, property.businessFields ?? {})));
          const hasValue = filledFields.length + filledRoadCells > 0;
          return (
            <details key={group.id} open={hasValue} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <summary className="cursor-pointer text-sm font-black text-slate-900" aria-label={group.label}>{group.label}<span className="ml-2 text-xs font-semibold text-slate-500">{text.filledCount(filledFields.length + filledRoadCells, fields.length + (roads?.length ?? 0) * PROPERTY_ROAD_FIELD_DEFINITIONS.length)}</span></summary>
              {roads?.map(row => <div key={row.id} className="mt-3">
                <h3 className="text-sm font-semibold">{row.label}</h3>
                <dl className="mt-2 grid gap-2 sm:grid-cols-2">{PROPERTY_ROAD_FIELD_DEFINITIONS.map(def => {
                  const cell = row.fields[def.key];
                  return cell && isFilledValue(cell.value) ? <div key={def.key}><dt className="text-xs text-slate-500">{def.label}</dt><dd>{[cell.value, cell.unit ?? def.unit].filter(Boolean).join(" ")}</dd></div> : null;
                })}</dl>
              </div>)}
              {!hasValue ? <p className="mt-3 text-sm text-slate-500">{text.emptyGroup}</p> : <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
                {filledFields.map((field) => {
                  const value = propertyBusinessFieldValue(field, property.businessFields ?? {}, { name: property.name, roomNumber: property.roomNumber ?? "", address: property.address ?? "", sizeSqm: typeof property.sizeSqm === "number" ? String(property.sizeSqm) : "" });
                  const detailValue = propertyBusinessFieldDetailValue(field, property.businessFields ?? {});
                  const semantics = getPropertyFieldSemantics(field.sourceRow);
                  const label = semantics.displayLabel ?? (semantics.context ? `${semantics.context}｜${field.label}` : field.label);
                  const mainValueFilled = isFilledValue(value);
                  const detailValueFilled = isFilledValue(detailValue);
                  return <div key={`${field.sourceRow}-${field.key}`}>{mainValueFilled ? <><dt className="text-xs font-bold text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{formatBusinessValue(value, field.sourceRow, text.unset)}</dd></> : null}{semantics.detailLabel && detailValueFilled ? <><dt className="mt-2 text-xs font-bold text-slate-500">{semantics.detailLabel}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{detailValue}</dd></> : null}</div>;
                })}
              </dl>}
            </details>
          );
        })}
      </div>
      <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-black text-slate-900">{text.otherInfo}</summary>
        {(() => {
          const legacyRows = [
            [text.furigana, property.furigana ? property.furigana : ""],
            [text.area, property.area ? property.area : ""],
            [text.postalCode, property.postalCode ? formatJapanesePostalCode(property.postalCode) : ""],
            [text.usage, property.usage ? property.usage : ""],
            [text.size, typeof property.sizeSqm === "number" && Number.isFinite(property.sizeSqm) ? formatNumber(property.sizeSqm, text.unset) : ""],
            [text.price, typeof property.listingPrice === "number" && Number.isFinite(property.listingPrice) ? `${formatNumber(property.listingPrice, text.unset)} ${text.yen}` : ""],
            [text.listingRent, typeof property.listingRent === "number" && Number.isFinite(property.listingRent) ? `${formatNumber(property.listingRent, text.unset)} ${text.yen}` : ""],
            [text.listingCommonFee, typeof property.listingCommonFee === "number" && Number.isFinite(property.listingCommonFee) ? `${formatNumber(property.listingCommonFee, text.unset)} ${text.yen}` : ""],
            [text.managementFee, typeof property.managementFee === "number" && Number.isFinite(property.managementFee) ? `${formatNumber(property.managementFee, text.unset)} ${text.yen}` : ""],
            [text.repairFee, typeof property.repairFee === "number" && Number.isFinite(property.repairFee) ? `${formatNumber(property.repairFee, text.unset)} ${text.yen}` : ""],
            [text.notes, property.notes ? property.notes : ""],
          ].filter(([, value]) => isFilledValue(value));
          return legacyRows.length === 0 ? <p className="mt-3 text-sm text-slate-500">{text.emptyGroup}</p> : <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">{legacyRows.map(([label, value]) => <div key={label}><dt className="text-xs font-bold text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{value}</dd></div>)}</dl>;
        })()}
      </details>
    </section>
  );
}
