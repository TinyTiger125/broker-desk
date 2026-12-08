/**
 * Business property field catalog derived from the 2026-12-04 workbook 《成果》.
 *
 * The catalog intentionally preserves the workbook order and Japanese source labels.
 * There are 211 source rows and 23 distinct groups; the two 完成・未完成 rows share
 * one storage key because the workbook marks them as the same data.
 */

export type PropertyBusinessFieldKind = "text" | "textarea" | "number" | "boolean";

export type PropertyBusinessField = {
  id: string;
  key: string;
  sourceRow: number;
  groupId: string;
  label: string;
  kind: PropertyBusinessFieldKind;
  legacyKey?: "name" | "roomNumber" | "address" | "sizeSqm";
  duplicateOf?: string;
};

export type PropertyBusinessGroup = { id: string; label: string };

export const PROPERTY_BUSINESS_GROUPS: readonly PropertyBusinessGroup[] = [
  {
    "id": "基本情報",
    "label": "基本情報"
  },
  {
    "id": "建物_一棟",
    "label": "建物・一棟"
  },
  {
    "id": "建物_専有部分",
    "label": "建物・専有部分"
  },
  {
    "id": "完成_未完成",
    "label": "完成・未完成"
  },
  {
    "id": "土地情報",
    "label": "土地情報"
  },
  {
    "id": "登記情報",
    "label": "登記情報"
  },
  {
    "id": "法令関連情報",
    "label": "法令関連情報"
  },
  {
    "id": "接道状況",
    "label": "接道状況"
  },
  {
    "id": "都市計画法_建築基準法以外の法令",
    "label": "都市計画法・建築基準法以外の法令"
  },
  {
    "id": "土地区画整理法",
    "label": "土地区画整理法"
  },
  {
    "id": "私道の負担",
    "label": "私道の負担"
  },
  {
    "id": "防災区域_警戒区域",
    "label": "防災区域・警戒区域"
  },
  {
    "id": "住宅性能評価書の交付",
    "label": "住宅性能評価書の交付"
  },
  {
    "id": "石綿使用調査",
    "label": "石綿使用調査"
  },
  {
    "id": "建物状況調査",
    "label": "建物状況調査"
  },
  {
    "id": "書類の保存の状況",
    "label": "書類の保存の状況"
  },
  {
    "id": "耐震診断",
    "label": "耐震診断"
  },
  {
    "id": "ライフライン",
    "label": "ライフライン"
  },
  {
    "id": "共有部分",
    "label": "共有部分"
  },
  {
    "id": "専有部分",
    "label": "専有部分"
  },
  {
    "id": "専用使用権",
    "label": "専用使用権"
  },
  {
    "id": "月額費用",
    "label": "月額費用"
  },
  {
    "id": "管理の委託先",
    "label": "管理の委託先"
  }
] as const;

export const PROPERTY_BUSINESS_FIELDS: readonly PropertyBusinessField[] = [
  {
    "id": "c3_001",
    "key": "c3_001",
    "sourceRow": 4,
    "groupId": "基本情報",
    "label": "物件名",
    "kind": "text",
    "legacyKey": "name"
  },
  {
    "id": "c3_002",
    "key": "c3_002",
    "sourceRow": 5,
    "groupId": "基本情報",
    "label": "棟",
    "kind": "text"
  },
  {
    "id": "c3_003",
    "key": "c3_003",
    "sourceRow": 6,
    "groupId": "基本情報",
    "label": "階",
    "kind": "text"
  },
  {
    "id": "c3_004",
    "key": "c3_004",
    "sourceRow": 7,
    "groupId": "基本情報",
    "label": "号室",
    "kind": "text",
    "legacyKey": "roomNumber"
  },
  {
    "id": "c3_005",
    "key": "c3_005",
    "sourceRow": 8,
    "groupId": "基本情報",
    "label": "住居表示",
    "kind": "text",
    "legacyKey": "address"
  },
  {
    "id": "c3_006",
    "key": "c3_006",
    "sourceRow": 9,
    "groupId": "建物_一棟",
    "label": "地番",
    "kind": "textarea"
  },
  {
    "id": "c3_007",
    "key": "c3_007",
    "sourceRow": 10,
    "groupId": "建物_一棟",
    "label": "構造",
    "kind": "text"
  },
  {
    "id": "c3_008",
    "key": "c3_008",
    "sourceRow": 11,
    "groupId": "建物_一棟",
    "label": "規模（地上）",
    "kind": "number"
  },
  {
    "id": "c3_009",
    "key": "c3_009",
    "sourceRow": 12,
    "groupId": "建物_一棟",
    "label": "規模（地下）",
    "kind": "number"
  },
  {
    "id": "c3_010",
    "key": "c3_010",
    "sourceRow": 13,
    "groupId": "建物_一棟",
    "label": "延床面積",
    "kind": "number"
  },
  {
    "id": "c3_011",
    "key": "c3_011",
    "sourceRow": 14,
    "groupId": "建物_一棟",
    "label": "新築時期",
    "kind": "text"
  },
  {
    "id": "c3_012",
    "key": "c3_012",
    "sourceRow": 15,
    "groupId": "建物_専有部分",
    "label": "家屋番号",
    "kind": "textarea"
  },
  {
    "id": "c3_013",
    "key": "c3_013",
    "sourceRow": 16,
    "groupId": "建物_専有部分",
    "label": "種類",
    "kind": "textarea"
  },
  {
    "id": "c3_014",
    "key": "c3_014",
    "sourceRow": 17,
    "groupId": "建物_専有部分",
    "label": "構造",
    "kind": "text"
  },
  {
    "id": "c3_015",
    "key": "c3_015",
    "sourceRow": 18,
    "groupId": "建物_専有部分",
    "label": "階建",
    "kind": "text"
  },
  {
    "id": "c3_016",
    "key": "c3_016",
    "sourceRow": 19,
    "groupId": "建物_専有部分",
    "label": "床面積（壁芯）",
    "kind": "number"
  },
  {
    "id": "c3_017",
    "key": "c3_017",
    "sourceRow": 20,
    "groupId": "建物_専有部分",
    "label": "床面積（登記簿）",
    "kind": "number"
  },
  {
    "id": "c3_018",
    "key": "c3_018",
    "sourceRow": 21,
    "groupId": "建物_専有部分",
    "label": "バルコニー有無",
    "kind": "boolean"
  },
  {
    "id": "c3_019",
    "key": "c3_019",
    "sourceRow": 22,
    "groupId": "建物_専有部分",
    "label": "バルコニー面積",
    "kind": "number"
  },
  {
    "id": "c3_020",
    "key": "c3_020",
    "sourceRow": 23,
    "groupId": "建物_専有部分",
    "label": "附属建物",
    "kind": "text"
  },
  {
    "id": "c3_021",
    "key": "c3_021",
    "sourceRow": 24,
    "groupId": "建物_専有部分",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_022",
    "key": "c3_022",
    "sourceRow": 25,
    "groupId": "完成_未完成",
    "label": "本物件は未完成物件等に〔該当するか〕",
    "kind": "boolean"
  },
  {
    "id": "c3_023",
    "key": "c3_023",
    "sourceRow": 26,
    "groupId": "土地情報",
    "label": "敷地権の登記",
    "kind": "boolean"
  },
  {
    "id": "c3_024",
    "key": "c3_024",
    "sourceRow": 27,
    "groupId": "土地情報",
    "label": "所在",
    "kind": "text"
  },
  {
    "id": "c3_025",
    "key": "c3_025",
    "sourceRow": 28,
    "groupId": "土地情報",
    "label": "地番",
    "kind": "textarea"
  },
  {
    "id": "c3_026",
    "key": "c3_026",
    "sourceRow": 29,
    "groupId": "土地情報",
    "label": "地目",
    "kind": "textarea"
  },
  {
    "id": "c3_027",
    "key": "c3_027",
    "sourceRow": 30,
    "groupId": "土地情報",
    "label": "地積",
    "kind": "number"
  },
  {
    "id": "c3_028",
    "key": "c3_028",
    "sourceRow": 31,
    "groupId": "土地情報",
    "label": "の種類",
    "kind": "textarea"
  },
  {
    "id": "c3_029",
    "key": "c3_029",
    "sourceRow": 32,
    "groupId": "土地情報",
    "label": "の割合",
    "kind": "number"
  },
  {
    "id": "c3_030",
    "key": "c3_030",
    "sourceRow": 33,
    "groupId": "土地情報",
    "label": "合計　筆",
    "kind": "number"
  },
  {
    "id": "c3_031",
    "key": "c3_031",
    "sourceRow": 34,
    "groupId": "土地情報",
    "label": "登記簿面積合計",
    "kind": "number"
  },
  {
    "id": "c3_032",
    "key": "c3_032",
    "sourceRow": 35,
    "groupId": "土地情報",
    "label": "実測面積",
    "kind": "number"
  },
  {
    "id": "c3_033",
    "key": "c3_033",
    "sourceRow": 36,
    "groupId": "土地情報",
    "label": "建築確認対象面積",
    "kind": "number"
  },
  {
    "id": "c3_034",
    "key": "c3_034",
    "sourceRow": 37,
    "groupId": "土地情報",
    "label": "規約敷地",
    "kind": "textarea"
  },
  {
    "id": "c3_035",
    "key": "c3_035",
    "sourceRow": 38,
    "groupId": "土地情報",
    "label": "詳細",
    "kind": "textarea"
  },
  {
    "id": "c3_036",
    "key": "c3_036",
    "sourceRow": 39,
    "groupId": "登記情報",
    "label": "令和　年　月　日現在",
    "kind": "text"
  },
  {
    "id": "c3_037",
    "key": "c3_037",
    "sourceRow": 40,
    "groupId": "登記情報",
    "label": "詳細は別添の登記事項証明書等参照",
    "kind": "textarea"
  },
  {
    "id": "c3_038",
    "key": "c3_038",
    "sourceRow": 41,
    "groupId": "登記情報",
    "label": "住所",
    "kind": "textarea"
  },
  {
    "id": "c3_039",
    "key": "c3_039",
    "sourceRow": 42,
    "groupId": "登記情報",
    "label": "氏名",
    "kind": "textarea"
  },
  {
    "id": "c3_040",
    "key": "c3_040",
    "sourceRow": 43,
    "groupId": "登記情報",
    "label": "所有権にかかる権利に関する事項",
    "kind": "text"
  },
  {
    "id": "c3_041",
    "key": "c3_041",
    "sourceRow": 44,
    "groupId": "登記情報",
    "label": "〔該当する権利の種類〕",
    "kind": "textarea"
  },
  {
    "id": "c3_042",
    "key": "c3_042",
    "sourceRow": 45,
    "groupId": "登記情報",
    "label": "〔その他の権利の記入欄〕",
    "kind": "textarea"
  },
  {
    "id": "c3_043",
    "key": "c3_043",
    "sourceRow": 46,
    "groupId": "登記情報",
    "label": "所有権以外の権利に関する事項",
    "kind": "text"
  },
  {
    "id": "c3_044",
    "key": "c3_044",
    "sourceRow": 47,
    "groupId": "登記情報",
    "label": "〔該当する権利の種類〕",
    "kind": "textarea"
  },
  {
    "id": "c3_045",
    "key": "c3_045",
    "sourceRow": 48,
    "groupId": "登記情報",
    "label": "〔その他の権利の記入欄〕",
    "kind": "textarea"
  },
  {
    "id": "c3_046",
    "key": "c3_046",
    "sourceRow": 49,
    "groupId": "登記情報",
    "label": "住所",
    "kind": "textarea"
  },
  {
    "id": "c3_047",
    "key": "c3_047",
    "sourceRow": 50,
    "groupId": "登記情報",
    "label": "氏名",
    "kind": "textarea"
  },
  {
    "id": "c3_048",
    "key": "c3_048",
    "sourceRow": 51,
    "groupId": "登記情報",
    "label": "所有権にかかる権利に関する事項",
    "kind": "text"
  },
  {
    "id": "c3_049",
    "key": "c3_049",
    "sourceRow": 52,
    "groupId": "登記情報",
    "label": "〔該当する権利の種類〕",
    "kind": "textarea"
  },
  {
    "id": "c3_050",
    "key": "c3_050",
    "sourceRow": 53,
    "groupId": "登記情報",
    "label": "〔その他の権利の記入欄〕",
    "kind": "textarea"
  },
  {
    "id": "c3_051",
    "key": "c3_051",
    "sourceRow": 54,
    "groupId": "登記情報",
    "label": "所有権以外の権利に関する事項",
    "kind": "text"
  },
  {
    "id": "c3_052",
    "key": "c3_052",
    "sourceRow": 55,
    "groupId": "登記情報",
    "label": "〔該当する権利の種類〕",
    "kind": "textarea"
  },
  {
    "id": "c3_053",
    "key": "c3_053",
    "sourceRow": 56,
    "groupId": "登記情報",
    "label": "〔その他の権利の記入欄〕",
    "kind": "textarea"
  },
  {
    "id": "c3_054",
    "key": "c3_054",
    "sourceRow": 57,
    "groupId": "登記情報",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_055",
    "key": "c3_055",
    "sourceRow": 58,
    "groupId": "法令関連情報",
    "label": "区域区分",
    "kind": "text"
  },
  {
    "id": "c3_056",
    "key": "c3_056",
    "sourceRow": 59,
    "groupId": "法令関連情報",
    "label": "用途地域",
    "kind": "text"
  },
  {
    "id": "c3_057",
    "key": "c3_057",
    "sourceRow": 60,
    "groupId": "法令関連情報",
    "label": "特別用途地区",
    "kind": "text"
  },
  {
    "id": "c3_058",
    "key": "c3_058",
    "sourceRow": 61,
    "groupId": "法令関連情報",
    "label": "特定用途制限地域",
    "kind": "text"
  },
  {
    "id": "c3_059",
    "key": "c3_059",
    "sourceRow": 62,
    "groupId": "法令関連情報",
    "label": "その他の地域地区等",
    "kind": "textarea"
  },
  {
    "id": "c3_060",
    "key": "c3_060",
    "sourceRow": 63,
    "groupId": "法令関連情報",
    "label": "高度地区（種類）",
    "kind": "textarea"
  },
  {
    "id": "c3_061",
    "key": "c3_061",
    "sourceRow": 64,
    "groupId": "法令関連情報",
    "label": "指定建蔽率",
    "kind": "number"
  },
  {
    "id": "c3_062",
    "key": "c3_062",
    "sourceRow": 65,
    "groupId": "法令関連情報",
    "label": "建蔽率の緩和",
    "kind": "text"
  },
  {
    "id": "c3_063",
    "key": "c3_063",
    "sourceRow": 66,
    "groupId": "法令関連情報",
    "label": "指定容積率",
    "kind": "number"
  },
  {
    "id": "c3_064",
    "key": "c3_064",
    "sourceRow": 67,
    "groupId": "法令関連情報",
    "label": "特例容積率の適用",
    "kind": "text"
  },
  {
    "id": "c3_065",
    "key": "c3_065",
    "sourceRow": 68,
    "groupId": "法令関連情報",
    "label": "道路斜線制限",
    "kind": "text"
  },
  {
    "id": "c3_066",
    "key": "c3_066",
    "sourceRow": 69,
    "groupId": "法令関連情報",
    "label": "隣地斜線制限",
    "kind": "text"
  },
  {
    "id": "c3_067",
    "key": "c3_067",
    "sourceRow": 70,
    "groupId": "法令関連情報",
    "label": "北側斜線制限",
    "kind": "text"
  },
  {
    "id": "c3_068",
    "key": "c3_068",
    "sourceRow": 71,
    "groupId": "法令関連情報",
    "label": "日影規制",
    "kind": "text"
  },
  {
    "id": "c3_069",
    "key": "c3_069",
    "sourceRow": 72,
    "groupId": "法令関連情報",
    "label": "絶対高さ制限",
    "kind": "text"
  },
  {
    "id": "c3_070",
    "key": "c3_070",
    "sourceRow": 73,
    "groupId": "法令関連情報",
    "label": "外壁後退距離制限",
    "kind": "number"
  },
  {
    "id": "c3_071",
    "key": "c3_071",
    "sourceRow": 74,
    "groupId": "法令関連情報",
    "label": "敷地面積の制限",
    "kind": "text"
  },
  {
    "id": "c3_072",
    "key": "c3_072",
    "sourceRow": 75,
    "groupId": "法令関連情報",
    "label": "最低限度",
    "kind": "text"
  },
  {
    "id": "c3_073",
    "key": "c3_073",
    "sourceRow": 76,
    "groupId": "法令関連情報",
    "label": "条例による制限 その他の制限",
    "kind": "textarea"
  },
  {
    "id": "c3_074",
    "key": "c3_074",
    "sourceRow": 77,
    "groupId": "法令関連情報",
    "label": "条例により接道の要件が付加されます",
    "kind": "text"
  },
  {
    "id": "c3_075",
    "key": "c3_075",
    "sourceRow": 78,
    "groupId": "法令関連情報",
    "label": "路地状敷地の場合",
    "kind": "text"
  },
  {
    "id": "c3_076",
    "key": "c3_076",
    "sourceRow": 79,
    "groupId": "法令関連情報",
    "label": "特殊建築物の場合",
    "kind": "text"
  },
  {
    "id": "c3_077",
    "key": "c3_077",
    "sourceRow": 80,
    "groupId": "接道状況",
    "label": "接道方向",
    "kind": "text"
  },
  {
    "id": "c3_078",
    "key": "c3_078",
    "sourceRow": 81,
    "groupId": "接道状況",
    "label": "公・私道の別",
    "kind": "text"
  },
  {
    "id": "c3_079",
    "key": "c3_079",
    "sourceRow": 82,
    "groupId": "接道状況",
    "label": "接面道路の種類",
    "kind": "textarea"
  },
  {
    "id": "c3_080",
    "key": "c3_080",
    "sourceRow": 83,
    "groupId": "接道状況",
    "label": "幅員",
    "kind": "number"
  },
  {
    "id": "c3_081",
    "key": "c3_081",
    "sourceRow": 84,
    "groupId": "接道状況",
    "label": "接道長さ",
    "kind": "number"
  },
  {
    "id": "c3_082",
    "key": "c3_082",
    "sourceRow": 85,
    "groupId": "接道状況",
    "label": "指定番号（年月日）",
    "kind": "text"
  },
  {
    "id": "c3_083",
    "key": "c3_083",
    "sourceRow": 86,
    "groupId": "接道状況",
    "label": "指定番号（第　号）",
    "kind": "text"
  },
  {
    "id": "c3_084",
    "key": "c3_084",
    "sourceRow": 87,
    "groupId": "接道状況",
    "label": "〔道路中心線からの後退距離〕",
    "kind": "number"
  },
  {
    "id": "c3_085",
    "key": "c3_085",
    "sourceRow": 88,
    "groupId": "接道状況",
    "label": "私道の変更・廃止",
    "kind": "text"
  },
  {
    "id": "c3_086",
    "key": "c3_086",
    "sourceRow": 89,
    "groupId": "都市計画法_建築基準法以外の法令",
    "label": "法令名",
    "kind": "textarea"
  },
  {
    "id": "c3_087",
    "key": "c3_087",
    "sourceRow": 90,
    "groupId": "都市計画法_建築基準法以外の法令",
    "label": "制限の内容",
    "kind": "textarea"
  },
  {
    "id": "c3_088",
    "key": "c3_088",
    "sourceRow": 91,
    "groupId": "土地区画整理法",
    "label": "区画整理",
    "kind": "text"
  },
  {
    "id": "c3_089",
    "key": "c3_089",
    "sourceRow": 92,
    "groupId": "土地区画整理法",
    "label": "名称",
    "kind": "textarea"
  },
  {
    "id": "c3_090",
    "key": "c3_090",
    "sourceRow": 93,
    "groupId": "土地区画整理法",
    "label": "仮換地指定",
    "kind": "text"
  },
  {
    "id": "c3_091",
    "key": "c3_091",
    "sourceRow": 94,
    "groupId": "土地区画整理法",
    "label": "令和　年　月　日",
    "kind": "text"
  },
  {
    "id": "c3_092",
    "key": "c3_092",
    "sourceRow": 95,
    "groupId": "土地区画整理法",
    "label": "号",
    "kind": "text"
  },
  {
    "id": "c3_093",
    "key": "c3_093",
    "sourceRow": 96,
    "groupId": "土地区画整理法",
    "label": "換地処分公告日（予定）",
    "kind": "text"
  },
  {
    "id": "c3_094",
    "key": "c3_094",
    "sourceRow": 97,
    "groupId": "土地区画整理法",
    "label": "清算金",
    "kind": "text"
  },
  {
    "id": "c3_095",
    "key": "c3_095",
    "sourceRow": 98,
    "groupId": "土地区画整理法",
    "label": "〔金額の確定状況〕",
    "kind": "number"
  },
  {
    "id": "c3_096",
    "key": "c3_096",
    "sourceRow": 99,
    "groupId": "土地区画整理法",
    "label": "〔確定金額〕",
    "kind": "number"
  },
  {
    "id": "c3_097",
    "key": "c3_097",
    "sourceRow": 100,
    "groupId": "土地区画整理法",
    "label": "〔交付・徴収の別〕",
    "kind": "text"
  },
  {
    "id": "c3_098",
    "key": "c3_098",
    "sourceRow": 101,
    "groupId": "土地区画整理法",
    "label": "賦課金",
    "kind": "text"
  },
  {
    "id": "c3_099",
    "key": "c3_099",
    "sourceRow": 102,
    "groupId": "土地区画整理法",
    "label": "〔金額の確定状況〕",
    "kind": "number"
  },
  {
    "id": "c3_100",
    "key": "c3_100",
    "sourceRow": 103,
    "groupId": "土地区画整理法",
    "label": "〔確定金額〕",
    "kind": "number"
  },
  {
    "id": "c3_101",
    "key": "c3_101",
    "sourceRow": 104,
    "groupId": "土地区画整理法",
    "label": "制限の内容",
    "kind": "textarea"
  },
  {
    "id": "c3_102",
    "key": "c3_102",
    "sourceRow": 105,
    "groupId": "土地区画整理法",
    "label": "資料参照",
    "kind": "text"
  },
  {
    "id": "c3_103",
    "key": "c3_103",
    "sourceRow": 106,
    "groupId": "私道の負担",
    "label": "負担",
    "kind": "text"
  },
  {
    "id": "c3_104",
    "key": "c3_104",
    "sourceRow": 107,
    "groupId": "私道の負担",
    "label": "面積",
    "kind": "number"
  },
  {
    "id": "c3_105",
    "key": "c3_105",
    "sourceRow": 108,
    "groupId": "私道の負担",
    "label": "共有持分",
    "kind": "number"
  },
  {
    "id": "c3_106",
    "key": "c3_106",
    "sourceRow": 109,
    "groupId": "私道の負担",
    "label": "負担金",
    "kind": "number"
  },
  {
    "id": "c3_107",
    "key": "c3_107",
    "sourceRow": 110,
    "groupId": "私道の負担",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_108",
    "key": "c3_108",
    "sourceRow": 111,
    "groupId": "防災区域_警戒区域",
    "label": "造成宅地防災区域",
    "kind": "text"
  },
  {
    "id": "c3_109",
    "key": "c3_109",
    "sourceRow": 112,
    "groupId": "防災区域_警戒区域",
    "label": "ア．土砂災害警戒区域",
    "kind": "text"
  },
  {
    "id": "c3_110",
    "key": "c3_110",
    "sourceRow": 113,
    "groupId": "防災区域_警戒区域",
    "label": "イ．土砂災害特別警戒区域",
    "kind": "text"
  },
  {
    "id": "c3_111",
    "key": "c3_111",
    "sourceRow": 114,
    "groupId": "防災区域_警戒区域",
    "label": "ア．津波災害警戒区域",
    "kind": "text"
  },
  {
    "id": "c3_112",
    "key": "c3_112",
    "sourceRow": 115,
    "groupId": "防災区域_警戒区域",
    "label": "イ．津波災害特別警戒区域",
    "kind": "text"
  },
  {
    "id": "c3_113",
    "key": "c3_113",
    "sourceRow": 116,
    "groupId": "防災区域_警戒区域",
    "label": "洪水",
    "kind": "text"
  },
  {
    "id": "c3_114",
    "key": "c3_114",
    "sourceRow": 117,
    "groupId": "防災区域_警戒区域",
    "label": "図面名称",
    "kind": "textarea"
  },
  {
    "id": "c3_115",
    "key": "c3_115",
    "sourceRow": 118,
    "groupId": "防災区域_警戒区域",
    "label": "照会先",
    "kind": "textarea"
  },
  {
    "id": "c3_116",
    "key": "c3_116",
    "sourceRow": 119,
    "groupId": "防災区域_警戒区域",
    "label": "雨水出水（内水）",
    "kind": "text"
  },
  {
    "id": "c3_117",
    "key": "c3_117",
    "sourceRow": 120,
    "groupId": "防災区域_警戒区域",
    "label": "図面名称",
    "kind": "textarea"
  },
  {
    "id": "c3_118",
    "key": "c3_118",
    "sourceRow": 121,
    "groupId": "防災区域_警戒区域",
    "label": "照会先",
    "kind": "textarea"
  },
  {
    "id": "c3_119",
    "key": "c3_119",
    "sourceRow": 122,
    "groupId": "防災区域_警戒区域",
    "label": "高潮",
    "kind": "text"
  },
  {
    "id": "c3_120",
    "key": "c3_120",
    "sourceRow": 123,
    "groupId": "防災区域_警戒区域",
    "label": "図面名称",
    "kind": "textarea"
  },
  {
    "id": "c3_121",
    "key": "c3_121",
    "sourceRow": 124,
    "groupId": "防災区域_警戒区域",
    "label": "照会先",
    "kind": "textarea"
  },
  {
    "id": "c3_122",
    "key": "c3_122",
    "sourceRow": 125,
    "groupId": "住宅性能評価書の交付",
    "label": "登録住宅性能評価機関による住宅性能評価書の交付",
    "kind": "boolean"
  },
  {
    "id": "c3_123",
    "key": "c3_123",
    "sourceRow": 126,
    "groupId": "住宅性能評価書の交付",
    "label": "〔評価書の種類〕",
    "kind": "textarea"
  },
  {
    "id": "c3_124",
    "key": "c3_124",
    "sourceRow": 127,
    "groupId": "石綿使用調査",
    "label": "石綿使用調査結果の記録の有無",
    "kind": "boolean"
  },
  {
    "id": "c3_125",
    "key": "c3_125",
    "sourceRow": 128,
    "groupId": "石綿使用調査",
    "label": "照会先",
    "kind": "textarea"
  },
  {
    "id": "c3_126",
    "key": "c3_126",
    "sourceRow": 129,
    "groupId": "石綿使用調査",
    "label": "石綿使用調査結果の記録（調査年月日）",
    "kind": "text"
  },
  {
    "id": "c3_127",
    "key": "c3_127",
    "sourceRow": 130,
    "groupId": "石綿使用調査",
    "label": "調査の実施機関",
    "kind": "textarea"
  },
  {
    "id": "c3_128",
    "key": "c3_128",
    "sourceRow": 131,
    "groupId": "石綿使用調査",
    "label": "調査の範囲",
    "kind": "textarea"
  },
  {
    "id": "c3_129",
    "key": "c3_129",
    "sourceRow": 132,
    "groupId": "石綿使用調査",
    "label": "石綿使用の有無",
    "kind": "boolean"
  },
  {
    "id": "c3_130",
    "key": "c3_130",
    "sourceRow": 133,
    "groupId": "石綿使用調査",
    "label": "石綿が使用されている箇所",
    "kind": "text"
  },
  {
    "id": "c3_131",
    "key": "c3_131",
    "sourceRow": 134,
    "groupId": "石綿使用調査",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_132",
    "key": "c3_132",
    "sourceRow": 135,
    "groupId": "建物状況調査",
    "label": "建物状況調査の実施の有無",
    "kind": "boolean"
  },
  {
    "id": "c3_133",
    "key": "c3_133",
    "sourceRow": 136,
    "groupId": "建物状況調査",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_134",
    "key": "c3_134",
    "sourceRow": 137,
    "groupId": "書類の保存の状況",
    "label": "① 確認の申請書および添付図書並びに確認済証（新築時のもの）\n保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_135",
    "key": "c3_135",
    "sourceRow": 138,
    "groupId": "書類の保存の状況",
    "label": "① 確認の申請書および添付図書並びに確認済証（新築時のもの）発行年月日",
    "kind": "text"
  },
  {
    "id": "c3_136",
    "key": "c3_136",
    "sourceRow": 139,
    "groupId": "書類の保存の状況",
    "label": "① 確認の申請書および添付図書並びに確認済証（新築時のもの）発行番号",
    "kind": "text"
  },
  {
    "id": "c3_137",
    "key": "c3_137",
    "sourceRow": 140,
    "groupId": "書類の保存の状況",
    "label": "② 検査済証（新築時のもの）保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_138",
    "key": "c3_138",
    "sourceRow": 141,
    "groupId": "書類の保存の状況",
    "label": "② 検査済証（新築時のもの）発行年月日",
    "kind": "text"
  },
  {
    "id": "c3_139",
    "key": "c3_139",
    "sourceRow": 142,
    "groupId": "書類の保存の状況",
    "label": "② 検査済証（新築時のもの）発行番号",
    "kind": "text"
  },
  {
    "id": "c3_140",
    "key": "c3_140",
    "sourceRow": 143,
    "groupId": "書類の保存の状況",
    "label": "増改築等を行った物件である場合 › ③ 確認の申請書および添付図書並びに確認済証（増改築時のもの）保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_141",
    "key": "c3_141",
    "sourceRow": 144,
    "groupId": "書類の保存の状況",
    "label": "増改築等を行った物件である場合 › ④ 検査済証（増改築時のもの）保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_142",
    "key": "c3_142",
    "sourceRow": 145,
    "groupId": "書類の保存の状況",
    "label": "建物状況調査を実施した住宅である場合 › ⑤ 建物状況調査報告書保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_143",
    "key": "c3_143",
    "sourceRow": 146,
    "groupId": "書類の保存の状況",
    "label": "既存住宅性能評価（建設）を受けた住宅である場合 › ⑥ 既存住宅性能評価書（現況検査・評価書）保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_144",
    "key": "c3_144",
    "sourceRow": 147,
    "groupId": "書類の保存の状況",
    "label": "建築基準法第12条の規定による定期報告の対象である住宅の場合 › ⑦ 定期調査報告書・定期検査報告書保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_145",
    "key": "c3_145",
    "sourceRow": 148,
    "groupId": "耐震診断",
    "label": "昭和56年5月31日以前に新築の工事に着手した建物である場合〔該当の有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_146",
    "key": "c3_146",
    "sourceRow": 149,
    "groupId": "耐震診断",
    "label": "昭和56年5月31日以前に新築の工事に着手した建物である場合 › ⑧ 耐震診断結果報告書保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_147",
    "key": "c3_147",
    "sourceRow": 150,
    "groupId": "耐震診断",
    "label": "結果報告書の記載中、新耐震の適合性を証する記載",
    "kind": "text"
  },
  {
    "id": "c3_148",
    "key": "c3_148",
    "sourceRow": 151,
    "groupId": "耐震診断",
    "label": "1-1．耐震等級の区分",
    "kind": "text"
  },
  {
    "id": "c3_149",
    "key": "c3_149",
    "sourceRow": 152,
    "groupId": "耐震診断",
    "label": "昭和56年5月31日以前に新築の工事に着手した建物である場合 › ⑩ 既存住宅売買瑕疵保険の付保証明書保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_150",
    "key": "c3_150",
    "sourceRow": 153,
    "groupId": "耐震診断",
    "label": "昭和56年5月31日以前に新築の工事に着手した建物である場合 › ⑪ 耐震基準適合証明書保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_151",
    "key": "c3_151",
    "sourceRow": 154,
    "groupId": "耐震診断",
    "label": "昭和56年5月31日以前に新築の工事に着手した建物である場合 › ⑫ その他",
    "kind": "textarea"
  },
  {
    "id": "c3_152",
    "key": "c3_152",
    "sourceRow": 155,
    "groupId": "耐震診断",
    "label": "保存の状況等",
    "kind": "text"
  },
  {
    "id": "c3_153",
    "key": "c3_153",
    "sourceRow": 156,
    "groupId": "耐震診断",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_154",
    "key": "c3_154",
    "sourceRow": 157,
    "groupId": "ライフライン",
    "label": "直ちに利用可能な施設",
    "kind": "boolean"
  },
  {
    "id": "c3_155",
    "key": "c3_155",
    "sourceRow": 158,
    "groupId": "ライフライン",
    "label": "整備予定",
    "kind": "boolean"
  },
  {
    "id": "c3_156",
    "key": "c3_156",
    "sourceRow": 159,
    "groupId": "ライフライン",
    "label": "負担金予定額",
    "kind": "number"
  },
  {
    "id": "c3_157",
    "key": "c3_157",
    "sourceRow": 160,
    "groupId": "ライフライン",
    "label": "直ちに利用可能な施設",
    "kind": "boolean"
  },
  {
    "id": "c3_158",
    "key": "c3_158",
    "sourceRow": 161,
    "groupId": "ライフライン",
    "label": "都市ガス・プロパンガス・ガス引込無し",
    "kind": "text"
  },
  {
    "id": "c3_159",
    "key": "c3_159",
    "sourceRow": 162,
    "groupId": "ライフライン",
    "label": "ガス供給会社",
    "kind": "textarea"
  },
  {
    "id": "c3_160",
    "key": "c3_160",
    "sourceRow": 163,
    "groupId": "ライフライン",
    "label": "整備予定",
    "kind": "boolean"
  },
  {
    "id": "c3_161",
    "key": "c3_161",
    "sourceRow": 164,
    "groupId": "ライフライン",
    "label": "負担金予定額",
    "kind": "number"
  },
  {
    "id": "c3_162",
    "key": "c3_162",
    "sourceRow": 165,
    "groupId": "ライフライン",
    "label": "ガスの敷地内配管等設備の所有権又は使用権が、区分所有者以外の第三者にある場合",
    "kind": "boolean"
  },
  {
    "id": "c3_163",
    "key": "c3_163",
    "sourceRow": 166,
    "groupId": "ライフライン",
    "label": "直ちに利用可能な施設〔電気の有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_164",
    "key": "c3_164",
    "sourceRow": 167,
    "groupId": "ライフライン",
    "label": "小売電気事業者",
    "kind": "text"
  },
  {
    "id": "c3_165",
    "key": "c3_165",
    "sourceRow": 168,
    "groupId": "ライフライン",
    "label": "小売電気事業者の変更可否",
    "kind": "boolean"
  },
  {
    "id": "c3_166",
    "key": "c3_166",
    "sourceRow": 169,
    "groupId": "ライフライン",
    "label": "整備予定",
    "kind": "boolean"
  },
  {
    "id": "c3_167",
    "key": "c3_167",
    "sourceRow": 170,
    "groupId": "ライフライン",
    "label": "負担金予定額",
    "kind": "number"
  },
  {
    "id": "c3_168",
    "key": "c3_168",
    "sourceRow": 171,
    "groupId": "ライフライン",
    "label": "直ちに利用可能な施設",
    "kind": "boolean"
  },
  {
    "id": "c3_169",
    "key": "c3_169",
    "sourceRow": 172,
    "groupId": "ライフライン",
    "label": "整備予定",
    "kind": "boolean"
  },
  {
    "id": "c3_170",
    "key": "c3_170",
    "sourceRow": 173,
    "groupId": "ライフライン",
    "label": "負担金予定額",
    "kind": "number"
  },
  {
    "id": "c3_171",
    "key": "c3_171",
    "sourceRow": 174,
    "groupId": "ライフライン",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_022",
    "key": "c3_022",
    "sourceRow": 175,
    "groupId": "完成_未完成",
    "label": "本物件は未完成物件等に〔該当するか〕",
    "kind": "boolean",
    "duplicateOf": "c3_022"
  },
  {
    "id": "c3_173",
    "key": "c3_173",
    "sourceRow": 176,
    "groupId": "共有部分",
    "label": "所有権以外の場合",
    "kind": "boolean"
  },
  {
    "id": "c3_174",
    "key": "c3_174",
    "sourceRow": 177,
    "groupId": "共有部分",
    "label": "〔規約等の定めの有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_175",
    "key": "c3_175",
    "sourceRow": 178,
    "groupId": "共有部分",
    "label": "共用部分（別添規約等 第　条）",
    "kind": "text"
  },
  {
    "id": "c3_176",
    "key": "c3_176",
    "sourceRow": 179,
    "groupId": "共有部分",
    "label": "共用部分持分の割合",
    "kind": "number"
  },
  {
    "id": "c3_177",
    "key": "c3_177",
    "sourceRow": 180,
    "groupId": "共有部分",
    "label": "その他（規約の定めによる）",
    "kind": "textarea"
  },
  {
    "id": "c3_178",
    "key": "c3_178",
    "sourceRow": 181,
    "groupId": "専有部分",
    "label": "〔規約等の定めの有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_179",
    "key": "c3_179",
    "sourceRow": 182,
    "groupId": "専有部分",
    "label": "用途制限",
    "kind": "text"
  },
  {
    "id": "c3_180",
    "key": "c3_180",
    "sourceRow": 183,
    "groupId": "専有部分",
    "label": "別添規約等 第　条",
    "kind": "text"
  },
  {
    "id": "c3_181",
    "key": "c3_181",
    "sourceRow": 184,
    "groupId": "専有部分",
    "label": "ペットの飼育",
    "kind": "text"
  },
  {
    "id": "c3_182",
    "key": "c3_182",
    "sourceRow": 185,
    "groupId": "専有部分",
    "label": "ピアノの使用",
    "kind": "text"
  },
  {
    "id": "c3_183",
    "key": "c3_183",
    "sourceRow": 186,
    "groupId": "専有部分",
    "label": "フローリング貼替工事",
    "kind": "text"
  },
  {
    "id": "c3_184",
    "key": "c3_184",
    "sourceRow": 187,
    "groupId": "専有部分",
    "label": "その他",
    "kind": "textarea"
  },
  {
    "id": "c3_185",
    "key": "c3_185",
    "sourceRow": 188,
    "groupId": "専用使用権",
    "label": "有無",
    "kind": "boolean"
  },
  {
    "id": "c3_186",
    "key": "c3_186",
    "sourceRow": 189,
    "groupId": "専用使用権",
    "label": "別添規約等 第　条",
    "kind": "text"
  },
  {
    "id": "c3_187",
    "key": "c3_187",
    "sourceRow": 190,
    "groupId": "専用使用権",
    "label": "専用使用権内容",
    "kind": "textarea"
  },
  {
    "id": "c3_188",
    "key": "c3_188",
    "sourceRow": 191,
    "groupId": "専用使用権",
    "label": "専用使用なしうる者の範囲",
    "kind": "textarea"
  },
  {
    "id": "c3_189",
    "key": "c3_189",
    "sourceRow": 192,
    "groupId": "専用使用権",
    "label": "帰属先",
    "kind": "textarea"
  },
  {
    "id": "c3_190",
    "key": "c3_190",
    "sourceRow": 193,
    "groupId": "専用使用権",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_191",
    "key": "c3_191",
    "sourceRow": 194,
    "groupId": "月額費用",
    "label": "有者が負担すべき費用を特定の者にのみ減免する旨の規約等の定め　有無",
    "kind": "boolean"
  },
  {
    "id": "c3_192",
    "key": "c3_192",
    "sourceRow": 195,
    "groupId": "月額費用",
    "label": "別添規約等 第　条",
    "kind": "text"
  },
  {
    "id": "c3_193",
    "key": "c3_193",
    "sourceRow": 196,
    "groupId": "月額費用",
    "label": "計画修繕積立金制度　有無",
    "kind": "boolean"
  },
  {
    "id": "c3_194",
    "key": "c3_194",
    "sourceRow": 197,
    "groupId": "月額費用",
    "label": "別添規約等 第　条",
    "kind": "text"
  },
  {
    "id": "c3_195",
    "key": "c3_195",
    "sourceRow": 198,
    "groupId": "月額費用",
    "label": "月額",
    "kind": "number"
  },
  {
    "id": "c3_196",
    "key": "c3_196",
    "sourceRow": 199,
    "groupId": "月額費用",
    "label": "計画修繕積立金の預金名義人",
    "kind": "textarea"
  },
  {
    "id": "c3_197",
    "key": "c3_197",
    "sourceRow": 200,
    "groupId": "月額費用",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_198",
    "key": "c3_198",
    "sourceRow": 201,
    "groupId": "月額費用",
    "label": "通常の管理費　月額",
    "kind": "number"
  },
  {
    "id": "c3_199",
    "key": "c3_199",
    "sourceRow": 202,
    "groupId": "月額費用",
    "label": "令和　年　月　日現在〔月額〕",
    "kind": "number"
  },
  {
    "id": "c3_200",
    "key": "c3_200",
    "sourceRow": 203,
    "groupId": "月額費用",
    "label": "備考",
    "kind": "textarea"
  },
  {
    "id": "c3_201",
    "key": "c3_201",
    "sourceRow": 204,
    "groupId": "管理の委託先",
    "label": "管理の形態",
    "kind": "text"
  },
  {
    "id": "c3_202",
    "key": "c3_202",
    "sourceRow": 205,
    "groupId": "管理の委託先",
    "label": "管理組合の名称",
    "kind": "textarea"
  },
  {
    "id": "c3_203",
    "key": "c3_203",
    "sourceRow": 206,
    "groupId": "管理の委託先",
    "label": "管理会社（商号又は名称）",
    "kind": "textarea"
  },
  {
    "id": "c3_204",
    "key": "c3_204",
    "sourceRow": 207,
    "groupId": "管理の委託先",
    "label": "住所（主たる事務所の所在地）",
    "kind": "textarea"
  },
  {
    "id": "c3_205",
    "key": "c3_205",
    "sourceRow": 208,
    "groupId": "管理の委託先",
    "label": "TEL",
    "kind": "textarea"
  },
  {
    "id": "c3_206",
    "key": "c3_206",
    "sourceRow": 209,
    "groupId": "管理の委託先",
    "label": "「マンションの管理の適正化の推進に関する法律」による登録番号",
    "kind": "textarea"
  },
  {
    "id": "c3_207",
    "key": "c3_207",
    "sourceRow": 210,
    "groupId": "管理の委託先",
    "label": "管理者等が管理組合から委託を受けて管理事務を行うマンション管理業者である（管理業者管理者方式である）か否か",
    "kind": "boolean"
  },
  {
    "id": "c3_208",
    "key": "c3_208",
    "sourceRow": 211,
    "groupId": "管理の委託先",
    "label": "建物の維持修繕の実施状況の記録・共用部〔記録の有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_209",
    "key": "c3_209",
    "sourceRow": 212,
    "groupId": "管理の委託先",
    "label": "〔記録内容〕",
    "kind": "textarea"
  },
  {
    "id": "c3_210",
    "key": "c3_210",
    "sourceRow": 213,
    "groupId": "管理の委託先",
    "label": "建物の維持修繕の実施状況の記録・専有部〔記録の有無〕",
    "kind": "boolean"
  },
  {
    "id": "c3_211",
    "key": "c3_211",
    "sourceRow": 214,
    "groupId": "管理の委託先",
    "label": "〔記録内容〕",
    "kind": "textarea"
  }
] as const;

export const PROPERTY_BUSINESS_FIELD_COUNT = 211;
export const PROPERTY_BUSINESS_GROUP_COUNT = 23;

export function emptyPropertyBusinessFields(): Record<string, string> {
  return Object.fromEntries(PROPERTY_BUSINESS_FIELDS.filter((field) => !field.legacyKey && !field.duplicateOf).map((field) => [field.key, ""]));
}

/**
 * Detail text belongs to the same source field but needs a reversible key so
 * checkbox/select facts and the handwritten follow-up text cannot overwrite
 * each other.  The suffix is deliberately mechanical and stable across UI
 * labels/locales.
 */
export function propertyBusinessFieldDetailKey(fieldOrKey: PropertyBusinessField | string): string {
  return `${typeof fieldOrKey === "string" ? fieldOrKey : fieldOrKey.key}__detail`;
}

export function propertyBusinessFieldDetailValue(field: PropertyBusinessField, values: Record<string, string>): string {
  return values[propertyBusinessFieldDetailKey(field)] ?? "";
}

export function normalizePropertyBusinessFields(value: unknown): Record<string, string> {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const allowed = new Set(PROPERTY_BUSINESS_FIELDS.map((field) => field.key));
  return Object.fromEntries(Object.entries(source).filter(([key, item]) => {
    const baseKey = key.endsWith("__detail") ? key.slice(0, -"__detail".length) : key;
    return (allowed.has(key) || allowed.has(baseKey)) && typeof item === "string";
  }).map(([key, item]) => [key, item as string]));
}

export function propertyBusinessFieldValue(field: PropertyBusinessField, values: Record<string, string>, legacy: { name: string; roomNumber: string; address: string; sizeSqm: string }): string {
  if (field.legacyKey) return legacy[field.legacyKey];
  return values[field.key] ?? "";
}
