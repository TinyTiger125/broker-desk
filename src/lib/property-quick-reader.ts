import { isSpread, readSpread, vectorBoxes, type Sheet } from "@/lib/property-quick-spread";
import { collectExtendedFacts } from "@/lib/property-quick-extended";
import {
  collectLabelFacts,
  collectTableFacts,
  validFraction,
  type QuickCell,
  type QuickRow,
} from "@/lib/property-quick-tables";
import { OBJECT_READER_MAX_PAGES } from "@/lib/object-reader-contract";
import { QUICK_AUTO_KEYS, QUICK_CHECK_KEYS } from "@/lib/property-quick-fields";

type PrintedRow = { text: string; pageNumber: number; line: number };
type Road = { id: string; label: string; pageNumber: number; tableKey: string; rowKey: string };
export type QuickFact = {
  fieldKey: string;
  value: string;
  pageNumber: number;
  sourceText: string;
  uncertainty: "clear" | "unclear";
  sourceRow?: Road;
};

// Read the room from its own cell before collapsing whitespace. A building
// name may itself end in a digit or a Latin letter.
function unitLabel(text: string) {
  const raw = text.replace(/^(?:物\s*件\s*名|マンション名|名\s*称)\s*[:：]?\s*/u, "").trim();
  const match = /^(.*?)\s+([A-ZＡ-Ｚ0-9０-９-]+号室)$/u.exec(raw);
  const name = (match?.[1] ?? raw).trim();
  if (!name || /号室|所在地|住所|電話|管理組合/u.test(name)) return;
  return { name, room: match?.[2].normalize("NFKC") };
}

const compact = (text: string) => text.normalize("NFKC").replace(/\s+/gu, "");

// Match the printed section sequence, never sample values, filenames or page numbers.
type TemplateMatch = "condo" | "noText" | "unsupported" | "identity";
export function classifyPropertyTemplate(pages: string[][]): TemplateMatch {
  if (pages.some((p) => !p.some((line) => line.trim()))) return "noText";
  const lines = pages.flat();
  const normalized = lines.map(compact);
  const sections = [
    /^区分所有建物重要事項説明書$/u,
    /^A\.不動産の表示$/u,
    /^\d+\.一棟の建物の表示$/u,
    /^専有部分の建物の表示$/u,
    /^符号所在および地番地目地積\(登記\)m2権利の種類敷地権の割合$/u,
    /^\d+\.登記簿に記録された事項/u,
    /^公道・私道の別接道方向幅員接道の長さ/u,
    /^直ちに利用可能な施設整備予定・負担金備考$/u,
    /^\(\d+\)管理組合の名称および管理の委託先$/u,
  ];
  const indices = sections.map((re) => normalized.findIndex((s) => re.test(s)));
  if (indices.some((i, j) => i < 0 || (j > 0 && i <= indices[j - 1]))) return "unsupported";
  if (sections.some((re, j) => normalized.some((s, i) => i !== indices[j] && re.test(s)))) return "identity";
  const [cover, display, building, unit] = indices;
  const readLabel = (start: number, end: number, re: RegExp) => {
    const matches = lines.slice(start + 1, end).filter((line) => re.test(compact(line)));
    return matches.length === 1 ? unitLabel(matches[0]) : undefined;
  };
  const a = readLabel(cover, display, /^物件名/u);
  const b = readLabel(building, unit, /^名称/u);
  if (!a || !b || compact(a.name) !== compact(b.name) || !(a.room || b.room) ||
      (a.room && b.room && a.room !== b.room)) return "identity";
  return "condo";
}

export function collectQuickFacts(pages: string[][], geometry?: QuickCell[][][]) {
  const facts: QuickFact[] = [];
  const documentRows: QuickRow[][] = [];
  const evidence: Record<string, { pageNumber: number; sourceText: string }> = {};
  const anchors = new Set<string>();
  for (const [index, lines] of pages.entries()) {
    const pageNumber = index + 1;
    const rows: QuickRow[] = lines.map((text, line) => ({
      cells: geometry?.[index]?.[line] ?? [],
      text,
      line,
      pageNumber,
      s: text.normalize("NFKC").replace(/\s+/gu, ""),
    }));
    function add(id: number, value: string | undefined, row: PrintedRow, road?: Road) {
      const fieldKey = "c3_" + String(id).padStart(3, "0");
      if (!value || value.length > 160 || /[□☑☐✔✓]|^-+$|^(?:未定|なし|空欄)$/u.test(value)) return;
      if (value === "不明" && id !== 124) return;
      if (value.startsWith("別紙") && ![114, 117, 120, 209].includes(id)) return;
      if (!QUICK_AUTO_KEYS.has(fieldKey) && !QUICK_CHECK_KEYS.has(fieldKey)) return;
      facts.push({
        fieldKey,
        value,
        pageNumber,
        sourceText: row.text.slice(0, 500),
        uncertainty: QUICK_AUTO_KEYS.has(fieldKey) && ![38, 39].includes(id) ? "clear" : "unclear",
        sourceRow: road,
      });
    }
    documentRows.push(rows);
    collectLabelFacts(rows, add);
    if (geometry) collectTableFacts(rows, add);
    const all = rows.map((r) => r.s).join("\n");
    const propertyPage = /一棟の建物の表示|専有部分の建物の表示|(?:^|\n)(?:物件名|マンション名).+/u.test(all);
    const management = /管理組合の名称.*管理の委託先|管理委託先所在/u.test(all);
    const zones = [
      ...all.matchAll(
        /[☑✔✓](第[12]種(?:低層住居専用|中高層住居専用|住居)地域|(?:近隣商業|商業|準住居|田園住居|準工業|工業専用|工業)地域)/gu,
      ),
    ];
    let section = "";
    let roadNumber = 0;
    for (const row of rows) {
      const { s, line } = row;
      const before = rows
        .slice(Math.max(0, line - 3), line)
        .map((r) => r.s)
        .join("\n");
      const next = rows[line + 1]?.s ?? "";
      const nearby = (count: number) => ({
        ...row,
        text: rows
          .slice(Math.max(0, line - count), line + 1)
          .map((r) => r.text)
          .join("\n"),
      });
      if (/一棟の建物の表示/u.test(s)) section = "building";
      if (/専有部分の建物の表示/u.test(s)) section = "unit";
      if (/付属建物表示|敷地に関する権利/u.test(s)) section = "";
      if (propertyPage) {
        if (/^(物件名|マンション名)/u.test(s) || (section === "building" && /^名称/u.test(s))) {
          const name = unitLabel(row.text);
          if (name) {
            anchors.add(compact(name.name));
            add(1, name.name, row);
            add(4, name.room, row);
          }
        }
        add(4, /^号室:?([A-Z\d-]+(?:号室)?)$/u.exec(s)?.[1], row);
        const address = /^住居表示:?(.{4,100})$/u.exec(s)?.[1];
        if (address && !/電話|郵便|地番|所在地/u.test(address)) add(5, address, row);
        if (section === "building" || /^地上\d+階建/u.test(s)) {
          if (section === "building") add(7, /^構造:?([^:□☑]{2,40}造)$/u.exec(s)?.[1], row);
          add(8, /^地上(\d{1,3})階建/u.exec(s)?.[1], row);
          add(10, /延床面積:?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)m2$/u.exec(s)?.[1]?.replaceAll(",", ""), row);
        }
        if (section === "unit" || /^床面積(?:登記簿|壁芯)/u.test(s)) {
          add(12, /^家屋番号:?(.{1,50}番(?:の\d+)*)$/u.exec(s)?.[1], row);
          const type = /^建物種類:?(.{1,20})構造:?(.{2,40}造)(\d+階建)$/u.exec(s);
          if (type) {
            add(13, type[1], row);
            add(14, type[2], row);
            add(15, type[3], row);
          }
          if (section === "unit") add(3, /^床面積(\d{1,3})階部分(?:登記簿|壁芯)/u.exec(s)?.[1], row);
          if (/^床面積/u.test(s)) {
            for (const m of s.matchAll(/(壁芯|登記簿):?(\d+(?:\.\d+)?)m2/gu)) add(m[1] === "壁芯" ? 16 : 17, m[2], row);
          }
          add(
            11,
            /^(?:表示の登記の原因及びその日付|新築時期):?((?:昭和|平成|令和|\d)(?:元|\d+)年\d+月(?:\d+日)?新築)$/u.exec(
              s,
            )?.[1],
            row,
          );
        }
      }
      if (/地目地積\(登記\)m2権利の種類/u.test(s)) {
        const portion = rows.slice(line + 1, line + 16);
        const end = portion.findIndex((r) => r.s.startsWith("合計"));
        const parcels = portion.slice(0, end).filter((r) => r.s && !/^\/+$/u.test(r.s));
        if (end > 0 && parcels.length === 1) {
          const parcel = parcels[0];
          // A printed slash can remain with both share cells empty. Keep the
          // reconciled parcel data independent of an absent or invalid share.
          const match = /^1.+?(宅地|田|畑|山林|雑種地)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(所有権|地上権|賃借権)([\d,/]+)?$/u.exec(
            parcel.s,
          );
          const sum = /^合計((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/u.exec(portion[end].s);
          const area = match?.[2].replaceAll(",", "");
          if (match && area && Number(area) > 0 && sum?.[1].replaceAll(",", "") === area) {
            const proof = { ...parcel, text: row.text + "\n" + parcel.text };
            add(26, match[1], proof);
            add(27, area, proof);
            const details = /^権利の種類(所有権|地上権|賃借権)登記の有無(有|無)$/u.exec(portion[end + 1]?.s ?? "");
            if (!details || details[1] === match[3]) {
              add(28, match[3], proof);
              if (details) add(23, details[2], { ...proof, text: proof.text + "\n" + portion[end + 1].text });
              const share = match[4];
              if (share && s.endsWith("敷地権の割合") &&
                  /^(?:\d{1,3}(?:,\d{3})+|\d+)\/(?:\d{1,3}(?:,\d{3})+|\d+)$/u.test(share)) {
                const fraction = share.replaceAll(",", "");
                if (validFraction(fraction)) add(29, fraction, proof);
              }
            }
            add(31, area, { ...proof, text: proof.text + "\n" + portion[end].text });
          }
        }
      }
      add(33, /建築確認の対象面積:(\d+(?:\.\d+)?)m2$/u.exec(s)?.[1], row);
      if (/登記簿に記録された事項/u.test(all)) {
        if (/\(2\)土地/u.test(before)) add(25, /^地番:?(\d+番(?:の\d+)?)$/u.exec(s)?.[1], nearby(1));
        if (/区分所有建物|\(2\)土地/u.test(s))
          add(36, /\(((?:昭和|平成|令和)(?:元|\d+)年\d+月\d+日現在)\)$/u.exec(s)?.[1], row);
      }
      if (zones.length === 1 && /用途/u.test(all)) {
        if (s.includes(zones[0][0])) add(56, zones[0][1], row);
        const limit = /(?:建ぺい率|建蔽率|容積率)(?:の制限\))?:?(\d{1,4})%[%]*$/u.exec(s);
        if (
          limit &&
          !/緩和|適用後|加算/u.test(s) &&
          Number(limit[1]) > 0 &&
          (s.includes("容積率") || Number(limit[1]) <= 100)
        )
          add(s.includes("容積率") ? 63 : 61, limit[1], row);
      }
      const road =
        /^(\d{1,2})?(公道|私道)((?:北東|北西|南東|南西|東|西|南|北)側)約?(\d+(?:\.\d+)?)m約?(\d+(?:\.\d+)?)m$/u.exec(s);
      if (road && rows.slice(Math.max(line - 12, 0), line).some((r) => /接道方向.*幅員.*接道の?長/u.test(r.s))) {
        const id = "row-" + line;
        const sourceRow = {
          id,
          label: "接道" + ++roadNumber + " " + road[3],
          pageNumber,
          tableKey: "frontage",
          rowKey: id,
        };
        add(77, road[3], row, sourceRow);
        add(78, road[2], row, sourceRow);
        add(80, road[4], row, sourceRow);
        add(81, road[5], row, sourceRow);
      }
      const certificate =
        /^(確認|検査)済証交付年月日・番号:((?:昭和|平成|令和)(?:元|\d+)年\d+月\d+日)・(第[^・]+号)$/u.exec(s);
      if (certificate && !/増改築.*(?:交付年月日|交付番号)/u.test(all)) {
        const start = certificate[1] === "確認" ? 135 : 138;
        add(start, certificate[2], row);
        add(start + 1, certificate[3], row);
      }
      const fee = /^月額(\d{1,3}(?:,\d{3})+|\d+)円(?:\([^)]+現在\))?$/u.exec(s);
      if (fee && (next === "修繕積立金" || next === "通常の管理費") && before.includes(next)) {
        add(next === "修繕積立金" ? 195 : 198, fee[1].replaceAll(",", ""), {
          ...row,
          text: row.text + "\n" + rows[line + 1].text,
        });
      }
      if (management) {
        add(202, /^管理組合の名称☑有□無(.+管理組合)$/u.exec(s)?.[1], row);
        const company = /^名称(.+?)電話([\d-]{10,14})$/u.exec(s);
        if (company && next.startsWith("管理委託先所在")) {
          const proof = { ...row, text: row.text + "\n" + rows[line + 1].text };
          add(203, company[1], proof);
          add(205, company[2], proof);
        }
        if (next.includes("登録番号")) add(204, /^管理委託先所在(.{5,100})$/u.exec(s)?.[1], row);
        add(206, /マンション管理適正化法による登録番号(国土交通大臣\(\d+\)第\d+号)$/u.exec(s)?.[1], row);
      }
      for (const [id, pattern] of sourceHints) {
        const key = "c3_" + String(id).padStart(3, "0");
        if (evidence[key] || !pattern.test(s)) continue;
        if (id === 6 && section !== "building") continue;
        if ([163, 165].includes(id) && !all.includes("直ちに利用可能な施設")) continue;
        const radius = hintContext.get(id) ?? 1;
        const sourceText = rows
          .slice(Math.max(0, line - radius), line + radius + 1)
          .map((r) => r.text)
          .join("\n")
          .slice(0, 330);
        evidence[key] = { pageNumber, sourceText };
      }
    }
  }
  if (geometry) collectExtendedFacts(documentRows, facts, evidence);
  // A single document can contain several units. Never join their facts into one draft.
  const distinct = (key: string) => new Set(facts.filter((f) => f.fieldKey === key).map((f) => f.value)).size;
  const oneUnit =
    pages.every((lines) => lines.some((line) => line.trim())) &&
    anchors.size === 1 &&
    distinct("c3_001") === 1 &&
    distinct("c3_004") <= 1 &&
    distinct("c3_005") <= 1 &&
    distinct("c3_012") <= 1;
  const roadDirections = facts.filter((f) => f.fieldKey === "c3_077");
  const repeatedRoadPages = new Set(roadDirections.map((f) => f.pageNumber)).size > 1;
  for (const fact of facts) {
    if (!oneUnit || (fact.sourceRow && repeatedRoadPages) || (!fact.sourceRow && distinct(fact.fieldKey) > 1))
      fact.uncertainty = "unclear";
  }
  return { facts, evidence };
}

// A page hint is navigation only. It never becomes a candidate or a saved fact.
const hintContext = new Map([
  [79, 3],
  [84, 3],
  [163, 2],
  [181, 3],
  [182, 3],
  [183, 3],
  [190, 3],
]);
const sourceHints: [number, RegExp][] = [
  [1, /^物件名/],
  [4, /^物件名/],
  [5, /^住居表示/],
  [16, /^床面積.*壁芯/],
  [17, /^床面積.*登記簿/],
  [195, /^修繕積立金$/],
  [198, /^通常の管理費$/],
  [3, /階部分/],
  [6, /^所在/],
  [7, /^構造/],
  [18, /バルコニー/],
  [19, /バルコニー.*面積/],
  [20, /付属建物有無/],
  [21, /壁芯面積/],
  [23, /登記の有無/],
  [24, /所在および地番/],
  [29, /敷地権の割合/],
  [30, /所在および地番/],
  [37, /別添の登記事項証明書/],
  [38, /区分所有建物.*登記事項/],
  [39, /区分所有建物.*登記事項/],
  [46, /^\(2\)土地/],
  [47, /^\(2\)土地/],
  [48, /^\(2\)土地/],
  [49, /^\(2\)土地/],
  [50, /^\(2\)土地/],
  [55, /区域区分/],
  [59, /防火地域/],
  [73, /地方公共団体の条例/],
  [79, /建築基準法第42条/],
  [84, /道路中心線/],
  [86, /建築基準法以外の法令/],
  [87, /建築基準法以外の法令/],
  [105, /負担面積/],
  [107, /私道負担/],
  [108, /造成宅地防災区域/],
  [109, /土砂災害警戒区域/],
  [111, /津波災害警戒区域/],
  [113, /洪水/],
  [114, /洪水/],
  [116, /雨水出水/],
  [117, /雨水出水/],
  [119, /高潮/],
  [120, /高潮/],
  [124, /石綿使用調査/],
  [126, /調査年月日|分析実施日/],
  [128, /調査の範囲|採取部位/],
  [131, /石綿使用調査/],
  [144, /定期調査報告/],
  [145, /新築の工事に着手/],
  [146, /耐震診断結果/],
  [147, /新耐震基準/],
  [153, /耐震診断の有無/],
  [154, /飲用水$/],
  [157, /ガス$/],
  [158, /ガス$/],
  [163, /電気(?:円)?$/],
  [165, /小売電気|電気事業者への申込/],
  [168, /排水□/],
  [171, /一括受電方式/],
  [175, /共用部分に関する規約/],
  [176, /共用部分の持分/],
  [178, /専有部分の用途/],
  [179, /用途制限/],
  [180, /用途制限/],
  [181, /ペットの飼育/],
  [182, /ピアノ/],
  [183, /フローリング/],
  [184, /インターネット設備/],
  [185, /専用使用権に関する規約/],
  [186, /管理規約別表.*参照/],
  [187, /対象不動産に付随する専用使用権について/],
  [188, /専用使用をなしうる者/],
  [189, /専用使用料/],
  [190, /^駐車場(?!整備)|駐車場.*月額/],
  [194, /計画修繕積立金制度/],
  [197, /積み立てられている額/],
  [200, /水道料/],
  [208, /維持修繕/],
  [209, /維持修繕/],
  [211, /維持修繕/],
];

export async function readQuickPropertyPdf(buffer: Buffer) {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0, useSystemFonts: false });
  const pages: string[][] = [];
  const geometry: QuickCell[][][] = [];
  const spreads: Sheet[] = [];
  const boxes: Sheet["cells"][] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > OBJECT_READER_MAX_PAGES) throw new Error("property_page_limit");
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const { items } = await page.getTextContent();
      // Match by physical baseline before reading left to right. Never borrow a
      // value from a nearby baseline or flatten a table into one paragraph.
      const chunks = items.flatMap((item) =>
        "str" in item && item.str.trim() && item.transform[0] > 0 && !item.transform[1]
          ? [{ text: item.str.trim(), x: item.transform[4], width: item.width, y: item.transform[5] }]
          : [],
      );
      const sheet = {
        width: page.view[2] - page.view[0],
        height: page.view[3] - page.view[1],
        cells: chunks,
        pageNumber: index,
      };
      // Keep the single-page path free of drawing-list work.
      const spread = isSpread(sheet);
      if (spread || spreads.length) {
        spreads.push(sheet);
        boxes.push(spread ? vectorBoxes(await page.getOperatorList(), OPS, sheet.height) : []);
        page.cleanup();
        continue;
      }
      const lines: (typeof chunks)[] = [];
      for (const chunk of chunks.sort((a, b) => b.y - a.y)) {
        const previous = lines.at(-1);
        if (previous && previous[0].y - chunk.y < 2.8) previous.push(chunk);
        else lines.push([chunk]);
      }
      pages.push(
        lines.map((line) =>
          line
            .sort((a, b) => a.x - b.x)
            .map((item) => item.text)
            .join(" "),
        ),
      );
      geometry.push(lines);
      page.cleanup();
    }
    if (spreads.length) {
      if (spreads.length !== doc.numPages) return { template: "unsupported" as const, facts: [], evidence: {}, noTextPages: [] };
      return readSpread(spreads, boxes);
    }
    const noTextPages = pages.flatMap((rows, i) => (rows.length ? [] : [i + 1]));
    const result = collectQuickFacts(pages, geometry);
    const template = classifyPropertyTemplate(pages);
    if (template === "identity") {
      // Surface the two conflicting entries where the operator can compare
      // them, without interpreting either occurrence as the correct one.
      let inBuilding = false;
      for (const [page, lines] of pages.entries()) {
        for (const line of lines) {
          const label = compact(line);
          if (/^\d+\.一棟の建物の表示$/u.test(label)) inBuilding = true;
          if (/^専有部分の建物の表示$/u.test(label)) inBuilding = false;
          if (/^物件名/u.test(label) || (inBuilding && /^名称/u.test(label))) {
            const key = "unit_" + page;
            result.evidence[key] = { pageNumber: page + 1, sourceText: line.slice(0, 160) };
          }
        }
      }
    }
    // Other files remain available for manual entry, without bulk suggestions
    // or a second, paid read. Keep the source links to simplify that entry.
    return { ...result, template, facts: template === "condo" ? result.facts : [], noTextPages } as const;
  } finally {
    await task.destroy();
  }
}
