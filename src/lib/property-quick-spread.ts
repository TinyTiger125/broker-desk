import type { QuickFact } from "@/lib/property-quick-reader";
import { validFraction, type QuickCell } from "@/lib/property-quick-tables";

type Cell = QuickCell & { y: number };
export type Sheet = { width: number; height: number; cells: Cell[]; pageNumber: number };
type Row = { s: string; cells: Cell[]; pageNumber: number; side: number; text: string };
type Proof = Row | Row[];
type Draw = { fnArray: number[]; argsArray: unknown[][] };
type Codes = {
  constructPath: number;
  closeStroke: number;
  stroke: number;
  transform: number;
  save: number;
  restore: number;
};
const norm = (v: string) => v.normalize("NFKC").replace(/\s+/gu, "");
const header = /^一般仲介用・区分所有建物\(敷地権\)<重\.No\.\d+>$/u;
const key = (id: number) => "c3_" + String(id).padStart(3, "0");
const single = <T>(a: T[]) => (a.length === 1 ? a[0] : undefined);
const find = (a: Row[], re: RegExp) => single(a.filter((r) => re.test(r.s)));
const cell = (r: Row | undefined, n: number) => r?.cells[n]?.text.trim() ?? "";
const val = (r: Row | undefined, n: number) => norm(cell(r, n));
const num = (s?: string) =>
  s && /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/u.test(s) ? s.replaceAll(",", "") : undefined;
const title = (sheet: Sheet) => sheet.cells.filter((c) => header.test(norm(c.text)));
export const isSpread = (sheet: Sheet) => sheet.width > sheet.height && title(sheet).length === 2;

// In this export each checkbox is a square path. A tick consists of two
// connected strokes inside it. Ignore unrelated drawing operations and do
// not interpret a missing box, or a malformed tick, as a negative answer.
export function vectorBoxes(draw: Draw, ops: Codes, height: number) {
  const boxes: Cell[] = [];
  const stack: boolean[] = [];
  let flipped = false;
  const path = (i: number, paint: number) => {
    const args = draw.argsArray[i];
    if (draw.fnArray[i] !== ops.constructPath || args?.[0] !== paint || !Array.isArray(args[1])) return;
    const points: unknown = args[1][0];
    if (points instanceof Float32Array || Array.isArray(points)) return points as ArrayLike<number>;
  };
  for (let i = 0; i < draw.fnArray.length; i++) {
    const op = draw.fnArray[i];
    if (op === ops.save) stack.push(flipped);
    if (op === ops.restore) flipped = stack.pop() ?? false;
    if (op === ops.transform) {
      const [a, b, c, d, e, f] = draw.argsArray[i];
      flipped = a === 1 && b === 0 && c === 0 && d === -1 && e === 0 && Math.abs(Number(f) - height) < 0.5;
    }
    if (!flipped) continue;
    const rect = path(i, ops.closeStroke);
    if (!rect || rect.length !== 14 || rect[0] !== 0 || rect[3] !== 1 || rect[6] !== 1 || rect[9] !== 1) continue;
    const x = rect[1],
      y = rect[2],
      w = rect[4] - x,
      h = rect[8] - y;
    if (
      w < 6 ||
      w > 13 ||
      Math.abs(w - h) > 0.3 ||
      rect[5] !== y ||
      rect[7] !== rect[4] ||
      rect[10] !== x ||
      rect[11] !== rect[8]
    )
      continue;
    let text = "□";
    for (let n = i + 1; n <= i + 3; n++) {
      const a = path(n, ops.stroke);
      if (!a || a.length !== 6 || a[1] <= x || a[1] >= x + w || a[2] <= y || a[2] >= y + h) continue;
      const b = path(n + 1, ops.stroke);
      text =
        b &&
        b.length === 6 &&
        a[4] === b[1] &&
        a[5] === b[2] &&
        a[4] > a[1] &&
        a[5] > a[2] &&
        a[5] < y + h &&
        b[4] > x + w * 0.6 &&
        b[4] < x + w &&
        b[5] > y &&
        b[5] < a[2] &&
        a[4] < b[4]
          ? "☑"
          : "?";
      break;
    }
    boxes.push({ text, x, width: w, y: height - y - h * 0.88 });
  }
  return boxes;
}

function split(sheet: Sheet, boxes: Cell[], side: number) {
  const onSide = (c: Cell) => Number(c.x >= sheet.width / 2) === side;
  const groups: Cell[][] = [];
  for (const c of sheet.cells.filter(onSide).sort((a, b) => b.y - a.y)) {
    const last = groups.at(-1);
    if (last && last[0].y - c.y < 2.8) last.push(c);
    else groups.push([c]);
  }
  for (const b of boxes.filter(onSide)) {
    const row = single(
      groups.filter(
        (g) => Math.abs(g[0].y - b.y) < 3 && g.some((c) => c.x >= b.x + b.width - 1 && c.x < b.x + b.width + 9),
      ),
    );
    if (row) row.push(b);
  }
  return groups.map((cells) => {
    cells.sort((a, b) => a.x - b.x);
    const text = cells.map((c) => c.text).join(" ");
    return { cells, text, s: norm(text), side, pageNumber: sheet.pageNumber };
  });
}

type Put = (
  n: number,
  v: string | undefined,
  proof: Proof,
  review?: boolean,
  detail?: string,
  road?: QuickFact["sourceRow"],
) => void;
type Hint = (id: number, proof: Proof) => void;
const flag = (s: string) => (s === "☑有□無" ? "有" : s === "□有☑無" ? "無" : undefined);
function pair(r: Row, re: RegExp) {
  const m = re.exec(r.s)?.[1];
  return m ? flag(m.replace("・", "")) : undefined;
}

export function readSpread(sheets: Sheet[], marks: Cell[][]) {
  const facts: QuickFact[] = [],
    evidence: Record<string, { pageNumber: number; sourceText: string }> = {};
  const result = (template: "condo" | "unsupported" | "identity" | "noText") => ({
    template,
    facts: template === "condo" ? facts : [],
    evidence,
    noTextPages: sheets.filter((s) => !s.cells.length).map((s) => s.pageNumber),
  });
  if (!sheets.length || marks.length !== sheets.length) return result("unsupported");
  if (sheets.some((s) => !s.cells.length)) return result("noText");
  if (
    !sheets.every(
      (s) =>
        isSpread(s) &&
        title(s).every((c) => norm(c.text) === norm(title(sheets[0])[0].text)) &&
        title(s).filter((c) => c.x < s.width / 2).length === 1,
    )
  )
    return result("unsupported");
  const pages = sheets
    .flatMap((s, i) => [split(s, marks[i], 0), split(s, marks[i], 1)])
    .filter((p) => !p.some((r) => r.s === "目次"));
  const rows = pages.flat();
  // A second property section must not silently contribute to this unit.
  if (rows.filter((r) => r.s.startsWith("家屋番号") && r.s.includes("建物の名称")).length !== 1)
    return result("identity");
  // Match the form by its printed sections in reading order, excluding the table of contents.
  const anchors = [
    /^A不動産の表示$/u,
    /^1\.登記記録に記録された事項$/u,
    /^2\.都市計画法、建築基準法等の法令に基づく制限の概要$/u,
    /^5敷地等と道路との関係$/u,
    /^3\.私道に関する負担等に関する事項$/u,
    /^4\.飲用水・電気・ガスの供給施設/u,
    /^6\.一棟の建物またはその敷地に関する権利/u,
    /^\(4\)専用使用権に関する規約等の定め/u,
    /^\(7\)通常の管理費用の額$/u,
    /^8\.建物の建築および維持保全の状況に関する書類/u,
    /^11\.石綿使用調査の内容$/u,
  ];
  const indices = anchors.map((re) => pages.findIndex((p) => p.some((r) => re.test(r.s))));
  if (rows.filter((r) => anchors[0].test(r.s)).length > 1) return result("identity");
  if (indices.some((i, j) => i < 0 || (j > 0 && i <= indices[j - 1]) || !find(rows, anchors[j])))
    return result("unsupported");
  const [building, registry, planning, roads, laws, utilities, common, exclusive, fees, documents, hazard] =
    indices.map((i) => pages[i]);
  const proofOf = (data: Proof) => {
    const src = Array.isArray(data) ? data : [data],
      first = src[0];
    return {
      pageNumber: first.pageNumber,
      sourceText:
        (first.side ? "【右】" : "【左】") +
        src
          .map((r) => r.text)
          .join("\n")
          .slice(0, 920),
    };
  };
  const hint: Hint = (id, p) => {
    evidence[key(id)] = proofOf(p);
  };
  const put: Put = (id, value, source, review = false, detail, sourceRow) => {
    if (!value || value.length > 450 || (detail?.length ?? 0) > 700 || /^[ー—-]+$|[☑□]/u.test(value)) return;
    const base = { ...proofOf(source), sourceRow, uncertainty: review ? ("unclear" as const) : ("clear" as const) };
    facts.push({ ...base, fieldKey: key(id) + (id === 73 ? "__detail" : ""), value });
    if (detail) facts.push({ ...base, fieldKey: key(id) + "__detail", value: detail });
  };
  const block = find(building, /^A不動産の表示$/u)!;
  const label = find(building, /^建物の名称$/u),
    name = building[building.indexOf(block) + 1];
  const room = find(building, /棟\d+階[A-Z\d-]+号室$/u),
    address = find(building, /^住居表示/u);
  const unit = find(building, /^家屋番号.+建物の名称/u),
    area = find(building, /床面積\(登記簿\)/u);
  const match = room?.s.match(/棟(\d+)階([A-Z\d-]+)号室$/u);
  const unitId = unit?.s.match(/^家屋番号(.+番[\dの-]*)建物の名称([A-Z\d-]+)(?:号室)?$/u);
  if (
    !label ||
    !name ||
    !name.s ||
    name.s.length > 120 ||
    name.cells.length !== 1 ||
    /^(?:未定|空欄|不明|なし|[ー—-]+)$/u.test(val(address, 1)) ||
    /^(?:未定|空欄|不明|なし)$/u.test(name.s) ||
    building.indexOf(name) + 1 !== building.indexOf(label) ||
    !room ||
    !match ||
    !address ||
    !unit ||
    !unitId ||
    unitId[2] !== match[2] ||
    !area ||
    !area.s.includes("(登記簿)" + match[1] + "階部分") ||
    !/^住居表示.{4,100}$/u.test(address.s) ||
    address.cells.length !== 2 ||
    /^[ー—-]+$|別紙|不動産の表示/u.test(name.s)
  )
    return result("identity");
  put(1, cell(name, 0), [label, name]);
  put(3, match[1], room);
  put(4, match[2] + "号室", room);
  put(5, cell(address, 1), address);
  put(12, unitId[1], unit);
  readBuilding(building, put);
  readRegistry(registry, put);
  readPlanning(planning, roads, laws, put, hint);
  readUtilities(utilities, put, hint);
  readRules(common, exclusive, put, hint);
  readManagement(fees, documents, hazard, put);
  readSupplementary(building, registry, utilities, hazard, rows, put, hint, evidence, proofOf);
  feeRemark(197, exclusive, put, hint);
  feeRemark(200, fees, put, hint);
  // Repeated scalar fields always require review, independent road rows do not.
  const seen = new Map<string, QuickFact>();
  for (const f of facts) {
    if (f.sourceRow) continue;
    const previous = seen.get(f.fieldKey);
    if (previous) previous.uncertainty = f.uncertainty = "unclear";
    seen.set(f.fieldKey, f);
  }
  return result("condo");
}

function readBuilding(rows: Row[], put: Put) {
  for (const r of rows) {
    const a = r.s.match(/構造(.{1,32}?造)(?:陸屋根|[^\d]{0,16}葺)?(\d+)階建延床面積([\d,.]+)m2$/u);
    if (a) {
      put(7, a[1], r);
      put(8, a[2], r);
      put(10, num(a[3]), r);
    }
    const b = r.s.match(/^専有部分の種類(.{1,16})構造(.{1,32}造)(\d+階建)$/u);
    if (b) {
      put(13, b[1], r);
      put(14, b[2], r);
      put(15, b[3], r);
    }
    const area = r.s.match(/床面積\(登記簿\)\d+階部分([\d,.]+)m2\(壁芯\)([\d,.]+)m2$/u);
    if (area) {
      put(17, num(area[1]), r);
      put(16, num(area[2]), r);
    }
    put(11, r.s.match(/^建築時期((?:\d{4}|(?:令和|平成|昭和)(?:元|\d+))年\d+月(?:\d+日)?新築)$/u)?.[1], r);
    if (/^・上記床面積\(壁芯\).+。$/u.test(r.s)) put(21, r.text, r);
    if (r.s.startsWith("管理規約に規約") && rows[rows.indexOf(r) + 1]?.s === "敷地の定め")
      put(34, pair(r, /規約\(([☑□]有・[☑□]無)\)/u), r);
  }
  const idx = rows.findIndex((r) => /^付属建物\(/u.test(r.s));
  if (idx > 0) put(20, flag(rows[idx - 1].s + (rows[idx + 1]?.s ?? "")), rows.slice(idx - 1, idx + 2));
  const header = find(rows, /^符号所在および地番地目地積.*敷地権の種類敷地権の割合/u);
  const sum = find(rows, /^合計\(\d+筆\)/u),
    location = find(rows, /一棟の建所在/u);
  if (!header || !sum || !location) return;
  const parcels = rows.slice(rows.indexOf(header) + 1, rows.indexOf(sum)).filter((r) => !/^\d+\.ー+m2ー+$/u.test(r.s));
  const p = single(parcels),
    total = sum.s.match(/^合計\(1筆\)([\d,.]+)m2/u);
  if (
    !p ||
    p.cells.length !== 7 ||
    val(p, 0) !== "1." ||
    !total ||
    !num(total[1]) ||
    Number(num(total[1])) <= 0 ||
    num(total[1]) !== num(val(p, 3)) ||
    val(p, 4) !== "m2"
  )
    return;
  const lot = val(location, 4).replace("番地", "番");
  if (!/^\d+番[\dの-]*$/u.test(lot) || !val(location, 3) || val(p, 1) !== val(location, 3) + lot) return;
  const proof = [location, header, p, sum];
  put(6, val(p, 1), proof);
  put(24, val(location, 3), proof);
  put(25, lot, proof);
  put(26, val(p, 2), proof);
  put(27, num(val(p, 3)), proof);
  put(30, "1", proof);
  put(31, num(total[1]), proof);
  if (/^(所有権|地上権|賃借権)$/u.test(val(p, 5))) put(28, val(p, 5), proof);
  const ratio = val(p, 6)
    .split(/(分の|\/)/u)
    .map((part, i) => (i % 2 ? part : (num(part) ?? "")))
    .join("");
  if (ratio && validFraction(ratio)) put(29, ratio.split("分の").reverse().join("/"), proof);
}

function readRegistry(rows: Row[], put: Put) {
  const dates: string[] = [];
  const registry: Row[] = [];
  for (const [index, re] of [/^\(1\)区分所有建物\(/u, /^\(2\)土地\(/u].entries()) {
    const start = find(rows, re);
    if (!start) continue;
    const block = rows.slice(rows.indexOf(start) + 1);
    const end = block.findIndex((r) => r.s.startsWith("(2)土地"));
    if (end >= 0) block.splice(end);
    const date = start.s.match(/\((\d{4}年\d+月\d+日現在)\)$/u);
    if (date) {
      dates.push(date[1]);
      registry.push(start);
    }
    for (const [id, label] of [
      [index ? 48 : 40, "所有権にかかる"],
      [index ? 51 : 43, "所有権以外の"],
    ] as const) {
      const r = find(block, new RegExp("^" + label + "権利に関する事項"));
      if (r) put(id, pair(r, /事項\(([□☑]有・[□☑]無)\)$/u), [start, r]);
    }
    const endOwner = block.findIndex((r) => r.s.startsWith("所有権にかかる"));
    const owner = block.slice(0, endOwner);
    const [label, addr, addrLabel, person, nameLabel] = owner;
    if (
      label?.s !== "所有者" ||
      addrLabel?.s !== "住所" ||
      nameLabel?.s !== "氏名" ||
      addr.cells.length !== 1 ||
      !/[都道府県市区町村].+\d/u.test(addr.s) ||
      owner.slice(5).some((r) => r.s !== "権利部") ||
      /共有|相続|別紙|法人|会社|持分|同上/u.test(addr.s + person.s)
    )
      continue;
    const names = person.cells.filter((c) => norm(c.text) !== "権利部");
    if (names.length !== 2 || !names.every((c) => /^[\p{sc=Han}々]{1,10}$/u.test(c.text))) continue;
    put(index ? 46 : 38, cell(addr, 0), [start, ...owner], !!index);
    put(index ? 47 : 39, names.map((c) => c.text).join(" "), [start, ...owner], !!index);
  }
  if (dates.length === 2 && dates[0] === dates[1]) put(36, dates[0], registry);
}

function checked(rows: Row[]) {
  return rows.flatMap((r) =>
    r.cells.flatMap((c, i) => (c.text === "☑" ? [{ r, name: val(r, i + 1).replace(/^\d+\./u, "") }] : [])),
  );
}
function readPlanning(rows: Row[], roads: Row[], laws: Row[], put: Put, hint: Hint) {
  const zone = find(rows, /^☑1\.都市計画区域\(/u),
    outside = find(rows, /^□2\.都市計画区域外/u);
  if (zone && outside) {
    const choice = single(checked([zone]).filter((c) => /^市街化(調整)?区域・?$/u.test(c.name)));
    if (choice && checked([zone]).length === 2)
      put(55, choice.name.replace("・", ""), [zone, outside], false, "都市計画区域");
  }
  const uses = rows.findIndex((r) => r.s.includes("用途地域")),
    other = rows.findIndex((r) => r.s.includes("特別用途地区")),
    limit = rows.findIndex((r) => r.s.includes("建ぺい率"));
  if (uses >= 0 && other > uses && limit > other) {
    const selected = single(checked(rows.slice(uses, other)));
    if (
      selected &&
      /^(第[12]種(低層住居専用|中高層住居専用|住居)|準住居|田園住居|近隣商業|商業|準工業|工業専用|工業)地域$/u.test(
        selected.name,
      )
    )
      put(56, selected.name, selected.r);
    const districts = checked(rows.slice(other, limit));
    const main = districts.filter((x) =>
      /^(準?防火地域|風致地区|高度利用地区|特定防災街区整備地区|高層住居誘導地区)$/u.test(x.name),
    );
    const extra = districts.filter((x) => x.name === "駐車場整備地区");
    if (districts.length && main.length + extra.length === districts.length)
      put(
        59,
        JSON.stringify([...main.map((m) => m.name), ...(extra.length ? ["その他（　　　）"] : [])]),
        districts.map((d) => d.r),
        true,
        extra[0]?.name,
      );
  }
  for (const r of rows) {
    const m = r.s.match(/割合の限度\((建ぺい率|容積率)\)指定(\d+(?:\.\d+)?)%$/u);
    if (m) put(m[1] === "建ぺい率" ? 61 : 63, m[2], r);
  }
  const title = find(roads, /^公道・私道の別接道方向幅員接道の長さ/u);
  if (title) {
    const start = roads.indexOf(title),
      end = roads.findIndex((r) => r.s.startsWith("道路位置指定"));
    for (const r of roads.slice(start + 1, end > start ? end : start + 10)) {
      const m = r.s.match(
        /^(\d+)([☑□])公道・([☑□])私道((?:北東|北西|南東|南西|東|西|南|北)側)約?(\d+(?:\.\d+)?)m約?(\d+(?:\.\d+)?)m$/u,
      );
      if (!m || m[2] === m[3] || Number(m[5]) <= 0 || Number(m[6]) <= 0) continue;
      const id = "row-" + roads.indexOf(r);
      const road = {
        id,
        label: "接道" + m[1] + " " + m[4],
        tableKey: "frontage",
        pageNumber: r.pageNumber,
        rowKey: id,
      };
      for (const [n, v] of [
        [77, m[4]],
        [78, m[2] === "☑" ? "公道" : "私道"],
        [80, m[5]],
        [81, m[6]],
      ] as const)
        put(n, v, [title, r], false, undefined, road);
    }
  }
  for (const [id, label] of [
    [65, "道路斜線制限"],
    [66, "隣地斜線制限"],
    [67, "北側斜線制限"],
    [68, "日影による中高層の建築物の制限"],
    [69, "絶対高さ制限"],
  ] as const) {
    const row = find(roads, new RegExp(label + "[(]"));
    if (row) put(id, pair(row, new RegExp(label + "[(]([☑□]有・[☑□]無)[)]")), row);
  }
  const bylaws = find(roads, /地方公共団体の条例等による制限:/u);
  if (bylaws && bylaws.cells.length > 1 && bylaws.cells.slice(1).every((c) => /^\d+\..+条例$/u.test(norm(c.text))))
    put(
      73,
      bylaws.cells
        .slice(1)
        .map((c) => c.text)
        .join(" "),
      bylaws,
    );
  const end = laws.findIndex((r) => r.s === "制限の概要");
  if (end > 0) {
    const active = checked(laws.slice(0, end));
    const labels = active.map((x) => x.name.split("(")[0]);
    if (
      labels.length &&
      labels.every((n) =>
        /^(景観法|宅地造成及び特定盛土等規制法|航空法|文化財保護法|都市緑地法|農地法|生産緑地法|道路法|河川法)$/u.test(
          n,
        ),
      )
    )
      put(
        86,
        JSON.stringify(labels),
        active.map((x) => x.r),
        true,
      );
    const stop = laws.findIndex((r) => r.s.startsWith("3.私道に関する"));
    if (stop > end + 1) hint(87, laws.slice(end, stop));
  }
  const land = find(laws, /^負担面積/u),
    fee = find(laws, /^負担金の有無/u);
  if (land && fee && land.s.startsWith("負担面積□有・☑無") && fee.s.startsWith("負担金の有無□有・☑無"))
    put(103, "無", [land, fee]);
}

function readUtilities(rows: Row[], put: Put, hint: Hint) {
  const title = find(rows, /^直ちに利用可能な施設整備予定・負担金備考$/u);
  if (!title) return;
  const body = rows.slice(rows.indexOf(title) + 1);
  // Stay in the facilities column; the adjacent future-work column also has checkboxes.
  const options = body.flatMap((r) =>
    r.cells.flatMap((c, i) => {
      const option = val(r, i + 1).match(/^(\d)\.(.*)$/u);
      return option && /^[□☑]$/u.test(c.text) && c.x < title.cells[0].x
        ? [{ r, number: option[1], name: option[2], mark: c.text }]
        : [];
    }),
  );
  for (const [id, labels] of [
    [154, ["公営水道", "私営水道", "井戸"]],
    [157, ["都市ガス", "個別プロパン", "集中プロパン", "無"]],
    [168, ["公共下水", "個別浄化槽", "集中浄化槽", ""]],
  ] as const) {
    const i = options.findIndex((o) => o.number === "1" && o.name === labels[0]);
    const possible = options.filter((o) => o.name && labels.some((l) => l === o.name));
    if (possible.length) hint(id, [title, ...possible.map((o) => o.r)]);
    if (
      possible.length > labels.length ||
      i < 0 ||
      !labels.every((name, j) => options[i + j]?.name === name && options[i + j].number === String(j + 1))
    )
      continue;
    const selected = single(options.slice(i, i + labels.length).filter((o) => o.mark === "☑"));
    if (!selected?.name) continue;
    put(id, selected.name, [title, selected.r]);
    if (id === 157 && selected.name !== "無")
      put(158, selected.name === "都市ガス" ? "都市ガス" : "プロパンガス", [title, selected.r]);
  }
}

function readRules(rows: Row[], exclusive: Row[], put: Put, hint: Hint) {
  for (const r of rows) {
    if (r.s.startsWith("□別紙にて説明します。☑未完成物件または新規物件に該当しない")) put(22, "該当しません", r);
    put(33, num(/建築確認の対象面積:([\d,.]+)m2$/u.exec(r.s)?.[1]), r);
    if (r.s.includes("共用部分に関する規約等の定め")) put(174, pair(r, /定め\(([□☑]有・[□☑]無)\)/u), r);
    if (r.s.startsWith("共用部分の持分の割合☑1.専有部分の床面積の割合による・□2.")) {
      const ref = r.s.match(/第(\d+)条$/u);
      if (ref) put(176, "専有部分の床面積の割合による", r, false, "管理規約第" + ref[1] + "条参照");
    }
  }
  const scope = rows.findIndex((r) => r.s.startsWith("共用の玄関"));
  const share = rows.findIndex((r) => r.s.startsWith("共用部分の持分の割合"));
  if (scope > 0 && share > scope) {
    const part = rows.slice(scope, share);
    const article = find(part, /^第\d+$/u),
      appendix = single(part.flatMap((r) => r.cells.filter((c) => /^別添「管理規約」別表/u.test(c.text))));
    if (article && appendix && val(part[0], 1) === "管理規約" && find(part, /^条$/u))
      put(175, cell(part[0], 0) + "　管理規約" + article.s + "条　" + appendix.text, part);
  }
  // Restriction labels are centred vertically in merged cells. Pair each
  // yes/no stack to its own text column and keep line wraps within that band.
  const header = rows.findIndex((r) => r.s === "規約等の定めの有無制限の内容管理規約使用細則");
  if (header >= 0) {
    const body = rows.slice(header + 1),
      right = rows[header].cells.at(-1)!.x;
    const markers = body.filter((r) => /^[☑□]有/u.test(r.s));
    const names = ["用途制限", "ペットの飼育", "フローリング", "楽器の使用"];
    if (markers.length === 4)
      for (const [i, top] of markers.entries()) {
        const pos = body.indexOf(top),
          part = body.slice(pos - 1, body.indexOf(markers[i + 1]) > 0 ? body.indexOf(markers[i + 1]) - 1 : body.length);
        const bottom = find(part, /^[☑□]無/u);
        if (!bottom || !part.some((r) => r.s.startsWith(names[i]))) continue;
        const section = part.slice(0, part.indexOf(bottom) + 2);
        const yes = flag(top.s.slice(0, 2) + bottom.s.slice(0, 2));
        const left = top.cells[1].x + top.cells[1].width;
        const content = section
          .flatMap((r) => r.cells.filter((c) => c.x > left && c.x < right - 6))
          .map((c) => c.text)
          .join("");
        if (i === 0) {
          put(178, yes, section);
          if (yes === "有" && content.endsWith("。") && /専有部分|住居|住宅/u.test(content)) {
            put(179, content, section);
            const ref = single(
              section.flatMap((r) => r.cells.filter((c) => c.x >= right && /^第\d+$/u.test(norm(c.text)))),
            );
            if (ref) put(180, "管理規約" + norm(ref.text) + "条", section);
          }
        } else if (
          yes === "有" &&
          content.endsWith("。") &&
          [/ペット|動物/u, /フローリング/u, /ピアノ/u][i - 1].test(content)
        )
          put([181, 183, 182][i - 1], "該当", section, true, content);
      }
  }
  const rights = find(exclusive, /^\(4\)専用使用権に関する規約等の定め/u);
  const clause = rights?.s.match(/別添管理規約(第\d+条)・使用細則(第\d+条)/u);
  if (rights && clause) {
    put(185, "有", rights);
    put(186, "管理規約" + clause[1] + "・使用細則" + clause[2], rights);
  }
  const section = exclusive.findIndex((r) => r.s.includes("対象不動産に付随する専用使用権について"));
  if (section >= 0) {
    const specific = exclusive.slice(section, section + 6).filter((r) => !r.s.startsWith("ー"));
    const balcony = find(specific, /^バルコニー対象不動産付設部分/u);
    if (balcony) {
      put(18, "有", balcony);
      put(19, balcony.s.match(/面積(\d+(?:\.\d+)?)m2[、,]/u)?.[1], balcony);
    }
    const attached = specific.slice(2).filter((r) => r.cells.length === 2 && /対象不動産付設部分/u.test(r.s));
    hint(187, attached.length ? attached : specific);
    const notes = exclusive.slice(0, section).filter((r) => /^\d+\.\(注\)/u.test(r.s));
    const users = notes.filter((r) => /専用使用をなしうる者/u.test(r.s));
    const exceptions = notes.filter((r) => /使用権は認められません/u.test(r.s));
    if (users.length) hint(188, users);
    if (exceptions.length) hint(190, exceptions);
  }
  const reduction = find(exclusive, /^規約の定め[☑□]有・[☑□]無別添管理規約/u);
  if (reduction && exclusive.some((r) => r.s.includes("減免する旨の規約")))
    put(191, pair(reduction, /定め([☑□]有・[☑□]無)/u), reduction);
  const plan = find(exclusive, /^計画修繕積立金制度/u);
  if (plan) {
    const exists = pair(plan, /制度([☑□]有・[☑□]無)/u);
    put(193, exists, plan);
    if (exists === "有") {
      put(194, plan.s.match(/別添(管理規約第\d+条)/u)?.[1], plan);
      monthly(195, plan, exclusive, put);
    }
  }
}
function monthly(id: number, start: Row, rows: Row[], put: Put) {
  const i = rows.indexOf(start),
    r = rows[i + 1];
  if (!r || !rows[i + 2]?.s.startsWith(id === 195 ? "修繕積立金" : "通常の管理費")) return;
  put(id, num(r.s.match(/^月額金(\d{1,3}(?:,\d{3})+|\d+)円\(.+現在\)$/u)?.[1]), [start, r]);
}
function readManagement(fees: Row[], docs: Row[], hazard: Row[], put: Put) {
  const monthlyFee = find(fees, /^\(7\)通常の管理費用の額$/u);
  if (monthlyFee) monthly(198, monthlyFee, fees, put);
  for (const [i, r] of fees.entries()) {
    if (r.s.startsWith("管理組合の名称") && r.cells.length === 2 && val(r, 1).endsWith("管理組合"))
      put(202, cell(r, 1), r);
    if (r.s.startsWith("管理の形態") && r.s.match(/[☑□]/gu)?.length === 3) {
      const v = single(checked([r]))?.name.replace(/・$/u, "");
      if (v && /^(全部委託管理|一部委託管理|自主管理)$/u.test(v)) put(201, v, r);
    }
    const address = fees[i + 1];
    if (
      val(r, 0) === "名称" &&
      val(r, 2) === "電話" &&
      r.cells.length === 4 &&
      address?.s.startsWith("管理委託先所在") &&
      address.cells.length === 2
    ) {
      put(203, cell(r, 1), [r, address]);
      put(204, cell(address, 1), [r, address]);
      if (/^\d{2,4}-\d{1,4}-\d{4}$/u.test(val(r, 3))) put(205, val(r, 3), r);
    }
    if (r.s.includes("マンション管理適正化法による登録番号") && /^国土交通大臣\(\d+\)第\d+号$/u.test(val(r, 1)))
      put(206, cell(r, 1), r);
    if (/^[□☑]管理業者管理者方式である。[□☑]管理業者管理者方式でない。$/u.test(r.s) && checked([r]).length === 1)
      put(207, r.s.startsWith("☑") ? "該当する" : "該当しない", r);
    if (r.s.startsWith("建物状況調査の実施の有無")) put(132, pair(r, /\(([☑□]有・[☑□]無)\)$/u), r);
    if (r.s.endsWith("維持修繕の実施状況の記録")) {
      const range = fees.slice(i + 1, i + 7);
      if (
        range.length === 6 &&
        range[1].s.startsWith("共用部分") &&
        range[3].s.startsWith("専有部分") &&
        range[5].s.startsWith("(売買対象部分)")
      ) {
        put(208, flag(range[0].s + range[2].s), [r, ...range.slice(0, 3)]);
        put(210, flag(range[3].s.slice(-2) + range[5].s.slice(-2)), [r, ...range.slice(3)]);
      }
    }
  }
  const records = (pattern: RegExp) => {
    const r = find(docs, pattern);
    return r && flag(r.s.replace("・", "").slice(-4));
  };
  const app = records(/確認の申請書および添付図書\(新築時のもの\)/u),
    cert = records(/確認済証\(新築時のもの\)/u);
  if (app && app === cert)
    put(
      134,
      app,
      docs.filter((r) => r.s.includes("(新築時のもの)")),
    );
  for (const [i, r] of docs.entries()) {
    if (r.s.includes("検査済証(新築時のもの)")) put(137, pair(r, /([☑□]有・[☑□]無)$/u), r);
    if (
      r.s.includes("定期調査報告書") &&
      docs[i + 1]?.s.includes("定期検査報告書") &&
      docs[i + 3]?.s.startsWith("☑該当する・□該当しない・□")
    ) {
      const a = pair(r, /([☑□]有・[☑□]無)$/u);
      if (a && a === pair(docs[i + 2], /^([☑□]有・[☑□]無)$/u))
        put(144, a, docs.slice(i, i + 4), false, "定期調査報告の対象：該当");
    }
    if (r.s.includes("既存住宅性能評価書(現況検査・評価書)") && docs[i + 1]?.s.startsWith("☑該当する・□該当しない・□"))
      put(143, pair(r, /([☑□]有・[☑□]無)$/u), [r, docs[i + 1]]);
    if (
      r.s.includes("昭和56年5月31日以前に新築の工事") &&
      /[☑□]該当する・[☑□]該当しない/u.test(r.s) &&
      checked([r]).length === 1
    )
      put(145, r.s.includes("☑該当する") ? "該当する" : "該当しない", r);
    const cert = r.s.match(/^☑(確認|検査)済証\(新築時\)(\d{4}年\d+月\d+日)(第[^号]+号)$/u);
    if (cert) {
      const id = cert[1] === "確認" ? 135 : 138;
      put(id, cert[2], r);
      put(id + 1, cert[3], r);
    }
  }
  for (const r of hazard) {
    if (r.s.startsWith("石綿使用調査結果の記録の有無")) put(124, pair(r, /有無\(([☑□]有・[☑□]無)\)/u), r);
    const z = r.s.match(/(造成宅地防災区域|土砂災害警戒区域|津波災害警戒区域)(☑内・□外|□内・☑外)$/u);
    if (z)
      put(
        z[1] === "造成宅地防災区域" ? 108 : z[1] === "土砂災害警戒区域" ? 109 : 111,
        z[2].startsWith("☑") ? "内" : "外",
        r,
      );
    if (r.s.startsWith("水害ハザードマップの有無")) {
      put(113, pair(r, /洪水\(([☑□]有・[☑□]無)\)/u), r);
      put(116, pair(r, /雨水出水\(内水\)\(([☑□]有・[☑□]無)\)/u), r);
      put(119, pair(r, /高潮\(([☑□]有・[☑□]無)\)/u), r);
    }
  }
}

// Keep attachment listings separate from the statements in the body.
// Visible source positions always use the physical PDF page and its side.
function readSupplementary(
  building: Row[],
  registry: Row[],
  utilities: Row[],
  hazard: Row[],
  rows: Row[],
  put: Put,
  hint: Hint,
  evidence: Record<string, { pageNumber: number; sourceText: string }>,
  proofOf: (data: Proof) => { pageNumber: number; sourceText: string },
) {
  const land = registry.findIndex((r) => /^\(2\)土地\(/u.test(r.s));
  if (land >= 0) {
    const ownership = registry.slice(land).findIndex((r) => r.s.startsWith("所有権にかかる権利に関する事項"));
    const other = registry.slice(land).findIndex((r) => r.s.startsWith("所有権以外の権利に関する事項"));
    if (ownership > 0 && other > ownership) {
      const part = registry.slice(land + ownership, land + other);
      const note = find(part, /^(?:敷地権につき)?建物と一体$/u);
      if (note && find(part, /^甲区$/u) && part.length === 3) put(50, note.s, part);
    }
  }
  const parcel = find(building, /^符号所在および地番地目地積.*敷地権の種類敷地権の割合/u);
  if (parcel) {
    const lot = building[building.indexOf(parcel) + 1];
    if (lot?.s.startsWith("1.") && lot.cells.length === 7) hint(23, [parcel, lot]);
  }
  const yes = find(utilities, /^[☑□]一括受電方式である/u);
  const no = find(utilities, /^[☑□]一括受電方式でない$/u);
  if (
    yes &&
    no &&
    yes.s[0] !== no.s[0] &&
    utilities.indexOf(yes) < utilities.indexOf(no) &&
    utilities.slice(utilities.indexOf(yes), utilities.indexOf(no)).some((r) => /^\d*電気ー*$/u.test(r.s))
  ) {
    // This says nothing about supply availability or switching retailers.
    put(171, yes.s.startsWith("☑") ? "一括受電方式である" : "一括受電方式でない", [yes, no]);
  }

  const listing = find(rows, /^IV付属書類/u);
  const attachments = listing ? rows.filter((r) => r.pageNumber === listing.pageNumber && r.side === listing.side) : [];
  const buildingCert = find(attachments, /区分建物登記事項証明書/u);
  const landCert = find(attachments, /土地登記事項証明書/u);
  if (buildingCert && landCert) {
    // In the two-column checklist only include the labelled item and its own checkbox.
    const certRow = (r: Row) => {
      const m = r.s.match(/[☑□]\d+\.(?:区分建物|土地)登記事項証明書[\dー-]*部/u);
      return m ? { ...r, text: m[0] } : undefined;
    };
    const a = certRow(buildingCert),
      b = certRow(landCert);
    if (a && b) hint(37, [a, b]);
  }
  const flags = find(hazard, /^水害ハザードマップの有無/u);
  const map = find(hazard, /^別添「[^「」]+ハザードマップ」のとおり/u);
  const mapName = map?.text.match(/^別添「[^「」\n]{1,65}ハザードマップ」/u)?.[0];
  const attachment = find(attachments, /ハザードマップ/u);
  if (
    flags &&
    map &&
    mapName &&
    hazard.indexOf(map) === hazard.indexOf(flags) + 2 &&
    hazard[hazard.indexOf(flags) + 1].s.startsWith("水害ハザードマップにおける宅地建物の所在地")
  ) {
    const targets = [
      [114, /洪水\(([☑□]有・[☑□]無)\)/u],
      [117, /雨水出水\(内水\)\(([☑□]有・[☑□]無)\)/u],
      [120, /高潮\(([☑□]有・[☑□]無)\)/u],
    ] as const;
    for (const [id, label] of targets) if (pair(flags, label) === "有") put(id, mapName, [flags, map], true);
    const ref = attachment?.s.match(/[☑□]\d+\.[^☑□]{1,65}ハザードマップ/u);
    if (attachment && ref) evidence.mapAttachment = proofOf({ ...attachment, text: ref[0] });
  }

  const status = find(hazard, /^石綿使用調査結果の記録の有無/u);
  const asbestos = find(attachments, /^【石綿.*について/u);
  if (asbestos && status && pair(status, /有無\(([☑□]有・[☑□]無)\)/u) === "無") {
    const paragraph = attachments.slice(attachments.indexOf(asbestos) + 1, attachments.indexOf(asbestos) + 4);
    const quote = paragraph
      .map((r) => r.text)
      .join("")
      .match(/(?:対象不動産|本物件)(?:建物)?に[もは]?(?:アスベスト|石綿)[^。]{1,60}実態は不明です。/u);
    if (quote) hint(131, { ...asbestos, text: quote[0] });
  }
}

// Use the fund/fee block only, and bind each amount to its own date.
// When amounts, ticks or dates disagree the original remains a manual reference.
function feeRemark(id: 197 | 200, rows: Row[], put: Put, hint: Hint) {
  const fund = id === 197;
  const start = rows.findIndex((r) => (fund ? r.s.startsWith("計画修繕積立金制度") : r.s === "(7)通常の管理費用の額"));
  if (start < 0) return;
  const stop = rows.findIndex((r, i) => i > start && r.s.startsWith("(8)管理組合の名称"));
  const block = rows.slice(start, stop < 0 ? undefined : stop);
  const unit = find(block, /^(?:通常の管理費)?当該専有部分に係る滞納の有無/u);
  const whole = find(block, /^一棟の建物\(団地\)に係る滞納に関する情報の開示/u);
  if (!unit || !whole || block.indexOf(unit) >= block.indexOf(whole)) return;
  const supporting = block
    .slice(block.indexOf(unit), block.indexOf(whole) + 3)
    .filter((r) => !r.s.startsWith("物件番号") && !r.s.startsWith("取引番号"));
  hint(id, supporting);
  const amount = (text: string) => {
    const m = text.match(/^金(\d{1,3}(?:,\d{3})+|\d+)円\((\d{4})年(\d{1,2})月(\d{1,2})日現在\)$/u);
    if (!m) return;
    const [year, month, day] = m.slice(2).map(Number);
    const d = new Date(Date.UTC(year, month - 1, day));
    const n = Number(num(m[1]));
    if (
      !Number.isSafeInteger(n) ||
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() + 1 !== month ||
      d.getUTCDate() !== day
    )
      return;
    return { n, value: text.slice(1).replace("(", "（").replace(")", "）") };
  };
  const arrears = unit.s.match(/滞納の有無\(([☑□]有・[☑□]無):滞納額(金.+現在\))\)$/u);
  const resident = arrears && amount(arrears[2]);
  const disclosed = pair(whole, /開示\(([☑□]有・[☑□]無)\)$/u);
  const balance = find(block.slice(block.indexOf(whole) + 1), /^滞納額金/u);
  const building = balance && amount(balance.s.slice("滞納額".length));
  if (
    !resident ||
    !building ||
    !balance ||
    disclosed !== "有" ||
    flag(arrears[1].replace("・", "")) !== (resident.n > 0 ? "有" : "無")
  )
    return;
  const detail = ["当該専有部分の滞納額：" + resident.value, "一棟の建物の滞納額：" + building.value];
  const sources = block.slice(block.indexOf(unit), block.indexOf(balance) + 1);
  if (fund) {
    const total = find(sources, /^すでに積立てられている額$/u);
    const saved = total && amount(sources[sources.indexOf(total) - 1]?.s ?? "");
    if (!saved) return;
    detail.push("積立済額：" + saved.value);
  } else {
    for (const label of ["管理費等の支払い方法", "管理費等の改定予定"]) {
      const extra = find(rows, new RegExp("^[0-9]+" + label + ":"));
      if (extra && extra.cells.length === 1 && extra.s.length < 140 && extra.text.includes(label)) {
        sources.push(extra);
        detail.push(extra.text.slice(extra.text.indexOf(label)));
      }
    }
  }
  put(id, detail.join("\n"), sources, true);
}
