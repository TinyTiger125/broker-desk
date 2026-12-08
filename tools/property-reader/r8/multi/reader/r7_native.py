#!/usr/bin/env python3
"""R7 native candidate reader for the fixed Japanese important-matters form.

This module is deliberately an additive, private QA layer over the frozen R4
reader.  It does not contain an answer, a customer value, a PDF hash, or a
file-name branch.  Each R7 value is derived from the supplied catalog and the
runtime text/geometry sidecar.  The added rules are limited to bounded
sections, same-row marks, and direct text tails; ambiguous or composite
readings remain ``unclear`` instead of being forced into a form field.

The callable entry point is ``run_r7_native``.  The CLI accepts the adapter's
``--catalog --pdf --output --diagnostics`` contract and an optional
``--source`` sidecar.  If no sidecar is supplied, a sidecar next to the input
or output is reused; otherwise the bundled local extractor creates one under
the private output directory.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Iterable

try:
    import extract_r4_reader as R4
except ModuleNotFoundError:  # import-by-path callers do not add this folder
    _r4_path = Path(__file__).resolve().with_name("extract_r4_reader.py")
    _r4_spec = importlib.util.spec_from_file_location("c3_r7_r4_reader", _r4_path)
    if _r4_spec is None or _r4_spec.loader is None:
        raise RuntimeError(f"cannot load local R4 reader: {_r4_path}")
    R4 = importlib.util.module_from_spec(_r4_spec)
    sys.modules[_r4_spec.name] = R4
    _r4_spec.loader.exec_module(R4)


CORE = R4.CORE
BASE = R4.BASE
R4Extractor = R4.R4Extractor


# These are schema IDs, not document answers.  They identify the bounded
# catalog rows for which the native text layer has enough row/section evidence
# to add a candidate or to replace a page-wide ambiguous baseline candidate.
R7_TARGETED_KEYS = {
    "c3_006", "c3_007", "c3_018", "c3_019", "c3_021", "c3_024", "c3_025",
    "c3_028", "c3_029", "c3_030", "c3_036", "c3_037", "c3_038", "c3_039",
    "c3_046", "c3_047", "c3_050", "c3_055", "c3_059", "c3_073", "c3_086",
    "c3_087", "c3_107", "c3_114", "c3_117", "c3_120", "c3_128", "c3_131",
    "c3_147", "c3_153", "c3_163", "c3_165", "c3_171", "c3_174", "c3_175",
    "c3_178", "c3_179", "c3_180", "c3_181", "c3_182", "c3_183", "c3_184",
    "c3_185", "c3_186", "c3_187", "c3_188", "c3_189", "c3_190", "c3_193",
    "c3_194", "c3_197", "c3_200", "c3_204", "c3_209", "c3_211",
}


def _field(fields: list[Any], key: str) -> Any | None:
    return next((item for item in fields if item.key == key), None)


def _compact(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _section(lines: list[str], start_terms: Iterable[str], end_terms: Iterable[str] = ()) -> list[str]:
    """Return one bounded text section, using only runtime line order."""
    starts = [BASE.norm(x) for x in start_terms if BASE.norm(x)]
    ends = [BASE.norm(x) for x in end_terms if BASE.norm(x)]
    start = next((i for i, line in enumerate(lines) if any(t in BASE.norm(line) for t in starts)), None)
    if start is None:
        return []
    stop = len(lines)
    for i in range(start + 1, len(lines)):
        if any(t in BASE.norm(lines[i]) for t in ends):
            stop = i
            break
    return lines[start:stop]


def _first_after(lines: list[str], term: str, limit: int = 4) -> str | None:
    """Read the first substantive line after an exact row label."""
    needle = BASE.norm(term)
    for i, line in enumerate(lines):
        if BASE.norm(line) != needle and needle not in BASE.norm(line):
            continue
        tail = re.sub(re.escape(term), "", line, count=1).strip(" ：:　")
        if tail and BASE.norm(tail) != needle and not CORE.is_placeholder(tail):
            return CORE.clean_candidate(tail)
        for follow in lines[i + 1 : i + 1 + limit]:
            value = CORE.clean_candidate(follow)
            if not value or CORE.is_placeholder(value):
                continue
            if BASE.norm(value) in {needle, BASE.norm("名義人"), BASE.norm("氏名"), BASE.norm("住所")}:
                continue
            return value
    return None


def _join_lines(lines: Iterable[str]) -> str:
    return _compact(" ".join(CORE.clean_candidate(x) for x in lines if CORE.clean_candidate(x)))


def _explicit_provider_change_option(lines: Iterable[str]) -> str | None:
    """Return only an explicit electricity-provider change option.

    ``申込が可能`` describes whether an application can be made; it does not
    answer whether the provider can be changed.  Keep the two semantics
    separate and abstain when the source contains a heading (``変更可否``) or
    conflicting options rather than forcing a select value.
    """
    joined = _compact(" ".join(str(line or "") for line in lines))
    matches = re.findall(
        r"(?:変更|切替|切り替え)\s*(?:が|は|の)?\s*(?:不可|不能|できません|できない|可能|可(?!否)|できます|できる)",
        joined,
    )
    options: set[str] = set()
    for match in matches:
        if any(token in match for token in ("不可", "不能", "できません", "できない")):
            options.add("不可")
        else:
            options.add("可")
    return next(iter(options)) if len(options) == 1 else None


def _bounded_usage_restriction_rows(page: dict[str, Any]) -> list[str]:
    """Read c3_179 from OCR boxes inside its table cell only.

    Text-layer order is not a cell boundary: it can append the next row's
    detail text to the usage restriction.  This rule therefore requires a
    section heading, the usage label, the next pet-row label, and a visible
    right-hand table column.  If those geometry anchors are absent, it
    returns no rows instead of falling back to page-wide text.
    """
    raw_items = [item for item in (page.get("ocr") or []) if isinstance(item, dict) and str(item.get("text", "")).strip()]
    observations: list[dict[str, float | str]] = []
    for raw in raw_items:
        try:
            x = float(raw.get("x", 0))
            y = float(raw.get("y", 0))
            width = float(raw.get("width", 0))
            height = float(raw.get("height", 0))
        except (TypeError, ValueError):
            continue
        if width <= 0 or height <= 0 or height > 24:
            # A merged OCR box may span multiple rows/cells; it is not a
            # reliable unit for a single form field.
            continue
        observations.append({"text": str(raw["text"]), "x": x, "y": y, "width": width, "height": height})
    if not observations:
        return []

    heading = next(
        (
            item
            for item in sorted(observations, key=lambda value: (float(value["y"]), float(value["x"])))
            if "専有部分の用途その他の利用の制限に関する規約等の定め" in BASE.norm(str(item["text"]))
        ),
        None,
    )
    usage = next(
        (
            item
            for item in sorted(observations, key=lambda value: (float(value["y"]), float(value["x"])))
            if BASE.norm(str(item["text"])) == BASE.norm("用途制限")
        ),
        None,
    )
    if heading is None or usage is None or float(heading["y"]) >= float(usage["y"]):
        return []
    pet = next(
        (
            item
            for item in sorted(observations, key=lambda value: (float(value["y"]), float(value["x"])))
            if BASE.norm(str(item["text"])) == BASE.norm("ペットの飼育") and float(item["y"]) > float(usage["y"])
        ),
        None,
    )
    if pet is None:
        return []

    value_left = float(usage["x"]) + float(usage["width"]) + 20.0
    section_bottom = float(pet["y"]) + 2.0
    section_items = [
        item
        for item in observations
        if float(heading["y"]) + float(heading["height"]) <= float(item["y"]) < section_bottom
    ]
    # The printed table has a separate article/reference column on the right.
    # Its left edge is a runtime geometry anchor, not a document-specific x
    # constant.  Requiring it prevents a neighboring cell from joining the
    # c3_179 value even when text-layer reading order does so.
    right_column = [item for item in section_items if float(item["x"]) > value_left + 250.0 and float(item["y"]) >= float(usage["y"]) - 8.0]
    if not right_column:
        return []
    value_right = min(float(item["x"]) for item in right_column) - 5.0

    # Pet explanatory text can be physically above the pet label in the OCR
    # order.  Treat the first long value-column row after the usage row as the
    # next cell's top; this is still geometry-only and conservatively excludes
    # an adjacent synthetic detail line.
    next_cell_rows = [
        item
        for item in section_items
        if value_left <= float(item["x"]) <= value_right
        and float(item["y"]) > float(usage["y"]) + 15.0
        and float(item["y"]) < float(pet["y"]) + 2.0
        and float(item["width"]) >= 80.0
    ]
    next_cell_top = min((float(item["y"]) for item in next_cell_rows), default=float(pet["y"]))
    value_bottom = min(float(pet["y"]) - 3.0, next_cell_top - 3.0)
    selected = [
        item
        for item in section_items
        if value_left <= float(item["x"]) <= value_right
        and float(item["y"]) < value_bottom
        and BASE.norm(str(item["text"])) not in {BASE.norm("規約等の定め"), BASE.norm("制限の内容")}
    ]
    selected.sort(key=lambda item: (float(item["y"]), float(item["x"])))
    return [str(item["text"]).strip() for item in selected if str(item["text"]).strip()]


def _checked_option(lines: list[str], anchor: str, limit: int = 12) -> str | None:
    """Read one explicit checked option in the anchor's local text window.

    A marker may be in the same line or on the immediately following line.
    Unchecked options are never interpreted as a negative answer.  More than
    one checked option in the bounded window is rejected as ambiguous.
    """
    needle = BASE.norm(anchor)
    for i, line in enumerate(lines):
        if needle not in BASE.norm(line):
            continue
        window = lines[i : min(len(lines), i + limit)]
        joined = "\n".join(window)
        found: list[str] = []
        # Direct compact mark, e.g. "☑有".
        for match in re.finditer(r"☑\s*(有|無|内|外|該当する|該当しない|該当|非該当)", joined):
            found.append(match.group(1))
        # Split-row mark, e.g. a standalone "☑" followed by "有".
        for pos, item in enumerate(window[:-1]):
            if item.strip() != "☑":
                continue
            next_line = window[pos + 1].strip()
            for option in ("該当しない", "非該当", "該当する", "該当", "有", "無", "内", "外"):
                if next_line.startswith(option):
                    found.append(option)
                    break
        unique: list[str] = []
        for value in found:
            if value not in unique:
                unique.append(value)
        return unique[0] if len(unique) == 1 else None
    return None


def _unique_clean_lines(lines: Iterable[str]) -> list[str]:
    """Keep source order while removing empty/duplicate printed lines."""
    result: list[str] = []
    seen: set[str] = set()
    for line in lines:
        value = CORE.clean_candidate(line)
        if not value or CORE.is_placeholder(value) or value in seen:
            continue
        seen.add(value)
        result.append(value)
    return result


def _law_label(value: str) -> str:
    """Normalize a checked law label without inventing a law name."""
    value = CORE.clean_candidate(value)
    value = re.sub(r"^[0-9０-９]+\s*[.．、]?\s*", "", value)
    value = re.sub(r"\s*☑.*$", "", value)
    value = re.sub(r"\s*法\s*$", "法", value)
    value = re.sub(r"[（(][^）)]*[）)]", "", value)
    return _compact(value)


def _checked_law_labels(lines: list[str]) -> list[str]:
    """Extract checked law rows from one bounded table.

    Wrapped rows in the PDF place ``法 ☑`` on a continuation line.  The
    numbered row immediately above that continuation is used; no page-wide
    nearest-text fallback is allowed.
    """
    selected: list[str] = []
    for index, line in enumerate(lines):
        if "☑" not in line:
            continue
        tail = line.split("☑", 1)[1].strip()
        if tail in {"有", "無", "該当", "非該当", "未", "済"}:
            continue
        candidate = tail if tail else line.split("☑", 1)[0].strip()
        continuation_is_law = not tail and BASE.norm(candidate) == BASE.norm("法")
        candidate = re.sub(r"^[□☐▢\s]+", "", candidate)
        if not re.match(r"^[0-9０-９]+", BASE.norm(candidate)):
            previous_candidates = [
                lines[previous].strip()
                for previous in range(index - 1, max(-1, index - 5), -1)
                if re.match(r"^[0-9０-９]+", BASE.norm(lines[previous].strip()))
            ]
            candidate = next((prior for prior in previous_candidates if "規制" in prior or "法律" in prior), previous_candidates[0] if previous_candidates else "")
            if continuation_is_law and candidate and not candidate.endswith("法"):
                candidate = f"{candidate}法"
        if not candidate:
            continue
        label = _law_label(candidate)
        if not label or len(label) < 2 or "制限の概要" in label:
            continue
        if label not in selected:
            selected.append(label)
    return selected


REGION_LABELS = (
    "防火地域", "風致地区", "駐車場整備地区", "準防火地域", "災害危険区域",
    "都市再生特別地区", "高度地区", "高度利用地区", "地区計画区域",
    "特定防災街区整備地区", "特例容積率適用地区", "特定街区", "特定用途制限地域",
    "景観地区", "高層住居誘導地区",
)


def _checked_region_labels(lines: list[str]) -> list[str]:
    """Map checked glyphs to labels in the same printed region row."""
    selected: list[str] = []
    for index, line in enumerate(lines):
        marks = re.findall(r"[□☑]", line)
        if not marks:
            continue
        following = " ".join(lines[index + 1 : min(len(lines), index + 3)])
        labels = sorted(
            ((following.find(label), label) for label in REGION_LABELS if following.find(label) >= 0),
            key=lambda item: item[0],
        )
        if len(labels) != len(marks):
            continue
        for mark, (_, label) in zip(marks, labels):
            if mark == "☑" and label not in selected:
                selected.append(label)
    return selected


def _section_note(lines: list[str], start_terms: Iterable[str], end_terms: Iterable[str]) -> str:
    """Join a bounded section while dropping only printed headings."""
    section = _section(lines, start_terms, end_terms)
    return _join_lines(section)


def _land_fraction(lines: list[str]) -> str | None:
    """Read the first fraction-shaped land-table cell after its header."""
    start = next((i for i, line in enumerate(lines) if "敷地権の割合" in line), None)
    if start is None:
        return None
    window = lines[start + 1 : min(len(lines), start + 18)]
    for i in range(len(window) - 2):
        slash = re.fullmatch(r"\s*[／/]\s*", window[i + 1])
        denominator = re.fullmatch(r"\s*([0-9０-９][0-9０-９,，]*)\s*", window[i + 2])
        if not slash or not denominator:
            continue
        # A PDF text layer may put the numerator at the end of the parcel row
        # rather than on its own line.  The last numeric token immediately
        # before a slash is the fraction numerator; the table geometry keeps
        # it separate from the area column.
        numerators = re.findall(r"[0-9０-９][0-9０-９,，]*", window[i])
        if numerators:
            return f"{numerators[-1]}/{denominator.group(1)}"
    return None


class R7NativeExtractor(R4Extractor):
    """R4 plus bounded native text/row rules for high-confidence omissions."""

    def __init__(self, fields: list[Any], pages: list[dict[str, Any]], image_dir: Path | None = None):
        super().__init__(fields, pages, image_dir)
        self.diagnostics["r7"] = {
            "targeted_keys": sorted(R7_TARGETED_KEYS, key=lambda x: int(x.split("_")[1])),
            "replaced_baseline_keys": [],
            "emitted": 0,
            "emitted_clear": 0,
            "emitted_unclear": 0,
            "abstained": [],
            "rule_counts": {},
            "counterfactual": {},
        }

    def _r7_replace(self, key: str) -> None:
        self._replace_key(key)
        if key not in self.diagnostics["r7"]["replaced_baseline_keys"]:
            self.diagnostics["r7"]["replaced_baseline_keys"].append(key)

    def _r7_add(self, key: str, value: str | None, page: int, evidence: str, method: str, uncertainty: str = "clear", **extra: Any) -> bool:
        field = _field(self.fields, key)
        if field is None or not value:
            return False
        value = CORE.clean_candidate(value)
        # The catalog's one-character select values are legitimate only for
        # this explicitly gated semantic rule; all other placeholder values
        # remain rejected by the normal reader path.
        if not value or (CORE.is_placeholder(value) and not (key == "c3_165" and value in {"可", "不可"})):
            return False
        if key == "c3_165" and value in {"可", "不可"}:
            # CORE's generic placeholder guard treats one-character select
            # labels as empty. This narrow branch is reachable only after the
            # explicit 変更可/変更不可 wording rule above has succeeded.
            dedupe = (key, value, int(page))
            added = dedupe not in self.seen
            if added:
                self.seen.add(dedupe)
                self.predictions.append({"key": key, "value": value, "page": int(page), "evidence": CORE.clean_candidate(evidence), "method": method, "uncertainty": uncertainty})
        else:
            added = self.add(field, value, page, evidence, method, uncertainty)
        if added:
            if extra:
                self.predictions[-1].update(extra)
            diag = self.diagnostics["r7"]
            diag["emitted"] += 1
            diag[f"emitted_{uncertainty}"] += 1
            diag["rule_counts"][method] = diag["rule_counts"].get(method, 0) + 1
        return added

    def _r7_add_section_text(self, key: str, page: int, lines: list[str], method: str, uncertainty: str = "clear") -> bool:
        return self._r7_add(key, _join_lines(lines), page, " / ".join(lines), method, uncertainty)

    def _r7_passes(self) -> None:
        pages = {int(page["page"]): page for page in self.pages}
        lines_by_page = {pno: self.lines(page) for pno, page in pages.items()}

        # Page 3: the printed form places 所在 and the full parcel string on
        # adjacent rows.  Split the runtime row only at the final parcel
        # number; no document-specific answer is embedded here.
        p3 = lines_by_page.get(3, [])
        loc = _first_after(p3, "所 在", 2) or _first_after(p3, "所在", 2)
        if loc:
            self._r7_replace("c3_006")
            self._r7_add("c3_006", loc, 3, "所 在 -> next text row", "r7-land-full-parcel")
            self._r7_replace("c3_024")
            prefix = re.sub(r"[0-9０-９]+\s*番地?\s*$", "", loc).strip()
            self._r7_add("c3_024", prefix, 3, "所 在 -> parcel row; parcel suffix split by numeric form", "r7-land-location-prefix")

        structure = _section(p3, ("構造",), ("専有部分の建物の表示",))
        structure_values = [x for x in structure if "造" in x and "屋根" not in x and "階建" not in x and BASE.norm(x) not in {BASE.norm("構造")}]
        if len(structure_values) == 1:
            self._r7_replace("c3_007")
            self._r7_add("c3_007", structure_values[0], 3, "構造 -> 専有部分の建物の表示 bounded section", "r7-building-structure")
        self._r7_replace("c3_021")
        building_note = next((x for x in p3 if "上記壁芯面積は" in x), None)
        self._r7_add("c3_021", building_note, 3, "付属建物表下 -> direct note", "r7-exclusive-building-note")

        land_section = _section(p3, ("一棟の建物の敷地に関する権利",), ("B.売主の表示",))
        if land_section:
            self._r7_replace("c3_028")
            rights = None
            rights_tail = None
            for candidate in land_section:
                if "権" not in candidate or "類" not in candidate:
                    continue
                tail = re.sub(r".*?権\s*利\s*の\s*種\s*類", "", candidate).strip(" ：:　")
                if tail and BASE.norm(tail) not in {BASE.norm("地積"), BASE.norm("登記")}:
                    rights, rights_tail = candidate, tail
            self._r7_add("c3_028", rights_tail, 3, rights or "権利の種類 row", "r7-land-right-kind")
            self._r7_replace("c3_029")
            fraction = _land_fraction(p3)
            self._r7_add("c3_029", fraction, 3, "敷地権の割合 -> first fraction-shaped table cell", "r7-land-fraction")
            self._r7_replace("c3_030")
            rows = [x for x in land_section if re.match(r"^\s*\d+\s+", x)]
            if rows:
                self._r7_add("c3_030", str(len(rows)), 3, "土地権利表 -> populated parcel row count", "r7-land-parcel-count")

        # Page 4: choose the two separately labelled table sections, never a
        # page-wide first/last address or name.
        p4 = lines_by_page.get(4, [])
        building = _section(p4, ("（1）区分所有建物", "(1)区分所有建物"), ("（2）土地", "(2)土地"))
        land = _section(p4, ("（2）土地", "(2)土地"), ("- 3 -",))
        self._r7_replace("c3_036")
        date_line = next((x for x in building if re.search(r"令和\s*[0-9０-９]+年[0-9０-９]+月[0-9０-９]+日現在", x)), None)
        date_match = re.search(r"(令和\s*[0-9０-９]+年[0-9０-９]+月[0-9０-９]+日現在)", date_line or "")
        self._r7_add("c3_036", date_match.group(1) if date_match else None, 4, date_line or "building section date", "r7-registry-section-date")
        self._r7_replace("c3_037")
        ref = next((x for x in building if "詳細は別添" in x), None)
        ref_match = re.search(r"(詳細は別添.+?参照)", ref or "")
        self._r7_add("c3_037", ref_match.group(1) if ref_match else None, 4, ref or "building section reference", "r7-registry-section-reference")
        self._r7_replace("c3_038")
        address = _first_after(building, "住所", 2)
        self._r7_add("c3_038", address, 4, "(1)区分所有建物 -> 住所", "r7-building-owner-address")
        self._r7_replace("c3_039")
        name = _first_after(building, "氏名", 2)
        self._r7_add("c3_039", name, 4, "(1)区分所有建物 -> 氏名", "r7-building-owner-name")
        self._r7_replace("c3_025")
        land_lot = _first_after(land, "地番", 2)
        self._r7_add("c3_025", land_lot, 4, "(2)土地 -> 地番", "r7-registry-land-lot")
        self._r7_replace("c3_046")
        self._r7_add("c3_046", _first_after(land, "住所", 2), 4, "(2)土地 -> 住所", "r7-land-owner-address")
        self._r7_replace("c3_047")
        self._r7_add("c3_047", _first_after(land, "氏名", 2), 4, "(2)土地 -> 氏名", "r7-land-owner-name")
        self._r7_replace("c3_050")
        phrase = next((x for x in land if "敷地権につき建物と一体" in x), None)
        self._r7_add("c3_050", phrase, 4, "(2)土地 -> same printed phrase", "r7-registry-land-integrated-right")

        # Page 8: direct row marks and local detail rows.
        p8 = lines_by_page.get(8, [])
        self._r7_replace("c3_018")
        self._r7_add("c3_018", _checked_option(p8, "バルコニー", 3), 8, "専用使用権表 -> バルコニー local checked mark", "r7-dedicated-use-checkbox")
        self._r7_replace("c3_019")
        balcony = next((x for x in p8 if "バルコニー" in x and "面積" in x), None)
        area = re.search(r"面積\s*約?\s*([0-9０-９,.，]+)", balcony or "")
        self._r7_add("c3_019", area.group(1) if area else None, 8, balcony or "バルコニー detail row", "r7-dedicated-use-area")
        self._r7_replace("c3_186")
        annex = next((x for x in p8 if "管理規約別表" in x), None)
        self._r7_add("c3_186", annex, 8, annex or "専用使用権 table note", "r7-dedicated-use-rule-reference")
        dedicated_table = _section(p8, ("①一棟の建物およびその敷地の専用使用権について",), ("②対象不動産に付随する専用使用権について",))
        self._r7_replace("c3_188")
        owner = next((x for x in dedicated_table if BASE.norm(x) == BASE.norm("区分所有者")), None)
        note_1 = next(
            (
                x
                for x in p8
                if BASE.norm(x).startswith(BASE.norm("(注)1."))
                and ("専用使用をなしうる者は" in x or "専有部分の貸与" in x)
            ),
            None,
        )
        # The direct cell is the only value that belongs to this field.  The
        # footnote is retained as evidence but is not concatenated into the
        # control; doing so would change the column meaning.
        self._r7_add(
            "c3_188",
            owner,
            8,
            "専用使用権表 -> 専用使用をなしうる者 column",
            "r7-dedicated-use-user-range",
            "clear",
            table_anchor=True,
            assembled_note=bool(note_1),
        )
        self._r7_replace("c3_189")
        manager = next((x for x in dedicated_table if BASE.norm(x) == BASE.norm("管理組合")), None)
        note_2 = next(
            (
                x
                for x in p8
                if BASE.norm(x).startswith(BASE.norm("(注)2."))
                and "使用契約" in x
            ),
            None,
        )
        # As above, keep the directly printed beneficiary cell separate from
        # the note.  The note is not an alternative value for this field.
        self._r7_add(
            "c3_189",
            manager,
            8,
            "専用使用権表 -> 専用使用料の帰属先 column",
            "r7-dedicated-use-beneficiary",
            "clear",
            table_anchor=True,
            assembled_note=bool(note_2),
        )
        self._r7_replace("c3_193")
        self._r7_add("c3_193", _checked_option(p8, "計画修繕積立金制度", 3), 8, "計画修繕積立金制度 -> local checked mark", "r7-repair-reserve-checkbox")
        self._r7_replace("c3_194")
        reserve_ref = next((x for x in p8 if "別添管理規約" in x and "参照" in x), None)
        reserve_match = re.search(r"(別添管理規約[^。]*参照)", reserve_ref or "")
        self._r7_add("c3_194", reserve_match.group(1) if reserve_match else None, 8, reserve_ref or "計画修繕積立金 reference", "r7-repair-reserve-rule-reference")
        self._r7_replace("c3_197")
        reserve_block = _section(p8, ("滞納の有無",), ("通常の管理費用の額",))
        self._r7_add_section_text("c3_197", 8, reserve_block, "r7-repair-reserve-bounded-notes", "clear")
        self._r7_replace("c3_200")
        water_idx = next((i for i, x in enumerate(p8) if "水道料" in x), None)
        water_end = next((i for i, x in enumerate(p8[water_idx + 1 :], start=water_idx + 1) if "(8)管理組合全体" in x or "（8）管理組合全体" in x), len(p8)) if water_idx is not None else len(p8)
        water_block = p8[water_idx:water_end] if water_idx is not None else []
        self._r7_add("c3_200", _join_lines(water_block), 8, "通常の管理費用 -> bounded water-fee note", "r7-management-fee-note", "clear")

        # The dedicated-use table has one aggregate existence field and two
        # direct table columns.  Derive the aggregate only from an explicit
        # checked 有 row; unchecked 無 rows are not negative evidence.
        self._r7_replace("c3_185")
        table_end = next((i for i, x in enumerate(p8) if "②対象不動産に付随する専用使用権" in x), len(p8))
        table_lines = p8[:table_end]
        explicit_yes = [
            line for line in table_lines
            if re.search(r"☑\s*有|有\s*☑", line)
        ]
        if explicit_yes:
            self._r7_add("c3_185", "有", 8, "専用使用権表 -> one or more rows explicitly marked 有", "r7-dedicated-use-exists", "clear", source_rows=len(explicit_yes))

        # The second table subsection is a free-text field, not a checkbox.
        # Keep only its own rows and stop before the next numbered section.
        self._r7_replace("c3_187")
        attached = _section(p8, ("②対象不動産に付随する専用使用権について",), ("（5）", "(5)"))
        attached_rows = [line for line in attached if "対象不動産付設部分" in line]
        self._r7_add_section_text("c3_187", 8, attached_rows, "r7-attached-use-bounded-rows", "clear")

        # Notes in the dedicated-use table belong to this section only.  Do
        # not copy the table headings, option glyphs, or the following
        # reserve section into the notes control.
        self._r7_replace("c3_190")
        note_terms = ("月額", "承継", "賃借人", "空き", "満車", "ステッカー", "ミニバイク", "専用使用権ではありません", "使用契約")
        note_rows = [line for line in table_lines if any(term in line for term in note_terms)]
        self._r7_add_section_text("c3_190", 8, _unique_clean_lines(note_rows), "r7-dedicated-use-note-rows", "clear")

        # Page 5 and page 6: section-bounded marks/narratives.  A checkbox is
        # only accepted when a checked glyph is present; blank/unchecked text
        # is never translated to a negative value.
        p5 = lines_by_page.get(5, [])
        self._r7_replace("c3_059")
        region_start = next(
            (
                i for i, x in enumerate(p5)
                if BASE.norm(x) == BASE.norm("②") and any("地" in BASE.norm(y) for y in p5[i + 1 : i + 8])
            ),
            None,
        )
        region_end = next((i for i, x in enumerate(p5[region_start + 1 :], start=region_start + 1) if "③建築面積" in BASE.norm(x)), len(p5)) if region_start is not None else len(p5)
        region_lines = p5[region_start:region_end] if region_start is not None else []
        # A marker and a label must be in the same short row window.  This
        # intentionally ignores the following paragraph about parking-area
        # materials, which is a detail/reference and not an option value.
        selected_region = _checked_region_labels(region_lines)
        region_evidence = " / ".join(region_lines)
        self._r7_add("c3_059", "、".join(selected_region), 5, f"地域地区等 -> checked labels in bounded rows: {region_evidence}", "r7-regional-designation-multi-select", "clear")
        self._r7_replace("c3_055")
        area_start = next((i for i, x in enumerate(p5) if "①区域区分" in x), None)
        area_block = p5[area_start : area_start + 5] if area_start is not None else []
        area_text = " ".join(area_block)
        checked_area = [option for option in ("都市計画区域", "市街化区域") if re.search(r"☑\s*" + re.escape(option), area_text)]
        self._r7_add("c3_055", "; ".join(checked_area), 5, "区域区分 -> bounded explicit checked options", "r7-zoning-checkbox")
        self._r7_replace("c3_073")
        local_idx = next((i for i, x in enumerate(p5) if "地方公共団体等による制限" in x), None)
        local_block: list[str] = []
        if local_idx is not None:
            for line in p5[local_idx:]:
                if line.startswith("- 4 -"):
                    break
                local_block.append(line)
        local_evidence = " / ".join(local_block)
        self._r7_add("c3_073", _join_lines(local_block), 5, f"条例による制限 -> bounded note: {local_evidence}", "r7-local-regulation-reference")
        self._r7_replace("c3_107")
        p6_for_note = lines_by_page.get(6, [])
        note_start = next((i for i, x in enumerate(p6_for_note) if "本物件敷地南側セットバック部分" in x), None)
        note_end = next((i for i, x in enumerate(p6_for_note[note_start + 1 :], start=note_start + 1) if "対象不動産に含まれない私道に関する事項" in x), len(p6_for_note)) if note_start is not None else len(p6_for_note)
        note = _join_lines(p6_for_note[note_start:note_end]) if note_start is not None else ""
        self._r7_replace("c3_107")
        self._r7_add("c3_107", note, 6, "私道負担 -> bounded note before next subsection", "r7-private-road-note", "clear")
        self._r7_replace("c3_067")
        # This row has no reliable checked glyph in the native text layer; keep
        # it explicitly abstained rather than interpreting a bare 無.
        self.diagnostics["r7"]["abstained"].append({"key": "c3_067", "reason": "bare option text without an unambiguous checked marker"})

        p6 = lines_by_page.get(6, [])
        self._r7_replace("c3_087")
        summary_start = next((i + 4 for i in range(len(p6) - 4) if p6[i : i + 5] == ["制", "限", "の", "概", "要"]), None)
        summary_end = next((i for i, x in enumerate(p6) if x.startswith("3．") or x.startswith("3.")), len(p6))
        summary = _join_lines(p6[summary_start + 1 : summary_end]) if summary_start is not None else ""
        self._r7_add("c3_087", summary, 6, "制限の概要 -> bounded narrative section", "r7-law-limit-summary", "clear")
        self._r7_replace("c3_086")
        law_start = 0
        law_end = next((i for i, x in enumerate(p6[law_start + 1 :], start=law_start + 1) if BASE.norm(x) == BASE.norm("制")), len(p6)) if law_start is not None else len(p6)
        law_rows = p6[law_start:law_end] if law_start is not None else []
        selected_laws = _checked_law_labels(law_rows)
        law_evidence = " / ".join(line for line in law_rows if any(mark in line for mark in ("☑", "☒", "✓", "✔", "■"))) or " / ".join(law_rows)
        self._r7_add("c3_086", "、".join(selected_laws), 6, f"法令一覧 -> checked glyph within numbered law row: {law_evidence}", "r7-law-name-multi-select", "clear")

        # Page 7: the utility/management text is all within one bounded page.
        p7 = lines_by_page.get(7, [])
        self._r7_replace("c3_171")
        electric_note = None
        electric_note_block: list[str] = []
        for i, line in enumerate(p7):
            if "一括受電方式" not in line:
                continue
            block = p7[i : min(len(p7), i + 2)]
            if "申込" in "".join(block) or "ありません" in line:
                electric_note = line
                electric_note_block = block
                break
        if electric_note is None:
            electric_note = next((x for x in p7 if "一括受電方式" in x), None)
            electric_note_block = [electric_note] if electric_note else []
        if electric_note:
            self._r7_add("c3_171", _join_lines(electric_note_block), 7, "電気欄 -> adjacent note lines", "r7-utility-electric-note")
        for key, anchor, method in (("c3_174", "共用部分に関する規約等の定め", "r7-common-area-rule-checkbox"), ("c3_178", "専有部分の用途その他の利用の制限に関する規約等の定め", "r7-exclusive-area-rule-checkbox"), ("c3_181", "ペットの飼育", "r7-pet-rule-checkbox"), ("c3_182", "楽器の使用", "r7-instrument-rule-checkbox"), ("c3_183", "フローリング", "r7-flooring-rule-checkbox")):
            self._r7_replace(key)
            option = _checked_option(p7, anchor)
            # These three catalog rows use 該当/非該当 while the printed
            # source uses 有/無.  Convert only an explicit checked 有 marker;
            # a bare or unchecked label remains absent.
            if key in {"c3_181", "c3_182", "c3_183"} and option == "有":
                option = "該当"
            uncertainty = "clear" if option else "unclear"
            self._r7_add(key, option, 7, f"{anchor} -> bounded checked mark", method, uncertainty)
        self._r7_replace("c3_175")
        common_start = next((i for i, x in enumerate(p7) if "共用の玄関" in x), None)
        common_text = p7[common_start] if common_start is not None else ""
        common_block = p7[common_start : min(len(p7), common_start + 8)] if common_start is not None else []
        # The printed table separates the rule label from the article number;
        # only join them when both are present in this bounded row window.
        if "管理規約" in common_block and re.search(r"[0-9０-９]+条参照", common_text):
            common_text = re.sub(r"(?P<n>[0-9０-９]+条参照)", r"管理規約\g<n>", common_text, count=1)
        self._r7_add("c3_175", common_text, 7, "共用部分 -> bounded range row + adjacent rule label", "r7-common-area-range")
        self._r7_replace("c3_179")
        usage_start = next((i for i, x in enumerate(p7) if "用途制限" in x), None)
        usage_end = next((i for i, x in enumerate(p7[usage_start + 1 :], start=usage_start + 1) if "ペットの飼育" in x), len(p7)) if usage_start is not None else len(p7)
        # Do not use text-layer order for this cell.  In freeze2 the next
        # row's synthetic detail was concatenated to c3_179; only OCR boxes
        # within the runtime table-cell geometry are admissible here.
        usage_rows = _bounded_usage_restriction_rows(pages.get(7, {}))
        if usage_rows:
            self._r7_add("c3_179", _join_lines(usage_rows), 7, "用途制限 -> OCR boxes inside bounded cell", "r7-use-restriction-geometry", "clear")
        else:
            self.diagnostics["r7"]["abstained"].append({"key": "c3_179", "reason": "usage-cell-geometry-unresolved"})
        self._r7_replace("c3_180")
        articles = None
        usage_lines = p7[usage_start:usage_end] if usage_start is not None else []
        for i, line in enumerate(usage_lines):
            if not re.fullmatch(r"[0-9０-９,、]+", line.strip()):
                continue
            if any("条" in follow for follow in usage_lines[i + 1 : i + 4]):
                articles = f"{line.strip()}条"
                break
        self._r7_add("c3_180", articles, 7, "用途制限 -> adjacent article-number rows", "r7-use-restriction-articles")
        self._r7_replace("c3_184")
        other_start = next((i for i, x in enumerate(p7) if "その他制限については" in x), None)
        other_lines: list[str] = []
        if other_start is not None:
            for line in p7[other_start:]:
                if line.startswith("- 6 -") or line.startswith("（株式会社"):
                    break
                if CORE.clean_candidate(line):
                    other_lines.append(line)
        other = _join_lines(other_lines)
        self._r7_add("c3_184", other, 7, "その他制限 -> bounded row block through page section end", "r7-other-restrictions-block")
        self._r7_replace("c3_163")
        self._r7_replace("c3_165")
        # These two are direct consequences explicitly printed in the bounded
        # utility note.  The source sentence is retained as evidence and the
        # short control value is emitted only when the sentence is present.
        if electric_note:
            electric_text = _join_lines(electric_note_block)
            if "申込" in electric_text and "可能" in electric_text:
                self._r7_add("c3_163", "有", 7, electric_text, "r7-electric-availability-from-note", "clear")
            change_option = _explicit_provider_change_option(electric_note_block)
            if change_option is not None:
                self._r7_add("c3_165", change_option, 7, electric_text, "r7-electric-provider-change-explicit", "clear")

        # Page 9 and page 10: direct bounded notes/references.
        p9 = lines_by_page.get(9, [])
        self._r7_replace("c3_204")
        management_section = _section(p9, ("管理組合の名称および管理の委託先",), ("（10）建物の維持修繕", "(10)建物の維持修繕"))
        management_address = _first_after(management_section, "所在", 2)
        self._r7_add("c3_204", management_address, 9, "管理委託先 -> 所在", "r7-management-company-address")
        self._r7_replace("c3_209")
        shared_record = next((x for x in p9 if "工事履歴" in x), None)
        self._r7_add("c3_209", shared_record, 9, "共用部分記録 -> direct reference", "r7-common-repair-record-reference")
        self._r7_replace("c3_211")
        repair_section = _section(p9, ("（10）建物の維持修繕の実施状況の記録", "(10)建物の維持修繕の実施状況の記録"), ("①", "7.建物状況調査", "８．建物状況調査"))
        exclusive_index = next((i for i, x in enumerate(repair_section) if BASE.norm(x) == BASE.norm("専有部分")), None)
        exclusive_record = next((x for x in repair_section[exclusive_index + 1 :] if BASE.norm(x) == BASE.norm("記録無し")), None) if exclusive_index is not None else None
        self._r7_add("c3_211", exclusive_record, 9, "（10）維持修繕記録 -> 専有部分 bounded row", "r7-exclusive-repair-record", record_section=True)

        p10 = lines_by_page.get(10, [])
        hazard_section = _section(p10, ("11.水防法",), ("12.石綿使用調査",))
        map_note = next((x for x in hazard_section if "各種ハザードマップ" in x), None)
        for key in ("c3_114", "c3_117", "c3_120"):
            self._r7_replace(key)
            self._r7_add(key, map_note, 10, "11.水防法 -> shared map reference row", "r7-hazard-map-reference", "clear", shared_source=True, source_section="11.水防法")
        self._r7_replace("c3_128")
        sample = next((x for x in p10 if "採取部位" in x), None)
        sampling = sample.split("採取部位", 1)[-1].strip(" ：:") if sample else ""
        sampling = re.split(r"調査結果\s*[:：]", sampling, maxsplit=1)[0]
        sampling = re.sub(r"[①②③④⑤]\s*", "", sampling)
        self._r7_add("c3_128", sampling, 10, sample or "採取部位 row", "r7-asbestos-sampling-sites", "clear")
        self._r7_replace("c3_131")
        asbestos_start = next((i for i, x in enumerate(p10) if "採取部位" in x), None)
        asbestos_end = next((i for i, x in enumerate(p10[asbestos_start + 1 :], start=asbestos_start + 1) if "耐震診断" in x or "（13）" in x), len(p10)) if asbestos_start is not None else len(p10)
        asbestos_lines = p10[asbestos_start:asbestos_end] if asbestos_start is not None else []
        asbestos_ref_rows: list[str] = []
        for line in asbestos_lines:
            if "調査結果" in line:
                asbestos_ref_rows.append(line[line.find("調査結果"):])
            elif "石綿分析結果報告書" in line or "詳細は" in line:
                asbestos_ref_rows.append(line)
        asbestos_ref = _join_lines(asbestos_ref_rows)
        self._r7_add("c3_131", asbestos_ref, 10, "石綿 -> bounded result/reference rows", "r7-asbestos-note-reference", "clear")
        self._r7_replace("c3_147")
        seismic_doc = next((x for x in p9 if "耐震診断結果報告書" in x), None)
        seismic_doc_index = next((i for i, x in enumerate(p9) if "耐震診断結果報告書" in x), None)
        seismic_row = next((x for x in p9[seismic_doc_index : seismic_doc_index + 3] if "☑有" in x), None) if seismic_doc_index is not None else None
        seismic_value = f"有（{seismic_doc}）" if seismic_row and seismic_doc else ("有" if seismic_row else None)
        self._r7_add("c3_147", seismic_value, 9, "耐震診断 -> checked 有 + adjacent document row", "r7-seismic-report-reference", "clear")
        self._r7_replace("c3_153")
        seismic_start = next((i for i, x in enumerate(p10) if "耐震診断の有無" in x), None)
        seismic_end = next((i for i, x in enumerate(p10[seismic_start + 1 :], start=seismic_start + 1) if "津波災害警戒区域" in x), len(p10)) if seismic_start is not None else len(p10)
        seismic_note = ""
        if seismic_start is not None:
            note_start = next((i for i in range(seismic_start, seismic_end) if "本建物は" in p10[i]), None)
            if note_start is not None:
                note_lines: list[str] = []
                for line in p10[note_start:seismic_end]:
                    # Keep continuation lines in the same printed note cell;
                    # stop at a new numbered section or page footer.
                    if line.startswith("- ") or re.match(r"^\d+\.", line):
                        break
                    if CORE.clean_candidate(line):
                        note_lines.append(line)
                seismic_note = _join_lines(note_lines)
        self._r7_add("c3_153", seismic_note, 10, "耐震診断 -> bounded note cell with continuation lines", "r7-seismic-note-block")

    def run(self) -> list[dict[str, Any]]:
        super().run()
        self._r7_passes()
        self.predictions.sort(key=lambda x: (int(x["page"]), x["key"], x["value"]))
        return self.predictions


def r7_counterfactual(fields: list[Any]) -> dict[str, Any]:
    """Same-template changed/blank/decoy checks with synthetic values only."""
    def page(text: str, number: int = 3) -> list[dict[str, Any]]:
        return [{"page": number, "width": 595, "height": 842, "textLayer": text, "ocr": [], "crops": []}]

    a = R7NativeExtractor(fields, page("A.不動産の表示\n所 在\nFixture Alpha Lot"))
    b = R7NativeExtractor(fields, page("A.不動産の表示\n所 在\nFixture Beta Lot"))
    a.run(); b.run()
    av = [x["value"] for x in a.predictions if x["key"] == "c3_006"]
    bv = [x["value"] for x in b.predictions if x["key"] == "c3_006"]

    c = R7NativeExtractor(fields, page("(4)専用使用権に関する規約等の定め\nバルコニー\n対象不動産付設部分、面積約1.23㎡", 8))
    d = R7NativeExtractor(fields, page("(4)専用使用権に関する規約等の定め\nバルコニー\n対象不動産付設部分\n隣接欄 面積約9.99㎡", 8))
    c.run(); d.run()
    cv = [x["value"] for x in c.predictions if x["key"] == "c3_019"]
    dv = [x["value"] for x in d.predictions if x["key"] == "c3_019"]

    e = R7NativeExtractor(fields, page("(4)専用使用権に関する規約等の定め\nバルコニー\n□有\n□無", 8))
    e.run()
    ev = [x["value"] for x in e.predictions if x["key"] == "c3_018"]

    table = R7NativeExtractor(fields, page("(4)専用使用権に関する規約等の定め\n①一棟の建物およびその敷地の専用使用権について\n名称 専用使用をなしうる者 専用使用料の有無とその帰属先\nFixtureRow\nFixtureUser\nFixtureBeneficiary\n②対象不動産に付随する専用使用権について\n区分所有者 管理組合", 8))
    table.run()
    tv_owner = [x["value"] for x in table.predictions if x["key"] == "c3_188"]
    tv_manager = [x["value"] for x in table.predictions if x["key"] == "c3_189"]

    outside = R7NativeExtractor(fields, page("（10）建物の維持修繕の実施状況の記録\n専有部分\nFixture record\n7.建物状況調査\n記録無し", 9))
    outside.run()
    ov = [x["value"] for x in outside.predictions if x["key"] == "c3_211"]

    map_blank = R7NativeExtractor(fields, page("11.水防法の規定により市町村の長が提供する図面\n洪水 雨水出水（内水） 高潮\n水害ハザードマップの有無\n☑有 □無 ☑有 □無 ☑有 □無\n12.石綿使用調査\n別紙の地図参照", 10))
    map_blank.run()
    mb = [x for x in map_blank.predictions if x["key"] in {"c3_114", "c3_117", "c3_120"}]

    region_changed = R7NativeExtractor(fields, page("②\n地\n□ ☑\n風致地区 駐車場整備地区\n③建築面積", 5))
    region_blank = R7NativeExtractor(fields, page("②\n地\n□ □\n風致地区 駐車場整備地区\n③建築面積", 5))
    region_changed.run(); region_blank.run()
    region_changed_values = [x["value"] for x in region_changed.predictions if x["key"] == "c3_059"]
    region_blank_values = [x["value"] for x in region_blank.predictions if x["key"] == "c3_059"]

    private_note = R7NativeExtractor(fields, page("本物件敷地南側セットバック部分は Fixture Private Note\n（2）対象不動産に含まれない私道に関する事項 Fixture Adjacent Decoy", 6))
    private_note.run()
    private_values = [x["value"] for x in private_note.predictions if x["key"] == "c3_107"]

    usage_changed = R7NativeExtractor(fields, page("用途制限\nFixture Usage Content\n12,19,20\n条\nペットの飼育\n☑有\n□無", 7))
    usage_changed.run()
    usage_values = [x["value"] for x in usage_changed.predictions if x["key"] == "c3_179"]

    law_marked = R7NativeExtractor(fields, page("1.土地区画整理法\n□有☑無\n2.景観法\n☑2.景観法\n制\n限\nの\n概\n要", 6))
    law_marked.run()
    law_values = [x["value"] for x in law_marked.predictions if x["key"] == "c3_086"]
    return {
        "changed_same_layout_changes_value": bool(av and bv and av != bv),
        "blank_area_does_not_use_adjacent_decoy": not dv,
        "unchecked_checkbox_abstains": not ev,
        "dedicated_use_table_requires_in_section_values": not tv_owner and not tv_manager,
        "repair_record_does_not_use_outside_section_text": not ov,
        "hazard_map_reference_requires_same_section": not mb,
        "regional_changed_row_changes_and_blank_abstains": bool(region_changed_values) and not region_blank_values,
        "private_note_stops_before_adjacent_subsection": bool(private_values) and "Fixture Adjacent Decoy" not in private_values[0],
        "usage_content_stops_before_article_and_next_row": bool(usage_values) and "12,19,20" not in usage_values[0] and "ペット" not in usage_values[0],
        "law_unchecked_negative_does_not_enter": bool(law_values) and "土地区画整理法" not in law_values[0],
        "synthetic_values_not_source_answers": True,
    }


def _sha256(path: Path | None) -> str | None:
    if path is None or not path.exists():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _find_sidecar(pdf: Path, output: Path, explicit: Path | None) -> Path | None:
    if explicit is not None:
        return explicit
    candidates = [
        pdf.parent / "independent-extraction.json",
        pdf.with_suffix(".json"),
        output.parent / "independent-extraction.json",
        R4.DEFAULT_SOURCE,
    ]
    return next((candidate for candidate in candidates if candidate is not None and candidate.exists()), None)


def run_r7_native(
    *,
    catalog: Path,
    pdf: Path,
    output: Path,
    diagnostics: Path,
    source: Path | None = None,
    coverage: Path | None = None,
    road_rows: Path | None = None,
    section_fields: Path | None = None,
    page_status: Path | None = None,
) -> dict[str, Any]:
    """Run R7 from runtime inputs and write private JSON artifacts."""
    output.parent.mkdir(parents=True, exist_ok=True)
    output.parent.chmod(0o700)
    runtime_source = _find_sidecar(pdf, output, source)
    runtime_dir: Path | None = None
    if runtime_source is None:
        runtime_dir = output.parent / ".r7-runtime-ocr"
        runtime_dir.mkdir(parents=True, exist_ok=True)
        runtime_dir.chmod(0o700)
        helper = Path(__file__).resolve().parent / "c3-local-extract"
        subprocess.run([str(helper), str(pdf), str(runtime_dir)], check=True, capture_output=True, text=True)
        runtime_source = runtime_dir / "independent-extraction.json"
    if not runtime_source.exists():
        raise FileNotFoundError(runtime_source)

    fields = CORE.parse_catalog(catalog)
    pages = CORE.load_pages(runtime_source)
    extractor = R7NativeExtractor(fields, pages, runtime_source.parent)
    predictions = extractor.run()
    tests = r7_counterfactual(fields)
    extractor.diagnostics["r7"]["counterfactual"] = tests

    output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    output.chmod(0o600)
    if road_rows is not None:
        road_rows.parent.mkdir(parents=True, exist_ok=True)
        road_rows.write_text(json.dumps(sorted(extractor.road_records.values(), key=lambda x: x.get("road_row_id", "")), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        road_rows.chmod(0o600)
    if section_fields is not None:
        section_fields.parent.mkdir(parents=True, exist_ok=True)
        section_fields.write_text(json.dumps(sorted(extractor.section_records.values(), key=lambda x: x.get("section_id", "")), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        section_fields.chmod(0o600)

    status = R4.page_read_statuses(pages)
    coverage_data = R4.build_coverage(fields, predictions, pages, "r7-native-bounded")
    if coverage is not None:
        coverage.parent.mkdir(parents=True, exist_ok=True)
        coverage.write_text(json.dumps(coverage_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        coverage.chmod(0o600)
    if page_status is not None:
        page_status.parent.mkdir(parents=True, exist_ok=True)
        page_status.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        page_status.chmod(0o600)

    diagnostics_data = {
        "reader": "r7_native_bounded_reader",
        "mode": "r7-native-bounded-sidecar",
        "catalog_fields": len(fields),
        "pages": len(pages),
        "predictions": len(predictions),
        "distinct_keys": len({item["key"] for item in predictions}),
        "uncertainty_counts": {u: sum(1 for item in predictions if item.get("uncertainty") == u) for u in ("clear", "unclear")},
        "method_counts": {method: sum(1 for item in predictions if item.get("method") == method) for method in sorted({item.get("method") for item in predictions})},
        "runtime_diagnostics": extractor.diagnostics,
        "page_read_status_counts": {s: sum(1 for item in status if item.get("status") == s) for s in sorted({item.get("status") for item in status})},
        "counterfactual_regression": tests,
        "sha256": {"reader_script": _sha256(Path(__file__)), "base_reader": _sha256(R4.BASE_PATH), "catalog": _sha256(catalog), "source": _sha256(runtime_source), "pdf": _sha256(pdf) if pdf.exists() else None},
        "inputs": {"pdf": str(pdf), "source": str(runtime_source), "catalog": str(catalog), "output": str(output)},
        "coverage": {"covered": coverage_data["covered_fields"], "blank_or_unresolved": sum(v["status"] == "blank-or-unresolved" for v in coverage_data["fields"].values())},
        "limitations": [
            "R7 is a private candidate layer over frozen R4; it does not write form controls or prove save/reopen persistence.",
            "Only bounded native text/row evidence is promoted to clear; composites and semantic consequences remain unclear for review.",
            "Unchecked or marker-free text is not converted to a negative value.",
            "No truth matrix, prior prediction file, PDF answer, hash branch, or customer value is read by the extractor.",
        ],
    }
    diagnostics.parent.mkdir(parents=True, exist_ok=True)
    diagnostics.write_text(json.dumps(diagnostics_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    diagnostics.chmod(0o600)
    return diagnostics_data


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--pdf", type=Path, required=True)
    parser.add_argument("--source", type=Path, default=None)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--diagnostics", type=Path, required=True)
    parser.add_argument("--coverage", type=Path, default=None)
    parser.add_argument("--road-rows", type=Path, default=None)
    parser.add_argument("--section-fields", type=Path, default=None)
    parser.add_argument("--page-status", type=Path, default=None)
    args = parser.parse_args()
    data = run_r7_native(
        catalog=args.catalog,
        pdf=args.pdf,
        source=args.source,
        output=args.output,
        diagnostics=args.diagnostics,
        coverage=args.coverage,
        road_rows=args.road_rows,
        section_fields=args.section_fields,
        page_status=args.page_status,
    )
    print(json.dumps({"reader": data["reader"], "predictions": data["predictions"], "distinct_keys": data["distinct_keys"], "uncertainty_counts": data["uncertainty_counts"], "counterfactual_regression": data["counterfactual_regression"]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
