import type { QuickRow } from "@/lib/property-quick-tables";
import type { QuickFact } from "@/lib/property-quick-reader";
import { QUICK_AUTO_KEYS, QUICK_CHECK_KEYS } from "@/lib/property-quick-fields";
import { collectSuggestions } from "@/lib/property-quick-suggestions";

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");
const only = <T>(items: T[]) => (items.length === 1 ? items[0] : undefined);
const key = (id: number) => "c3_" + String(id).padStart(3, "0");
const cell = (r: QuickRow | undefined, j: number) => norm(r?.cells[j]?.text ?? "");
export type Propose = (
  id: number,
  value: string,
  source: QuickRow[],
  detail?: string,
  road?: QuickFact["sourceRow"],
) => void;

export function collectExtendedFacts(
  pages: QuickRow[][],
  facts: QuickFact[],
  evidence: Record<string, { pageNumber: number; sourceText: string }>,
) {
  const rows = pages.flat();
  const unique = (pattern: RegExp) => only(rows.filter((r) => pattern.test(r.s)));
  const at = (r: QuickRow, n: number) => pages[r.pageNumber - 1][r.line + n];
  const block = (r: QuickRow, n: number) => pages[r.pageNumber - 1].slice(r.line, r.line + n);
  const hit = (id: number) => only(facts.filter((f) => f.fieldKey === key(id)));
  const propose: Propose = (id, value, source, detail, road) => {
    const fieldKey = key(id);
    // An area printed with a volume unit is a review prompt only.
    const clear = QUICK_AUTO_KEYS.has(fieldKey) && id !== 19;
    if (
      !source.length ||
      (!QUICK_AUTO_KEYS.has(fieldKey) && !QUICK_CHECK_KEYS.has(fieldKey)) ||
      (!value && !detail) ||
      value.length > 450 ||
      (detail?.length ?? 0) > 700
    )
      return;
    const sourceText = source
      .map((r) => r.text)
      .join("\n")
      .slice(0, 950);
    const base = { pageNumber: source[0].pageNumber, sourceText, sourceRow: road };
    if (value) facts.push({ ...base, fieldKey, value, uncertainty: clear ? "clear" : "unclear" });
    if (detail)
      facts.push({ ...base, fieldKey: fieldKey + "__detail", value: detail, uncertainty: clear ? "clear" : "unclear" });
  };
  const land = unique(/^\(2\)土地\(借地権の場合/u);
  const title = unique(/^\d+\.一棟の建物の表示$/u);
  const parcel = unique(/^符号所在および地番地目地積\(登記\)m2権利の種類敷地権の割合$/u);
  // Reconcile the registration number and locality independently. Never split
  // a postal address, infer a parcel count from its area or count blank rows.
  if (
    title &&
    parcel &&
    land &&
    title.pageNumber === parcel.pageNumber &&
    title.line < parcel.line &&
    hit(27) &&
    hit(31) &&
    hit(25)
  ) {
    const b = only(block(title, parcel.line - title.line).filter((r) => r.s.startsWith("所在")));
    const lot = at(parcel, 1),
      ref = at(land, 1);
    const total = only(block(parcel, 16).filter((r) => r.s.startsWith("合計")));
    const id = cell(ref, 1);
    if (
      total &&
      lot &&
      b &&
      b.cells.length === 4 &&
      ref?.cells.length === 2 &&
      cell(ref, 0) === "地番" &&
      /^\d+番$/u.test(id) &&
      cell(b, 3) === id + "地" &&
      cell(lot, 0) === "1" &&
      cell(lot, 1) === cell(b, 2) + id &&
      /丁目$/u.test(cell(b, 2)) &&
      total.cells.length === 2 &&
      cell(total, 1).replaceAll(",", "") === cell(lot, 3).replaceAll(",", "") &&
      cell(total, 1).replaceAll(",", "") === hit(27)?.value &&
      at(total, 1)?.s.startsWith("権利の種類") &&
      !block(title, total.line - title.line + 2).some((r) => /別紙|別添|ほか|他\d+筆|未登記/u.test(r.s))
    ) {
      const parcels = block(lot, total.line - lot.line).filter((r) => r.s !== "/");
      if (parcels.length === 1 && parcels[0] === lot) {
        propose(6, lot.cells[1].text, [b, parcel, lot]);
        propose(24, b.cells[2].text, [parcel, lot, b]);
        propose(30, String(parcels.length), [parcel, lot, total]);
      }
    }
  }
  const owner = unique(/^\(1\)区分所有建物\(詳細は別添/u);
  if (owner && land && owner.pageNumber === land.pageNumber && land.line > owner.line + 5) {
    const registry = block(owner, land.line - owner.line),
      [, address, label, person, start] = registry;
    const addressFact = hit(38),
      nameFact = hit(39);
    if (
      start?.s === "甲" &&
      label?.s === "名義人" &&
      cell(address, 0) === "住所" &&
      cell(person, 0) === "氏名" &&
      address.cells.length === 2 &&
      person.cells.length === 2 &&
      /^[\p{sc=Han}々]{2,10}\s+[\p{sc=Han}々]{1,10}$/u.test(person.cells[1].text) &&
      /[都道府県市区町村].+\d/u.test(cell(address, 1)) &&
      !registry.slice(1).some((r) => /共有|持分|同上|別紙|相続|法人|会社|ほか|外\d+名/u.test(r.s)) &&
      ["名義人", "住所", "氏名"].every((t) => registry.filter((r) => r.s.startsWith(t)).length === 1) &&
      addressFact &&
      nameFact &&
      norm(addressFact.value) === cell(address, 1) &&
      norm(nameFact.value) === cell(person, 1)
    ) {
      addressFact.uncertainty = "clear";
      nameFact.uncertainty = "clear";
    }
    if (/詳細は別添の登記事項証明書(?:\(登記簿謄抄本\))?等参照/u.test(owner.s)) propose(37, "該当", [owner]);
  }
  if (land) {
    const [, lot, a, name, b, note, ...rest] = block(land, 13);
    if (
      lot?.s.startsWith("地番") &&
      cell(a, 0) === "住所" &&
      name?.s === "名義人" &&
      cell(b, 0) === "氏名" &&
      note?.cells.length === 1 &&
      note.s === "敷地権につき建物と一体" &&
      cell(a, 1) === note.s &&
      cell(b, 1) === note.s &&
      rest
        .slice(0, 5)
        .map((r) => r.s)
        .join("") === "甲区所有権にかかる権利に関する事項" &&
      rest[5]?.s === note.s &&
      rest[6]?.s === "乙"
    ) {
      propose(50, note.text, [land, note, ...rest.slice(0, 5)]);
      // The annotation belongs in the existing note field. The two printed
      // occurrences are reviewable exclusions and never name/address values.
      if (a.cells.length === 2 && b.cells.length === 2) {
        propose(46, a.cells[1].text, [land, a, name, b]);
        propose(47, b.cells[1].text, [land, a, name, b]);
      }
    }
  }
  const frontage = unique(/^公道・私道の別接道方向幅員接道の長さ左記道路幅員/u);
  const end = unique(/^道路位置指定$/u);
  if (
    frontage &&
    end &&
    end.pageNumber === frontage.pageNumber &&
    end.line > frontage.line &&
    end.line < frontage.line + 16
  ) {
    const group = block(frontage, end.line - frontage.line);
    const edge = frontage.cells[4]?.x;
    const note = group.flatMap((r) => r.cells.filter((c) => c.x >= edge - 1).map((c) => c.text)).join("");
    const text = norm(note);
    const m =
      /本物件(北東|南東|北西|南西|東|南|西|北)側道路は、建築基準法第42条2項に定める道路であり、道路中心線から水平距離(\d+(?:\.\d+)?)mに後退した線が道路境界線とみなされます。/u.exec(
        text,
      );
    if (
      m &&
      text.split("水平距離").length === 2 &&
      text.split("側道路").length === 2 &&
      text.match(/\d+(?:\.\d+)?m/gu)?.length === 1 &&
      Number(m[2]) > 0
    ) {
      const side = m[1] + "側";
      const road = only(
        facts.filter((f) => f.fieldKey === key(77) && f.value === side && f.pageNumber === frontage.pageNumber),
      );
      const row = only(group.filter((r) => r.s.includes(side) && /^\d+(?:公道|私道)/u.test(r.s)));
      if (road?.sourceRow && row && road.sourceRow.rowKey === "row-" + row.line) {
        const proof = [{ ...row, text: note }];
        propose(84, m[2], proof, undefined, road.sourceRow);
        propose(79, "建築基準法第42条第2項道路", proof, undefined, road.sourceRow);
      }
    }
  }
  const own = unique(/^\d対象不動産に付随する専用使用権について$/u);
  if (
    own &&
    at(own, 1)?.s === "名称使用部分、面積、期間、料金等" &&
    cell(at(own, 2), 0) === "バルコニー" &&
    cell(at(own, 3), 0) === "玄関扉、窓枠、窓ガラス" &&
    [2, 3].every((i) => /^対象不動産付設部分、(?:面積[^、]+、)?区分所有権存続中、無償$/u.test(cell(at(own, i), 1))) &&
    at(own, 4)?.s.startsWith("(5)") &&
    hit(18)?.value === "有"
  ) {
    propose(185, "有", block(own, 4));
    const balcony = at(own, 2);
    const inconsistent = /、面積約?(\d+(?:\.\d+)?)m3、/u.exec(cell(balcony, 1));
    if (inconsistent && Number(inconsistent[1]) > 0 && !hit(19))
      propose(19, inconsistent[1], [own, at(own, 1), balcony]);
  }
  const fee = unique(/^\(\d+\)通常の管理費用の額$/u);
  if (
    fee &&
    at(fee, 2)?.s === "通常の管理費" &&
    at(fee, 3)?.s.startsWith("滞納の有無") &&
    at(fee, 4)?.s.startsWith("水道料:") &&
    at(fee, 5)?.s === "口頭確認)" &&
    /^\(\d+\)管理組合全体/u.test(at(fee, 6)?.s ?? "")
  ) {
    const both = at(fee, 4).text + at(fee, 5).text;
    if (
      /^水道料:[^:]{2,64}請求先:[^:]{1,20}空室時の負担:(?:有|無)\((?:平成|令和)\d+年\d+月\d+日管理会社へ口頭確認\)$/u.test(
        norm(both),
      )
    )
      propose(200, both, [fee, at(fee, 4), at(fee, 5)]);
  }
  // Only one unambiguous section per document may be applied unattended.
  const guards = new Map<number, RegExp>([
    [55, /区域区分$/u],
    [73, /地方公共団体の条例等による制限$/u],
    [144, /定期調査報告の対象である場合/u],
    [176, /共用部分の持分の割合/u],
    [186, /名称専用使用をなしうる者専用使用料の有無とその帰属先備考/u],
  ]);
  const uniqueSections = new Set([...guards].filter(([, pattern]) => unique(pattern)).map(([id]) => id));
  const guarded: Propose = (id, value, source, detail, road) => {
    if (guards.has(id) && !uniqueSections.has(id)) return;
    propose(id, value, source, detail, road);
  };
  for (const page of pages)
    collectSuggestions(page, guarded, (ids, source) => {
      if (source.length)
        for (const id of ids)
          evidence[key(id)] = {
            pageNumber: source[0].pageNumber,
            sourceText: source
              .map((r) => r.text)
              .join("\n")
              .slice(0, 1400),
          };
    });
}
