#!/usr/bin/env python3
"""Bind narrative road notes to the physical road rows.

The fixed form puts the road-table rows beside a continuation paragraph.  In
the source case the paragraph describes only the south road, while the north
row is blank for these fields.  This reader therefore does not scan the whole
page for a statute or a number.  It finds narrative observations in the road
section, requires an explicit ``<direction>側道路`` anchor in the same local
paragraph, and joins that direction to exactly one row produced by the
geometry reader in :mod:`r7_road`.

Values are always taken from the current sidecar observations.  The statute
pattern and the metre pattern are semantic recognizers; no document value,
filename, input hash, page number, or expected row count is used to choose a
result.  Conflicts and missing row bindings are reported and omitted.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
import sys
from pathlib import Path
from typing import Any, Iterable


HERE = Path(__file__).resolve().parent


def _load_road_module():
    spec = importlib.util.spec_from_file_location("r7_road_for_notes", HERE / "r7_road.py")
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot load sibling r7_road.py")
    module = importlib.util.module_from_spec(spec)
    # dataclasses resolves the module namespace while decorating Observation.
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


road = _load_road_module()


FIELD_KEYS = {
    "kind": "c3_079",
    "retreat": "c3_084",
}

_SIDE_RE = re.compile(r"(北東|北西|南東|南西|北|南|東|西)側道路")
_STATUTE_RE = re.compile(
    r"((?:建築基準法\s*)?第\s*[0-9０-９]+\s*条\s*[0-9０-９]+\s*項(?:に定める)?道路)"
)
_METRE_RE = re.compile(r"([0-9０-９]+(?:[.,．][0-9０-９]+)?)\s*[mｍ]")


def _norm(text: Any) -> str:
    value = str(text or "")
    value = value.translate(str.maketrans("０１２３４５６７８９．ｍ", "0123456789.m"))
    return re.sub(r"\s+", "", value)


def _obs_text(item: Any) -> str:
    return str(getattr(item, "text", ""))


def _obs_bbox(item: Any) -> list[float]:
    return [
        round(float(getattr(item, "x", 0.0)), 3),
        round(float(getattr(item, "y", 0.0)), 3),
        round(float(getattr(item, "width", 0.0)), 3),
        round(float(getattr(item, "height", 0.0)), 3),
    ]


def _obs_center_y(item: Any) -> float:
    return float(getattr(item, "y", 0.0)) + float(getattr(item, "height", 0.0)) / 2.0


def _obs_center_x(item: Any) -> float:
    return float(getattr(item, "x", 0.0)) + float(getattr(item, "width", 0.0)) / 2.0


def _side(text: str) -> str | None:
    match = _SIDE_RE.search(_norm(text))
    return f"{match.group(1)}側" if match else None


def _statute(text: str) -> str | None:
    value = _norm(text)
    match = _STATUTE_RE.search(value)
    if not match:
        return None
    return match.group(1)


def _metre(text: str) -> str | None:
    value = _norm(text)
    match = _METRE_RE.search(value)
    if not match:
        return None
    number = match.group(1).replace("．", ".").replace(",", ".")
    return f"{number}m"


def _road_geometry(page: dict[str, Any], report: dict[str, Any]) -> tuple[float, float, float]:
    """Return header y, narrative-section bottom, and table right edge."""
    headers = report.get("diagnostics", {}).get("headers", {})
    ys = []
    for item in headers.values():
        bbox = item.get("bbox") or []
        if len(bbox) == 4:
            ys.append(float(bbox[1]) + float(bbox[3]) / 2.0)
    header_y = sum(ys) / len(ys) if ys else 0.0
    obs = road._flatten_page(page)
    end_labels = tuple(road.ROAD_END_LABELS)
    end_ys = [
        _obs_center_y(item)
        for item in obs
        if any(road._norm(label) in road._norm(_obs_text(item)) for label in end_labels)
    ]
    section_bottom = min(end_ys) if end_ys else header_y + 95.0
    length = headers.get("length", {}).get("bbox") or []
    if len(length) == 4:
        table_right = min(float(page.get("width", 595) or 595), float(length[0]) + float(length[2]) + 20.0)
    else:
        table_right = float(page.get("width", 595) or 595)
    return header_y, section_bottom, table_right


def _nearby_direction(observations: list[Any], target: Any, lower: float, upper: float) -> tuple[str | None, list[Any]]:
    candidates = []
    y = _obs_center_y(target)
    for item in observations:
        iy = _obs_center_y(item)
        if iy < lower or iy > upper or abs(iy - y) > 22.0:
            continue
        side = _side(_obs_text(item))
        if side:
            candidates.append((side, item))
    by_side: dict[str, list[Any]] = {}
    for side, item in candidates:
        by_side.setdefault(side, []).append(item)
    if len(by_side) != 1:
        return None, [item for _, item in candidates]
    return next(iter(by_side)), [item for _, item in candidates]


def _dedup_candidates(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    for candidate in sorted(candidates, key=lambda x: (x["value"], x["side"], x["bbox"][1], x["bbox"][0])):
        duplicate = False
        for prior in kept:
            if candidate["value"] != prior["value"] or candidate["side"] != prior["side"]:
                continue
            if abs(candidate["bbox"][0] - prior["bbox"][0]) <= 5.0 and abs(candidate["bbox"][1] - prior["bbox"][1]) <= 5.0:
                duplicate = True
                break
        if not duplicate:
            kept.append(candidate)
    return kept


def _bind_field(
    field_name: str,
    observations: list[Any],
    lower: float,
    upper: float,
    rows: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if field_name == "kind":
        parser = _statute
    elif field_name == "retreat":
        parser = _metre
    else:
        raise ValueError(field_name)

    candidates: list[dict[str, Any]] = []
    for item in observations:
        y = _obs_center_y(item)
        if not (lower - 2.0 <= y <= upper + 8.0):
            continue
        text = _norm(_obs_text(item))
        if field_name == "kind":
            # A road-table 公道/私道 token is not a road type note.  Require
            # the statute-shaped text from the continuation paragraph.
            value = _statute(text)
            if value is None:
                continue
        else:
            # Retreat distance must be attached to the center-line/retreat
            # wording, not any unrelated metre value on the page.
            if "距離" not in text or "後退" not in text:
                continue
            value = _metre(text)
            if value is None:
                continue
        side, side_items = _nearby_direction(observations, item, lower, upper)
        if side is None:
            continue
        candidates.append(
            {
                "value": value,
                "side": side,
                "item": item,
                "bbox": _obs_bbox(item),
                "evidence": [
                    {"text": _obs_text(item), "bbox": _obs_bbox(item), "source": getattr(item, "source", "")},
                    *[
                        {"text": _obs_text(x), "bbox": _obs_bbox(x), "source": getattr(x, "source", "")}
                        for x in side_items
                        if x is not item
                    ],
                ],
            }
        )

    candidates = _dedup_candidates(candidates)
    by_side: dict[str, list[dict[str, Any]]] = {}
    for candidate in candidates:
        by_side.setdefault(candidate["side"], []).append(candidate)
    diagnostics: dict[str, Any] = {
        "field": FIELD_KEYS[field_name],
        "candidate_count": len(candidates),
        "candidates": [
            {k: v for k, v in candidate.items() if k not in {"item"}}
            for candidate in candidates
        ],
        "unbound": [],
        "conflicts": [],
    }
    output: list[dict[str, Any]] = []
    for side, side_candidates in sorted(by_side.items()):
        values = {candidate["value"] for candidate in side_candidates}
        if len(values) != 1:
            diagnostics["conflicts"].append({"side": side, "values": sorted(values)})
            continue
        matching_rows = [row for row in rows if row.get("fields", {}).get("direction", {}).get("value") == side]
        if len(matching_rows) != 1:
            diagnostics["unbound"].append({"side": side, "matching_row_count": len(matching_rows)})
            continue
        row = matching_rows[0]
        candidate = side_candidates[0]
        output.append(
            {
                "key": FIELD_KEYS[field_name],
                "value": candidate["value"],
                "page": int(row.get("page", 0)),
                "evidence": " | ".join(item["text"] for item in candidate["evidence"]),
                "method": "r7-road-note-paragraph-direction-bind",
                "uncertainty": "clear",
                "bbox": candidate["bbox"],
                "road_row_id": row["road_row_id"],
                "road_column": field_name,
            }
        )
    return output, diagnostics


def extract_road_notes_page(page: dict[str, Any], image_path: str | Path | None = None) -> dict[str, Any]:
    base = road.extract_road_rows_with_diagnostics(page, image_path)
    rows = base.get("rows", [])
    diagnostics = base.get("diagnostics", {})
    if not rows:
        return {"rows": [], "predictions": [], "diagnostics": {"road": diagnostics, "notes": []}}
    observations = road._flatten_page(page)
    header_y, section_bottom, table_right = _road_geometry(page, base)
    # Narrative is allowed to begin on the same baseline as the last table
    # row.  Use semantic anchor text below/after the table edge rather than a
    # fixed y coordinate, because split OCR blocks can overlap row bands.
    narrative = [
        item
        for item in observations
        if header_y - 4.0 <= _obs_center_y(item) <= section_bottom + 8.0
        and (
            _statute(_obs_text(item)) is not None
            or ("距離" in _norm(_obs_text(item)) and "後退" in _norm(_obs_text(item)) and _metre(_obs_text(item)) is not None)
            or _side(_obs_text(item)) is not None
        )
    ]
    # The same narrative can be represented by a crop block and a wide page
    # block.  Parsing both is intentional; _dedup_candidates collapses only
    # equal values at the same physical location.
    kind_predictions, kind_diag = _bind_field("kind", narrative, header_y, section_bottom, rows)
    retreat_predictions, retreat_diag = _bind_field("retreat", narrative, header_y, section_bottom, rows)
    note_diag = {
        "header_y": round(header_y, 3),
        "section_bottom": round(section_bottom, 3),
        "table_right": round(table_right, 3),
        "narrative_observation_count": len(narrative),
        "kind": kind_diag,
        "retreat": retreat_diag,
    }
    note_fields: dict[str, dict[str, Any]] = {}
    for prediction in kind_predictions + retreat_predictions:
        note_fields[prediction["road_row_id"] + ":" + prediction["key"]] = prediction
    return {
        "rows": [
            {"road_row_id": row["road_row_id"], "page": row["page"], "fields": row.get("fields", {}), "note_fields": {
                key: value for key, value in note_fields.items() if key.startswith(row["road_row_id"] + ":")
            }}
            for row in rows
        ],
        "predictions": kind_predictions + retreat_predictions,
        "diagnostics": {"road": diagnostics, "notes": [note_diag]},
    }


def extract_sidecar(sidecar: str | Path, image_dir: str | Path | None = None, pages: Iterable[int] | None = None) -> dict[str, Any]:
    payload = json.loads(Path(sidecar).read_text(encoding="utf-8"))
    wanted = set(int(item) for item in pages) if pages is not None else None
    all_rows: list[dict[str, Any]] = []
    all_predictions: list[dict[str, Any]] = []
    all_diagnostics: list[dict[str, Any]] = []
    for page in payload.get("pages", []) or []:
        if not isinstance(page, dict):
            continue
        number = int(page.get("page", 0) or 0)
        if wanted is not None and number not in wanted:
            continue
        image = None
        if image_dir:
            candidate = Path(image_dir) / f"page-{number:02d}.png"
            if candidate.exists():
                image = candidate
        if not road._road_page(page):
            continue
        report = extract_road_notes_page(page, image)
        all_rows.extend(report["rows"])
        all_predictions.extend(report["predictions"])
        all_diagnostics.extend(report["diagnostics"].get("notes", []))
    return {"rows": all_rows, "predictions": all_predictions, "diagnostics": all_diagnostics}


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bind road continuation notes to local road rows")
    parser.add_argument("--sidecar", type=Path, required=True)
    parser.add_argument("--image-dir", type=Path)
    parser.add_argument("--page", type=int, action="append")
    parser.add_argument("--catalog", type=Path, help="accepted for adapter compatibility; labels are not used as values")
    parser.add_argument("--pdf", type=Path, help="accepted for adapter compatibility; sidecar must be generated by the caller")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--diagnostics", type=Path)
    args = parser.parse_args(argv)
    result = extract_sidecar(args.sidecar, args.image_dir, args.page)
    text = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    if args.diagnostics:
        args.diagnostics.parent.mkdir(parents=True, exist_ok=True)
        args.diagnostics.write_text(json.dumps(result.get("diagnostics", []), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
