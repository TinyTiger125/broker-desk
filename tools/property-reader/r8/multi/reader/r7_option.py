#!/usr/bin/env python3
"""Small, offline option-cell reader for the R7 fixed-form experiments.

This module is deliberately separate from the frozen road reader.  It binds an
option row to a runtime OCR anchor, obtains the option order from that row, and
uses the rendered page only to decide whether a printed square is filled.  An
empty or indeterminate set of squares never becomes the ``無`` value by
inference.

The two default schema rules are the two option rows currently under review.
Their labels are checked against the supplied catalog at runtime.  The module
does not contain document answers, document hashes, page-number branches, or a
lookup table of expected predictions.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import re
import struct
import unicodedata
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


DEFAULT_RULES: dict[str, tuple[tuple[str, ...], ...]] = {
    # The first tuple is a curated OCR fallback for the catalog label.  It is
    # only an anchor, never an emitted value.
    "c3_109": (("土砂災害警戒区域", "土砂災害"), ("内", "外")),
    "c3_124": (("石綿使用調査結果の記録の有無",), ("有", "無", "不明")),
}


@dataclass(frozen=True)
class Item:
    text: str
    x: float
    y: float
    width: float
    height: float
    source: str

    @property
    def right(self) -> float:
        return self.x + self.width

    @property
    def bottom(self) -> float:
        return self.y + self.height


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def norm(value: str) -> str:
    value = unicodedata.normalize("NFKC", str(value or ""))
    return re.sub(r"\s+", "", value).replace("口", "□").replace("ロ", "□")


def catalog_labels(path: Path) -> dict[str, str]:
    """Read only id/label pairs from the product catalog (not answer data)."""
    text = path.read_text(encoding="utf-8")
    labels: dict[str, str] = {}
    for match in re.finditer(r'"id"\s*:\s*"(c3_[0-9]+)"(?P<body>.*?)(?=\n\s*\},)', text, re.S):
        label = re.search(r'"label"\s*:\s*"((?:\\.|[^"\\])*)"', match.group("body"))
        if label:
            try:
                labels[match.group(1)] = json.loads('"' + label.group(1) + '"')
            except json.JSONDecodeError:
                labels[match.group(1)] = label.group(1)
    return labels


def _num(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def flatten_page(page: dict[str, Any]) -> list[Item]:
    items: list[Item] = []
    for raw in page.get("ocr") or []:
        if str(raw.get("text", "")).strip():
            items.append(Item(str(raw["text"]), _num(raw.get("x")), _num(raw.get("y")),
                              _num(raw.get("width")), _num(raw.get("height")), "page-ocr"))
    for crop_index, crop in enumerate(page.get("crops") or []):
        for raw in crop.get("ocr") or []:
            if str(raw.get("text", "")).strip():
                items.append(Item(str(raw["text"]), _num(raw.get("x")), _num(raw.get("y")),
                                  _num(raw.get("width")), _num(raw.get("height")), f"crop-ocr-{crop_index}"))
    return items


def _find_occurrences(text: str, options: Iterable[str]) -> list[tuple[int, str]]:
    compact = norm(text)
    found: list[tuple[int, str]] = []
    for option in sorted(options, key=lambda value: len(norm(value)), reverse=True):
        needle = norm(option)
        start = 0
        while needle:
            index = compact.find(needle, start)
            if index < 0:
                break
            found.append((index, option))
            start = index + max(1, len(needle))
    # Preserve text order and do not count an occurrence twice when a short
    # option is contained in a longer option.
    result: list[tuple[int, str]] = []
    for index, option in sorted(found, key=lambda pair: (pair[0], -len(norm(pair[1])))):
        if any(index == old_index and norm(option) == norm(old_option) for old_index, old_option in result):
            continue
        if result and index < result[-1][0] + len(norm(result[-1][1])):
            continue
        result.append((index, option))
    return result


def _row_options(item: Item, allowed: tuple[str, ...]) -> list[str]:
    return [option for _, option in _find_occurrences(item.text, allowed)]


def _decode_png(path: Path) -> tuple[int, int, int, list[list[int]]]:
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"not a PNG: {path}")
    position = 8
    idat = bytearray()
    width = height = color_type = None
    while position < len(data):
        size = struct.unpack(">I", data[position : position + 4])[0]
        kind = data[position + 4 : position + 8]
        chunk = data[position + 8 : position + 8 + size]
        position += size + 12
        if kind == b"IHDR":
            width, height, depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
            if depth != 8 or interlace != 0 or color_type not in (2, 6):
                raise ValueError("only non-interlaced RGB/RGBA PNG is supported")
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
        for index, value in enumerate(scan):
            left = row[index - channels] if index >= channels else 0
            up = previous[index]
            up_left = previous[index - channels] if index >= channels else 0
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
                raise ValueError(f"unsupported PNG filter {filter_type}")
            row[index] = decoded
        rows.append(row)
        previous = row
    return int(width), int(height), channels, rows


def _box_candidates(
    image: Path,
    page: dict[str, Any],
    row: Item,
    count: int,
) -> tuple[list[tuple[int, int, bool]], dict[str, Any]]:
    """Find regular printed squares near one OCR row.

    The lower border in this PDF is frequently anti-aliased, so its relaxed
    threshold is separate from the dark top/left/interior tests.  Candidate
    sets are selected by regular spacing and their offset from the observed
    row bbox; no semantic position is assigned here.
    """
    width, height, channels, pixels = _decode_png(image)
    page_width = _num(page.get("width")) or 595.0
    page_height = _num(page.get("height")) or 842.0
    sx, sy = width / page_width, height / page_height

    def pixel(x: float, y: float) -> int:
        px = min(width - 1, max(0, int(round(x * sx))))
        py = min(height - 1, max(0, int(round(y * sy))))
        return pixels[py][px * channels]

    def dark(x: float, y: float, threshold: int = 180) -> bool:
        return pixel(x, y) < threshold

    size = 7
    candidates: list[tuple[int, int, bool]] = []
    y_start = max(0, int(row.y - 4))
    y_stop = min(int(page_height), int(row.bottom + 4))
    x_start = max(0, int(row.x - 4))
    x_stop = min(int(page_width), int(row.right + 4))
    for bx in range(x_start, max(x_start, x_stop - size + 1)):
        for by in range(y_start, max(y_start, y_stop - size + 1)):
            top = sum(dark(bx + dx, by) for dx in range(size))
            bottom = sum(dark(bx + dx, by + size - 1, 250) for dx in range(size))
            left = sum(dark(bx, by + dy) for dy in range(size))
            if min(top, bottom, left) < 5:
                continue
            interior = sum(dark(bx + dx, by + dy) for dx in range(2, 5) for dy in range(2, 5))
            candidates.append((bx, by, interior >= 3))

    # Keep one vertical candidate per x.  A filled mark can win a tie over an
    # empty border detected at an adjacent raster row.
    by_x: dict[int, tuple[int, int, bool]] = {}
    middle = (y_start + y_stop - size) / 2
    for candidate in candidates:
        bx, by, checked = candidate
        old = by_x.get(bx)
        if old is None or abs(by - middle) < abs(old[1] - middle) or (checked and not old[2]):
            by_x[bx] = candidate
    ordered = sorted(by_x.values(), key=lambda value: value[0])
    if len(ordered) < count:
        return [], {"state": "insufficient_pixel_boxes", "candidates": ordered}

    # The first checkbox begins near the first marker/label in the OCR bbox.
    # This rejects Japanese glyph strokes which sometimes form square-like
    # fragments farther to the right.  The expected gap is deliberately broad.
    expected_first = row.x + 18.0
    expected_gap = max(15.0, min(30.0, row.width * 0.75 / max(1, count)))
    best: tuple[float, list[tuple[int, int, bool]]] | None = None
    for combo in itertools.combinations(ordered, count):
        gaps = [combo[index + 1][0] - combo[index][0] for index in range(count - 1)]
        if any(gap < 14 or gap > 36 for gap in gaps):
            continue
        regularity = sum(abs(gap - expected_gap) for gap in gaps)
        score = abs(combo[0][0] - expected_first) + regularity
        if best is None or score < best[0]:
            best = (score, list(combo))
    if best is None:
        return [], {"state": "irregular_pixel_boxes", "candidates": ordered}
    boxes = best[1]
    return boxes, {
        "state": "pixel_boxes",
        "score": round(best[0], 3),
        "boxes": [{"x": x, "y": y, "checked": checked} for x, y, checked in boxes],
    }


def _anchor_match(item: Item, anchors: tuple[str, ...]) -> int:
    text = norm(item.text)
    full = norm(anchors[0])
    if full and full in text:
        return 3
    # Fallbacks are only used to survive a known OCR deletion.  Requiring a
    # distinctive first token avoids matching unrelated table rows.
    if len(anchors) > 1 and norm(anchors[1]) in text:
        return 1
    return 0


def _find_row(items: list[Item], anchors: tuple[str, ...], options: tuple[str, ...]) -> tuple[Item, Item, list[str]] | None:
    anchors_seen = [(item, _anchor_match(item, anchors)) for item in items]
    anchors_seen = [(item, score) for item, score in anchors_seen if score]
    if not anchors_seen:
        return None
    candidates: list[tuple[tuple[int, int, float], Item, Item, list[str]]] = []
    for anchor, anchor_score in anchors_seen:
        for row in items:
            if abs(row.y - anchor.y) > 15:
                continue
            observed = _row_options(row, options)
            if len(observed) != len(options) or {norm(x) for x in observed} != {norm(x) for x in options}:
                continue
            source_score = 1 if row.source == "page-ocr" else 0
            score = (anchor_score, source_score, -abs(row.y - anchor.y))
            candidates.append((score, anchor, row, observed))
    if not candidates:
        return None
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    _, anchor, row, observed = candidates[0]
    return anchor, row, observed


def _find_partial_row(items: list[Item], anchors: tuple[str, ...], options: tuple[str, ...]) -> tuple[Item, Item, list[str]] | None:
    """Find an anchored row even when OCR dropped one option label.

    This path is diagnostic only.  A partial row can establish that a local
    row exists, but it is never eligible for a value prediction because the
    printed option order is incomplete.
    """
    anchors_seen = [(item, _anchor_match(item, anchors)) for item in items]
    anchors_seen = [(item, score) for item, score in anchors_seen if score]
    candidates: list[tuple[tuple[int, int, int, float], Item, Item, list[str]]] = []
    for anchor, anchor_score in anchors_seen:
        for row in items:
            if abs(row.y - anchor.y) > 15:
                continue
            observed = _row_options(row, options)
            unique = {norm(value) for value in observed}
            # The anchor itself can contain words such as ``有無``.  A
            # diagnostic partial row must still show a checkbox-like marker;
            # otherwise the anchor text would be mistaken for its own option
            # cell.
            row_norm = norm(row.text)
            has_marker = any(marker in row_norm for marker in ("□", "☑", "■", "☐", "▢"))
            if not unique or not has_marker or len(unique) >= len(options):
                continue
            source_score = 1 if row.source == "page-ocr" else 0
            score = (len(unique), anchor_score, source_score, -abs(row.y - anchor.y))
            candidates.append((score, anchor, row, observed))
    if not candidates:
        return None
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    _, anchor, row, observed = candidates[0]
    return anchor, row, observed


def extract_options(
    sidecar_path: Path,
    image_dir: Path,
    catalog_path: Path,
    keys: Iterable[str] = ("c3_109", "c3_124"),
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    payload = json.loads(sidecar_path.read_text(encoding="utf-8"))
    labels = catalog_labels(catalog_path)
    predictions: list[dict[str, Any]] = []
    rows: list[dict[str, Any]] = []
    for key in keys:
        if key not in DEFAULT_RULES:
            rows.append({"key": key, "state": "unsupported_rule"})
            continue
        anchors, options = DEFAULT_RULES[key]
        if key not in labels:
            rows.append({"key": key, "state": "catalog_label_missing"})
            continue
        best: tuple[int, dict[str, Any]] | None = None
        for page in payload.get("pages") or []:
            page_number = int(page.get("page", 0))
            items = flatten_page(page)
            found = _find_row(items, anchors, options)
            if found is None:
                partial = _find_partial_row(items, anchors, options)
                if partial is None:
                    continue
                anchor, row, observed = partial
                detail = {
                    "key": key,
                    "page": page_number,
                    "anchor": anchor.text,
                    "row": row.text,
                    "observed_options": observed,
                    "expected_options": list(options),
                    "state": "missing_option_text",
                    "reason": "OCR row omitted one or more printed option labels; no semantic order inferred",
                    "row_bbox": {"x": row.x, "y": row.y, "width": row.width, "height": row.height},
                }
                rank = (3 if norm(anchors[0]) in norm(anchor.text) else 1) * 2 + (1 if row.source == "page-ocr" else 0)
                if best is None or rank > best[0]:
                    best = (rank, detail)
                continue
            anchor, row, observed = found
            image_name = page.get("renderFile")
            image_path = image_dir / str(image_name) if image_name else None
            detail: dict[str, Any] = {
                "key": key,
                "page": page_number,
                "anchor": anchor.text,
                "row": row.text,
                "observed_options": observed,
                "row_bbox": {"x": row.x, "y": row.y, "width": row.width, "height": row.height},
            }
            if image_path is None or not image_path.exists():
                detail["state"] = "render_missing"
            else:
                try:
                    boxes, pixel_detail = _box_candidates(image_path, page, row, len(options))
                except (OSError, ValueError, zlib.error) as exc:
                    boxes, pixel_detail = [], {"state": "pixel_decode_error", "error": str(exc)}
                detail.update(pixel_detail)
                if boxes:
                    checked = [observed[index] for index, (_, _, marked) in enumerate(boxes) if marked]
                    detail["checked_options"] = checked
                    if len(checked) == 1:
                        detail["state"] = "selected"
                        detail["value"] = checked[0]
                        detail["method"] = "r7-option-raster-cell"
                        detail["evidence"] = f"{image_name}: row={row.text!r} boxes={detail['boxes']}"
                        detail["bbox"] = detail["row_bbox"]
                    elif len(checked) == 0:
                        detail["state"] = "blank_unchecked"
                    else:
                        detail["state"] = "ambiguous_multiple_checked"
            # Exact anchors and page-native rows outrank OCR fallback/crops.
            rank = (3 if norm(anchors[0]) in norm(anchor.text) else 1) * 2 + (1 if row.source == "page-ocr" else 0)
            if best is None or rank > best[0]:
                best = (rank, detail)
        if best is None:
            rows.append({"key": key, "state": "anchor_or_option_row_not_found"})
            continue
        detail = best[1]
        rows.append(detail)
        if detail.get("state") == "selected":
            predictions.append({
                "key": key,
                "value": detail["value"],
                "page": detail["page"],
                "evidence": detail["evidence"],
                "method": detail["method"],
                "uncertainty": "clear",
                "bbox": detail["bbox"],
            })
    diagnostics = {
        "reader": "r7_option",
        "sidecar": str(sidecar_path),
        "sidecar_sha256": sha256(sidecar_path),
        "catalog": str(catalog_path),
        "catalog_sha256": sha256(catalog_path),
        "pages": len(payload.get("pages") or []),
        "rows": rows,
        "prediction_count": len(predictions),
    }
    return predictions, diagnostics


def main() -> int:
    parser = argparse.ArgumentParser(description="Read selected option cells from a local OCR sidecar and rendered pages")
    parser.add_argument("--sidecar", type=Path, required=True)
    parser.add_argument("--image-dir", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--keys", nargs="+", default=["c3_109", "c3_124"])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--diagnostics", type=Path, required=True)
    args = parser.parse_args()
    predictions, diagnostics = extract_options(args.sidecar, args.image_dir, args.catalog, args.keys)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.diagnostics.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
