#!/usr/bin/env python3
"""Local geometry reader for the road table in the important-matters form.

This module is deliberately independent of the R4 extractor.  It consumes one
page from the local PDFKit/Vision sidecar (``ocr`` and optional crop ``ocr``
observations) and, when available, the rendered page image.  The table header
is located from the observed labels.  Horizontal rules in the rendered image
define physical row bands; OCR boxes are then read only inside the matching
column and row band.

No document value, source filename, input hash, or expected row count is used
to choose a result.  A conflicted cell is omitted and recorded as unclear.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import struct
import sys
import zlib
from dataclasses import dataclass
from pathlib import Path
from statistics import median
from typing import Any, Iterable


ROAD_HEADER_LABELS = {
    "kind": ("公道・私道の別", "公道・私道の別", "公道私道の別"),
    "direction": ("接道方向",),
    "width": ("幅員",),
    "length": ("接道の長さ", "接道長さ"),
}
ROAD_SECTION_LABELS = ("敷地等と道路との関係",)
ROAD_END_LABELS = ("道路位置指定", "⑥私道の変更または廃止の制限")
FIELD_KEYS = {
    "direction": "c3_077",
    "kind": "c3_078",
    "width": "c3_080",
    "length": "c3_081",
}


def _norm(value: Any) -> str:
    text = str(value or "")
    table = str.maketrans("０１２３４５６７８９．，ｍ", "0123456789.,m")
    return re.sub(r"\s+", "", text.translate(table))


def _bbox(obs: "Observation") -> list[float]:
    return [round(obs.x, 3), round(obs.y, 3), round(obs.width, 3), round(obs.height, 3)]


@dataclass(frozen=True)
class Observation:
    text: str
    x: float
    y: float
    width: float
    height: float
    confidence: float
    source: str

    @property
    def x2(self) -> float:
        return self.x + self.width

    @property
    def y2(self) -> float:
        return self.y + self.height

    @property
    def cx(self) -> float:
        return self.x + self.width / 2.0

    @property
    def cy(self) -> float:
        return self.y + self.height / 2.0


def _to_observation(raw: dict[str, Any], source: str, xoff: float = 0.0, yoff: float = 0.0) -> Observation | None:
    text = str(raw.get("text", ""))
    try:
        x = float(raw.get("x", 0.0)) + xoff
        y = float(raw.get("y", 0.0)) + yoff
        w = float(raw.get("width", 0.0))
        h = float(raw.get("height", 0.0))
        confidence = float(raw.get("confidence", 0.0))
    except (TypeError, ValueError):
        return None
    if not text or not all(math.isfinite(v) for v in (x, y, w, h, confidence)):
        return None
    return Observation(text, x, y, w, h, confidence, source)


def _measure(text: str) -> str | None:
    """Normalize one locally observed width/length token.

    OCR punctuation around a token is ignored, but a value still needs a
    numeric part and an explicit metre suffix.  Thus a bare OCR number cannot
    fill a road cell.
    """
    value = str(text or "").translate(str.maketrans("０１２３４５６７８９．，ｍ", "0123456789.,m"))
    match = re.search(r"(約\s*)?([0-9]+(?:[.,][0-9]+)?)\s*m", value, re.I)
    if not match:
        return None
    number = match.group(2).replace(",", ".")
    prefix = "約" if match.group(1) else ""
    return f"{prefix}{number}m"


def _direction(text: str) -> str | None:
    value = _norm(text)
    match = re.search(r"(北東|北西|南東|南西|北|南|東|西)側", value)
    if match:
        return f"{match.group(1)}側"
    # Vision sometimes emits the direction glyph and the printed 側 as
    # separate observations.  A short standalone glyph is still useful; the
    # caller requires the cell-local row evidence before accepting it.
    if len(value) <= 4:
        match = re.search(r"(北東|北西|南東|南西|北|南|東|西)", value)
        if match:
            return match.group(1)
    return None


def _kind(text: str) -> str | None:
    value = _norm(text)
    match = re.search(r"(公道|私道)", value)
    return match.group(1) if match else None


def _header_match(text: str, labels: Iterable[str]) -> bool:
    value = _norm(text)
    return any(_norm(label) in value for label in labels)


def _header_candidates(observations: list[Observation], name: str) -> list[Observation]:
    return [x for x in observations if _header_match(x.text, ROAD_HEADER_LABELS[name])]


def _source_rank(obs: Observation) -> tuple[int, float]:
    # Crop OCR was performed on the local region and normally has less layout
    # text around it.  It wins only for a near-duplicate, never by itself over
    # a conflicting observation in the same physical cell.
    return (0 if obs.source.startswith("crop-ocr") else 1, -obs.confidence)


def _flatten_page(page: dict[str, Any]) -> list[Observation]:
    """Flatten page and crop observations into page coordinates.

    The R6 sidecar stores crop observations in page coordinates even though
    each crop also records its source rectangle.  The page OCR remains as a
    fallback when crop OCR misses a token.
    Near-duplicate boxes are collapsed, preserving the crop observation.
    """
    all_obs: list[Observation] = []
    for raw in page.get("ocr", []) or []:
        if isinstance(raw, dict):
            item = _to_observation(raw, "page-ocr")
            if item:
                all_obs.append(item)
    for crop in page.get("crops", []) or []:
        if not isinstance(crop, dict):
            continue
        for raw in crop.get("ocr", []) or []:
            if isinstance(raw, dict):
                item = _to_observation(raw, "crop-ocr")
                if item:
                    all_obs.append(item)

    # Collapse only observations that describe the same box.  Two occurrences
    # of the same value in different road rows are retained because their
    # centres are separated by the row geometry.
    kept: list[Observation] = []
    for item in sorted(all_obs, key=lambda x: (_source_rank(x), x.y, x.x)):
        duplicate = False
        item_norm = _norm(item.text)
        item_measure = _measure(item.text)
        for prior in kept:
            if abs(item.cx - prior.cx) > 4.0 or abs(item.cy - prior.cy) > 4.0:
                continue
            same_value = item_measure is not None and item_measure == _measure(prior.text)
            same_text = item_norm and item_norm == _norm(prior.text)
            if same_value or same_text:
                duplicate = True
                break
        if not duplicate:
            kept.append(item)
    return kept


def _png_gray(path: Path):
    """Decode the simple RGBA/RGB 8-bit PNGs produced by the local renderer."""
    try:
        import numpy as np
    except Exception:
        return None
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    pos = 8
    idat = bytearray()
    width = height = bit_depth = color_type = None
    while pos + 12 <= len(data):
        size = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + size]
        pos += size + 12
        if kind == b"IHDR":
            width, height, bit_depth, color_type, compression, filtering, interlace = struct.unpack(">IIBBBBB", chunk)
            if bit_depth != 8 or compression != 0 or filtering != 0 or interlace != 0:
                return None
        elif kind == b"IDAT":
            idat.extend(chunk)
        elif kind == b"IEND":
            break
    if not width or not height or color_type not in {2, 6}:
        return None
    bpp = 3 if color_type == 2 else 4
    stride = width * bpp
    raw = zlib.decompress(bytes(idat))
    rows: list[bytes] = []
    previous = bytearray(stride)
    offset = 0
    for _ in range(height):
        filter_type = raw[offset]
        offset += 1
        scan = bytearray(raw[offset : offset + stride])
        offset += stride
        for i in range(stride):
            left = scan[i - bpp] if i >= bpp else 0
            up = previous[i]
            upper_left = previous[i - bpp] if i >= bpp else 0
            if filter_type == 1:
                scan[i] = (scan[i] + left) & 255
            elif filter_type == 2:
                scan[i] = (scan[i] + up) & 255
            elif filter_type == 3:
                scan[i] = (scan[i] + ((left + up) // 2)) & 255
            elif filter_type == 4:
                predictor = left + up - upper_left
                pa, pb, pc = abs(predictor - left), abs(predictor - up), abs(predictor - upper_left)
                estimate = left if pa <= pb and pa <= pc else (up if pb <= pc else upper_left)
                scan[i] = (scan[i] + estimate) & 255
            elif filter_type != 0:
                return None
        rows.append(bytes(scan))
        previous = scan
    arr = np.frombuffer(b"".join(rows), dtype=np.uint8).reshape(height, width, bpp)
    return arr[:, :, :3].mean(axis=2), width, height


def _horizontal_lines(
    image_path: Path | None,
    page_width: float,
    page_height: float,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
) -> list[float]:
    if image_path is None or not image_path.exists():
        return []
    decoded = _png_gray(image_path)
    if decoded is None:
        return []
    gray, image_width, image_height = decoded
    import numpy as np

    sx, sy = image_width / page_width, image_height / page_height
    xa = max(0, min(image_width, int(math.floor(x0 * sx))))
    xb = max(xa + 1, min(image_width, int(math.ceil(x1 * sx))))
    ya = max(0, min(image_height, int(math.floor(y0 * sy))))
    yb = max(ya + 1, min(image_height, int(math.ceil(y1 * sy))))
    density = (gray[ya:yb, xa:xb] < 160).mean(axis=1)
    # Printed horizontal rules cover most of the table width.  Text strokes
    # are shorter and do not survive this threshold consistently.
    hits = np.flatnonzero(density >= 0.55) + ya
    groups: list[list[int]] = []
    for pixel in hits.tolist():
        if not groups or pixel > groups[-1][-1] + 1:
            groups.append([pixel])
        else:
            groups[-1].append(pixel)
    return [round((group[0] + group[-1]) / 2.0 / sy, 3) for group in groups]


def _item_union(items: list[Observation]) -> list[float] | None:
    if not items:
        return None
    x0 = min(x.x for x in items)
    y0 = min(x.y for x in items)
    x1 = max(x.x2 for x in items)
    y1 = max(x.y2 for x in items)
    return [round(x0, 3), round(y0, 3), round(x1 - x0, 3), round(y1 - y0, 3)]


def _choose_cell(items: list[Observation], parser) -> tuple[str | None, Observation | None, str | None]:
    values: dict[str, list[Observation]] = {}
    for item in items:
        value = parser(item.text)
        if value is None:
            continue
        values.setdefault(value, []).append(item)
    if not values:
        return None, None, None
    if len(values) != 1:
        evidence = " | ".join(f"{value}:{','.join(x.text for x in obs)}" for value, obs in sorted(values.items()))
        return None, None, evidence
    value, same = next(iter(values.items()))
    chosen = sorted(same, key=lambda x: (_source_rank(x), -x.confidence, x.y, x.x))[0]
    return value, chosen, None


def _choose_direction(items: list[Observation]) -> tuple[str | None, Observation | None, str | None]:
    """Choose a direction and join a nearby same-cell 側 glyph when split."""
    parsed: list[tuple[str, Observation]] = []
    for item in items:
        value = _direction(item.text)
        if value and value != "側":
            parsed.append((value, item))
    if not parsed:
        return None, None, None
    # A split glyph is part of the same printed direction when it sits to the
    # right of the direction token in this cell.  It never creates a direction
    # by itself, so an orphan 側 remains abstention.
    values: dict[str, list[Observation]] = {}
    for value, item in parsed:
        joined = value
        if not value.endswith("側"):
            side = [x for x in items if _norm(x.text) == "側" and x.x >= item.x2 - 2.0 and x.x - item.x2 <= 30.0]
            if side:
                joined = f"{value}側"
        values.setdefault(joined, []).append(item)
    if len(values) != 1:
        evidence = " | ".join(f"{value}:{','.join(x.text for x in obs)}" for value, obs in sorted(values.items()))
        return None, None, evidence
    value, same = next(iter(values.items()))
    chosen = sorted(same, key=lambda x: (_source_rank(x), -x.confidence, x.y, x.x))[0]
    return value, chosen, None


def _prefer_crop_cell(items: list[Observation], parser) -> list[Observation]:
    """Use crop OCR for a cell when it contains a parseable local token.

    Full-page Vision OCR can return a tall block crossing two physical rows
    (the v2 swap sample does this for one direction).  Crop OCR has the local
    cell geometry and is therefore authoritative for row binding.  Page OCR
    remains a fallback for a genuinely missing crop token.
    """
    crop_items = [x for x in items if x.source.startswith("crop-ocr") and parser(x.text) is not None]
    if crop_items:
        # Keep non-value side glyphs in the direction cell so split 北 + 側 is
        # joined, but do not reintroduce a page-wide overlapping block.
        if parser is _direction:
            return [x for x in items if x.source.startswith("crop-ocr")]
        return crop_items
    return items


def _road_page(page: dict[str, Any]) -> bool:
    text = " ".join(str(x.get("text", "")) for x in page.get("ocr", []) if isinstance(x, dict))
    text += " " + " ".join(
        str(x.get("text", ""))
        for crop in page.get("crops", []) or []
        if isinstance(crop, dict)
        for x in crop.get("ocr", []) or []
        if isinstance(x, dict)
    )
    value = _norm(text)
    return all(any(_norm(label) in value for label in labels) for labels in ROAD_SECTION_LABELS for _ in [0]) and _norm("接道方向") in value


def extract_road_rows_with_diagnostics(page: dict[str, Any], image_path: str | Path | None = None) -> dict[str, Any]:
    """Extract physical road rows from one sidecar page.

    The return value is ``{"rows": [...], "diagnostics": {...}}``.  Each row
    contains only cell values supported by local OCR and row geometry.  Use
    :func:`extract_road_rows` when only the rows are needed.
    """
    observations = _flatten_page(page)
    diagnostics: dict[str, Any] = {
        "page": int(page.get("page", 0) or 0),
        "observation_count": len(observations),
        "road_page_anchor": _road_page(page),
        "headers": {},
        "horizontal_lines": [],
        "row_bands": [],
        "unclear_cells": [],
        "abstentions": [],
    }
    if not _road_page(page):
        diagnostics["abstentions"].append("road table anchors not found")
        return {"rows": [], "diagnostics": diagnostics}

    headers: dict[str, Observation] = {}
    for name in ("direction", "width", "length"):
        candidates = _header_candidates(observations, name)
        if candidates:
            headers[name] = sorted(candidates, key=lambda x: (_source_rank(x), -x.confidence, x.y, x.x))[0]
    if len(headers) != 3:
        diagnostics["abstentions"].append("required direction/width/length headers not uniquely observed")
        return {"rows": [], "diagnostics": diagnostics}

    header_y = median([x.cy for x in headers.values()])
    # Locate the first-column label only near the already aligned header row;
    # otherwise a row value 公道 could be mistaken for the header.
    kind_candidates = [x for x in _header_candidates(observations, "kind") if abs(x.cy - header_y) <= 6.0]
    if kind_candidates:
        headers["kind"] = sorted(kind_candidates, key=lambda x: (_source_rank(x), -x.confidence, x.y, x.x))[0]
    diagnostics["headers"] = {key: {"text": item.text, "bbox": _bbox(item), "source": item.source} for key, item in headers.items()}
    if "kind" not in headers:
        diagnostics["abstentions"].append("kind header not aligned with road header row")
        return {"rows": [], "diagnostics": diagnostics}

    centers = {key: item.cx for key, item in headers.items()}
    # Midpoints of the observed header centers are the cell boundaries.  The
    # right edge is bounded by the length header's observed right edge plus a
    # small margin, not by a fixed page or sample coordinate.
    boundaries = {
        "kind": (max(0.0, headers["kind"].x - 8.0), (centers["kind"] + centers["direction"]) / 2.0),
        "direction": ((centers["kind"] + centers["direction"]) / 2.0, (centers["direction"] + centers["width"]) / 2.0),
        "width": ((centers["direction"] + centers["width"]) / 2.0, (centers["width"] + centers["length"]) / 2.0),
        "length": ((centers["width"] + centers["length"]) / 2.0, min(float(page.get("width", 595)), headers["length"].x2 + 20.0)),
    }
    image_path = Path(image_path) if image_path else None
    road_end_y = min(
        [x.cy for x in observations if any(_norm(label) in _norm(x.text) for label in ROAD_END_LABELS)] or [header_y + 85.0]
    )
    line_x0 = boundaries["kind"][0]
    line_x1 = boundaries["length"][1]
    lines = _horizontal_lines(image_path, float(page.get("width", 595) or 595), float(page.get("height", 842) or 842), line_x0, line_x1, header_y - 15.0, road_end_y + 8.0)
    diagnostics["horizontal_lines"] = lines

    # The line at/just above the aligned header is the header rule.  The
    # following line sequence gives real physical row bands.  If no image is
    # supplied, use OCR baselines as a conservative fallback.
    row_bands: list[tuple[float, float]] = []
    header_rule = min((line for line in lines if line >= header_y - 4.0), key=lambda line: abs(line - header_y), default=None)
    if header_rule is not None:
        row_rules = [line for line in lines if line > header_rule + 2.0 and line < road_end_y - 2.0]
        if len(row_rules) >= 1:
            # header_rule is the bottom edge of the header cell.  The first
            # physical road row starts immediately below it.
            row_bands = list(zip([header_rule] + row_rules[:-1], row_rules))
    if not row_bands:
        # Use item-center clusters only when line evidence is unavailable.  A
        # blank row cannot be invented by this fallback.
        candidate_items = [
            x for x in observations
            if x.cy > header_y + 3.0 and x.cy < road_end_y and boundaries["kind"][0] <= x.cx <= boundaries["length"][1]
            and (_kind(x.text) or _direction(x.text) or _measure(x.text))
        ]
        ys = sorted(x.cy for x in candidate_items)
        clusters: list[list[float]] = []
        for y in ys:
            if not clusters or y - clusters[-1][-1] > 5.0:
                clusters.append([y])
            else:
                clusters[-1].append(y)
        centers_y = [median(group) for group in clusters]
        for idx, center_y in enumerate(centers_y):
            gap_prev = (center_y - centers_y[idx - 1]) / 2.0 if idx else 5.0
            gap_next = (centers_y[idx + 1] - center_y) / 2.0 if idx + 1 < len(centers_y) else 5.0
            row_bands.append((center_y - gap_prev, center_y + gap_next))
        diagnostics["abstentions"].append("image row rules unavailable; OCR baseline fallback used")
    diagnostics["row_bands"] = [[round(a, 3), round(b, 3)] for a, b in row_bands]

    rows: list[dict[str, Any]] = []
    for band_index, (top, bottom) in enumerate(row_bands, start=1):
        band_items = [x for x in observations if top <= x.cy < bottom and line_x0 <= x.cx <= line_x1]
        cells: dict[str, list[Observation]] = {
            name: [x for x in band_items if lo <= x.cx < hi] for name, (lo, hi) in boundaries.items()
        }
        cells["direction"] = _prefer_crop_cell(cells["direction"], _direction)
        cells["kind"] = _prefer_crop_cell(cells["kind"], _kind)
        cells["width"] = _prefer_crop_cell(cells["width"], _measure)
        cells["length"] = _prefer_crop_cell(cells["length"], _measure)
        direction_value, direction_item, direction_conflict = _choose_direction(cells["direction"])
        kind_value, kind_item, kind_conflict = _choose_cell(cells["kind"], _kind)
        width_value, width_item, width_conflict = _choose_cell(cells["width"], _measure)
        length_value, length_item, length_conflict = _choose_cell(cells["length"], _measure)
        conflicts = {
            "direction": direction_conflict,
            "kind": kind_conflict,
            "width": width_conflict,
            "length": length_conflict,
        }
        conflicts = {key: value for key, value in conflicts.items() if value}
        for key, value in conflicts.items():
            diagnostics["unclear_cells"].append({"row_index": band_index, "column": key, "evidence": value})

        # A lone 側 glyph or arbitrary page noise is not a row.  At least one
        # semantic option/value is required; empty printed rows are omitted.
        semantic_values = [direction_value, kind_value, width_value, length_value]
        if not any(semantic_values):
            continue
        fields: dict[str, dict[str, Any]] = {}
        for key, value, item, cell_items in (
            ("direction", direction_value, direction_item, cells["direction"]),
            ("kind", kind_value, kind_item, cells["kind"]),
            ("width", width_value, width_item, cells["width"]),
            ("length", length_value, length_item, cells["length"]),
        ):
            if value is not None and item is not None:
                fields[key] = {
                    "value": value,
                    "bbox": _bbox(item),
                    "evidence": item.text,
                    "source": item.source,
                    "uncertainty": "clear",
                }
        row_items = [x for x in band_items if any(lo <= x.cx < hi for lo, hi in boundaries.values())]
        rows.append({
            "road_row_id": f"page-{int(page.get('page', 0) or 0)}-road-row-{band_index}",
            "page": int(page.get("page", 0) or 0),
            "row_index": band_index,
            "row_bbox": [round(line_x0, 3), round(top, 3), round(line_x1 - line_x0, 3), round(bottom - top, 3)],
            "fields": fields,
            "evidence": [
                {"text": x.text, "bbox": _bbox(x), "source": x.source, "confidence": x.confidence}
                for x in sorted(row_items, key=lambda item: (item.x, item.y))
            ],
        })
    return {"rows": rows, "diagnostics": diagnostics}


def extract_road_rows(page: dict[str, Any], image_path: str | Path | None = None) -> list[dict[str, Any]]:
    return extract_road_rows_with_diagnostics(page, image_path).get("rows", [])


def road_predictions(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert row cells to the existing candidate contract."""
    result: list[dict[str, Any]] = []
    for row in rows:
        for column, field_key in FIELD_KEYS.items():
            field = row.get("fields", {}).get(column)
            if not field or not field.get("value"):
                continue
            result.append({
                "key": field_key,
                "value": field["value"],
                "page": int(row["page"]),
                "evidence": field.get("evidence", ""),
                "method": "r7-road-cell-geometry",
                "uncertainty": field.get("uncertainty", "clear"),
                "bbox": field.get("bbox"),
                "road_row_id": row["road_row_id"],
                "road_column": column,
            })
    return result


def extract_sidecar(sidecar: str | Path, image_dir: str | Path | None = None, pages: Iterable[int] | None = None) -> dict[str, Any]:
    sidecar_path = Path(sidecar)
    payload = json.loads(sidecar_path.read_text(encoding="utf-8"))
    wanted = set(int(x) for x in pages) if pages is not None else None
    reports = []
    all_rows: list[dict[str, Any]] = []
    for page in payload.get("pages", []) or []:
        if not isinstance(page, dict):
            continue
        pno = int(page.get("page", 0) or 0)
        if wanted is not None and pno not in wanted:
            continue
        image_path = None
        if image_dir:
            candidate = Path(image_dir) / f"page-{pno:02d}.png"
            if candidate.exists():
                image_path = candidate
        if _road_page(page):
            report = extract_road_rows_with_diagnostics(page, image_path)
            reports.append(report["diagnostics"])
            all_rows.extend(report["rows"])
    return {
        "rows": all_rows,
        "predictions": road_predictions(all_rows),
        "diagnostics": reports,
    }


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract road-table rows from local OCR sidecar")
    parser.add_argument("--sidecar", type=Path, required=True)
    parser.add_argument("--image-dir", type=Path)
    parser.add_argument("--page", type=int, action="append")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    result = extract_sidecar(args.sidecar, args.image_dir, args.page)
    text = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
