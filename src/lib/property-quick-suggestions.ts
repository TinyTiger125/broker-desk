import type { QuickRow } from "@/lib/property-quick-tables";
import type { Propose } from "@/lib/property-quick-extended";
const norm = (v: string) => v.normalize("NFKC").replace(/\s+/gu, "");
type Hint = (ids: number[], source: QuickRow[]) => void;

// Match the tick to the printed column and then to the *numbered* explanatory
// heading. A wrapped label can straddle the tick. An unmatched tick voids the set.
function ordinances(rows: QuickRow[], propose: Propose, hint: Hint) {
  const start = rows.findIndex((r) => /^□2\.古都保存法/u.test(r.s));
  const end = rows.findIndex((r) => /^\d+\.私道に関する負担金/u.test(r.s));
  if (start < 0 || end <= start) return;
  const headings = rows.slice(start, end).flatMap((r) =>
    r.cells.flatMap((c) => {
      const m = /^(\d+)\.([^:]{2,35}法):/u.exec(norm(c.text));
      return m ? [{ n: m[1], name: m[2], row: r }] : [];
    }),
  );
  if (!headings.length) return;
  hint([87], rows.slice(headings[0].row.line, end));
  const table = rows.slice(start, headings[0].row.line);
  const marks = table.flatMap((r) => r.cells.filter((c) => /^[☑✓✔]$/u.test(c.text)).map((c) => ({ r, c })));
  if (
    marks.length !== headings.length ||
    table.reduce((n, r) => n + (r.s.match(/[☑✓✔]/gu)?.length ?? 0), 0) !== marks.length
  )
    return;
  const selected = new Set<string>();
  for (const { r, c } of marks) {
    const label = table
      .slice(Math.max(0, r.line - start - 1), r.line - start + 2)
      .flatMap((x) =>
        x.cells
          .filter(
            (t) =>
              Math.abs(t.x - c.x - c.width) < 3 &&
              (x === r || !x.cells.some((tick) => Math.abs(tick.x - c.x) < 3 && /^[□☑✓✔]$/u.test(tick.text))),
          )
          .map((t) => norm(t.text)),
      )
      .join("");
    const match = headings.filter((h) => label.startsWith(h.n + "." + h.name));
    if (match.length !== 1 || selected.has(match[0].name)) return;
    selected.add(match[0].name);
  }
  const proof = headings.map((h) => ({ ...h.row, text: h.n + ". " + h.name + "　" + h.row.text.slice(0, 55) }));
  propose(86, JSON.stringify(headings.map((h) => h.name)), proof);
}

function rules(rows: QuickRow[], propose: Propose) {
  const start = rows.findIndex((r) => r.s === "規約等の定めの有無制限の内容管理規約使用細則");
  const stop = rows.findIndex((r) => r.s.startsWith("その他制限について"));
  if (start < 0 || stop <= start || rows[start].cells.length !== 4) return;
  const [, content, article] = rows[start].cells;
  const groups = rows.slice(start + 1, stop);
  const names: [number, string, RegExp, RegExp][] = [
    [181, "ペットの飼育", /^動物/u, /ペット.*参照ください。$/u],
    [183, "フローリング", /^内装工事申請/u, /遮音等級制限.*。$/u],
    [182, "楽器の使用", /^ピアノ/u, /時.*。$/u],
  ];
  const index = names.map(([, title]) => groups.findIndex((r) => norm(r.cells[0]?.text ?? "") === title));
  if (index.some((v, i) => v < 0 || (i > 0 && v <= index[i - 1]))) return;
  const textCell = (row: QuickRow) =>
    row.cells.filter((c) => c.x >= content.x - content.width * 3 && c.x < article.x - article.width / 2);
  const starts = names.map(([, , re], i) =>
    groups.findIndex((r, j) => j > (i === 0 ? -1 : index[i - 1]) && j <= index[i] && re.test(r.s)),
  );
  if (starts.some((x) => x < 0)) return;
  for (const [i, [id, , first, last]] of names.entries()) {
    const part = groups.slice(starts[i], starts[i + 1] ?? groups.length);
    const marks = part.flatMap((r) =>
      r.cells.filter(
        (c) => c.x < groups[index[i]].cells[0].x + groups[index[i]].cells[0].width + 65 && /[☑✓✔□]/u.test(c.text),
      ),
    );
    const edge = marks[0]?.x;
    if (!edge || marks.some((m) => Math.abs(m.x - edge) > 3)) continue;
    const tickCells = part.flatMap((r) => r.cells.filter((c) => c.x >= edge - 1 && c.x < edge + 22));
    const flags = norm(tickCells.map((c) => c.text).join(""));
    if (!/^[☑✓✔]有□無$/u.test(flags)) continue;
    const lines = part
      .map((r) =>
        textCell(r)
          .filter((c) => c.x >= edge + 22)
          .map((c) => c.text)
          .join(""),
      )
      .filter(Boolean);
    const full = lines.join("");
    if (!first.test(full) || !last.test(full) || /[□☑✓✔]/u.test(full)) continue;
    propose(id, "該当", part, full);
  }
}

export function collectSuggestions(rows: QuickRow[], propose: Propose, hint: Hint) {
  ordinances(rows, propose, hint);
  rules(rows, propose);
  for (const { line: i, s } of rows) {
    const prev = rows[i - 1]?.s ?? "",
      next = rows[i + 1]?.s ?? "";
    const span = (n: number) => rows.slice(i, i + n);
    if (
      /^\d*区域区分$/u.test(next) &&
      /^□都市計画区域外(?:\(準都市計画区域の指定:□有□無\))?$/u.test(rows[i + 2]?.s ?? "")
    ) {
      const m = /^[☑✓✔]都市計画区域\(([□☑✓✔])市街化区域([□☑✓✔])市街化調整区域□区域区分のされていない区域\)$/u.exec(s);
      if (m && [m[1], m[2]].filter((x) => x !== "□").length === 1)
        propose(55, m[1] === "□" ? "市街化調整区域" : "市街化区域", span(3), "都市計画区域");
    }
    if (/^2[□☑✓✔]防火地域/u.test(s)) {
      const end = rows.findIndex((r) => r.line > i && r.s.startsWith("駐車場整備地区:"));
      if (end > i && end - i <= 14) {
        const area = rows.slice(i, end);
        const selected = area.flatMap((r) => Array.from(r.s.matchAll(/[☑✓✔]([^□☑✓✔]+)/gu), (m) => m[1]));
        if (selected.length === 2 && selected.includes("駐車場整備地区") && selected.includes("準防火地域"))
          propose(
            59,
            JSON.stringify(["準防火地域", "その他（　　　）"]),
            area.filter((r) => /[☑✓✔]/u.test(r.s)),
            "駐車場整備地区",
          );
      }
    }
    if (/^\d+地方公共団体の条例等による制限$/u.test(s)) {
      const end = rows.findIndex((r) => r.line > i && r.s.endsWith("。") && r.s.includes("ください"));
      const part = rows.slice(i + 1, i + 3);
      const detail = part.map((r) => r.text).join("");
      if (
        end === i + 2 &&
        !/[☑✔✓□]/u.test(detail) &&
        /^その他、地方公共団体等による制限を受ける場合があります。詳細は、別紙「地方公共団体の条例等による制限[^」]*」をご参照ください。$/u.test(
          norm(detail),
        )
      )
        propose(73, "", span(3), detail);
    }
    if (
      /^(?:建築基準法第12条の規定による)?定期調査報告の対象である場合[☑✓✔]該当□非該当$/u.test(s) &&
      /^定期調査報告書[☑✓✔]有□無$/u.test(next)
    )
      propose(144, "有", span(2), "定期調査報告の対象：該当");
    const share = /^共用部分の持分の割合[☑✓✔]専有部分の床面積の割合による□(\d+条参照)$/u.exec(s);
    if (share && prev.endsWith("管理規約") && !/[☑✓✔]/u.test(prev) && !share[1].startsWith("0"))
      propose(176, "専有部分の床面積の割合による", rows.slice(i - 1, i + 1), "管理規約" + share[1]);
    if (s === "名称専用使用をなしうる者専用使用料の有無とその帰属先備考" && prev.includes("専用使用権について")) {
      const end = rows.findIndex((r) => r.line > i && r.s.startsWith("(注)1."));
      if (end <= i || end - i > 50) continue;
      const rights = rows.slice(i + 1, end);
      const ref = rights.filter((r) => /^管理規約別表第\d+参照$/u.test(r.s));
      if (ref.length === 1 && rights.filter((r) => r.s.includes("管理規約")).length === 1)
        propose(186, ref[0].text, [rows[i - 1], ref[0]]);
      const paid = rights.filter((r) => /[☑✓✔]有[☑✓✔]管理組合$/u.test(r.s));
      const items = paid.map((r) => norm(rows[r.line + 1]?.cells[0]?.text ?? ""));
      if (
        items.join("/") === "駐車場/自転車置場/バイク置場" &&
        rights.filter((r) => /[☑✓✔]管理組合/u.test(r.s)).length === 3 &&
        paid.every((r) => rows[r.line + 2]?.s.includes("□無□")) &&
        rows[end + 1]?.s.includes("専用使用権ではありません")
      )
        propose(189, "管理組合（" + items.join("・") + "）", [
          rows[i],
          ...paid.flatMap((r) => [r, rows[r.line + 1]]),
          rows[end + 1],
        ]);
      hint([188], rows.slice(end, end + 2));
      hint([190], rows.slice(Math.max(i, paid[0]?.line - 1 || i), end + 4));
    }
    if (/^\(2\)土地\(借地権の場合/u.test(s)) hint([46, 47, 48, 49], span(11));
    if (s.startsWith("一括受電方式:")) hint([163, 165], span(3));
    if (s.startsWith("その他制限について")) hint([184], span(4));
    if (s.includes("対象不動産に付随する専用使用権について")) hint([187], span(4));
    if (s === "新耐震基準等に適合していることを証する書類") hint([147], span(3));
    if (/^\(\d+\)計画修繕積立金等に関する事項/u.test(s)) hint([197], span(9));
  }
}
