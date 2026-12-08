import { PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";

/**
 * PDF-backed semantics for the 成果 catalog.
 *
 * The workbook supplies the ordered labels; this module supplies only facts
 * verified against 実験体C3.pdf. Values for multi-select fields are stored as
 * JSON arrays in the existing string map so old records remain reversible.
 */
export type PropertyFieldSemantics = {
  options?: readonly string[];
  multiple?: boolean;
  displayLabel?: string;
  unit?: string;
  context?: string;
  detailLabel?: string;
};

const yesNo = ["有", "無"] as const;
const inOut = ["外", "内"] as const;
const applicable = ["該当する", "該当しない"] as const;
const recordStatus = ["有", "無"] as const;
const checkbox = ["該当"] as const;
const ownershipRights = ["差押登記", "仮差押", "仮処分", "所有権移転仮登記", "その他"] as const;
const ownershipOtherRights = ["抵当権", "根抵当権", "質権", "その他"] as const;
const landOwnershipRights = ["所有権敷地権", ...ownershipRights] as const;
const landOtherRights = ["地上権敷地権", "賃借権敷地権", "地上権", ...ownershipOtherRights] as const;
const areaClassification = [
  "内",
  "市街化区域",
  "市街化調整区域",
  "線引きされていない区域（市街化区域、市街化調整区域に区分されていない区域）",
  "外",
  "準都市計画区域",
  "都市計画区域・準都市計画区域外",
] as const;
const ordinanceNames = [
  "古都保存法",
  "景観法",
  "新住宅市街地開発法",
  "近畿圏の近郊整備区域及び都市開発区域の整備及び開発に関する法律",
  "集落地域整備法",
  "住宅地区改良法",
  "マンションの建替え等の円滑化に関する法律",
  "首都圏近郊緑地保全法",
  "水防法",
  "海岸法",
  "急傾斜地法",
  "踏切道改良促進法",
  "航空法",
  "土壌汚染対策法",
  "災害対策基本法",
  "都市緑地法",
  "大都市地域における住宅及び住宅地の供給の促進に関する特別措置法",
  "新都市基盤整備法",
  "流通業務市街地整備法",
  "密集市街地における防災街区の整備の促進に関する法律",
  "公有地拡大推進法",
  "長期優良住宅の普及の促進に関する法律",
  "近畿圏の保全区域の整備に関する法律",
  "下水道法",
  "津波防災地域づくりに関する法律",
  "森林法",
  "全国新幹線鉄道整備法",
  "国土利用計画法",
  "都市再生特別措置法",
  "東日本大震災復興特別区域法",
  "生産緑地法",
  "地方拠点都市地域の整備及び産業業務施設の再配置の促進に関する法律",
  "旧市街地改造法",
  "都市再開発法",
  "地域における歴史的風致の維持及び向上に関する法律",
  "農地法",
  "都市公園法",
  "都市の低炭素化の促進に関する法律",
  "河川法",
  "砂防法",
  "森林経営管理法",
  "土地収用法",
  "核原料物質、核燃料物質及び原子炉の規制に関する法律",
  "地域再生法",
  "大規模災害からの復興に関する法律",
  "特定空港周辺特別措置法",
  "被災市街地復興特別措置法",
  "首都圏の近郊整備地帯及び都市開発区域の整備に関する法律",
  "沿道整備法",
  "港湾法",
  "宅地造成及び特定盛土等規制法",
  "自然公園法",
  "地域における生物の多様性の増進のための活動の促進等に関する法律",
  "特定都市河川浸水被害対策法",
  "地すべり等防止法",
  "道路法",
  "文化財保護法",
  "廃棄物の処理及び清掃に関する法律",
  "高齢者、障害者等の移動等の円滑化の促進に関する法律",
  "重要土地等調査法",
] as const;

const semantics: Record<number, PropertyFieldSemantics> = {
  11: { unit: "階" }, 12: { unit: "階" }, 13: { unit: "㎡" }, 19: { unit: "㎡" }, 20: { unit: "㎡" },
  21: { displayLabel: "専有部分｜バルコニー有無", options: yesNo },
  22: { displayLabel: "専有部分｜バルコニー面積", unit: "㎡" },
  25: { displayLabel: "本物件は未完成物件等に該当しますか？", options: ["該当します", "該当しません"] },
  26: { displayLabel: "土地｜敷地権の登記", options: yesNo, detailLabel: "有の場合は敷地権、無の場合は敷地利用権" },
  30: { unit: "㎡" }, 32: { unit: "持分" }, 34: { unit: "㎡" }, 35: { unit: "㎡" }, 36: { unit: "㎡" },
  37: { displayLabel: "土地｜規約敷地", options: ["無", "有"], detailLabel: "有の場合の詳細" },
  41: { displayLabel: "建物｜登記名義人（甲区）｜住所" },
  42: { displayLabel: "建物｜登記名義人（甲区）｜氏名" },
  43: { displayLabel: "建物｜所有権にかかる権利｜有無", options: yesNo },
  44: { displayLabel: "建物｜甲区｜該当する権利の種類", multiple: true, options: ownershipRights },
  45: { displayLabel: "建物｜甲区｜その他の権利", detailLabel: "選択した権利の補足" },
  46: { displayLabel: "建物｜所有権以外の権利｜有無", options: yesNo },
  47: { displayLabel: "建物｜乙区｜該当する権利の種類", multiple: true, options: ownershipOtherRights },
  48: { displayLabel: "建物｜乙区｜その他の権利", detailLabel: "選択した権利の補足" },
  49: { displayLabel: "土地｜登記名義人（甲区）｜住所" },
  50: { displayLabel: "土地｜登記名義人（甲区）｜氏名" },
  51: { displayLabel: "土地｜所有権にかかる権利｜有無", options: yesNo },
  52: { displayLabel: "土地｜甲区｜該当する権利の種類", multiple: true, options: landOwnershipRights },
  53: { displayLabel: "土地｜甲区｜その他の権利", detailLabel: "選択した権利の補足" },
  54: { displayLabel: "土地｜所有権以外の権利｜有無", options: yesNo },
  55: { displayLabel: "土地｜乙区｜該当する権利の種類", multiple: true, options: landOtherRights },
  56: { displayLabel: "土地｜乙区｜その他の権利", detailLabel: "選択した権利の補足" },
  40: { displayLabel: "登記情報｜別添登記事項証明書等参照", options: checkbox, context: "原件の独立チェック欄。" },
  57: { displayLabel: "登記情報｜備考" },
  58: { displayLabel: "区域区分", options: areaClassification, context: "先按内／外分组，再从对应区域分类中选择。" },
  60: { displayLabel: "特別用途地区", options: checkbox, detailLabel: "該当する地区の具体名" },
  61: { displayLabel: "特定用途制限地域", options: checkbox, detailLabel: "該当する地域の具体名" },
  62: { displayLabel: "その他の地域地区等", multiple: true, options: ["高層住居誘導地区", "高度地区（種類： ）", "高度利用地区", "防火地域", "準防火地域", "特定防災街区整備地区", "風致地区", "その他（　　　）"], detailLabel: "高度地区の種類／その他の具体名" },
  63: { detailLabel: "高度地区の種類" },
  64: { unit: "%" }, 66: { unit: "%" },
  67: { options: ["無", "有"], unit: "%", detailLabel: "有の場合は適用後の容積率を入力" },
  73: { options: checkbox, detailLabel: "外壁後退距離制限の内容" },
  74: { options: checkbox, detailLabel: "敷地面積の制限の内容" },
  75: { unit: "㎡" },
  76: { multiple: true, options: ["災害危険区域", "地区計画の区域", "建築協定区域", "風致地区", "その他（　　　）"], detailLabel: "その他の制限の具体名" },
  77: { options: checkbox, detailLabel: "付加された接道要件" },
  78: { options: checkbox, detailLabel: "路地状敷地の場合の内容" },
  79: { options: checkbox, detailLabel: "特殊建築物の場合の内容" },
  81: { options: ["公道", "私道"] },
  82: { options: ["建築基準法第42条第1項第1号の道路", "同条第1項第2号の道路", "同条第1項第3号の道路", "同条第1項第4号の道路", "同条第1項第5号の道路（位置指定道路）", "同条第2項道路", "建築基準法第42条の道路に該当しません（原則として建築不可。ただし例外あり。）"] },
  83: { unit: "m" }, 84: { unit: "m" }, 87: { unit: "m" },
  88: { options: ["原則としてできません", "できます"] },
  89: { multiple: true, options: ordinanceNames, detailLabel: "該当法令の制限内容" },
  93: { options: ["未", "済"] },
  97: { displayLabel: "清算金｜有無・未定", options: ["有", "無", "未定"] },
  98: { displayLabel: "清算金｜金額の確定状況", options: ["金額未定", "確定"] },
  99: { displayLabel: "清算金｜確定金額", unit: "円" },
  100: { displayLabel: "清算金｜交付・徴収の別", options: ["交付", "徴収"] },
  101: { displayLabel: "賦課金｜有無・未定", options: ["有", "無", "未定"] },
  102: { displayLabel: "賦課金｜金額の確定状況", options: ["金額未定", "確定"] },
  103: { displayLabel: "賦課金｜確定金額", unit: "円" },
  105: { displayLabel: "区画整理｜資料参照", options: checkbox, context: "原件の独立チェック欄。" },
  106: { options: ["無", "有"] }, 107: { unit: "㎡" }, 108: { unit: "持分" }, 109: { unit: "円" },
  110: { displayLabel: "私道の負担｜備考" },
  111: { displayLabel: "造成宅地防災区域｜内外", options: inOut },
  112: { displayLabel: "土砂災害警戒区域｜内外", options: inOut },
  113: { displayLabel: "土砂災害特別警戒区域｜内外", options: inOut },
  114: { displayLabel: "津波災害警戒区域｜内外", options: inOut },
  115: { displayLabel: "津波災害特別警戒区域｜内外", options: inOut },
  116: { displayLabel: "水害ハザードマップ（洪水）｜有無", options: yesNo },
  117: { displayLabel: "水害ハザードマップ（洪水）｜図面名称" },
  118: { displayLabel: "水害ハザードマップ（洪水）｜照会先" },
  119: { displayLabel: "水害ハザードマップ（雨水出水・内水）｜有無", options: yesNo },
  120: { displayLabel: "水害ハザードマップ（雨水出水・内水）｜図面名称" },
  121: { displayLabel: "水害ハザードマップ（雨水出水・内水）｜照会先" },
  122: { displayLabel: "水害ハザードマップ（高潮）｜有無", options: yesNo },
  123: { displayLabel: "水害ハザードマップ（高潮）｜図面名称" },
  124: { displayLabel: "水害ハザードマップ（高潮）｜照会先" },
  125: { displayLabel: "住宅性能評価書｜交付の有無", options: yesNo },
  126: { displayLabel: "住宅性能評価書｜評価書の種類", multiple: true, options: ["設計住宅性能評価書", "建設住宅性能評価書"] },
  127: { displayLabel: "石綿使用調査結果の記録｜有無", options: ["無", "不明", "有"] },
  128: { displayLabel: "石綿使用調査結果の記録｜照会先", multiple: true, options: ["売主", "管理組合", "管理業者", "施工会社"], detailLabel: "管理業者・施工会社等の名称／担当者" },
  132: { displayLabel: "石綿使用｜有無", options: yesNo, context: "石綿使用調査結果の記録が有の場合に確認する項目。" },
  133: { displayLabel: "石綿使用｜使用箇所", detailLabel: "石綿が使用されている箇所" },
  135: { displayLabel: "建物状況調査｜実施の有無", options: yesNo },
  134: { displayLabel: "石綿使用調査｜備考" }, 136: { displayLabel: "建物状況調査｜備考" },
  137: { options: recordStatus }, 140: { options: recordStatus }, 143: { options: recordStatus }, 144: { options: recordStatus },
  145: { options: recordStatus }, 146: { options: recordStatus }, 147: { options: recordStatus },
  148: { displayLabel: "旧耐震建物｜該当の有無", options: applicable },
  149: { displayLabel: "旧耐震建物｜耐震診断結果報告書の保存状況", options: recordStatus },
  150: { displayLabel: "新耐震の適合性を証する記載", options: recordStatus },
  151: { options: ["1以上（適）", "0（不適）"] }, 152: { options: recordStatus }, 153: { options: recordStatus },
  154: { displayLabel: "耐震基準関係｜⑫その他の内容" },
  155: { displayLabel: "耐震基準関係｜⑫その他の保存状況", options: recordStatus }, 156: { displayLabel: "耐震診断｜備考" },
  157: { displayLabel: "飲用水｜直ちに利用可能な施設", context: "飲用水" },
  158: { displayLabel: "飲用水｜整備予定", context: "飲用水", detailLabel: "予定時期（令和 年 月頃）" },
  159: { displayLabel: "飲用水｜負担金予定額", context: "飲用水", unit: "円" },
  160: { displayLabel: "ガス｜直ちに利用可能な施設", context: "ガス" },
  161: { displayLabel: "ガス｜供給方式", options: ["都市ガス", "プロパンガス", "ガス引込無し"] },
  162: { displayLabel: "ガス｜供給会社", detailLabel: "会社名" },
  163: { displayLabel: "ガス｜整備予定", context: "ガス", detailLabel: "予定時期（令和 年 月頃）" },
  164: { displayLabel: "ガス｜負担金予定額", context: "ガス", unit: "円" },
  165: { options: ["該当"], detailLabel: "ガスの敷地内配管等設備の所有権・使用権が第三者にある場合" },
  166: { displayLabel: "電気｜直ちに利用可能な施設の有無", options: yesNo },
  167: { displayLabel: "電気｜小売電気事業者", detailLabel: "事業者名・住所・電話" },
  168: { displayLabel: "電気｜小売電気事業者の変更可否", options: ["可", "不可"] },
  169: { displayLabel: "電気｜整備予定", detailLabel: "予定時期（令和 年 月頃）" }, 170: { displayLabel: "電気｜負担金予定額", unit: "円" },
  171: { displayLabel: "排水｜直ちに利用可能な施設", context: "排水" }, 172: { displayLabel: "排水｜整備予定", context: "排水", detailLabel: "予定時期（令和 年 月頃）" }, 173: { displayLabel: "排水｜負担金予定額", context: "排水", unit: "円" },
  174: { displayLabel: "ライフライン｜備考" },
  175: { displayLabel: "未完成物件等｜該当の有無（第14項）", options: ["該当します", "該当しません"] },
  176: { displayLabel: "共有部分｜所有権以外の場合", options: ["該当しない", "該当する"] },
  177: { displayLabel: "共有部分｜規約等の定めの有無", options: yesNo },
  178: { displayLabel: "共有部分｜規約等の定め" },
  179: { displayLabel: "共有部分｜持分の割合方法", options: ["各専有部分の面積の専有部分の合計床面積に対する割合による", "その他（規約の定めによる）"] },
  180: { displayLabel: "共有部分｜その他の割合方法", detailLabel: "規約の定め" },
  181: { displayLabel: "専有部分｜規約等の定めの有無", options: yesNo }, 183: { displayLabel: "専有部分｜別添規約等 第　条" },
  184: { displayLabel: "専有部分｜ペットの飼育｜該当の有無", options: ["該当", "非該当"], detailLabel: "制限内容", context: "第15(3) 利用の制限。" },
  185: { displayLabel: "専有部分｜ピアノの使用｜該当の有無", options: ["該当", "非該当"], detailLabel: "制限内容", context: "第15(3) 利用の制限。" },
  186: { displayLabel: "専有部分｜フローリング貼替工事｜該当の有無", options: ["該当", "非該当"], detailLabel: "制限内容", context: "第15(3) 利用の制限。" },
  187: { displayLabel: "専有部分｜その他の利用制限｜該当の有無", options: ["該当", "非該当"], detailLabel: "制限内容", context: "第15(3) 利用の制限。" },
  188: { displayLabel: "専用使用権｜有無", options: ["無", "有"] }, 189: { displayLabel: "専用使用権｜別添規約等 第　条" },
  190: { displayLabel: "専用使用権｜内容" }, 191: { displayLabel: "専用使用権｜使用できる者の範囲" }, 192: { displayLabel: "専用使用権｜帰属先" },
  193: { displayLabel: "専用使用権｜備考" }, 194: { displayLabel: "費用減免｜有無", options: yesNo }, 195: { displayLabel: "費用減免｜別添規約等 第　条" },
  196: { displayLabel: "計画修繕積立金制度｜有無", options: yesNo }, 197: { displayLabel: "計画修繕積立金制度｜別添規約等 第　条" }, 198: { unit: "円／月" }, 199: { displayLabel: "計画修繕積立金｜預金名義人" }, 200: { displayLabel: "計画修繕積立金｜備考" },
  201: { unit: "円／月" }, 202: { unit: "円／月" }, 203: { displayLabel: "通常の管理費｜備考" },
  210: { displayLabel: "管理業者管理者方式｜該当の有無", options: applicable },
  211: { displayLabel: "建物｜維持修繕記録｜共用部分｜有無", options: yesNo },
  212: { displayLabel: "建物｜維持修繕記録｜共用部分｜内容", detailLabel: "有の場合の記録内容" },
  213: { displayLabel: "建物｜維持修繕記録｜専有部分（売買対象部分）｜有無", options: yesNo },
  214: { displayLabel: "建物｜維持修繕記録｜専有部分（売買対象部分）｜内容", detailLabel: "有の場合の記録内容" },
};

export function getPropertyFieldSemantics(sourceRow: number): PropertyFieldSemantics {
  return semantics[sourceRow] ?? {};
}

function canonicalBooleanOption(value: string): string {
  const text = value.normalize("NFKC").replace(/\s+/g, "").trim();
  if (/^(?:有り|あり)$/.test(text)) return "有";
  if (/^(?:無し|なし)$/.test(text)) return "無";
  return text;
}

/**
 * Boolean-looking catalog fields must receive an actual printed option, not
 * an adjacent document label or explanatory noun. The catalog/semantics pair
 * is the source of truth; no field key or sample-document word is hardcoded.
 */
export function isValidPropertyBooleanCandidate(fieldKey: string, value: string): boolean {
  const canonicalKey = fieldKey.replace(/^businessFields\./, "").trim();
  const field = PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.key === canonicalKey);
  if (!field || field.kind !== "boolean") return true;
  const options = getPropertyFieldSemantics(field.sourceRow).options;
  if (!options?.some((option) => ["有", "無"].includes(canonicalBooleanOption(option)))) return true;
  const candidate = canonicalBooleanOption(value);
  return options.some((option) => canonicalBooleanOption(option) === candidate);
}
