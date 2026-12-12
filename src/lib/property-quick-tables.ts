// Physical PDF coordinates. Text labels define column boundaries; page numbers,
// document fingerprints and fixed x/y offsets are not field identifiers.
export type QuickCell = { x: number; width: number; text: string };
export type QuickRow = { pageNumber: number; line: number; text: string; s: string; cells: QuickCell[] };
type Emit = (id: number, value: string | undefined, source: QuickRow) => void;

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");
const centre = (c: QuickCell) => c.x + c.width / 2;
const join = (cells: QuickCell[]) => norm(cells.map((c) => c.text).join(""));
const checked = (s: string) => /^[☑✔✓]$/u.test(s);
const flag = (s: string) => {
  if (/^[☑✔✓]有□無$/u.test(s)) return "有";
  if (/^□有[☑✔✓]無$/u.test(s)) return "無";
};
const one = (choices: string[], marks: string[]) => {
  if (marks.length !== choices.length || marks.filter(checked).length !== 1) return;
  return choices[marks.findIndex(checked)];
};

function mapColumns(rows: QuickRow[], i: number, emit: Emit) {
  const header = rows[i],
    label = rows[i + 1],
    values = rows[i + 2],
    title = rows[i + 3];
  if (label?.s !== "水害ハザードマップの有無" || !values || header.cells.length !== 3 || values.cells.length !== 6)
    return;
  const columns: Record<string, number> = { 洪水: 113, "雨水出水(内水)": 116, 高潮: 119 };
  const ids = header.cells.map((c) => columns[norm(c.text)]);
  if (ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== 3) return;
  const centres = header.cells.map(centre);
  const pitch = Math.min(centres[1] - centres[0], centres[2] - centres[1]);
  if (pitch <= 0) return;
  const statuses = ids.map((id, j) => {
    const pair = values.cells.slice(j * 2, j * 2 + 2);
    if (pair.some((c) => Math.abs(centre(c) - centres[j]) >= pitch / 2)) return;
    if (Math.abs((centre(pair[0]) + centre(pair[1])) / 2 - centres[j]) > pitch / 4) return;
    return flag(join(pair));
  });
  if (statuses.some((v) => !v)) return;
  const source = { ...values, text: [header, label, values].map((r) => r.text).join("\n") };
  // A single explicit common reference can serve all three selected columns.
  // Never propagate a title from a single hazard column.
  const common =
    title?.cells.length === 1 &&
    title.cells[0].x <= centres[0] &&
    title.cells[0].x + title.cells[0].width >= centres[1] &&
    statuses.every((v) => v === "有") &&
    /^別紙「各種[^「」]*ハザードマップ[^「」]*」(?:を)?(?:ご)?参照(?:ください|下さい)?。?$/u.test(title.s)
      ? title.text.match(/別紙「[^「」]+」/u)?.[0]
      : undefined;
  for (const [j, id] of ids.entries()) {
    emit(id, statuses[j], source);
    if (common) emit(id + 1, common, { ...title, text: source.text + "\n" + title.text });
  }
}

function utilities(rows: QuickRow[], i: number, emit: Emit) {
  const header = rows[i];
  const [now, plan, note] = header.cells;
  if (
    header.cells.length !== 3 ||
    norm(now.text) !== "直ちに利用可能な施設" ||
    !norm(plan.text).startsWith("整備予定") ||
    norm(note.text) !== "備考"
  )
    return;
  const boundaries = rows
    .slice(i + 1, i + 14)
    .flatMap((r) =>
      r.cells
        .filter(
          (c, index) =>
            c.x >= now.x + now.width && c.x < plan.x && /^[□☑✓✔]有[□☑✓✔]無/u.test(join(r.cells.slice(index))),
        )
        .map((c) => c.x),
    );
  if (boundaries.length !== 4 || Math.max(...boundaries) - Math.min(...boundaries) > plan.width / 8) return;
  const edge = Math.min(...boundaries) - 1;

  const end = rows.findIndex((r) => r.line > i && /^\d+\./u.test(r.s));
  const block = rows.slice(i + 1, end < 0 ? i + 18 : end);
  const headings = block.filter((r) => /^\d*(飲用水|電気|ガス|排水)$/u.test(norm(r.cells[0]?.text ?? "")));
  if (
    headings.length !== 4 ||
    headings.map((r) => norm(r.cells[0].text).replace(/^\d+/u, "")).join("/") !== "飲用水/電気/ガス/排水"
  )
    return;
  const [water, power, gas, drain] = headings;
  const readOptions = (label: QuickRow, id: number, names: string[]) => {
    // The option group begins one baseline above the centred item label.
    // Refuse a different layout, unknown option, partial row or duplicate mark.
    const group = rows.slice(label.line - 1, label.line + 2);
    if (group.length !== 3 || !group.every((r) => block.includes(r))) return;
    const cells = group.flatMap((r) =>
      r.cells.filter((c) => c.x > label.cells[0].x + label.cells[0].width && c.x < edge),
    );
    if (!cells.length || cells.some((c) => c.x + c.width > edge)) return;
    const value = join(cells).replace(/□$/u, "");
    const opts = [...value.matchAll(/([☑✔✓□])([^☑✔✓□]+)/gu)];
    if (
      opts.map((m) => m[0]).join("") !== value ||
      opts.length !== names.length ||
      opts.some((m, j) => m[2] !== names[j])
    )
      return;
    const selected = one(
      names,
      opts.map((m) => m[1]),
    );
    if (!selected || selected === "無") return;
    const source = { ...label, text: [header, ...group].map((r) => r.text).join("\n") };
    emit(id, selected, source);
    if (id === 157 && selected === "都市ガス") emit(158, selected, source);
  };
  readOptions(water, 154, ["公営水道", "私営水道", "井戸"]);
  readOptions(gas, 157, ["都市ガス", "個別プロパン", "集中プロパン", "無"]);
  readOptions(drain, 168, ["公共下水", "個別浄化槽", "集中浄化槽"]);
  const powerRows = rows.slice(power.line - 2, power.line + 1);
  const noteStart = powerRows[0]?.cells.find((c) => c.x > plan.x + plan.width && c.text.startsWith("一括受電方式"));
  if (noteStart && /^一括受電方式:□有[☑✔✓]無/u.test(powerRows[0].s)) {
    const noteEdge = noteStart.x - 1;
    const notes = powerRows.flatMap((r) => r.cells.filter((c) => c.x > noteEdge).map((c) => c.text)).join("");
    if (/^一括受電方式ではありません。[^□☑]{1,120}。$/u.test(notes))
      emit(171, notes, { ...power, text: powerRows.map((r) => r.text).join("\n") });
  }
}

// Read the first rule row only when the printed columns, both checkboxes,
// section boundaries and each item of the article reference are unambiguous.
function usage(rows: QuickRow[], i: number, emit: Emit) {
  const header = rows[i];
  if (header.cells.length !== 4 || !rows[i - 1]?.s.includes("専有部分の用途その他の利用の制限")) return;
  const [, content, article, bylaw] = header.cells;
  const area = rows.slice(i + 1, i + 12);
  const stop = area.findIndex((r) => /^[□☑✔✓]無$/u.test(r.s));
  if (stop < 1) return;
  const group = area.slice(0, stop + 1);
  const label = group.find((r) => norm(r.cells[0]?.text ?? "") === "用途制限");
  if (!label || group.filter((r) => r.s.includes("用途制限")).length !== 1) return;
  const yes = group.flatMap((r) => r.cells.filter((c) => /^[□☑✔✓]有$/u.test(norm(c.text))));
  const no = group[stop].cells[0];
  if (yes.length !== 1 || Math.abs(yes[0].x - no.x) > 3 || yes[0].x >= content.x) return;
  const status = flag(join([...yes, no]));
  const proof = { ...label, text: [header, ...group].map((r) => r.text).join("\n") };
  emit(178, status, proof);
  if (status !== "有") return;
  const refs = label.cells.slice(1);
  if (
    refs.length !== 4 ||
    !/^\d+(?:,\d+)*条-条$/u.test(join(refs)) ||
    refs[0].x < (centre(content) + centre(article)) / 2 ||
    refs[2].x < bylaw.x
  )
    return;
  emit(180, "管理規約" + join(refs.slice(0, 2)), proof);
  const pieces = group.flatMap((r) =>
    r.cells.filter((c) => c.x > yes[0].x + yes[0].width && c.x < article.x - article.width / 2),
  );
  if (!pieces.length || pieces.some((c) => c.x + c.width > article.x)) return;
  const text = pieces.map((c) => c.text).join("");
  if (/^.{1,145}(?:。|禁止)$/u.test(text)) emit(179, text, proof);
}

export function collectTableFacts(rows: QuickRow[], emit: Emit) {
  const section = (start: number, end: number) => ({
    ...rows[start],
    text: rows
      .slice(start, end + 1)
      .map((r) => r.text)
      .join("\n"),
  });
  for (const row of rows) {
    const { line: i, s } = row;
    const prev = rows[i - 1]?.s ?? "",
      next = rows[i + 1]?.s ?? "",
      following = rows[i + 2]?.s ?? "";
    if (next === "水害ハザードマップの有無") mapColumns(rows, i, emit);
    if (s.startsWith("直ちに利用可能な施設")) utilities(rows, i, emit);
    if (s === "規約等の定めの有無制限の内容管理規約使用細則") usage(rows, i, emit);
    if (s === "バルコニー" && rows[i - 2]?.s.startsWith("名称専用使用をなしうる者") && rows[i + 1]) {
      const left = rows[i - 1].cells.slice(0, 2),
        right = rows[i + 1].cells.slice(0, 2);
      if (
        left.length === 2 &&
        right.length === 2 &&
        Math.abs(left[0].x - right[0].x) < 3 &&
        left[0].x > row.cells[0].x &&
        left[1].x < rows[i - 2].cells[1]?.x
      )
        emit(18, flag(join([...left, ...right])), section(i - 2, i + 1));
    }
    if (
      s.startsWith("バルコニー") &&
      prev.includes("使用部分、面積") &&
      rows[i - 2]?.s.includes("対象不動産に付随する専用使用権")
    ) {
      // Do not silently convert volume (m³) or an unknown unit into area.
      emit(19, /面積約?(\d+(?:\.\d+)?)m2(?:、|$)/u.exec(s)?.[1], section(i - 2, i));
    }
    if (
      /共用部分に関する規約等の定め[☑✓✔]有□無$/u.test(s) &&
      following === "共用部分" &&
      rows[i + 3]?.s === "の範囲管理規約" &&
      rows[i + 1].cells.length === 2
    ) {
      const [scope, ref] = rows[i + 1].cells;
      if (/^\d+条参照$/u.test(norm(ref.text)) && /等$/u.test(scope.text))
        emit(175, scope.text + "　管理規約" + ref.text, section(i, i + 3));
    }
  }
}

const areas: [number, string][] = [
  [108, "造成宅地防災区域"],
  [109, "土砂災害警戒区域"],
  [111, "津波災害警戒区域"],
];
const limits: [number, string][] = [
  [65, "道路斜線制限"],
  [66, "隣地斜線制限"],
  [67, "北側斜線制限"],
  [68, "日影による中高層の建築物の制限"],
  [69, "絶対高さ制限"],
  [174, "共用部分に関する規約等の定め"],
  [193, "計画修繕積立金制度"],
];

export function collectLabelFacts(rows: QuickRow[], emit: Emit) {
  const proof = (i: number, j: number) => ({
    ...rows[i],
    text: rows
      .slice(i, j + 1)
      .map((r) => r.text)
      .join("\n"),
  });
  for (const row of rows) {
    const { s, line: i } = row;
    const prev = rows[i - 1]?.s ?? "",
      next = rows[i + 1]?.s ?? "",
      second = rows[i + 2]?.s ?? "";
    for (const [id, label] of limits) {
      const parts = s.split(label);
      if (parts.length !== 2 || /非該当|適用外|参考|例示|記入例/u.test(parts[0])) continue;
      const choice = /^([□☑✔✓]有[□☑✔✓]無)(?![□☑✔✓])/u.exec(parts[1]);
      if (choice) emit(id, flag(choice[1]), row);
    }
    if (/^[付附]属建物表示$/u.test(prev)) emit(20, /^[付附]属建物有無(有|無)符号種類$/u.exec(s)?.[1], proof(i - 1, i));
    if (/^上記壁芯面積は、.{1,100}に基づきます。$/u.test(s) && rows.some((r) => r.s.includes("専有部分の建物の表示")))
      emit(21, row.text, row);
    if (prev.endsWith("対象不動産に含まれる私道に関する負担の内容")) {
      const status = flag(/^負担面積([☑✔✓□]有[☑✔✓□]無)(?![☑✔✓□])/u.exec(s)?.[1] ?? "");
      emit(103, status, proof(i - 1, i));
      if (status === "有") {
        const share = /\(持分(\d+分の\d+|\d+\/\d+)\)$/u.exec(s)?.[1];
        if (share && validFraction(share)) emit(105, share, proof(i - 1, i));
        const stop = rows.findIndex((r) => r.line > i && r.s.includes("対象不動産に含まれない私道に関する事項"));
        if (next.startsWith("負担金の有無") && stop > i + 2 && stop <= i + 6) {
          const body = rows
            .slice(i + 2, stop)
            .map((r) => r.text)
            .join("");
          if (/私道負担/u.test(body) && body.endsWith("。")) emit(107, body, proof(i - 1, stop - 1));
        }
      }
    }
    for (const [id, label] of areas) {
      if (!prev.endsWith("当該宅地建物が" + label + "内か否か")) continue;
      const parts = s.split(label);
      if (parts.length !== 2 || parts[0].includes("特別")) continue;
      const m = /^([☑✔✓□])内([☑✔✓□])外(?:\([^☑✔✓□]*\))?$/u.exec(parts[1]);
      if (m) emit(id, one(["内", "外"], m.slice(1)), proof(i - 1, i));
    }
    if (prev.endsWith("石綿使用調査の内容")) {
      const m = /^石綿使用調査結果の記録の有無([☑✔✓□])有([☑✔✓□])無([☑✔✓□])不明$/u.exec(s);
      if (m) {
        const record = one(["有", "無", "不明"], m.slice(1));
        emit(124, record, proof(i - 1, i));
        if (record === "有") {
          const date =
            /^分析実施日[：:]\s*((?:(?:令和|平成|昭和)?(?:元|\d+)年\d+月\d+日)(?:[～~〜](?:令和|平成|昭和)?(?:元|\d+)年\d+月\d+日)?)$/u.exec(
              rows[i + 1]?.text ?? "",
            );
          emit(126, date?.[1], proof(i, i + 1));
          const parts = rows[i + 2]?.text.split("調査結果");
          if (parts?.length === 2 && /^採取部位[：:]/u.test(parts[0])) {
            emit(128, parts[0].replace(/^採取部位[：:]/u, "").trim(), proof(i, i + 2));
            const ref = rows[i + 3]?.text;
            if (/^[：:]\s*[^。]{1,40}$/u.test(parts[1]) && ref && /^詳細は、別紙「.+」.*参照.{0,6}。$/u.test(ref))
              emit(131, "調査結果" + parts[1] + "。" + ref, proof(i + 2, i + 3));
          }
        }
      }
    }
    if (s.includes("耐震診断の内容") && s.includes("以前に新築の工事に着手した建物")) {
      const m = /\(([□☑✔✓])該当する([□☑✔✓])該当しない(?:ので説明を省略します)?\)$/u.exec(s);
      if (m) emit(145, one(["該当する", "該当しない"], m.slice(1)), row);
    }
    if (
      s === "新耐震基準等に適合していることを証する書類" &&
      /以前に新築の工事に着手した住宅である場合[☑✓✔]該当□非該当$/u.test(prev) &&
      /^書類名:\(耐震診断結果報告書[^()]*\)$/u.test(second) &&
      flag(next) === "有"
    )
      emit(146, flag(next), proof(i - 1, i + 2));
    if (
      /^耐震診断の有無[☑✔✓]有□無□不明$/u.test(s) &&
      prev.includes("耐震診断の内容") &&
      next.endsWith("。") &&
      /^詳細は、別紙「.+」.*参照.{0,6}。$/u.test(second) &&
      !/[☑□]/u.test(next)
    )
      emit(153, rows[i + 1].text + rows[i + 2].text, proof(i, i + 2));
    if (/^計画修繕積立金制度[☑✔✓]有□無規約の定め別添管理規約/u.test(s)) {
      const refs = /管理規約(\d+(?:,\d+)*)条を参照(?:下さい|ください)。?$/u.exec(s);
      if (refs) emit(194, "管理規約" + refs[1] + "条", row);
    }
    if (/^管理の形態/u.test(s)) {
      const m = /^管理の形態([□☑✔✓])全部委託管理([□☑✔✓])一部委託管理([□☑✔✓])自主管理$/u.exec(s);
      if (m) emit(201, one(["全部委託管理", "一部委託管理", "自主管理"], m.slice(1)), row);
    }
    if (prev.endsWith("建物の維持修繕の実施状況の記録") && next === "専有部分") {
      const record = /^共用部分([□☑✔✓]有[□☑✔✓]無)([^□☑✔✓]*)$/u.exec(s);
      if (!record) continue;
      const status = flag(record[1]);
      emit(208, status, proof(i - 1, i));
      if (status === "有" && /^別紙「[^「」]+」.*参照.{0,6}。$/u.test(record[2])) emit(209, record[2], proof(i - 1, i));
      const unit = /^([□☑✔✓]有[□☑✔✓]無)(記録無[し]?|記録なし)$/u.exec(second);
      if (unit && flag(unit[1]) === "無" && rows[i + 3]?.s === "(売買対象部分)")
        emit(211, unit[2], proof(i + 1, i + 3));
    }
    // Default to review until the whole registration block has been checked. Never interpret an incorporation
    // note as a person, nor use a building owner to populate a land owner.
    if (/^\(\d+\)(?:区分所有建物|土地)/u.test(s) && rows.some((r) => r.s.includes("登記簿に記録された事項"))) {
      const section = rows.slice(i + 1, i + 6);
      const owner = section.findIndex((r) => r.s === "名義人");
      if (owner < 1 || !section[owner + 1]) continue;
      const left = section[owner - 1],
        right = section[owner + 1];
      if (
        left.cells.length !== 2 ||
        right.cells.length !== 2 ||
        norm(left.cells[0].text) !== "住所" ||
        norm(right.cells[0].text) !== "氏名"
      )
        continue;
      if (/敷地権|同上|別紙|参照/u.test(left.s + right.s)) continue;
      const first = s.includes("区分所有建物") ? 38 : 46;
      emit(first, left.cells[1].text, proof(i, right.line));
      emit(first + 1, right.cells[1].text, proof(i, right.line));
    }
  }
}

export function validFraction(value: string) {
  if (!/^\d+(?:\/|分の)\d+$/u.test(value)) return false;
  const [numerator, denominator] = value.includes("/") ? value.split("/") : value.split("分の").reverse();
  return (
    [numerator, denominator].every((v) => /^\d+$/u.test(v) && Number.isSafeInteger(Number(v)) && Number(v) > 0) &&
    Number(numerator) <= Number(denominator)
  );
}
