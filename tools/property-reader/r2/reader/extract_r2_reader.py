#!/usr/bin/env python3
"""R2 local reader corrections.

This is a narrow reader layer over the frozen offline extractor.  It changes
only three evidence paths:

* 地目: select the OCR cell in the same table column/row, never the header.
* 登記簿面積合計: select the land-table 合計 cell, not the later summary row.
* 石綿使用調査: pair option text with the marker immediately preceding it in
  crop OCR, retaining an option only when exactly one marker is unambiguous.

All values are read at runtime from the supplied catalog, local independent
OCR/text-layer JSON, crop OCR, and the existing local page renders.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import sys
import struct
import zlib
from pathlib import Path
from typing import Any


READER_DIR = Path(__file__).resolve().parent
# The baseline is kept beside this replay entrypoint.  Do not depend on the
# an earlier temporary working directory surviving a restart.
BASE_PATH = READER_DIR / "frozen_base" / "extract_spatial.py"
DEFAULT_CATALOG = READER_DIR / "frozen_input" / "property-business-field-catalog.ts"
DEFAULT_SOURCE = None
DEFAULT_PDF = None
DEFAULT_OUTPUT = READER_DIR / "predictions.json"
DEFAULT_DIAGNOSTICS = READER_DIR / "diagnostics.json"


def load_base() -> Any:
    spec = importlib.util.spec_from_file_location("c3_base_reader", BASE_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot import frozen base reader: {BASE_PATH}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


BASE = load_base()


def norm(value: str) -> str:
    return BASE.norm(value)


def sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


class R2Extractor(BASE.Extractor):
    SPECIAL = {"c3_026", "c3_031", "c3_124"}

    def __init__(self, fields: list[Any], pages: list[dict[str, Any]], image_dir: Path | None = None):
        super().__init__(fields, pages)
        self.image_dir = image_dir
        self._image_cache: dict[Path, tuple[int, int, int, list[list[int]]]] = {}
        self.diagnostics["r2_special"] = {
            "c3_026_land_table_cells": 0,
            "c3_031_land_total_cells": 0,
            "c3_124_crop_option_rows": 0,
            "c3_124_ambiguous_rows": 0,
            "c3_124_pixel_rows": 0,
            "c3_124_pixel_boxes": 0,
        }

    def _page_text(self, page: dict[str, Any]) -> str:
        return "\n".join(self.lines(page))

    def _land_table(self, page: dict[str, Any]) -> bool:
        text = self._page_text(page)
        return "一棟の建物の敷地に関する権利" in text and "地積" in text and "敷地権の割合" in text

    def _same_cell_value(self, page: dict[str, Any], label_terms: tuple[str, ...], skip_terms: tuple[str, ...] = ()) -> int:
        """Read a value from the nearest same-column OCR cell below a label."""
        pno = int(page["page"])
        items = self.items[pno]
        labels = [x for x in items if any(norm(t) == norm(x.text) or norm(t) in norm(x.text) for t in label_terms)]
        emitted = 0
        for label in labels:
            candidates = [
                x for x in items
                if x is not label
                and x.y > label.y + 2
                and x.y - label.y <= max(22, label.height * 2.5)
                and abs(x.x - label.x) <= max(14, label.width * 0.35)
                and not any(norm(t) in norm(x.text) for t in skip_terms)
            ]
            candidates.sort(key=lambda x: (x.y - label.y, abs(x.x - label.x)))
            for candidate in candidates:
                value = BASE.clean_candidate(candidate.text)
                if BASE.is_placeholder(value) or norm(value) in {norm(t) for t in label_terms}:
                    continue
                evidence = f"{label.text} [x={label.x:.1f},y={label.y:.1f}] -> {candidate.text} [x={candidate.x:.1f},y={candidate.y:.1f}]"
                if self.add(self._field, value, pno, evidence, "row-column-cell", "clear", BASE.union_bbox([label, candidate])):
                    emitted += 1
                    self.diagnostics["r2_special"]["c3_026_land_table_cells"] += 1
                break
        return emitted

    def _extract_land_category(self, field: Any, page: dict[str, Any]) -> int:
        if not self._land_table(page):
            return 0
        self._field = field
        pno = int(page["page"])
        # OCR geometry: the header 地目 and body value are in one column.  The
        # body value is selected from the closest lower cell, not the header's
        # following text token.
        items = self.items[pno]
        labels = [x for x in items if norm(x.text) == norm("地目")]
        emitted = 0
        for label in labels:
            candidates = [
                x for x in items
                if x is not label
                and 3 < x.y - label.y <= 20
                and abs(x.x - label.x) <= 12
                and not re.search(r"[0-9０-９]", x.text)
                and norm(x.text) not in {norm("地目"), norm("地積")}
            ]
            candidates.sort(key=lambda x: (x.y - label.y, abs(x.x - label.x)))
            if candidates:
                value = BASE.clean_candidate(candidates[0].text)
                evidence = f"{label.text} [x={label.x:.1f},y={label.y:.1f}] -> {candidates[0].text} [x={candidates[0].x:.1f},y={candidates[0].y:.1f}]"
                if self.add(field, value, pno, evidence, "row-column-cell", "clear", BASE.union_bbox([label, candidates[0]])):
                    emitted += 1
                    self.diagnostics["r2_special"]["c3_026_land_table_cells"] += 1
        return emitted

    def _extract_land_total(self, field: Any, page: dict[str, Any]) -> int:
        if not self._land_table(page):
            return 0
        lines = self.lines(page)
        emitted = 0
        for idx, line in enumerate(lines):
            if not re.search(r"^\s*合計", line):
                continue
            m = re.search(r"合計\s*([0-9０-９][0-9０-９,.，]*)", line)
            if not m:
                continue
            value = m.group(1)
            if self.add(field, value, int(page["page"]), line, "land-table-total-cell", "clear"):
                emitted += 1
                self.diagnostics["r2_special"]["c3_031_land_total_cells"] += 1
        return emitted

    @staticmethod
    def _crop_option_state(text: str) -> tuple[list[str], bool]:
        """Use only explicit OCR check glyphs; ordinary lookalike chars abstain."""
        checked = {"☑", "■"}
        unchecked = {"□", "口", "☐", "▢", "ロ"}
        # Preserve the labels' observed left-to-right order.  The form may
        # place the choices differently; an internal fixed order would turn a
        # valid marker into the wrong value.
        states: list[tuple[str, str | None]] = []
        for match in re.finditer(r"不明|有|無", text):
            marker = text[match.start() - 1] if match.start() > 0 else None
            states.append((match.group(0), marker))
        if len(states) != 3:
            return [], False
        true_options = [option for option, marker in states if marker in checked]
        unknown = any(marker not in checked | unchecked for _, marker in states)
        if unknown or len(true_options) != 1:
            return [], True
        return true_options, False

    def _decode_png(self, path: Path) -> tuple[int, int, int, list[list[int]]]:
        """Decode local non-interlaced RGB/RGBA PNG to grayscale rows."""
        if path in self._image_cache:
            return self._image_cache[path]
        data = path.read_bytes()
        if data[:8] != b"\x89PNG\r\n\x1a\n":
            raise ValueError(f"not PNG: {path}")
        pos = 8
        idat = bytearray()
        width = height = color_type = None
        while pos < len(data):
            size = struct.unpack(">I", data[pos : pos + 4])[0]
            kind = data[pos + 4 : pos + 8]
            chunk = data[pos + 8 : pos + 8 + size]
            pos += size + 12
            if kind == b"IHDR":
                width, height, depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
                if depth != 8 or interlace != 0 or color_type not in (2, 6):
                    raise ValueError("unsupported PNG format")
            elif kind == b"IDAT":
                idat.extend(chunk)
            elif kind == b"IEND":
                break
        channels = 4 if color_type == 6 else 3
        stride = width * channels
        raw = zlib.decompress(bytes(idat))
        rows: list[list[int]] = []
        previous = [0] * stride
        cursor = 0
        for _ in range(height):
            filter_type = raw[cursor]
            cursor += 1
            scan = raw[cursor : cursor + stride]
            cursor += stride
            row = [0] * stride
            for j, value in enumerate(scan):
                left = row[j - channels] if j >= channels else 0
                up = previous[j]
                up_left = previous[j - channels] if j >= channels else 0
                if filter_type == 0:
                    decoded = value
                elif filter_type == 1:
                    decoded = (value + left) & 255
                elif filter_type == 2:
                    decoded = (value + up) & 255
                elif filter_type == 3:
                    decoded = (value + ((left + up) // 2)) & 255
                elif filter_type == 4:
                    estimate = left + up - up_left
                    pa, pb, pc = abs(estimate - left), abs(estimate - up), abs(estimate - up_left)
                    predictor = left if pa <= pb and pa <= pc else up if pb <= pc else up_left
                    decoded = (value + predictor) & 255
                else:
                    raise ValueError(f"unsupported PNG filter: {filter_type}")
                row[j] = decoded
            previous = row
            rows.append(row)
        result = (int(width), int(height), channels, rows)
        self._image_cache[path] = result
        return result

    def _pixel_checkbox_boxes(self, page: dict[str, Any], item: dict[str, Any]) -> list[tuple[float, bool]]:
        """Find square outlines near a crop OCR row and inspect interiors."""
        if self.image_dir is None:
            return []
        render = page.get("renderFile")
        if not render:
            return []
        path = self.image_dir / str(render)
        if not path.exists():
            return []
        try:
            width, height, channels, rows = self._decode_png(path)
        except Exception:
            return []
        page_width = float(page.get("width", 595) or 595)
        page_height = float(page.get("height", 842) or 842)
        scale_x, scale_y = width / page_width, height / page_height
        x0 = float(item.get("x", 0))
        x1 = x0 + float(item.get("width", 0))
        y0 = float(item.get("y", 0))
        y1 = y0 + float(item.get("height", 0))

        def dark(sx: float, sy: float) -> bool:
            px = min(width - 1, max(0, int(round(sx * scale_x))))
            py = min(height - 1, max(0, int(round(sy * scale_y))))
            return rows[py][px * channels] < 180

        boxes: list[tuple[float, bool, float]] = []
        # The rendered form uses approximately 7x7 source-point boxes.  Search
        # locally.  Empty boxes have anti-aliased right edges, so the left edge
        # plus the two horizontal edges are the stable geometry; requiring all
        # four dark sides would reject genuine empty boxes.  A text glyph can
        # mimic those edges, therefore the candidate set is resolved below by
        # the evenly spaced option geometry rather than by the first matches.
        for bx in range(max(0, int(x0) - 4), int(x1) + 1):
            for by in range(max(0, int(y0) - 2), int(y1) + 2):
                size = 7
                top = sum(dark(bx + dx, by) for dx in range(size))
                bottom = sum(dark(bx + dx, by + size - 1) for dx in range(size))
                left = sum(dark(bx, by + dy) for dy in range(size))
                if min(top, bottom, left) < 5:
                    continue
                interior = sum(dark(bx + dx, by + dy) for dx in range(2, 5) for dy in range(2, 5))
                checked = interior >= 3
                boxes.append((float(bx), checked, float(by)))

        # Keep the strongest row candidate for each x.  The same fake edge may
        # be found at several y positions, while a real option box has one
        # x-position.  This also prevents the page/table border from consuming
        # multiple option slots.
        by_x: dict[float, tuple[float, bool, float]] = {}
        for candidate in boxes:
            x, checked, by = candidate
            previous = by_x.get(x)
            if previous is None or (checked and not previous[1]):
                by_x[x] = candidate
        candidates = sorted(by_x.values(), key=lambda item: item[0])
        # Select three actual boxes only when their horizontal spacing is
        # coherent.  This rejects a lookalike text stroke between real boxes.
        if len(candidates) < 3:
            return []
        best: tuple[float, list[tuple[float, bool, float]]] | None = None
        import itertools
        for combo in itertools.combinations(candidates, 3):
            gap_a = combo[1][0] - combo[0][0]
            gap_b = combo[2][0] - combo[1][0]
            if gap_a < 15 or gap_b < 15:
                continue
            # The first option begins close to the crop OCR's option string;
            # this is a geometric tie-breaker, never a value or answer lookup.
            score = abs(gap_a - gap_b) + abs(combo[0][0] - x0)
            if best is None or score < best[0]:
                best = (score, list(combo))
        if best is None:
            return []
        return [(x, checked) for x, checked, _ in best[1]]

    def _extract_asbestos(self, field: Any, page: dict[str, Any]) -> int:
        lines = self.lines(page)
        if not any("石綿使用調査結果の記録の有無" in line for line in lines):
            return 0
        pno = int(page["page"])
        emitted = 0
        labels = [x for x in self.items[pno] if "石綿使用調査結果の記録の有無" in x.text]
        for crop in page.get("crops", []):
            for raw in crop.get("ocr", []):
                text = str(raw.get("text", ""))
                if not all(x in text for x in ("有", "無", "不明")):
                    continue
                # Bind crop OCR to the same physical row as the field label.
                if labels and min(abs(float(raw.get("y", 0)) - label.y) for label in labels) > 8:
                    continue
                self.diagnostics["r2_special"]["c3_124_crop_option_rows"] += 1
                bbox = {
                    "x": round(float(raw.get("x", 0)), 2),
                    "y": round(float(raw.get("y", 0)), 2),
                    "width": round(float(raw.get("width", 0)), 2),
                    "height": round(float(raw.get("height", 0)), 2),
                }
                boxes = self._pixel_checkbox_boxes(page, raw)
                if boxes:
                    self.diagnostics["r2_special"]["c3_124_pixel_rows"] += 1
                    self.diagnostics["r2_special"]["c3_124_pixel_boxes"] += len(boxes)
                    # Pair the boxes with the option labels observed in this
                    # same crop row.  Do not assume 有/無/不明 order.
                    option_order = [m.group(0) for m in re.finditer(r"不明|有|無", text)]
                    if len(option_order) != len(boxes):
                        options, ambiguous = [], True
                    else:
                        true_options = [option_order[i] for i, (_, checked) in enumerate(boxes) if checked]
                        options = true_options if len(true_options) == 1 else []
                        ambiguous = len(true_options) != 1
                else:
                    # Without pixel boxes, only explicit check glyphs are
                    # trusted.  OCR lookalikes such as 日/田/囗 are ambiguous.
                    options, ambiguous = self._crop_option_state(text)
                if ambiguous:
                    self.diagnostics["r2_special"]["c3_124_ambiguous_rows"] += 1
                    continue
                if options:
                    value = options[0]
                    evidence = f"{crop.get('file', 'crop')}: {text} [x={bbox['x']},y={bbox['y']}] boxes={boxes}"
                    method = "crop-ocr-pixel-option-marker" if boxes else "crop-ocr-explicit-option-marker"
                    if self.add(field, value, pno, evidence, method, "clear", bbox):
                        emitted += 1
                break
        return emitted

    def targeted_field(self, field: Any) -> int:
        if field.key == "c3_026":
            return sum(self._extract_land_category(field, page) for page in self.pages)
        if field.key == "c3_031":
            return sum(self._extract_land_total(field, page) for page in self.pages)
        if field.key == "c3_124":
            return sum(self._extract_asbestos(field, page) for page in self.pages)
        return super().targeted_field(field)

    def run(self) -> list[dict[str, Any]]:
        for field in self.fields:
            before = len(self.predictions)
            self.targeted_field(field)
            # Special readers abstain without falling back to the old generic
            # geometry, which was the source of the three corrected risks.
            if field.key not in self.SPECIAL and len(self.predictions) == before:
                self.geometry_pass(field)
            if len(self.predictions) == before:
                self.diagnostics["abstentions"] += 1
        self.predictions.sort(key=lambda x: (x["page"], x["key"], x["value"]))
        return self.predictions


def regression(fields: list[Any]) -> dict[str, Any]:
    by_key = {f.key: f for f in fields}
    land_a = [{
        "page": 1, "width": 400, "height": 300,
        "textLayer": "一棟の建物の敷地に関する権利\n所在および地番 地目 地積 敷地権の割合\n合計 alpha",
        "ocr": [
            {"text": "地目", "x": 100, "y": 100, "width": 15, "height": 10, "confidence": 1},
            {"text": "fixture-a", "x": 100, "y": 112, "width": 40, "height": 10, "confidence": 1},
        ],
    }]
    land_b = json.loads(json.dumps(land_a))
    land_b[0]["ocr"][1]["text"] = "fixture-b"
    land_b[0]["textLayer"] = land_b[0]["textLayer"].replace("alpha", "beta")
    # Add enough table-section anchors for the land rules.
    for data in (land_a, land_b):
        data[0]["textLayer"] += "\n敷地権の割合"
        data[0]["ocr"].append({"text": "合計 " + ("alpha" if data is land_a else "beta"), "x": 100, "y": 140, "width": 60, "height": 10, "confidence": 1})
    ea, eb = R2Extractor(fields, land_a), R2Extractor(fields, land_b)
    ea.run(); eb.run()
    va = [x["value"] for x in ea.predictions if x["key"] == "c3_026"]
    vb = [x["value"] for x in eb.predictions if x["key"] == "c3_026"]

    def asbestos(marker_text: str) -> list[dict[str, Any]]:
        return [{
            "page": 10, "width": 400, "height": 300,
            "textLayer": "石綿使用調査結果の記録の有無",
            "ocr": [],
            "crops": [{"file": "fixture-crop.png", "ocr": [{"text": marker_text, "x": 10, "y": 20, "width": 80, "height": 10, "confidence": 1}]}],
        }]
    vals = {}
    for name, marker_text in {
        "checked_yes": "☑有□無□不明",
        "checked_no": "□有☑無□不明",
        "swapped_order": "□無□有☑不明",
        "unchecked": "□有□無□不明",
        "ambiguous": "有無不明",
        "lookalike": "日有口無口不明",
    }.items():
        ex = R2Extractor(fields, asbestos(marker_text))
        ex.run()
        vals[name] = [x["value"] for x in ex.predictions if x["key"] == "c3_124"]
    return {
        "land_same_layout_different_cell_changes_value": va != vb and va == ["fixture-a"] and vb == ["fixture-b"],
        "asbestos_checked_yes": vals["checked_yes"] == ["有"],
        "asbestos_checked_no": vals["checked_no"] == ["無"],
        "asbestos_swapped_order": vals["swapped_order"] == ["不明"],
        "asbestos_unchecked_empty": vals["unchecked"] == [],
        "asbestos_ambiguous_empty": vals["ambiguous"] == [],
        "asbestos_lookalike_empty": vals["lookalike"] == [],
        "values": {"land_a": va, "land_b": vb, **vals},
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    ap.add_argument("--source", type=Path, required=True)
    ap.add_argument("--pdf", type=Path, required=True)
    ap.add_argument(
        "--image-dir",
        type=Path,
        default=None,
        help="directory containing local page-NN.png renders; defaults to the source JSON directory",
    )
    ap.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    ap.add_argument("--diagnostics", type=Path, default=DEFAULT_DIAGNOSTICS)
    args = ap.parse_args()

    fields = BASE.parse_catalog(args.catalog)
    pages = BASE.load_pages(args.source)
    image_dir = args.image_dir if args.image_dir is not None else args.source.parent
    extractor = R2Extractor(fields, pages, image_dir)
    predictions = extractor.run()
    tests = regression(fields)
    if not all(tests[k] for k in (
        "land_same_layout_different_cell_changes_value",
        "asbestos_checked_yes",
        "asbestos_checked_no",
        "asbestos_swapped_order",
        "asbestos_unchecked_empty",
        "asbestos_ambiguous_empty",
        "asbestos_lookalike_empty",
    )):
        raise RuntimeError(f"R2 regression failed: {tests}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    diagnostics = {
        "reader": "r2_local_spatial_reader",
        "catalog_fields": len(fields),
        "pages": len(pages),
        "predictions": len(predictions),
        "distinct_keys": len({x["key"] for x in predictions}),
        "uncertainty_counts": {u: sum(1 for x in predictions if x["uncertainty"] == u) for u in ("clear", "unclear")},
        "method_counts": {m: sum(1 for x in predictions if x["method"] == m) for m in sorted({x["method"] for x in predictions})},
        "runtime_diagnostics": extractor.diagnostics,
        "counterfactual_regression": tests,
        "sha256": {
            "reader_script": sha256(Path(__file__)),
            "base_reader": sha256(BASE_PATH),
            "catalog": sha256(args.catalog),
            "independent_extraction_json": sha256(args.source),
            "original_pdf": sha256(args.pdf),
        },
        "inputs": {
            "catalog": str(args.catalog),
            "source": str(args.source),
            "pdf": str(args.pdf),
            "image_dir": str(image_dir),
        },
        "limitations": [
            "The reader uses only the supplied independent local PDFKit/OCR JSON, crop OCR, local page renders, and the catalog; no gold or other-agent output is read.",
            "The three corrected paths abstain if row/column geometry or crop option-marker pairing is not unambiguous.",
            "All non-special fields are inherited from the prior offline reader and retain its uncertainty labels.",
        ],
    }
    args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"predictions": len(predictions), "distinct_keys": diagnostics["distinct_keys"], "counterfactual_regression": tests, "sha256": diagnostics["sha256"]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
