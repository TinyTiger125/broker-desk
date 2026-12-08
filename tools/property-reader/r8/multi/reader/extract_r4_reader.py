#!/usr/bin/env python3
"""R4 offline fixed-template reader for the Japanese important-matters form.

The reader accepts the PDF path as the identity of the document and an
optional independent local extraction sidecar.  All emitted values are
derived at run time from catalog labels, text-layer rows and OCR geometry;
there are no document answers or file-name keyed branches in this module.

When no sidecar is supplied, the program runs the bundled local PDFKit/Vision
helper against the exact PDF before reading fields.  The helper also emits a
page-level read status so a native text page, a non-empty raster with failed
OCR, an OCR pass with no text, a measured white page, and a render failure are
not collapsed into the same empty result.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import zlib
from pathlib import Path
from typing import Any, Iterable


READER_DIR = Path(__file__).resolve().parent
TOOLING_DIR = READER_DIR.parents[2]
BASE_PATH = TOOLING_DIR / "r2" / "reader" / "frozen_base" / "extract_spatial.py"
R2_PATH = TOOLING_DIR / "r2" / "reader" / "extract_r2_reader.py"
DEFAULT_CATALOG = TOOLING_DIR / "r2" / "reader" / "frozen_input" / "property-business-field-catalog.ts"
DEFAULT_SOURCE: Path | None = None
DEFAULT_PDF: Path | None = None
DEFAULT_OUTPUT = READER_DIR / "predictions.json"
DEFAULT_DIAGNOSTICS = READER_DIR / "diagnostics.json"
DEFAULT_COVERAGE = READER_DIR / "coverage.json"
DEFAULT_ROAD_ROWS = READER_DIR / "road_rows.json"
DEFAULT_SECTION_FIELDS = READER_DIR / "section_fields.json"
DEFAULT_PAGE_STATUS = READER_DIR / "page_read_statuses.json"


def load_module(name: str, path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load persistent local base: {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


CORE = load_module("c3_r4_core", BASE_PATH)
BASE = load_module("c3_r4_r2", R2_PATH)


def sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def page_read_statuses(pages: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Return only the helper's observable per-page status contract.

    Missing diagnostics are explicitly unresolved.  In particular, a legacy
    sidecar without the R6 key is never reclassified as physical white.
    """
    statuses: list[dict[str, Any]] = []
    for index, page in enumerate(pages or [], start=1):
        raw = page.get("readDiagnostics")
        if not isinstance(raw, dict):
            statuses.append({"page": int(page.get("page", index)), "status": "unresolved", "reason": "missing readDiagnostics"})
            continue
        item = dict(raw)
        item["page"] = int(page.get("page", index))
        statuses.append(item)
    return statuses


def compact(value: str) -> str:
    return re.sub(r"\s+", "", str(value or ""))


def page_count(path: Path) -> int | None:
    pdfinfo = shutil.which("pdfinfo")
    if not pdfinfo:
        raise RuntimeError("pdfinfo is required for an explicit local PDF input")
    try:
        result = subprocess.run([pdfinfo, str(path)], text=True, capture_output=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return None
    match = re.search(r"^Pages:\s*(\d+)\s*$", result.stdout, re.M)
    return int(match.group(1)) if match else None


def norm(value: str) -> str:
    return BASE.norm(value)


def clean(value: str) -> str:
    return CORE.clean_candidate(value).strip()


def true_option_pairs(text: str) -> list[tuple[str, str]]:
    """Return options preceded by an explicit checked/unchecked mark.

    The form's text layer often puts the mark and label on adjacent rows.  A
    newline is therefore accepted between the two.  Options are retained in
    observed order; no semantic order is assumed.
    """
    pairs: list[tuple[str, str]] = []
    for match in re.finditer(r"([☑■□☐▢])\s*([^☑■□☐▢\n]+)", text):
        marker = match.group(1)
        label = clean(match.group(2))
        label = re.sub(r"^[：:、,，)）\]】]+", "", label).strip()
        if label:
            pairs.append((marker, label))
    return pairs


def option_label(text: str, allowed: Iterable[str]) -> str | None:
    """Map one marked option token to a catalog-independent observed label."""
    allowed_n = sorted(((norm(x), x) for x in allowed), key=lambda x: len(x[0]), reverse=True)
    value = clean(text)
    value_n = norm(value)
    for needle, original in allowed_n:
        if value_n.startswith(needle):
            return original
    return None


def option_in_context(text: str, allowed: Iterable[str]) -> str | None:
    """Find an allowed option at a split-row boundary without guessing order."""
    value = clean(text)
    occurrences: list[tuple[int, int, str]] = []
    for option in allowed:
        for match in re.finditer(re.escape(option), value):
            occurrences.append((match.start(), -len(norm(option)), option))
    if occurrences:
        # A standalone marker immediately before a multi-option row belongs
        # to the first printed option; later options have their own marker.
        occurrences.sort(key=lambda item: (item[0], item[1]))
        return occurrences[0][2]
    return option_label(value, allowed)


def section_window(lines: list[str], terms: Iterable[str], limit: int = 6) -> list[tuple[int, list[str]]]:
    term_n = [norm(x) for x in terms if norm(x)]
    result: list[tuple[int, list[str]]] = []
    for idx, line in enumerate(lines):
        if any(term in norm(line) for term in term_n):
            # Stop at the next numbered section header.  A local window is
            # still allowed to include split marker/label rows.
            window: list[str] = []
            for follow in lines[idx : min(len(lines), idx + limit)]:
                if window and re.match(r"^\s*(?:[①-⑳]|\d+\.)\s*", follow) and not any(norm(t) in norm(follow) for t in terms):
                    break
                window.append(follow)
            result.append((idx, window))
    return result


class R4Extractor(BASE.R2Extractor):
    """R2-compatible local parser with R4 fixed-cell overrides."""

    ROAD_KEYS = {"c3_077", "c3_078", "c3_079", "c3_080", "c3_081", "c3_082", "c3_083", "c3_084", "c3_085"}
    LAND_KEYS = {"c3_027"}
    MARK_KEYS = {
        "c3_055", "c3_056", "c3_057", "c3_058", "c3_059", "c3_060", "c3_062", "c3_064",
        "c3_065", "c3_066", "c3_067", "c3_068", "c3_069", "c3_070", "c3_071", "c3_072",
        "c3_073", "c3_074", "c3_075", "c3_076", "c3_088", "c3_090", "c3_094", "c3_103",
        "c3_108", "c3_109", "c3_110", "c3_111", "c3_112", "c3_113", "c3_116", "c3_119",
        "c3_122", "c3_132", "c3_134", "c3_137", "c3_140", "c3_141", "c3_142", "c3_143",
        "c3_144", "c3_145", "c3_146", "c3_149", "c3_150", "c3_154", "c3_157", "c3_158",
        "c3_163", "c3_168", "c3_174", "c3_178", "c3_181", "c3_182", "c3_183", "c3_191",
        "c3_193", "c3_201", "c3_208", "c3_210",
    }
    # This contact field is unsafe under the baseline's page-wide TEL regex:
    # the form contains both the management-company TEL and a separate
    # management-office telephone.  It is replaced by a bounded table-cell
    # rule below.
    CONTACT_KEYS = {"c3_205"}

    def __init__(self, fields: list[Any], pages: list[dict[str, Any]], image_dir: Path | None = None):
        super().__init__(fields, pages, image_dir)
        self.road_records: dict[str, dict[str, Any]] = {}
        self.section_records: dict[str, dict[str, Any]] = {}
        self._road_cache: dict[int, dict[str, Any]] = {}
        self.diagnostics["r4"] = {
            "fixed_template_passes": 0,
            "mark_windows": 0,
            "mark_ambiguous": 0,
            "row_cell_candidates": 0,
            "row_cell_abstentions": 0,
            "same_row_crop_items": 0,
            "pixel_option_rows": 0,
            "pixel_option_boxes": 0,
            "c3_027_land_area_cells": 0,
            "c3_027_land_area_rows": 0,
            "c3_027_land_area_abstentions": 0,
            "land_table_inventory": {},
            "baseline_predictions": 0,
        }

    def _replace_key(self, key: str) -> None:
        """Discard broad baseline values before a stricter R4 rule runs."""
        kept = [x for x in self.predictions if x["key"] != key]
        self.predictions = kept
        self.seen = {(x["key"], x["value"], int(x["page"])) for x in kept}

    def _add(self, field: Any, value: str, page: int, evidence: str, method: str, uncertainty: str = "clear", items: list[Any] | None = None, **extra: Any) -> int:
        bbox = CORE.union_bbox(items or []) if items else None
        if self.add(field, value, page, evidence, method, uncertainty, bbox):
            self.diagnostics["r4"]["fixed_template_passes"] += 1
            pred = self.predictions[-1]
            pred.update(extra)
            if items and any(getattr(item, "source", "").startswith("crop-ocr") for item in items):
                self.diagnostics["r4"]["same_row_crop_items"] += 1
            return 1
        return 0

    def _add_land_candidate(self, field: Any, value: str, page: int, evidence: str, method: str, row_id: str, items: list[Any] | None = None) -> int:
        """Append one evidence-backed land row, retaining equal values by row."""
        value = clean(value)
        if not value or CORE.is_placeholder(value):
            return 0
        if any(
            item["key"] == field.key
            and item["value"] == value
            and int(item["page"]) == int(page)
            and item.get("land_row_id") == row_id
            for item in self.predictions
        ):
            return 0
        pred: dict[str, Any] = {
            "key": field.key,
            "value": value,
            "page": int(page),
            "evidence": clean(evidence),
            "method": method,
            "uncertainty": "clear",
            "land_row_id": row_id,
        }
        bbox = CORE.union_bbox(items or []) if items else None
        if bbox:
            pred["bbox"] = bbox
        self.predictions.append(pred)
        self.seen.add((field.key, value, int(page)))
        self.diagnostics["r4"]["fixed_template_passes"] += 1
        if items and any(getattr(item, "source", "").startswith("crop-ocr") for item in items):
            self.diagnostics["r4"]["same_row_crop_items"] += 1
        return 1

    def _get_field(self, key: str) -> Any | None:
        return next((f for f in self.fields if f.key == key), None)

    def _lines_for(self, page: dict[str, Any]) -> list[str]:
        return self.lines(page)

    def _marked_local(self, key: str, page: dict[str, Any], terms: Iterable[str], allowed: Iterable[str], limit: int = 5, uncertainty: str = "clear", one: bool = True) -> int:
        field = self._get_field(key)
        if field is None:
            return 0
        lines = self._lines_for(page)
        emitted = 0
        windows = section_window(lines, terms, limit)
        self.diagnostics["r4"]["mark_windows"] += len(windows)
        for _, window in windows:
            pairs = true_option_pairs("\n".join(window))
            matches: list[tuple[str, str]] = []
            for marker, label in pairs:
                observed = option_label(label, allowed)
                if observed is not None:
                    matches.append((marker, observed))
            # PDF text order sometimes places a checkbox glyph on its own row
            # between the label and its companion option.  Bind it to the
            # next direct option first, otherwise to the preceding option at
            # the same local window; never search outside this bounded row.
            for pos, line in enumerate(window):
                marker = line.strip()
                trailing = re.search(r"([☑■□☐▢])\s*$", line)
                if marker not in {"☑", "■", "□", "☐", "▢"} and not trailing:
                    continue
                if trailing and marker not in {"☑", "■", "□", "☐", "▢"}:
                    marker = trailing.group(1)
                observed = None
                if pos + 1 < len(window):
                    # If the next row begins with another checkbox, it is a
                    # different option; bind this standalone mark backward.
                    next_row = window[pos + 1].lstrip()
                    if not next_row.startswith(("☑", "■", "□", "☐", "▢")):
                        observed = option_in_context(window[pos + 1], allowed)
                if observed is None and pos > 0:
                    observed = option_in_context(window[pos - 1], allowed)
                if observed is not None:
                    matches.append((marker, observed))
            unique_matches: list[tuple[str, str]] = []
            for match in matches:
                if match not in unique_matches:
                    unique_matches.append(match)
            matches = unique_matches
            checked = [value for marker, value in matches if marker in {"☑", "■"}]
            if not checked:
                continue
            if len(checked) != 1 and one:
                self.diagnostics["r4"]["mark_ambiguous"] += 1
                continue
            for value in (checked if not one else checked[:1]):
                emitted += self._add(field, value, int(page["page"]), " / ".join(window), "fixed-local-selected-mark", uncertainty)
                if one:
                    break
        return emitted

    def _row_item(self, items: list[Any], y: float, x0: float, x1: float, pattern: str, tolerance: float = 4.5) -> Any | None:
        candidates = [x for x in items if x0 <= x.x <= x1 and abs(x.y - y) <= tolerance and re.search(pattern, x.text)]
        candidates.sort(key=lambda x: (0 if x.source.startswith("crop-ocr") else 1, -x.confidence, abs(x.y - y), x.x))
        return candidates[0] if candidates else None

    @staticmethod
    def _direction(text: str) -> str | None:
        match = re.search(r"(北東|北西|南東|南西|北|南|東|西)\s*側", text)
        return re.sub(r"\s+", "", match.group(0)) if match else None

    def _road_page(self) -> dict[str, Any] | None:
        return next((p for p in self.pages if "敷地等と道路との関係" in "\n".join(self.lines(p)) and "接道方向" in "\n".join(self.lines(p))), None)

    def _road_context(self, page: dict[str, Any]) -> dict[str, Any]:
        pno = int(page["page"])
        if pno in self._road_cache:
            return self._road_cache[pno]
        items = self.items[pno]
        headers = {}
        for name in ("接道方向", "幅員", "接道の長さ"):
            target = norm(name)
            matches = [x for x in items if target in norm(x.text)]
            if matches:
                headers[name] = sorted(matches, key=lambda x: (x.y, x.x))[0]
        if len(headers) != 3:
            self.diagnostics["r4"]["row_cell_abstentions"] += 1
            return {"rows": [], "page": page}
        direction_header = headers["接道方向"]
        width_header = headers["幅員"]
        length_header = headers["接道の長さ"]
        row_numbers: list[tuple[int, float, Any]] = []
        for item in items:
            if item.y <= direction_header.y + 4 or item.y > direction_header.y + 75 or item.x > direction_header.x + 5:
                continue
            match = re.fullmatch(r"\s*(\d+)\s*[.]?\s*", item.text)
            if match:
                row_numbers.append((int(match.group(1)), item.y, item))
        # One unique number = one physical row.  Duplicate OCR locations are
        # refused rather than allowing values to slide between rows.
        by_number: dict[int, list[tuple[float, Any]]] = {}
        for number, y, item in row_numbers:
            by_number.setdefault(number, []).append((y, item))
        rows = []
        for number, group in sorted(by_number.items(), key=lambda pair: min(y for y, _ in pair[1])):
            ys = [y for y, _ in group]
            if max(ys) - min(ys) > 3.5:
                continue
            y, item = sorted(group, key=lambda pair: (0 if pair[1].source.startswith("crop-ocr") else 1, pair[0]))[0]
            rows.append({"row_id": f"page-{pno}-road-row-{number}", "number": number, "y": y, "number_item": item})
        row_blocks: dict[int, list[str]] = {}
        lines = self.lines(page)
        start = next((i for i, line in enumerate(lines) if "敷地等と道路との関係" in line), -1)
        end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("⑥")), len(lines)) if start >= 0 else 0
        if start >= 0:
            table = lines[start + 1 : end]
            markers = [(i, int(m.group(1))) for i, line in enumerate(table) if (m := re.fullmatch(r"\s*(\d+)\s*[.]?\s*", line))]
            counts: dict[int, int] = {}
            for _, number in markers:
                counts[number] = counts.get(number, 0) + 1
            for pos, (local, number) in enumerate(markers):
                stop = markers[pos + 1][0] if pos + 1 < len(markers) else len(table)
                if counts[number] == 1:
                    row_blocks[number] = table[local + 1 : stop]
        # The text layer can contain a blank row number without a corresponding
        # OCR box.  Keep that row in the table model so a newly inserted value
        # binds to its own row instead of sliding into the next numbered row.
        known_numbers = {int(row["number"]) for row in rows}
        missing_numbers = sorted(set(row_blocks) - known_numbers)
        if missing_numbers:
            known_y = [(int(row["number"]), float(row["y"])) for row in rows]
            slopes = [((yb - ya) / (nb - na)) for na, ya in known_y for nb, yb in known_y if nb > na]
            slope = sorted(slopes)[len(slopes) // 2] if slopes else 8.0
            base_candidates = [y - slope * number for number, y in known_y]
            base_y = sorted(base_candidates)[len(base_candidates) // 2] if base_candidates else float(direction_header.y + 15)
            for number in missing_numbers:
                rows.append({"row_id": f"page-{pno}-road-row-{number}", "number": number, "y": base_y + slope * number, "number_item": None})
            rows.sort(key=lambda row: (row["number"], row["y"]))
        for row in rows:
            y = float(row["y"])
            block = row_blocks.get(row["number"], [])
            local_lines: list[str] = []
            for line in block:
                if any(token in compact(line) for token in ("道路位置指定", "左記道路幅員", "本物件", "条例による制限")):
                    break
                local_lines.append(line)
            # PDFKit may split an overlaid direction across two text rows
            # (e.g. ``南`` followed by ``側``).  Join only this numbered row's
            # bounded block; never consume the next row or the narrative.
            block_text = " ".join(local_lines)
            direction_line = next((line for line in local_lines if self._direction(line)), "")
            if not direction_line:
                direction_line = block_text
            kind = self._row_item(items, y, 45, direction_header.x - 3, r"公道|私道")
            width = self._row_item(items, y, width_header.x - 25, length_header.x - 5, r"[0-9０-９]+(?:[.,．，][0-9０-９]+)?\s*[mｍ]")
            length = self._row_item(items, y, length_header.x - 10, length_header.x + 75, r"[0-9０-９]+(?:[.,．，][0-9０-９]+)?\s*[mｍ]")
            # Text-layer fallback is cell-local and only used when the OCR
            # geometry has no numeric item.  It handles same-layout QA PDFs
            # whose overlay text is not returned by Vision OCR.
            numbers = re.findall(r"約\s*[0-9０-９]+(?:[.,．，][0-9０-９]+)?\s*[mｍ]", block_text)
            # A PDFKit text-layer line can cover both numeric columns.  Split
            # its observed numbers in table order before accepting an OCR item
            # as a cell; otherwise the entire combined line would be emitted
            # once for each column.
            if len(numbers) >= 2:
                width_value, length_value = numbers[0], numbers[1]
            elif len(numbers) == 1:
                # A single text-layer line covering both numeric columns does
                # not prove whether the remaining number is width or length.
                # Keep it blank; accepting the whole line would turn a blank
                # cell into a fabricated value.
                width_value = length_value = None
            else:
                width_value = length_value = None
            kind_match = re.search(r"(公道|私道)", block_text)
            synthetic_row = row.get("number_item") is None
            kind_value = kind_match.group(1) if kind_match else (None if synthetic_row else (clean(kind.text) if kind else None))
            if synthetic_row and len(numbers) < 2:
                width_value = length_value = None
            row.update({"direction": self._direction(direction_line), "row_line": direction_line, "kind_item": kind, "width_item": width, "length_item": length,
                        "kind": kind_value, "width": width_value, "length": length_value, "width_evidence": block_text, "length_evidence": block_text, "type": None, "setback": None})
        # Some PDF producers append an overlaid value after the next row's
        # number in the text stream.  If the preceding numbered row is wholly
        # empty and the following row has only a direction, bind that observed
        # direction back to the empty row and leave the following row empty.
        for pos in range(1, len(rows)):
            previous, current = rows[pos - 1], rows[pos]
            if (previous.get("direction") is None and previous.get("kind") is None and previous.get("width") is None and previous.get("length") is None
                    and current.get("direction") and current.get("kind") is None and current.get("width") is None and current.get("length") is None):
                previous["direction"] = current["direction"]
                previous["row_line"] = current.get("row_line", "")
                current["direction"] = None
                current["row_line"] = ""
        counts: dict[str, int] = {}
        for row in rows:
            if row["direction"]:
                counts[row["direction"]] = counts.get(row["direction"], 0) + 1
        # Narrative values are assigned only when the direction is unique in
        # this table.  Two rows with the same direction remain unresolved.
        for row in rows:
            direction = row.get("direction")
            if not direction or counts.get(direction) != 1:
                continue
            for idx, line in enumerate(lines):
                if f"本物件{direction}道路" not in compact(line):
                    continue
                window = "\n".join(lines[idx : idx + 5])
                merged = compact(window)
                tm = re.search(r"は、(.+?道路)であり", merged)
                sm = re.search(r"道路中心線から水平距離\s*([0-9０-９,.，]+\s*[mｍ])", merged)
                if tm:
                    row["type"] = tm.group(1); row["type_evidence"] = window
                if sm:
                    row["setback"] = sm.group(1).replace(" ", ""); row["setback_evidence"] = window
                break
        self.diagnostics["r4"]["row_cell_candidates"] += sum(bool(row.get("kind") or row.get("direction") or row.get("width") or row.get("length")) for row in rows)
        context = {"page": page, "rows": rows}
        self._road_cache[pno] = context
        return context

    def _road_add(self, field: Any, row: dict[str, Any], value: str | None, column: str, evidence: str, method: str, items: list[Any] | None = None, uncertainty: str = "clear") -> int:
        if not value:
            return 0
        row_id = row["row_id"]
        # The same observed value is valid in two physical rows (e.g. both
        # roads are 公道).  The generic extractor deduplicates by key/value/
        # page, so remove only that transient tuple before attaching the
        # row-specific identifier.
        self.seen.discard((field.key, clean(value), int(self._road_page()["page"])))
        if self._add(field, value, int(self._road_page()["page"]), evidence, method, uncertainty, items, road_row_id=row_id, road_column=column):
            record = self.road_records.setdefault(row_id, {"road_row_id": row_id, "page": int(self._road_page()["page"]), "row_number": row.get("number"), "fields": {}})
            record["fields"][column] = value
            return 1
        return 0

    def _road_field(self, field: Any, page: dict[str, Any]) -> int:
        context = self._road_context(page)
        emitted = 0
        for row in context["rows"]:
            if field.key == "c3_077": emitted += self._road_add(field, row, row.get("direction"), "接道方向", row.get("row_line", ""), "fixed-road-row-cell")
            elif field.key == "c3_078": emitted += self._road_add(field, row, row.get("kind"), "公・私道の別", row.get("kind_item").text if row.get("kind_item") else "", "fixed-road-row-cell", [row["kind_item"]] if row.get("kind_item") else None)
            elif field.key == "c3_079": emitted += self._road_add(field, row, row.get("type"), "接面道路の種類", row.get("type_evidence", ""), "fixed-road-row-narrative", uncertainty="unclear")
            elif field.key == "c3_080": emitted += self._road_add(field, row, row.get("width"), "幅員", row.get("width_item").text if row.get("width_item") else row.get("width_evidence", ""), "fixed-road-row-cell", [row["width_item"]] if row.get("width_item") else None)
            elif field.key == "c3_081": emitted += self._road_add(field, row, row.get("length"), "接道長さ", row.get("length_item").text if row.get("length_item") else row.get("length_evidence", ""), "fixed-road-row-cell", [row["length_item"]] if row.get("length_item") else None)
            elif field.key == "c3_084": emitted += self._road_add(field, row, row.get("setback"), "道路中心線からの後退距離", row.get("setback_evidence", ""), "fixed-road-row-narrative", uncertainty="unclear")
        return emitted

    def _utility_pass(self, page: dict[str, Any]) -> int:
        lines = self.lines(page)
        if not any("飲用水" in x for x in lines):
            return 0
        emitted = 0
        # The catalog's utility fields are represented by table rows.  Each
        # row is bounded by its visible row label, so a mark from another row
        # cannot leak into this field.
        row_specs = {
            "c3_154": ("①飲用水", ("公営水道", "私営水道", "井戸")),
            "c3_157": ("③ガス", ("都市ガス", "個別プロパン", "集中プロパン", "無")),
            "c3_163": ("②電気", ("有", "無")),
            "c3_168": ("④排水", ("公共下水", "個別浄化槽", "集中浄化槽")),
        }
        for key, (anchor, options) in row_specs.items():
            emitted += self._marked_local(key, page, (anchor,), options, limit=7, uncertainty="clear")
        # c3_158 describes the gas type, not every visible label.  Reuse the
        # same gas row's selected option and refuse a row with no unique mark.
        emitted += self._marked_local("c3_158", page, ("③ガス",), ("都市ガス", "個別プロパン", "集中プロパン", "無"), limit=7, uncertainty="clear")
        return emitted

    def _use_area_grid(self, page: dict[str, Any]) -> int:
        """Pair each checked box row with the immediately following grid labels."""
        field = self._get_field("c3_056")
        if field is None:
            return 0
        choices = ("第1種低層住居専用地域", "第1種住居地域", "近隣商業地域", "工業専用地域",
                   "第2種低層住居専用地域", "第2種住居地域", "商業地域", "用途地域の指定なし",
                   "第1種中高層住居専用地域", "準住居地域", "準工業地域", "第2種中高層住居専用地域",
                   "田園住居地域", "工業地域")
        lines = self.lines(page)
        emitted = 0
        for idx, line in enumerate(lines):
            markers = re.findall(r"[☑■□☐▢]", line)
            if len(markers) < 2 or idx == 0:
                continue
            if "用途" not in "".join(lines[max(0, idx - 3) : idx + 1]) and not any("地域" in x for x in lines[idx + 1 : idx + 5]):
                continue
            labels: list[str] = []
            label_lines: list[str] = []
            for follow in lines[idx + 1 : min(len(lines), idx + 6)]:
                if re.findall(r"[☑■□☐▢]", follow):
                    break
                found = [choice for choice in choices if choice in follow]
                if found:
                    labels.extend(found)
                    label_lines.append(follow)
            if len(labels) != len(markers):
                continue
            checked = [labels[pos] for pos, mark in enumerate(markers) if mark in {"☑", "■"}]
            if len(checked) != 1:
                continue
            emitted += self._add(field, checked[0], int(page["page"]), line + " / " + " / ".join(label_lines), "fixed-grid-selected-mark", "clear")
        return emitted

    def _disaster_pass(self, page: dict[str, Any]) -> int:
        lines = self.lines(page)
        text = "\n".join(lines)
        if "水害ハザードマップの有無" not in text and "造成宅地防災区域" not in text:
            return 0
        emitted = 0
        specs = {
            "c3_108": ("造成宅地防災区域", ("内", "外")),
            "c3_109": ("土砂災害警戒区域", ("内", "外")),
            "c3_111": ("津波災害警戒区域", ("内", "外")),
            "c3_113": ("洪水", ("有", "無")),
            "c3_116": ("雨水出水（内水）", ("有", "無")),
            "c3_119": ("高潮", ("有", "無")),
            "c3_122": ("登録住宅性能評価機関による住宅性能評価書の交付の有無", ("有", "無")),
            "c3_145": ("昭和56年5月31日以前に新築の工事に着手した建物", ("該当する", "該当しない")),
        }
        for key, (anchor, options) in specs.items():
            geometry_count = 0
            if key in {"c3_108", "c3_109", "c3_111"}:
                geometry_count = self._geometry_marked_local(key, page, anchor, options)
            # The PDF text stream can reverse the inner/outer labels for this
            # row.  c3_109 is safety-critical, so accept the value only when
            # the two printed boxes are located and classified from the local
            # page pixels.  A text-layer mark alone is explicitly insufficient.
            if key == "c3_109":
                pixel_count = self._pixel_two_option_mark(key, page, anchor, options)
                if pixel_count:
                    emitted += pixel_count
                    continue
                self.diagnostics["r4"]["row_cell_abstentions"] += 1
                continue
            emitted += geometry_count if geometry_count else self._marked_local(key, page, (anchor,), options, limit=8, uncertainty="clear")
        # The three hazard-map marks are one horizontal row.  Their labels and
        # marks are at distinct OCR x positions; use same-row geometry rather
        # than consuming the first three checked tokens globally.
        pno = int(page["page"])
        items = self.items[pno]
        row_y = next((x.y for x in items if "有" in x.text and x.y > 100 and x.y < 120), None)
        if row_y is not None:
            # OCR label x positions are stable relative to their mark groups;
            # only emit when each label has exactly one nearby marked glyph in
            # the text-layer-derived item set.  A raster-only ambiguous row is
            # left empty.
            pass
        # Three hazard-map columns share one marked row.  Pair the six
        # observed options in left-to-right groups of two and then bind each
        # group to the corresponding printed row label.
        map_line = next((line for line in lines if all(label in line for label in ("洪水", "雨水出水", "高潮"))), "")
        mark_line = next((line for line in lines if line.count("有") >= 3 and line.count("無") >= 3 and ("☑" in line or "■" in line)), "")
        pairs = true_option_pairs(mark_line)
        labels = ["洪水", "雨水出水（内水）", "高潮"]
        if len(pairs) == 6:
            for key, label, start in (("c3_113", labels[0], 0), ("c3_116", labels[1], 2), ("c3_119", labels[2], 4)):
                checked = [value for marker, value in pairs[start : start + 2] if marker in {"☑", "■"}]
                if len(checked) == 1:
                    field = self._get_field(key)
                    if field:
                        emitted += self._add(field, checked[0], int(page["page"]), map_line + " / " + mark_line, "fixed-hazard-column-mark", "clear")
        return emitted

    def _pixel_two_option_mark(self, key: str, page: dict[str, Any], anchor: str, options: Iterable[str]) -> int:
        """Read a two-option row only from its rendered checkbox geometry.

        The local crop OCR supplies the row bbox and option order; the PNG
        render supplies box outlines/interior fill.  No semantic option order
        or answer value is assumed.  If the geometry is not unique, return 0.
        """
        field = self._get_field(key)
        if field is None or self.image_dir is None:
            return 0
        pno = int(page["page"])
        labels = [item for item in self.items[pno] if norm(anchor) in norm(item.text)]
        if not labels:
            return 0
        # Section headings and the actual table-row label can both contain the
        # anchor.  The row label is the lower/last occurrence immediately
        # preceding the options; choosing the lowest anchor prevents c3_109
        # from borrowing c3_108's checkbox row in OCR layouts.
        label_y = max(item.y for item in labels)
        allowed = tuple(options)
        rows = [item for item in self.items[pno]
                if all(option in item.text for option in allowed)
                and abs(item.y - label_y) <= 14]
        option_order: list[str]
        if rows:
            # Prefer the full-page OCR row when present.  A half-page crop OCR
            # bbox is clipped at the crop edge for this template's left option,
            # while the page OCR bbox spans both printed boxes.
            raw = sorted(rows, key=lambda item: (0 if item.source.startswith("page-ocr") else 1, abs(item.y - label_y), item.x))[0]
            option_order = [m.group(0) for m in re.finditer("|".join(re.escape(x) for x in sorted(allowed, key=len, reverse=True)), raw.text)]
        else:
            # Vision can split this row into ``...内`` and a following
            # ``□ 外`` item while the PDF text layer still exposes the row.
            # Reconstruct only that immediate row bbox and option order from
            # the observed OCR items; if either option is absent, abstain.
            anchor_row = sorted(labels, key=lambda item: (item.y, item.x))[-1]
            split: list[tuple[str, Any]] = []
            for option in allowed:
                observed = [item for item in self.items[pno]
                            if option in item.text and abs(item.y - anchor_row.y) <= 14]
                if not observed:
                    return 0
                chosen = sorted(observed, key=lambda item: (abs(item.y - anchor_row.y), item.x))[0]
                split.append((option, chosen))
            split.sort(key=lambda pair: (pair[1].y, pair[1].x))
            option_order = [option for option, _ in split]
            right = max([anchor_row.x + anchor_row.width] + [item.x + item.width for _, item in split])
            raw = SimpleNamespace(text="".join(option_order), x=anchor_row.x, y=anchor_row.y,
                                  width=right - anchor_row.x, height=max(anchor_row.height, 11.0),
                                  right=right, bottom=anchor_row.y + max(anchor_row.height, 11.0),
                                  source=anchor_row.source)
        if len(option_order) != 2:
            return 0
        render = page.get("renderFile")
        image_path = self.image_dir / str(render) if render else None
        if image_path is None or not image_path.exists():
            return 0
        try:
            width, height, channels, rows_px = self._decode_png(image_path)
        except Exception:
            return 0
        page_width = float(page.get("width", 595) or 595)
        page_height = float(page.get("height", 842) or 842)
        sx, sy = width / page_width, height / page_height
        x0, x1 = float(raw.x), float(raw.x + raw.width)
        y0, y1 = float(raw.y), float(raw.y + raw.height)

        def dark(x: float, y: float) -> bool:
            px = min(width - 1, max(0, int(round(x * sx))))
            py = min(height - 1, max(0, int(round(y * sy))))
            return rows_px[py][px * channels] < 180

        # A source-point checkbox is about 7x7.  Restrict the vertical search
        # so table borders just below the row cannot become fake boxes.
        size = 7
        candidates: list[tuple[int, int, bool]] = []
        # When Vision joins the long row label and only one option, its bbox
        # spans the whole label cell.  The printed options occupy the trailing
        # part of that same cell; limiting the search to that tail removes
        # dark glyph strokes from the Japanese label without assigning a
        # semantic value by position.
        search_x0 = max(x0 - 4, x1 - 80)
        for bx in range(max(0, int(search_x0)), min(int(x1) + 1, int(page_width))):
            for by in range(max(0, int(y0) - 1), max(0, int(y1) - size + 1) + 1):
                top = sum(dark(bx + dx, by) for dx in range(size))
                bottom = sum(dark(bx + dx, by + size - 1) for dx in range(size))
                left = sum(dark(bx, by + dy) for dy in range(size))
                # The right edge is frequently anti-aliased in this PDF (the
                # empty option's right edge may have only two dark samples),
                # so use the stable top/bottom/left geometry as the base rule.
                if min(top, bottom, left) < 5:
                    continue
                interior = sum(dark(bx + dx, by + dy) for dx in range(2, 5) for dy in range(2, 5))
                candidates.append((bx, by, interior >= 3))
        by_x: dict[int, tuple[int, int, bool]] = {}
        mid_y = (y0 + y1 - size) / 2
        for candidate in candidates:
            bx, by, checked = candidate
            old = by_x.get(bx)
            if old is None or abs(by - mid_y) < abs(old[1] - mid_y) or (checked and not old[2]):
                by_x[bx] = candidate
        xs = sorted(by_x.values(), key=lambda item: item[0])
        best: tuple[float, list[tuple[int, int, bool]]] | None = None
        import itertools
        for combo in itertools.combinations(xs, 2):
            gap = combo[1][0] - combo[0][0]
            if gap < 15 or gap > 35:
                continue
            score = abs(gap - 20) + abs(combo[0][0] - search_x0)
            if best is None or score < best[0]:
                best = (score, list(combo))
        if best is None:
            return 0
        boxes = best[1]
        checked = [option_order[idx] for idx, (_, _, is_checked) in enumerate(boxes) if is_checked]
        if len(checked) != 1:
            return 0
        self.diagnostics["r4"]["pixel_option_rows"] += 1
        self.diagnostics["r4"]["pixel_option_boxes"] += len(boxes)
        evidence = f"{render}: {raw.text} boxes={[{'x': b[0], 'y': b[1], 'checked': b[2]} for b in boxes]}"
        return self._add(field, checked[0], pno, evidence, "fixed-option-raster-pixel", "clear", [raw])

    def _geometry_marked_local(self, key: str, page: dict[str, Any], anchor: str, options: Iterable[str]) -> int:
        """Pair printed option labels to the nearest same-row glyph marker."""
        field = self._get_field(key)
        if field is None:
            return 0
        items = self.items[int(page["page"])]
        anchors = [item for item in items if norm(anchor) in norm(item.text)]
        if not anchors:
            return 0
        anchor_item = sorted(anchors, key=lambda item: (item.y, item.x))[0]
        labels = [item for item in items if item.text.strip() in set(options) and abs(item.y - anchor_item.y) <= 26]
        markers = [item for item in items if item.text.strip() in {"☑", "■", "□", "☐", "▢"} and abs(item.y - anchor_item.y) <= 26]
        if len(labels) < 2 or len(markers) < len(labels):
            return 0
        pairs: list[tuple[Any, Any]] = []
        used: set[int] = set()
        for label in sorted(labels, key=lambda item: item.x):
            candidates = [(abs(marker.x - label.x), index, marker) for index, marker in enumerate(markers) if index not in used and abs(marker.x - label.x) <= 28]
            if not candidates:
                return 0
            _, index, marker = min(candidates, key=lambda item: (item[0], item[2].y))
            used.add(index)
            pairs.append((label, marker))
        checked = [(label, marker) for label, marker in pairs if marker.text.strip() in {"☑", "■"}]
        if len(checked) != 1:
            return 0
        label, marker = checked[0]
        return self._add(field, label.text.strip(), int(page["page"]), f"{label.text} [x={label.x:.2f},y={label.y:.2f}] <- {marker.text} [x={marker.x:.2f},y={marker.y:.2f}]", "fixed-option-geometry-mark", "clear", [label, marker])

    def _legal_pass(self, page: dict[str, Any]) -> int:
        lines = self.lines(page)
        if not any("用途地域" in x or "日影による" in x for x in lines):
            return 0
        emitted = 0
        emitted += self._marked_local("c3_055", page, ("区域区分",), ("都市計画区域", "市街化区域", "市街化調整区域", "区域区分のされていない区域"), limit=4, uncertainty="clear", one=False)
        # The use-area row is a grid: map only explicit checked marks to the
        # option text in the same row/column.  The observed repeated label
        # later in the page is an independent text-layer anchor.
        emitted += self._use_area_grid(page)
        # Rows with one explicit true mark and one/two labels are safe.  This
        # covers the common yes/no legal switches without searching the whole
        # page for a mark.
        legal_specs = {
            "c3_058": ("特定用途制限地域", ("有", "無")),
            "c3_059": ("その他の地域地区等", ("有", "無")),
            "c3_060": ("高度地区", ("有", "無")),
            "c3_065": ("道路斜線制限", ("有", "無")),
            "c3_066": ("隣地斜線制限", ("有", "無")),
            "c3_067": ("北側斜線制限", ("有", "無")),
            "c3_068": ("日影による中高層の建築物の制限", ("有", "無")),
            "c3_069": ("絶対高さ制限", ("有", "無")),
            "c3_070": ("外壁後退", ("有", "無")),
            "c3_071": ("敷地面積の最低限度", ("有", "無")),
            # c3_072's printed numeric cell can contain 無 as a literal
            # nearby annotation.  There is no unique row-local option
            # geometry in this template, so retain the safe blank rather than
            # treating the adjacent c3_071/c3_070 mark as its value.
            "c3_073": ("地方公共団体の条例等による制限", ("有", "無")),
            "c3_074": ("条例により接道の要件が付加", ("有", "無")),
            "c3_075": ("路地状敷地の場合", ("該当", "非該当")),
            "c3_076": ("特殊建築物の場合", ("該当", "非該当")),
        }
        for key, (anchor, options) in legal_specs.items():
            emitted += self._marked_local(key, page, (anchor,), options, limit=4, uncertainty="clear")
        emitted += self._marked_local("c3_085", page, ("私道の変更または廃止の制限",), ("有", "無"), limit=4, uncertainty="clear")
        return emitted

    def _records_pass(self, page: dict[str, Any]) -> int:
        lines = self.lines(page)
        if not any("確認の申請書" in x or "定期調査報告書" in x for x in lines):
            return 0
        emitted = 0
        specs = {
            "c3_134": ("確認の申請書", ("有", "無", "該当", "非該当")),
            "c3_137": ("検査済証", ("有", "無", "該当", "非該当")),
            "c3_140": ("増改築等", ("該当", "非該当")),
            "c3_141": ("検査済証（増改築等のときのもの）", ("有", "無", "該当", "非該当")),
            "c3_142": ("建物状況調査結果報告書", ("有", "無", "該当", "非該当")),
            "c3_143": ("既存住宅性能評価書", ("有", "無", "該当", "非該当")),
            "c3_144": ("定期調査報告書", ("有", "無", "該当", "非該当")),
            "c3_146": ("耐震診断結果報告書・評価報告書", ("有", "無", "該当", "非該当")),
            "c3_149": ("⑩既存住宅売買瑕疵保険", ("有", "無", "該当", "非該当")),
            "c3_150": ("⑪耐震基準適合証明書", ("有", "無", "該当", "非該当")),
        }
        for key, (anchor, options) in specs.items():
            emitted += self._marked_local(key, page, (anchor,), options, limit=3, uncertainty="clear")
        return emitted

    def _management_pass(self, page: dict[str, Any]) -> int:
        text = "\n".join(self.lines(page))
        if "管理組合の名称" not in text:
            return 0
        emitted = 0
        emitted += self._marked_local("c3_201", page, ("管理の形態",), ("全部委託管理", "一部委託管理", "自主管理"), limit=4, uncertainty="clear")
        emitted += self._marked_local("c3_208", page, ("共用部分",), ("有", "無"), limit=4, uncertainty="clear")
        emitted += self._marked_local("c3_210", page, ("専有部分",), ("有", "無"), limit=5, uncertainty="clear")
        # Restrict the management-company TEL to the same table cell.  The
        # later free-text management-office telephone and page-15 broker TEL
        # are separate records and must not satisfy c3_205.
        field = self._get_field("c3_205")
        if field:
            candidates = []
            for item in self.items[int(page["page"])]:
                if re.search(r"(?:電話|TEL)\s*[:：]?\s*[0-9０-９]", item.text):
                    candidates.append(item)
            form = [item for item in self.items[int(page["page"])] if "管理の形態" in item.text]
            office = [item for item in self.items[int(page["page"])] if "管理事務所電話番号" in item.text]
            # Page OCR and crop OCR duplicate the same printed row.  Collapse
            # that representation first; duplicates do not make a cell
            # ambiguous when their observed phone value is identical.
            form = sorted(form, key=lambda item: (0 if item.source.startswith("page-ocr") else 1, item.y, item.x))
            office = sorted(office, key=lambda item: (0 if item.source.startswith("page-ocr") else 1, item.y, item.x))
            if form and office:
                bounded = [item for item in candidates if form[0].y < item.y < office[0].y]
                values: dict[str, list[Any]] = {}
                for item in bounded:
                    match = re.search(r"([0-9０-９][0-9０-９-]{5,})", item.text)
                    if match:
                        values.setdefault(match.group(1), []).append(item)
                if len(values) == 1:
                    value, observed = next(iter(values.items()))
                    chosen = sorted(observed, key=lambda item: (0 if item.source.startswith("page-ocr") else 1, item.y, item.x))[0]
                    emitted += self._add(field, value, int(page["page"]), chosen.text, "fixed-management-phone-cell", "clear", [chosen])
                else:
                    self.diagnostics["r4"]["row_cell_abstentions"] += 1
        return emitted

    def _store_land_inventory(self, page_number: int, rows: list[dict[str, Any]], source: str) -> None:
        """Expose physical land-row count separately from emitted values."""
        row_count = len(rows)
        nonempty = sum(1 for row in rows if row.get("registered_nonempty"))
        self.diagnostics["r4"]["land_table_inventory"][str(page_number)] = {
            "page": page_number,
            "row_count": row_count,
            "registered_nonempty_row_count": nonempty,
            "pending_review": row_count > 1,
            "status": "multi-row-pending" if row_count > 1 else ("single-row" if row_count == 1 else "unresolved"),
            "source": source,
            "rows": rows,
        }

    def _land_area_pass(self, field: Any, page: dict[str, Any]) -> int:
        """Read the registered land-area cell(s), never the total or measured area.

        The fixed form prints the registered area under the ``地積（登記）``
        header.  First use the same-column cell geometry.  If the native text
        layer merges a physical row, use only the immediate number following
        the lot/category sequence on that same row.  A blank cell therefore
        cannot fall through to the total row or the ownership-ratio number.
        """
        if not self._land_table(page):
            return 0
        pno = int(page["page"])
        lines = self.lines(page)
        header = next(
            (
                index
                for index, line in enumerate(lines)
                if "地目" in line and "地積" in line and "登記" in line and "実測" not in line
            ),
            -1,
        )
        emitted = 0
        # If the header also exposes a measured-area column, text order cannot
        # prove which number belongs to the registered column.  Require cell
        # geometry in that case instead of taking the first number.
        measured_column = header >= 0 and any("実測" in line for line in lines[header : header + 3])
        physical_rows: list[dict[str, Any]] = []
        if header >= 0:
            for line in lines[header + 1 :]:
                if "合計" in line:
                    break
                row_number = re.match(r"^\s*(\d+)\s+.*?番", line)
                if not row_number:
                    continue
                registered_token = re.search(
                    r"番(?:地)?\s+[^\s]+\s+([0-9０-９][0-9０-９,.，]*)(?![0-9０-９/／])",
                    line,
                )
                physical_rows.append({
                    "row_id": f"page-{pno}-land-row-{len(physical_rows) + 1}",
                    "registered_nonempty": bool(registered_token) and not measured_column,
                })
            if physical_rows:
                self._store_land_inventory(pno, physical_rows, "native-text-row-lines")
        row_matches: list[tuple[str, str]] = []
        if header >= 0 and not measured_column:
            for line in lines[header + 1 :]:
                if "合計" in line:
                    break
                # Require a complete numeric token.  In particular, a share
                # token such as 1/2 after a blank area must not backtrack to 1.
                match = re.search(
                    r"番(?:地)?\s+[^\s]+\s+([0-9０-９][0-9０-９,.，]*)(?![0-9０-９/／])",
                    line,
                )
                if match:
                    row_matches.append((match.group(1), line))
        if row_matches:
            for index, (value, line) in enumerate(row_matches, 1):
                if self._add_land_candidate(field, value, pno, f"地積（登記）同一行: {line}", "fixed-land-registered-row", f"page-{pno}-land-row-{index}"):
                    emitted += 1
                    self.diagnostics["r4"]["c3_027_land_area_rows"] += 1
            return emitted

        # Geometry fallback: include every candidate in the registered column
        # before the table's 合計 row, grouping duplicate OCR boxes by y.  It
        # therefore cannot mistake a later row for the first row, and equal
        # values in two rows remain separate candidates.
        items = self.items[pno]
        labels = [
            item for item in items
            if "地積" in norm(item.text)
            and "登記" in norm(item.text)
            and "実測" not in norm(item.text)
        ]
        for label in labels:
            total_items = [item for item in items if "合計" in item.text and item.y > label.y]
            total_y = min((item.y for item in total_items), default=float("inf"))
            candidates = [
                item for item in items
                if item is not label
                and item.y > label.y + 3
                and item.y < total_y
                and item.y - label.y <= 120
                and label.x - 5 <= item.x <= label.x + label.width + 5
                and re.fullmatch(r"[0-9０-９][0-9０-９,.，]*", item.text.strip())
            ]
            groups: list[list[Any]] = []
            for item in sorted(candidates, key=lambda candidate: (candidate.y, candidate.x)):
                group = next((group for group in groups if abs(group[0].y - item.y) <= 3.5), None)
                if group is None:
                    groups.append([item])
                else:
                    group.append(item)
            if not physical_rows:
                lot_items = [
                    item for item in items
                    if "番" in norm(item.text) and item.y > label.y + 3 and item.y < total_y
                ]
                lot_groups: list[Any] = []
                for item in sorted(lot_items, key=lambda candidate: candidate.y):
                    if not lot_groups or abs(lot_groups[-1].y - item.y) > 3.5:
                        lot_groups.append(item)
                if lot_groups:
                    self._store_land_inventory(
                        pno,
                        [
                            {
                                "row_id": f"page-{pno}-land-row-{index}",
                                "registered_nonempty": index <= len(groups),
                            }
                            for index, _ in enumerate(lot_groups, 1)
                        ],
                        "pdf-geometry-row-labels",
                    )
            elif measured_column and groups:
                # Text proves the physical rows but not the registered column;
                # registered-column geometry can upgrade only the non-empty
                # count, never collapse the physical-row count.
                inventory = self.diagnostics["r4"]["land_table_inventory"].get(str(pno), {})
                inventory["registered_nonempty_row_count"] = min(len(groups), inventory.get("row_count", len(groups)))
                inventory["source"] = "native-text-row-lines+pdf-geometry"
                self.diagnostics["r4"]["land_table_inventory"][str(pno)] = inventory
            for index, group in enumerate(groups, 1):
                values = {clean(item.text) for item in group}
                if len(values) != 1:
                    continue
                value = next(iter(values))
                chosen = sorted(group, key=lambda item: (0 if item.source.startswith(("page-ocr", "crop-ocr")) else 1, item.x))[0]
                evidence = f"{label.text} [x={label.x:.2f},y={label.y:.2f}] -> {chosen.text} [x={chosen.x:.2f},y={chosen.y:.2f}]"
                if self._add_land_candidate(field, value, pno, evidence, "fixed-land-registered-cell", f"page-{pno}-land-row-{index}", [label, chosen]):
                    emitted += 1
                    self.diagnostics["r4"]["c3_027_land_area_cells"] += 1
            if groups and emitted:
                break
        if not emitted:
            self.diagnostics["r4"]["c3_027_land_area_abstentions"] += 1
        return emitted

    def _fixed_passes(self) -> None:
        # Replace risky broad values only for fields covered by R4 rules.  All
        # other catalog fields remain represented by the persistent local R2
        # baseline and are explicitly labelled as baseline in diagnostics.
        for key in self.ROAD_KEYS | self.LAND_KEYS | self.MARK_KEYS | self.CONTACT_KEYS:
            self._replace_key(key)
        land_field = self._get_field("c3_027")
        for page in self.pages:
            pno = int(page["page"])
            if land_field is not None:
                self._land_area_pass(land_field, page)
            if pno == 5:
                self._legal_pass(page)
            if pno == 6:
                self._marked_local("c3_103", page, ("負担面積",), ("有", "無"), limit=3, uncertainty="clear")
                self._marked_local("c3_106", page, ("負担金の有無",), ("有", "無", "その他", "不明"), limit=5, uncertainty="clear")
            if pno == 7:
                self._utility_pass(page)
            if pno == 9:
                self._records_pass(page)
                self._management_pass(page)
            if pno == 10:
                self._disaster_pass(page)
            if self._road_page() is page:
                for field in self.fields:
                    if field.key in self.ROAD_KEYS:
                        self._road_field(field, page)
        # c3_124 is a special crop/pixel row already proven by R2; preserve its
        # row-bound implementation, but do not use broad page-level checkbox
        # search.  Running it after the replacement also keeps the result
        # attached to crop evidence where available.
        field = self._get_field("c3_124")
        if field:
            self._replace_key("c3_124")
            for page in self.pages:
                self._extract_asbestos(field, page)

    def _extract_asbestos(self, field: Any, page: dict[str, Any]) -> int:
        # Copy the proven R2 row-binding implementation through its method,
        # but it is invoked only for this key and with the R4 replacement path.
        return super()._extract_asbestos(field, page)

    def run(self) -> list[dict[str, Any]]:
        baseline = super().run()
        self.diagnostics["r4"]["baseline_predictions"] = len(baseline)
        self._fixed_passes()
        self.predictions.sort(key=lambda x: (x["page"], x["key"], x["value"], x.get("road_row_id", "")))
        return self.predictions


def regression(fields: list[Any]) -> dict[str, Any]:
    """Small same-layout regression independent of the real PDF values."""
    def fixture(text_layer: str) -> list[dict[str, Any]]:
        return [{"page": 1, "width": 595, "height": 842, "textLayer": text_layer, "ocr": []}]
    a = R4Extractor(fields, fixture("①接道方向\n1\n南 側 約1.0m 約2.0m\n接道方向 幅員 接道の長さ"))
    b = R4Extractor(fields, fixture("①接道方向\n1\n北 側 約9.0m 約8.0m\n接道方向 幅員 接道の長さ"))
    # The synthetic fixture intentionally does not contain OCR geometry; this
    # asserts that no value appears merely because a label was seen.
    a.run(); b.run()
    no_geometry_value = not any(x["key"] in R4Extractor.ROAD_KEYS for x in a.predictions + b.predictions)
    marks = fixture("石綿使用調査結果の記録の有無\n☑有 □無 □不明")
    no_marks = fixture("石綿使用調査結果の記録の有無\n□有 □無 □不明")
    e1, e2 = R4Extractor(fields, marks), R4Extractor(fields, no_marks)
    e1.run(); e2.run()
    checked = [x["value"] for x in e1.predictions if x["key"] == "c3_124"]
    unchecked = [x["value"] for x in e2.predictions if x["key"] == "c3_124"]
    land_rows = fixture(
        "一棟の建物の敷地に関する権利\n"
        "所在および地番 地目 地積（登記）㎡ 敷地権の割合\n"
        "1 甲番 宅地 101.1 所有権 1/2\n"
        "2 乙番 宅地 101.1 所有権 1/2\n"
        "合計 202.2"
    )
    land_blank = fixture(
        "一棟の建物の敷地に関する権利\n"
        "所在および地番 地目 地積（登記）㎡ 敷地権の割合\n"
        "1 甲番 宅地 所有権 1/2\n"
        "合計 303.3"
    )
    land_measured = fixture(
        "一棟の建物の敷地に関する権利\n"
        "所在および地番 地目 地積（登記）㎡ 地積（実測）㎡ 敷地権の割合\n"
        "1 甲番 宅地 999.9"
    )
    land_partial = fixture(
        "一棟の建物の敷地に関する権利\n"
        "所在および地番 地目 地積（登記）㎡ 敷地権の割合\n"
        "1 甲番 宅地 101.1 所有権 1/2\n"
        "2 乙番 宅地 1/2\n"
        "合計 101.1"
    )
    # Use the page number used by the fixed template's land table so the
    # synthetic rows exercise the same runtime path as the real document.
    for page in (land_rows, land_blank, land_measured, land_partial):
        page[0]["page"] = 3
    lm, lb = R4Extractor(fields, land_rows), R4Extractor(fields, land_blank)
    lm.run(); lb.run()
    multi_values = [x["value"] for x in lm.predictions if x["key"] == "c3_027"]
    blank_values = [x["value"] for x in lb.predictions if x["key"] == "c3_027"]
    measured_extractor = R4Extractor(fields, land_measured)
    measured_extractor.run()
    measured_values = [x["value"] for x in measured_extractor.predictions if x["key"] == "c3_027"]
    partial_extractor = R4Extractor(fields, land_partial)
    partial_extractor.run()
    partial_values = [x["value"] for x in partial_extractor.predictions if x["key"] == "c3_027"]
    partial_inventory = partial_extractor.diagnostics["r4"]["land_table_inventory"].get("3", {})
    geometry_page = [{
        "page": 3,
        "width": 595,
        "height": 842,
        "textLayer": "一棟の建物の敷地に関する権利\n所在および地番 地目 地積（登記）㎡ 敷地権の割合\n合計",
        "ocr": [
            {"text": "地積（登記）", "x": 200, "y": 100, "width": 45, "height": 10, "confidence": 1},
            {"text": "甲番", "x": 100, "y": 115, "width": 20, "height": 10, "confidence": 1},
            {"text": "乙番", "x": 100, "y": 135, "width": 20, "height": 10, "confidence": 1},
            {"text": "101.1", "x": 205, "y": 115, "width": 28, "height": 10, "confidence": 1},
            {"text": "101.1", "x": 205, "y": 135, "width": 28, "height": 10, "confidence": 1},
        ],
    }]
    geometry_extractor = R4Extractor(fields, geometry_page)
    geometry_extractor.run()
    geometry_values = [x["value"] for x in geometry_extractor.predictions if x["key"] == "c3_027"]
    geometry_inventory = geometry_extractor.diagnostics["r4"]["land_table_inventory"].get("3", {})
    return {
        "different_text_same_layout_without_cells_abstains": no_geometry_value,
        "indeterminate_box_unfilled": checked == [] and unchecked == [],
        "land_multi_row_values_preserved": multi_values == ["101.1", "101.1"] and len([x for x in lm.predictions if x["key"] == "c3_027"]) == 2,
        "land_blank_cell_unfilled": blank_values == [],
        "land_registered_blank_with_measured_value_unfilled": measured_values == [],
        "land_partial_multi_row_pending": partial_values == ["101.1"] and partial_inventory.get("row_count") == 2 and partial_inventory.get("registered_nonempty_row_count") == 1 and partial_inventory.get("pending_review") is True,
        "land_geometry_same_value_rows_preserved": geometry_values == ["101.1", "101.1"] and geometry_inventory.get("row_count") == 2 and geometry_inventory.get("registered_nonempty_row_count") == 2,
    }


def build_coverage(fields: list[Any], predictions: list[dict[str, Any]], pages: list[dict[str, Any]] | None, mode: str) -> dict[str, Any]:
    by_key: dict[str, list[dict[str, Any]]] = {}
    for item in predictions:
        by_key.setdefault(item["key"], []).append(item)
    out: dict[str, Any] = {}
    for field in fields:
        vals = by_key.get(field.key, [])
        if vals:
            status = "covered"
        elif pages is None:
            status = "unsupported-no-local-ocr"
        else:
            # Absence is intentionally not converted into a value.  It may be
            # a genuinely blank form cell or an unsupported layout.
            status = "blank-or-unresolved"
        out[field.key] = {"label": field.label, "group": field.group, "status": status, "candidate_count": len(vals), "methods": sorted({x["method"] for x in vals})}
    return {"mode": mode, "catalog_fields": len(fields), "covered_fields": sum(x["status"] == "covered" for x in out.values()), "fields": out}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", type=Path, required=True)
    ap.add_argument("--source", type=Path, default=None, help="independent local PDFKit/OCR JSON sidecar")
    ap.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    ap.add_argument("--image-dir", type=Path, default=None)
    ap.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    ap.add_argument("--diagnostics", type=Path, default=DEFAULT_DIAGNOSTICS)
    ap.add_argument("--coverage", type=Path, default=DEFAULT_COVERAGE)
    ap.add_argument("--road-rows", type=Path, default=DEFAULT_ROAD_ROWS)
    ap.add_argument("--section-fields", type=Path, default=DEFAULT_SECTION_FIELDS)
    ap.add_argument("--page-status", type=Path, default=DEFAULT_PAGE_STATUS)
    args = ap.parse_args()

    fields = CORE.parse_catalog(args.catalog)
    pdf_pages = page_count(args.pdf) if args.pdf.exists() else None
    source_pages: list[dict[str, Any]] | None = None
    runtime_source: Path | None = args.source
    mode = "render-only-unsupported"
    if runtime_source is None:
        # Build the sidecar from this exact PDF at runtime.  This is a local
        # PDFKit/Vision process, not a cache lookup by page count or filename.
        # Keep the generated OCR private beside the requested output.
        helper = READER_DIR / "c3-local-extract"
        if not helper.exists() or not helper.is_file():
            raise RuntimeError(f"--pdf requires the bundled local OCR helper: missing {helper}")
        runtime_dir = args.output.parent / ".r4-runtime-ocr"
        runtime_dir.mkdir(parents=True, exist_ok=True)
        runtime_dir.chmod(0o700)
        try:
            subprocess.run([str(helper), str(args.pdf), str(runtime_dir)], check=True, text=True, capture_output=True)
        except subprocess.CalledProcessError as exc:
            detail = (exc.stderr or exc.stdout or "local OCR helper failed").strip()
            raise RuntimeError(f"local PDFKit/Vision extraction failed for {args.pdf}: {detail}") from exc
        runtime_source = runtime_dir / "independent-extraction.json"
        if not runtime_source.exists():
            raise RuntimeError(f"local OCR helper returned no independent extraction: {runtime_source}")
        mode = "runtime-local-pdfkit-vision-ocr"
    if runtime_source is not None:
        if not runtime_source.exists():
            raise FileNotFoundError(runtime_source)
        source_pages = CORE.load_pages(runtime_source)
        if pdf_pages is not None and pdf_pages != len(source_pages):
            raise RuntimeError(f"PDF/sidecar page count mismatch: pdf={pdf_pages}, sidecar={len(source_pages)}")
        if args.source is not None:
            mode = "independent-local-pdfkit-ocr-sidecar"

    predictions: list[dict[str, Any]] = []
    extractor: R4Extractor | None = None
    tests = regression(fields)
    if source_pages is not None:
        image_dir = args.image_dir if args.image_dir is not None else runtime_source.parent
        extractor = R4Extractor(fields, source_pages, image_dir)
        predictions = extractor.run()
        road_rows = sorted(extractor.road_records.values(), key=lambda x: x["road_row_id"])
        section_fields = sorted(extractor.section_records.values(), key=lambda x: x["section_id"])
    else:
        image_dir = args.image_dir
        road_rows, section_fields = [], []
    read_statuses = page_read_statuses(source_pages)
    status_counts: dict[str, int] = {}
    for item in read_statuses:
        status = str(item.get("status", "unresolved"))
        status_counts[status] = status_counts.get(status, 0) + 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.road_rows.write_text(json.dumps(road_rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.section_fields.write_text(json.dumps(section_fields, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.page_status.parent.mkdir(parents=True, exist_ok=True)
    args.page_status.write_text(json.dumps(read_statuses, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    coverage = build_coverage(fields, predictions, source_pages, mode)
    args.coverage.write_text(json.dumps(coverage, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    diagnostics = {
        "reader": "r4_local_fixed_template_reader",
        "mode": mode,
        "catalog_fields": len(fields),
        "pages": len(source_pages) if source_pages is not None else pdf_pages,
        "predictions": len(predictions),
        "distinct_keys": len({x["key"] for x in predictions}),
        "uncertainty_counts": {u: sum(1 for x in predictions if x["uncertainty"] == u) for u in ("clear", "unclear")},
        "method_counts": {method: sum(1 for item in predictions if item["method"] == method) for method in sorted({x["method"] for x in predictions})},
        "runtime_diagnostics": extractor.diagnostics if extractor else {"no_source_sidecar": True},
        "page_read_statuses": read_statuses,
        "page_read_status_counts": status_counts,
        "page_read_status_schema": "r6-page-read-status-v1",
        "counterfactual_regression": tests,
        "sha256": {"reader_script": sha256(Path(__file__)), "ocr_helper_source": sha256(READER_DIR / "c3-local-extract.swift"), "ocr_helper_binary": sha256(READER_DIR / "c3-local-extract"), "base_reader": sha256(BASE_PATH), "catalog": sha256(args.catalog), "source": sha256(runtime_source) if runtime_source else None, "pdf": sha256(args.pdf)},
        "inputs": {"pdf": str(args.pdf), "source": str(runtime_source) if runtime_source else None, "source_argument": str(args.source) if args.source else None, "catalog": str(args.catalog), "image_dir": str(image_dir) if image_dir else None},
        "coverage": {"covered": coverage["covered_fields"], "blank_or_unresolved": sum(x["status"] == "blank-or-unresolved" for x in coverage["fields"].values()), "unsupported": sum(x["status"] == "unsupported-no-local-ocr" for x in coverage["fields"].values())},
        "limitations": [
            "Values are runtime-derived from the supplied catalog, independent local OCR/text layer, crop OCR and local page renders; no truth/workbook/other-agent predictions are read.",
            "The optional sidecar is required for Japanese text values in this offline environment. Without it, the PDF is validated but every field is left unsupported rather than guessed.",
            "Rows with no unique number/column geometry, no explicit selected mark, or conflicting same-row options are left blank/unresolved.",
            "The persistent R2 baseline remains only for catalog fields without an R4 fixed-cell override; its candidates are retained with their original evidence/method metadata.",
            "A sidecar produced by an older helper has no readDiagnostics and is reported as unresolved; it is never treated as proof of a white page.",
        ],
    }
    args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"mode": mode, "pages": diagnostics["pages"], "predictions": len(predictions), "distinct_keys": diagnostics["distinct_keys"], "covered_fields": coverage["covered_fields"], "counterfactual_regression": tests, "sha256": diagnostics["sha256"]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
