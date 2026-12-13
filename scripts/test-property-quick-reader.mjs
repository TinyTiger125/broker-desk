import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import ts from "typescript";

function load(name, deps = {}) {
  const file = "src/lib/" + name + ".ts";
  const mod = new Module(file);
  mod.require = (key) => {
    assert(key in deps, key);
    return deps[key];
  };
  const js = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  mod._compile(js.outputText, file);
  return mod.exports;
}

const policy = load("property-quick-fields");
const tables = load("property-quick-tables");
const suggestions = load("property-quick-suggestions");
const extended = load("property-quick-extended", {
  "@/lib/property-quick-fields": policy,
  "@/lib/property-quick-suggestions": suggestions,
});
const spread = load("property-quick-spread", {"@/lib/property-quick-tables":tables});
const { collectQuickFacts, classifyPropertyTemplate } = load("property-quick-reader", {
  "@/lib/object-reader-contract": { OBJECT_READER_MAX_PAGES: 64 },
  "@/lib/property-quick-fields": policy,
  "@/lib/property-quick-tables": tables,
  "@/lib/property-quick-extended": extended,
  "@/lib/property-quick-spread": spread,
});
assert.equal(policy.QUICK_CHECK_KEYS.size, 10);
assert.equal(policy.QUICK_MANUAL_KEYS.size, 11);
assert.equal(
  [policy.QUICK_AUTO_KEYS, policy.QUICK_CHECK_KEYS, policy.QUICK_MANUAL_KEYS].reduce(
    (total, keys) => total + keys.size,
    0,
  ),
  120,
);
assert.equal(
  new Set([policy.QUICK_AUTO_KEYS, policy.QUICK_CHECK_KEYS, policy.QUICK_MANUAL_KEYS].flatMap((keys) => [...keys]))
    .size,
  120,
);
const name = "物件名：山の手ハウス 302号室";
const hints = collectQuickFacts([
  ["所在地 会社所在地", "駐車場整備地区"],
  ["一棟の建物の表示", "所在 対象建物", "専有部分の建物の表示", "駐車場 月額 5000円"],
]).evidence;
assert.equal(hints.c3_006.pageNumber, 2);
assert.equal(hints.c3_190.pageNumber, 2);
const header = "公道・私道の別 接道方向 幅員 接道の長さ";
const { facts } = collectQuickFacts([
  [name],
  [
    "一棟の建物の表示",
    "名称 山の手ハウス 302号室",
    "専有部分の建物の表示",
    "床面積　壁芯 47.80 ㎡ 登記簿 41.23 ㎡",
    "計画修繕積立金制度 ☑有 □無",
    "道路斜線制限 □有 ✓無",
    "飲用水 ☑ 井戸",
    "敷地権の割合 7/90",
    "私道負担 持分 90分の7",
    header,
    "2 私道 西側 約6.5m 10.123m",
    "1 公道 東側 7.2m 12.0m",
    "3 私道 西側 4.6m 5.7m",
    "4 公道 南側 4.3m",
  ],
]);
const values = (key) => facts.filter((f) => f.fieldKey === key).map((f) => f.value);
assert.deepEqual(values("c3_065"), ["無"]);
assert.deepEqual(values("c3_016"), ["47.80"]);
assert.deepEqual(values("c3_017"), ["41.23"]);
assert.deepEqual(values("c3_080"), ["6.5", "7.2", "4.6"]);
assert.deepEqual(values("c3_081"), ["10.123", "12.0", "5.7"]);
assert.equal(new Set(facts.filter((f) => f.sourceRow).map((f) => f.sourceRow.rowKey)).size, 3);
assert(facts.some((f) => f.fieldKey === "c3_193" && f.uncertainty === "clear"));
assert(facts.some((f) => f.fieldKey === "c3_001" && f.uncertainty === "clear"));
assert(facts.every((f) => !policy.QUICK_MANUAL_KEYS.has(f.fieldKey)));
for (const page of [
  [name, "物件名：山の手ハウス 303号室"],
  [name, "物件名：別のハウス 302号室"],
  ["地上 9 階建 延床面積 3256.92 ㎡"],
  [name, "住居表示 横浜市青葉区一丁目", "住居表示 横浜市青葉区二丁目"],
])
  assert(collectQuickFacts([page]).facts.every((f) => f.uncertainty !== "clear"));
const ambiguous = collectQuickFacts([
  [
    name,
    "私道 東側 5.0m 12.4m",
    "用途地域 ☑商業地域 ☑近隣商業地域",
    "建蔽率 60% 80%",
    "容積率 400%",
    "月額 5,000 円",
    "駐車場",
    "道路斜線制限 □ 有 □ 無",
  ],
]);
assert(ambiguous.facts.every((f) => ["c3_001", "c3_004"].includes(f.fieldKey)));
const clear = (...lines) =>
  collectQuickFacts([[name, ...lines]])
    .facts.filter((f) => f.uncertainty === "clear" && !["c3_001", "c3_004"].includes(f.fieldKey))
    .map((f) => [f.fieldKey, f.value]);
assert.deepEqual(clear("道路斜線制限 ☑ 有 ☑ 無", "北側斜線制限 □ 有 □ 無", "参考 隣地斜線制限 ☑有 □無"), []);
assert.deepEqual(clear("道路斜線制限 ☑ 有 □ 無", "道路斜線制限 □ 有 ☑ 無"), []);
assert.deepEqual(
  clear("石綿使用調査の内容", "石綿使用調査結果の記録の有無 □有 □無 ☑不明", "分析実施日：平成5年3月1日"),
  [["c3_124", "不明"]],
);
assert.deepEqual(
  clear("石綿使用調査の内容", "石綿使用調査結果の記録の有無 ☑有 □無 □不明", "分析実施日：令和5年1月8日"),
  [
    ["c3_124", "有"],
    ["c3_126", "令和5年1月8日"],
  ],
);
assert.deepEqual(clear("管理の形態 □全部委託管理 ☑一部委託管理 □自主管理"), [["c3_201", "一部委託管理"]]);
assert.deepEqual(clear("管理の形態 ☑全部委託管理 ☑一部委託管理 □自主管理"), []);
assert.deepEqual(clear("対象不動産に含まれる私道に関する負担の内容", "負担面積 ☑有 □無 (持分 90分の7)"), [
  ["c3_103", "有"],
  ["c3_105", "90分の7"],
]);
for (const fraction of ["1/0", "0/2", "3/2", "1分の3", "2/5/6", "1/2%"]) assert(!tables.validFraction(fraction));
assert(tables.validFraction("3/10") && tables.validFraction("10分の3"));
const cell = (x, text, width = 10) => ({ x, text, width });
const readTable = (rows) => {
  const grid = [[cell(0, name)], ...rows];
  const data = collectQuickFacts([grid.map((r) => r.map((c) => c.text).join(" "))], [grid]);
  return Object.fromEntries(
    data.facts
      .filter((f) => f.uncertainty === "clear" && !["c3_001", "c3_004"].includes(f.fieldKey))
      .map((f) => [f.fieldKey, f.value]),
  );
};
const maps = [
  [cell(50, "高潮"), cell(150, "洪水"), cell(250, "雨水出水(内水)")],
  [cell(0, "水害ハザードマップの有無")],
  [cell(35, "□有"), cell(65, "☑無"), cell(135, "☑有"), cell(165, "□無"), cell(235, "☑有"), cell(265, "□無")],
  [cell(30, "別紙「各種ハザードマップ」を参照。", 165)],
];
assert.deepEqual(readTable(maps), { c3_119: "無", c3_113: "有", c3_116: "有" });
maps[2][0].text = "☑有";
assert.deepEqual(readTable(maps), {});
maps[2][1].text = "□無";
assert.equal(Object.keys(readTable(maps)).length, 6);
maps[3][0].width = 50;
assert.equal(Object.keys(readTable(maps)).length, 3);
maps[2][1].x = 130;
assert.deepEqual(readTable(maps), {});
maps[2].pop();
assert.deepEqual(readTable(maps), {});
const plan = cell(215, "☑有□無", 30);
const utilities = [
  [cell(100, "直ちに利用可能な施設", 80), cell(240, "整備予定・負担金", 70), cell(400, "備考")],
  [cell(90, "□公営水道☑私営水道"), plan],
  [cell(20, "飲用水")],
  [cell(90, "□井戸")],
  [cell(90, "一括受電方式：□有☑無"), plan],
  [cell(340, "円")],
  [cell(20, "電気")],
  [cell(90, "□都市ガス☑個別プロパン"), plan],
  [cell(20, "ガス")],
  [cell(90, "□集中プロパン□無")],
  [cell(90, "□公共下水□個別浄化槽"), plan],
  [cell(20, "排水"), cell(90, "☑集中浄化槽")],
  [cell(90, "□")],
];
assert.deepEqual(readTable(utilities), { c3_154: "私営水道", c3_157: "個別プロパン", c3_168: "集中浄化槽" });
utilities[3][0].text = "☑井戸";
assert(!readTable(utilities).c3_154);
utilities[7][0].text = "☑都市ガス□個別プロパン";
assert.equal(readTable(utilities).c3_158, "都市ガス");
utilities[1].pop();
assert.deepEqual(readTable(utilities), {});
const balcony = [
  [cell(0, "対象不動産に付随する専用使用権")],
  [cell(0, "使用部分、面積")],
  [cell(0, "バルコニー 面積8.2㎥")],
];
assert.deepEqual(readTable(balcony), {});
balcony[2][0].text = "バルコニー 面積8.2㎡";
assert.equal(readTable(balcony).c3_019, "8.2");
// Deliberately change the order, direction, measurement and article number.
const roadTable = [
  [
    cell(0, "公道・私道の別"),
    cell(75, "接道方向"),
    cell(120, "幅員"),
    cell(175, "接道の長さ"),
    cell(240, "左記道路幅員"),
  ],
  [
    cell(
      240,
      "本物件西側道路は、建築基準法第42条2項に定める道路であり、道路中心線から水平距離3mに後退した線が道路境界線とみなされます。",
    ),
  ],
  [cell(20, "1公道西側7.0m12.0m")],
  [cell(20, "2私道東側8.0m13.0m")],
  [cell(20, "道路位置指定")],
];
const tableFacts = (rows) => {
  const g = [[cell(0, name)], ...rows];
  return collectQuickFacts([g.map((r) => r.map((c) => c.text).join(" "))], [g]).facts;
};
const west = tableFacts(roadTable);
const bound = (key) => west.find((f) => f.fieldKey === key);
assert.equal(bound("c3_084").value, "3");
assert.equal(bound("c3_084").uncertainty, "clear");
assert.equal(bound("c3_079").uncertainty, "unclear");
assert.deepEqual(bound("c3_084").sourceRow, bound("c3_079").sourceRow);
assert.equal(bound("c3_084").sourceRow.label, "接道1 西側");
roadTable[3][0].text = "2私道西側8.0m13.0m";
assert(!tableFacts(roadTable).some((f) => ["c3_079", "c3_084"].includes(f.fieldKey)));
const check = (...lines) =>
  tableFacts(lines.map((s) => [cell(0, s)]))
    .filter((f) => !["c3_001", "c3_004"].includes(f.fieldKey))
    .map((f) => [f.fieldKey, f.value, f.uncertainty]);
const periodic = "定期調査報告の対象である場合☑該当□非該当";
assert.deepEqual(check(periodic, "定期調査報告書☑有□無"), [
  ["c3_144", "有", "clear"],
  ["c3_144__detail", "定期調査報告の対象：該当", "clear"],
]);
assert.deepEqual(check(periodic, "定期調査報告書☑有☑無"), []);
assert.deepEqual(check("管理規約", "共用部分の持分の割合☑専有部分の床面積の割合による□18条参照"), [
  ["c3_176", "専有部分の床面積の割合による", "clear"],
  ["c3_176__detail", "管理規約18条参照", "clear"],
]);
assert.deepEqual(
  check("☑都市計画区域(□市街化区域☑市街化調整区域□区域区分のされていない区域)", "区域区分", "□都市計画区域外"),
  [
    ["c3_055", "市街化調整区域", "clear"],
    ["c3_055__detail", "都市計画区域", "clear"],
  ],
);
assert.deepEqual(
  check("☑都市計画区域(☑市街化区域☑市街化調整区域□区域区分のされていない区域)", "区域区分", "□都市計画区域外"),
  [],
);
assert(collectQuickFacts([[name], []]).facts.every((f) => f.uncertainty !== "clear"));
const fee = [
  "(2)通常の管理費用の額",
  "月額",
  "通常の管理費",
  "滞納の有無",
  "水道料：別途 請求先：本人 空室時の負担：無（令和4年1月8日管理会社へ",
  "口頭確認）",
  "(3)管理組合全体",
];
assert.deepEqual(check(...fee), [["c3_200", fee[4] + fee[5], "clear"]]);
fee.splice(5, 1);
assert.deepEqual(check(...fee), []);
const district = "☑都市計画区域(☑市街化区域□市街化調整区域□区域区分のされていない区域)";
assert.deepEqual(check(district, "区域区分", "☑都市計画区域外"), []);
assert.deepEqual(check(district, "区域区分", "□都市計画区域外", "区域区分"), []);
assert.deepEqual(check(periodic, "定期調査報告書☑有□無", periodic, "定期調査報告書□有☑無"), []);
assert.deepEqual(check("管理規約", "共用部分の持分の割合☑専有部分の床面積の割合による☑18条参照"), []);
const ordinance = [
  "9地方公共団体の条例等による制限",
  "その他、地方公共団体等による制限を受ける場合があります。詳細は、",
  "別紙「地方公共団体の条例等による制限関係資料」をご参照ください。",
];
assert.deepEqual(check(...ordinance), [["c3_073__detail", ordinance.slice(1).join(""), "clear"]]);
assert.deepEqual(check(...ordinance.slice(0, 2)), []);
assert.deepEqual(check(...ordinance, ...ordinance), []);
const special = [
  "一棟の専用使用権について",
  "名称専用使用をなしうる者専用使用料の有無とその帰属先備考",
  "管理規約別表第7参照",
  "(注)1.使用の範囲",
];
assert.deepEqual(check(...special), [["c3_186", special[2], "clear"]]);
special.splice(2, 0, "管理規約別表第8参照");
assert.deepEqual(check(...special), []);
const land = [
  "(2)土地(借地権の場合)",
  "地番",
  ["住所", "敷地権につき建物と一体"],
  "名義人",
  ["氏名", "敷地権につき建物と一体"],
  "敷地権につき建物と一体",
  "甲",
  "区",
  "所有権にか",
  "かる権利に",
  "関する事項",
  "敷地権につき建物と一体",
  "乙",
];
const landPrompts = () =>
  tableFacts(land.map((row) => [row].flat().map((text, i) => cell(70 * i, text)))).filter((f) =>
    policy.QUICK_LAND_NOTE_KEYS.has(f.fieldKey),
  );
assert.deepEqual(
  landPrompts().map((f) => f.uncertainty),
  ["unclear", "unclear"],
);
land[2][1] = "別紙参照";
assert.deepEqual(landPrompts(), []);
console.log(
  "PASS quick reader: property identity, matched roads, ownership, table geometry, units, linked suggestions, incomplete evidence and abstention.",
);

// One standardized condo form with several different contents, never a
// fingerprint, a production document or a list of property-specific answers.
const form = [
  ["区分所有建物重要事項説明書", "物件名： 青葉台2 1102号室"],
  ["A.不動産の表示", "1.一棟の建物の表示", "名 称 青葉台2 1102号室", "専有部分の建物の表示",
    "床面積 11階部分 登記簿 ㎡ 壁芯 55.15㎡", "符号 所在および地番 地目 地積（登記）㎡ 権利の種類 敷地権の割合",
    "1 青葉町1番 宅地 1,245.30 所有権 208／100,000", "合計1245.30"],
  ["1.登記簿に記録された事項", "公道・私道の別 接道方向 幅員 接道の長さ"],
  ["直ちに利用可能な施設 整備予定・負担金 備考", "(9)管理組合の名称および管理の委託先"],
];
assert.equal(classifyPropertyTemplate(form), "condo");
assert.equal(classifyPropertyTemplate([...form, []]), "noText");
assert.equal(classifyPropertyTemplate([...form, ...form]), "identity");
assert.equal(classifyPropertyTemplate(form.slice(1)), "unsupported");
const changed = (before, after) => form.map((page) => page.map((s) => s.replace(before, after)));
assert.equal(classifyPropertyTemplate(changed("称 青葉台2 1102", "称 青葉台2 201")), "identity");
assert.equal(classifyPropertyTemplate(changed("青葉台2 1102号室", "青葉台2")), "identity");
assert.equal(classifyPropertyTemplate(changed("青葉台2 1102号室", "711号室")), "identity");
const extracted = (pages) => Object.fromEntries(collectQuickFacts(pages).facts
  .filter((f) => f.uncertainty === "clear").map((f) => [f.fieldKey, f.value]));
const example = extracted(form);
assert.equal(example.c3_001, "青葉台2");
assert.equal(example.c3_004, "1102号室");
assert.equal(example.c3_003, "11");
assert.equal(example.c3_016, "55.15");
assert.equal(example.c3_017, undefined);
assert.equal(example.c3_029, "208/100000");
for (const share of ["／", "100／", "／125", "12／0", "8／6", "99／1,00"]) {
  const trial = extracted(changed("208／100,000", share));
  assert.equal(trial.c3_029, undefined);
  assert.equal(trial.c3_027, "1245.30");
}
assert.equal(extracted(changed("合計1245.30", "合計1245.31")).c3_027, undefined);
console.log("PASS condo form: identity, room boundary, blank inputs, formatted parcels and share.");

// Exercise the actual server dependency graph, including the dynamically
// loaded PDF.js worker and native canvas binding, without real personal data.
const { PDFDocument } = await import("pdf-lib");
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const fixture = await PDFDocument.create();
fixture.addPage().drawText("UNIT 410");
const task = getDocument({ data: await fixture.save(), verbosity: 0, useSystemFonts: false });
try {
  const doc = await task.promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  assert(content.items.some((item) => item.str === "UNIT 410"));
} finally {
  await task.destroy();
}
console.log("PASS PDF.js runtime: generated text PDF and worker.");
// No customer data. Paired sheets have overlapping baselines, opposing
// directions and different data from the original regression sample.
const sheetPages = [
  [
    "A 不動産の表示",
    "架空テスト棟",
    "建物の名称",
    "棟4階402号室",
    ["住居表示", "架空県試験町一丁目"],
    "家屋番号見本町6番の402建物の名称402",
    "床面積(登記簿)4階部分25.3㎡(壁芯)28.4㎡",
  ],
  ["1.登記記録に記録された事項"],
  ["2.都市計画法、建築基準法等の法令に基づく制限の概要", "建築面積の敷地面積に対する割合の限度(建ぺい率)指定60%"],
  [
    "⑤敷地等と道路との関係",
    "公道・私道の別 接道方向 幅員 接道の長さ",
    "1□公道・☑私道 西側 5.6m 8.3m",
    "2☑公道・□私道 南側 4.7m 18.8m",
    "道路位置指定",
  ],
  ["3.私道に関する負担等に関する事項"],
  ["4.飲用水・電気・ガスの供給施設および排水施設の整備状況"],
  ["6.一棟の建物またはその敷地に関する権利"],
  ["(4)専用使用権に関する規約等の定め"],
  ["(7)通常の管理費用の額", "月額金12,345円(2026年6月1日現在)", "通常の管理費", "滞納額 金55,000円"],
  ["8.建物の建築および維持保全の状況に関する書類"],
  ["11.石綿使用調査の内容", "石綿使用調査結果の記録の有無(☑有・□無)"],
  ["取引条件"],
];
function spreadExample(changes = []) {
  const pages = structuredClone(sheetPages);
  for (const [p, r, value] of changes) pages[p][r] = value;
  const sheets = Array.from({ length: 6 }, (_, i) => ({
    width: 1200,
    height: 850,
    pageNumber: i + 1,
    cells: [0, 1].flatMap((side) =>
      ["一般仲介用・区分所有建物（敷地権） <重.No.3>", ...pages[2 * i + side]].flatMap((row, j) =>
        [row].flat().map((text, k) => ({ text, x: 600 * side + 35 + k * 90, y: 800 - 15 * j, width: 70 })),
      ),
    ),
  }));
  return spread.readSpread(
    sheets,
    sheets.map(() => []),
  );
}
const newer = spreadExample();
assert.equal(newer.template, "condo");
const newFields = Object.fromEntries(newer.facts.map((f) => [f.fieldKey, f.value]));
assert.equal(newFields.c3_016, "28.4");
assert.equal(newFields.c3_017, "25.3");
assert.equal(newFields.c3_061, "60");
assert.equal(newFields.c3_198, "12345");
assert.equal(newFields.c3_124, "有");
for (const [i, expected] of [
  ["row-3", ["西側", "私道", "5.6", "8.3"]],
  ["row-4", ["南側", "公道", "4.7", "18.8"]],
]) {
  const line = newer.facts.filter((f) => f.sourceRow?.id === i);
  assert.deepEqual(
    line.map((f) => f.value),
    expected,
  );
  assert(line.every((f) => f.pageNumber === 2 && f.sourceText.startsWith("【右】")));
}
assert.equal(spreadExample([[0, 3, "棟4階499号室"]]).facts.length, 0);
assert.equal(spreadExample([[4, 0, "別様式"]]).facts.length, 0);
assert.equal(spreadExample([[11, 0, "A 不動産の表示"]]).facts.length, 0);
for (const row of ["1□公道・□私道 西側 5.6m 8.3m", "1☑公道・☑私道 西側 5.6m 8.3m", "1□公道・☑私道 西側 8.3m"]) {
  const picked = spreadExample([[3, 2, row]]).facts.filter((f) => f.sourceRow);
  assert.equal(picked.length, 4);
  assert.equal(picked[0].value, "南側");
}
assert(!spreadExample([[10, 1, "石綿使用調査結果の記録の有無(☑有・☑無)"]]).facts.some((f) => f.fieldKey === "c3_124"));
const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const graphic = {
  fnArray: [OPS.transform, OPS.constructPath, OPS.constructPath, OPS.constructPath],
  argsArray: [
    [1, 0, 0, -1, 0, 842],
    [OPS.closeStroke, [[0, 10, 20, 1, 19, 20, 1, 19, 29, 1, 10, 29, 4, 4]]],
    [OPS.stroke, [[0, 11, 24, 1, 13, 27]]],
    [OPS.stroke, [[0, 13, 27, 1, 18, 21]]],
  ],
};
assert.equal(spread.vectorBoxes(graphic, OPS, 842)[0].text, "☑");
graphic.fnArray.pop();
assert.equal(spread.vectorBoxes(graphic, OPS, 842)[0].text, "?");
graphic.fnArray.pop();
assert.equal(spread.vectorBoxes(graphic, OPS, 842)[0].text, "□");
assert(policy.isLandNote("敷地権につき 建物と一体"));
assert(!policy.isLandNote("試験 太郎"));
console.log("PASS spread: column isolation, property identity, marks, road binding, fees and abstention");
// Additional spread fields use printed evidence, never cached property values.
const supplements = [
  [0, 7, "符号所在および地番地目地積(登記簿)敷地権の種類敷地権の割合"],
  [0, 8, ["1.", "架空町", "宅地", "333.4", "㎡", "所有権", "1000分の8"]],
  [1, 1, "(2)土地(記録)"],
  [1, 2, "所有権にかかる権利に関する事項(□有・☑無)"],
  [1, 3, "甲区"],
  [1, 4, "建物と一体"],
  [1, 5, "所有権以外の権利に関する事項(□有・☑無)"],
  [5, 1, "☑一括受電方式である"],
  [5, 2, "②電 気"],
  [5, 3, "□一括受電方式でない"],
  [7, 1, "計画修繕積立金制度☑有・□無"],
  [7, 2, "月額金7,000円(2025年3月1日現在)"],
  [7, 3, "修繕積立金"],
  [7, 4, "当該専有部分に係る滞納の有無(☑有・□無:滞納額金500円(2025年4月1日現在))"],
  [7, 5, "金7,700,000円(2025年3月31日現在)"],
  [7, 6, "すでに積立てられている額"],
  [7, 7, "一棟の建物(団地)に係る滞納に関する情報の開示(☑有・□無)"],
  [7, 8, "滞納額金11,500円(2025年4月2日現在)"],
  [8, 3, "通常の管理費当該専有部分に係る滞納の有無(□有・☑無:滞納額金0円(2025年5月1日現在))"],
  [8, 4, "一棟の建物(団地)に係る滞納に関する情報の開示(☑有・□無)"],
  [8, 5, "滞納額金19,500円(2025年5月2日現在)"],
  [10, 1, "石綿使用調査結果の記録の有無(□有・☑無)"],
  [10, 2, "水害ハザードマップの有無洪水(☑有・□無)雨水出水(内水)(☑有・□無)高潮(☑有・□無)"],
  [10, 3, "水害ハザードマップにおける宅地建物の所在地"],
  [10, 4, "別添「試験市水害ハザードマップ」のとおり。"],
  [11, 0, "Ⅳ付属書類"],
  [11, 1, "☑2.区分建物登記事項証明書1部"],
  [11, 2, "□3.土地登記事項証明書ーー部"],
  [11, 3, "☑15.試験市ハザードマップ"],
  [11, 4, "【石綿について】"],
  [11, 5, "本物件には石綿がある可能性がありますが実態は不明です。"],
];
const plusDoc = (...changes) => spreadExample([...supplements, ...changes]);
const plusValues = (...changes) => Object.fromEntries(plusDoc(...changes).facts.map((f) => [f.fieldKey, f.value]));
const plus = plusValues();
assert.equal(plus.c3_050, "建物と一体");
assert.equal(plus.c3_171, "一括受電方式である");
assert(!plus.c3_163 && !plus.c3_165 && !plus.c3_023 && !plus.c3_037 && !plus.c3_131);
const plusEvidence = plusDoc().evidence;
assert(plusEvidence.c3_023 && plusEvidence.c3_037 && plusEvidence.c3_131 && plusEvidence.mapAttachment);
assert.match(
  plus.c3_197,
  /500円（2025年4月1日現在）\n一棟の建物の滞納額：11,500円（2025年4月2日現在）\n積立済額：7,700,000円/u,
);
assert.match(plus.c3_200, /0円（2025年5月1日現在）\n一棟の建物の滞納額：19,500円/u);
assert(!plusValues([8, 4, "一棟の建物(団地)に係る滞納に関する情報の開示(□有・☑無)"]).c3_200);
assert(!plusValues([7, 4, "当該専有部分に係る滞納の有無(□有・☑無:滞納額金500円(2025年4月1日現在))"]).c3_197);
assert(!plusValues([7, 5, "金1,000円(2025年2月30日現在)"]).c3_197);
assert(!plusValues([1, 4, "別紙参照"]).c3_050);
assert(!plusValues([5, 3, "☑一括受電方式でない"]).c3_171);
assert(!plusDoc([10, 1, "石綿使用調査結果の記録の有無(☑有・□無)"]).evidence.c3_131);
const dry = plusValues([10, 2, "水害ハザードマップの有無洪水(□有・☑無)雨水出水(内水)(☑有・□無)高潮(□有・□無)"]);
assert(!dry.c3_114 && dry.c3_117 && !dry.c3_120);
const batch = (keys) =>
  plusDoc()
    .facts.filter((f) => keys.has(f.fieldKey))
    .map((f) => ({ ...f, key: f.fieldKey, fileKey: "one" }));
for (const keys of [policy.QUICK_MAP_NAMES, policy.QUICK_FEE_NOTES]) {
  const items = batch(keys);
  assert(policy.sameTextBatch(items));
  assert(!policy.sameTextBatch(items.slice(1)));
  assert(!policy.sameTextBatch([{ ...items[0], fileKey: "other" }, ...items.slice(1)]));
  assert(!policy.sameTextBatch([{ ...items[0], uncertainty: "conflict" }, ...items.slice(1)]));
}
console.log("PASS spread supplement: registry, power, maps, dates, apartment vs building, manual-only evidence");
