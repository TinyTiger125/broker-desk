#!/usr/bin/env python3
"""Offline, geometry-bound text/amount reader for the R7 scan probe.

The reader is intentionally additive and independent from the frozen road and
option modules.  It uses the supplied runtime sidecar (page OCR plus local
crop OCR), binds a catalog field to an observed row, and only accepts a value
when the neighboring text is in the same cell row and the expected unit is
present.  It does not contain document values or document/file keyed branches.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

from r7_option import Item, catalog_labels, flatten_page, norm, sha256


@dataclass(frozen=True)
class TextRule:
    key: str
    anchors: tuple[str, ...]
    kind: str
    unit: str | None = None
    context: tuple[str, ...] = ()


# These are catalog-bound field identifiers and matching vocabulary, not
# source answers.  The label is verified against the supplied catalog before a
# rule can emit anything.  Context terms are used only where the catalog label
# "月額" occurs in two different sections on page 8.
DEFAULT_RULES: tuple[TextRule, ...] = (
    # The printed row says 名称; ``物件名`` is the catalog label, not a
    # literal token to search inside a value such as R4検証物件名.
    TextRule("c3_001", ("名称",), "text", None, ("不動産の表示",)),
    TextRule("c3_010", ("延床面積",), "number", "area"),
    TextRule("c3_016", ("壁芯",), "number", "area"),
    TextRule("c3_017", ("登記簿",), "number", "area"),
    TextRule("c3_195", ("月額",), "number", "yen", ("計画修繕積立金",)),
    TextRule("c3_198", ("通常の管理費", "月額"), "number", "yen", ("通常の管理費用の額",)),
)


NUMBER_RE = re.compile(r"(?<![A-Za-z])([0-9０-９][0-9０-９,，]*(?:[.．][0-9０-９]+)?)")


def _compact(value: str) -> str:
    return norm(value).replace(" ", "")


def _has_term(text: str, terms: Iterable[str]) -> bool:
    compact = _compact(text)
    return any(_compact(term) and _compact(term) in compact for term in terms)


def _number(text: str) -> str | None:
    match = NUMBER_RE.search(str(text or ""))
    if not match:
        return None
    return match.group(1).translate(str.maketrans("０１２３４５６７８９，．", "0123456789,."))


def _is_unit(text: str, unit: str) -> bool:
    value = _compact(text).lower().replace("²", "2")
    if unit == "area":
        # OCR renders m² as m2, mi, m, or a broken ``m`` item in this form.
        return bool(re.fullmatch(r"m(?:2|i|²)?", value)) or value in {"㎡", "平方メートル"}
    if unit == "yen":
        # A nearby OCR item may merge the following date into ``円``.  The
        # numeric-cell rule separately limits the unit gap, so a leading 円
        # is sufficient while still rejecting unrelated later text.
        return value.startswith("円")
    return False


def _anchor_score(item: Item, rule: TextRule) -> int:
    text = _compact(item.text)
    score = 0
    for index, term in enumerate(rule.anchors):
        needle = _compact(term)
        if needle and needle in text:
            score = max(score, 3 - index)
    # A text item equal to a field label is safer than a long item that merely
    # contains a field label as part of its value.
    if any(text == _compact(term) for term in rule.anchors):
        score += 2
    return score


def _context_distance(items: list[Item], item: Item, terms: tuple[str, ...]) -> float | None:
    if not terms:
        return 0.0
    candidates = [
        abs(item.y - context.y)
        for context in items
        if _has_term(context.text, terms) and context.y <= item.y + 2 and item.y - context.y <= 45
    ]
    return min(candidates) if candidates else None


def _row_items(items: list[Item], anchor: Item, *, tolerance: float = 8.0) -> list[Item]:
    return [item for item in items if abs(item.y - anchor.y) <= tolerance]


def _text_value(items: list[Item], anchors: list[tuple[int, Item]]) -> tuple[str, Item, Item, str] | None:
    candidates: list[tuple[tuple[int, float, float], str, Item, Item, str]] = []
    for score, anchor in anchors:
        row = _row_items(items, anchor, tolerance=9.0)
        # Prefer a clean item immediately to the right of a standalone label.
        for value in row:
            if value is anchor or value.x < anchor.right - 1:
                continue
            if _has_term(value.text, ("物件名", "名称")) and value.x <= anchor.right + 2:
                continue
            text = value.text.strip()
            if not text or text in {"名", "称", "名称"}:
                continue
            gap = max(0.0, value.x - anchor.right)
            # A crop row is often the OCR-clean split version of a page-native
            # merged item, so source is used only as a small tie-breaker.
            source_bonus = 0 if value.source == "page-ocr" else 1
            candidates.append(((score, source_bonus, -gap), text, anchor, value, "neighbor-text-cell"))
        # Last-resort split-text handling: only remove a leading label token
        # from the same OCR item.  No value is invented if no suffix remains.
        raw = anchor.text.strip()
        for prefix in ("名称", "称", "物件名"):
            if raw.startswith(prefix) and raw[len(prefix) :].strip():
                suffix = raw[len(prefix) :].strip()
                candidates.append(((score - 1, 0, -999.0), suffix, anchor, anchor, "inline-text-cell"))
    if not candidates:
        return None
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    return candidates[0][1:]


def _number_value(items: list[Item], anchors: list[tuple[int, Item]], rule: TextRule) -> tuple[str, Item, Item, Item, str] | None:
    candidates: list[tuple[tuple[int, int, float, float], str, Item, Item, Item, str]] = []
    for anchor_score, anchor in anchors:
        context_distance = _context_distance(items, anchor, rule.context)
        if rule.context and context_distance is None:
            continue
        for value in _row_items(items, anchor, tolerance=8.5):
            if value.x < anchor.right - 1:
                continue
            amount = _number(value.text)
            if amount is None:
                continue
            # Require a unit item to the right of this number in the same row.
            units = [
                unit for unit in items
                if abs(unit.y - value.y) <= 8.5
                and unit.x >= value.right - 1
                and unit.x - value.right <= 35
                and _is_unit(unit.text, rule.unit or "")
            ]
            if not units:
                continue
            unit = sorted(units, key=lambda item: (abs(item.y - value.y), item.x))[0]
            xgap = max(0.0, value.x - anchor.right)
            source_bonus = 1 if value.source == "page-ocr" else 0
            # Exact/standalone anchors and close same-row cells outrank broad
            # matches such as 延床面積の限度 on later pages.
            context_score = int(round((45.0 - context_distance) if context_distance is not None else 0.0))
            rank = (anchor_score, source_bonus, context_score, -xgap)
            method = "r7-text-native-cell" if value.source == "page-ocr" else "r7-text-crop-cell"
            candidates.append((rank, amount, anchor, value, unit, method))
    if not candidates:
        return None
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    _, amount, anchor, value, unit, method = candidates[0]
    return amount, anchor, value, unit, method


def _anchors(items: list[Item], rule: TextRule) -> list[tuple[int, Item]]:
    search_items = list(items)
    # On the scanned page the printed 名称 label is frequently split into
    # two OCR tokens (名 and 称), while the crop OCR keeps the value separate.
    # Reconstruct only that adjacent printed label; the reconstructed item is
    # still tied to its observed geometry and carries no value.
    if rule.key == "c3_001":
        names = [item for item in items if _compact(item.text) == "名"]
        titles = [item for item in items if _compact(item.text) == "称"]
        for name in names:
            matching = [title for title in titles if abs(title.y - name.y) <= 4 and 0 < title.x - name.right <= 70]
            if matching:
                title = min(matching, key=lambda item: (abs(item.y - name.y), item.x))
                search_items.append(Item(
                    "名称",
                    min(name.x, title.x),
                    min(name.y, title.y),
                    max(name.right, title.right) - min(name.x, title.x),
                    max(name.bottom, title.bottom) - min(name.y, title.y),
                    name.source if name.source == title.source else "crop-ocr-label",
                ))
    found = [
        (score, item)
        for item in search_items
        if (score := _anchor_score(item, rule)) > 0
        and (not rule.context or _context_distance(search_items, item, rule.context) is not None)
    ]
    found.sort(key=lambda pair: (-pair[0], pair[1].y, pair[1].x))
    return found


def extract_text(
    sidecar_path: Path,
    image_dir: Path,
    catalog_path: Path,
    keys: Iterable[str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    payload = json.loads(sidecar_path.read_text(encoding="utf-8"))
    labels = catalog_labels(catalog_path)
    allowed = set(keys) if keys is not None else {rule.key for rule in DEFAULT_RULES}
    predictions: list[dict[str, Any]] = []
    diagnostics: list[dict[str, Any]] = []
    rules = [rule for rule in DEFAULT_RULES if rule.key in allowed]
    for rule in rules:
        label = labels.get(rule.key)
        if not label:
            diagnostics.append({"key": rule.key, "state": "catalog_label_missing"})
            continue
        best: tuple[tuple[int, int, int], dict[str, Any]] | None = None
        for page in payload.get("pages") or []:
            page_number = int(page.get("page", 0))
            items = flatten_page(page)
            anchors = _anchors(items, rule)
            if not anchors:
                continue
            render_name = page.get("renderFile")
            render_path = image_dir / str(render_name) if render_name else None
            if render_path is None or not render_path.exists():
                detail = {"key": rule.key, "page": page_number, "state": "render_missing", "catalog_label": label}
                diagnostics.append(detail)
                continue
            result: tuple[Any, ...] | None
            if rule.kind == "text":
                result = _text_value(items, anchors)
            else:
                result = _number_value(items, anchors, rule)
            if result is None:
                diagnostics.append({
                    "key": rule.key,
                    "page": page_number,
                    "state": "same_row_value_or_unit_not_found",
                    "catalog_label": label,
                    "anchor_samples": [item.text for _, item in anchors[:4]],
                })
                continue
            if rule.kind == "text":
                value, anchor, value_item, method = result
                unit_item = None
            else:
                value, anchor, value_item, unit_item, method = result
            bbox_items = [anchor, value_item] + ([unit_item] if unit_item else [])
            x0 = min(item.x for item in bbox_items)
            y0 = min(item.y for item in bbox_items)
            x1 = max(item.right for item in bbox_items)
            y1 = max(item.bottom for item in bbox_items)
            evidence = f"{render_name}: anchor={anchor.text!r}; value={value_item.text!r}"
            if unit_item:
                evidence += f"; unit={unit_item.text!r}"
            detail = {
                "key": rule.key,
                "page": page_number,
                "state": "selected",
                "catalog_label": label,
                "value": value,
                "anchor": anchor.text,
                "value_item": value_item.text,
                "unit_item": unit_item.text if unit_item else None,
                "source": value_item.source,
                "method": method,
                "evidence": evidence,
                "bbox": {"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0},
            }
            # Exact catalog anchors and a native row win over OCR fallbacks;
            # context-bound amount rules also outrank broad matches.
            rank = (max(score for score, _ in anchors), 1 if value_item.source == "page-ocr" else 0, page_number)
            if best is None or rank > best[0]:
                best = (rank, detail)
        if best is not None:
            detail = best[1]
            diagnostics.append(detail)
            predictions.append({
                "key": rule.key,
                "value": detail["value"],
                "page": detail["page"],
                "evidence": detail["evidence"],
                "method": detail["method"],
                "uncertainty": "clear",
                "bbox": detail["bbox"],
            })
        elif not any(item.get("key") == rule.key for item in diagnostics):
            diagnostics.append({"key": rule.key, "state": "anchor_not_found", "catalog_label": label})
    return predictions, {
        "reader": "r7_text",
        "sidecar": str(sidecar_path),
        "sidecar_sha256": sha256(sidecar_path),
        "catalog": str(catalog_path),
        "catalog_sha256": sha256(catalog_path),
        "pages": len(payload.get("pages") or []),
        "prediction_count": len(predictions),
        "rows": diagnostics,
        "inputs": {},
    }


def _find_sidecar(pdf: Path | None, output: Path, explicit: Path | None) -> Path | None:
    if explicit is not None:
        return explicit
    candidates: list[Path] = []
    if pdf is not None:
        candidates.extend((pdf.parent / "independent-extraction.json", pdf.with_suffix(".json")))
    candidates.append(output.parent / "independent-extraction.json")
    return next((candidate for candidate in candidates if candidate.exists()), None)


def _runtime_inputs(
    *,
    pdf: Path | None,
    source: Path | None,
    output: Path,
    image_dir: Path | None,
) -> tuple[Path, Path, Path | None]:
    """Resolve the adapter-compatible PDF/source contract locally.

    A supplied sidecar is reused. When only a PDF is supplied, the same local
    c3-local-extract helper used by the parent reader creates a private
    sidecar/render directory; no cloud or external OCR path is introduced.
    """
    runtime_source = _find_sidecar(pdf, output, source)
    runtime_dir: Path | None = None
    if runtime_source is None and pdf is not None:
        runtime_dir = output.parent / ".r7-text-runtime-ocr"
        runtime_dir.mkdir(parents=True, exist_ok=True)
        runtime_dir.chmod(0o700)
        helper = Path(__file__).resolve().parent / "c3-local-extract"
        subprocess.run([str(helper), str(pdf), str(runtime_dir)], check=True, capture_output=True, text=True)
        runtime_source = runtime_dir / "independent-extraction.json"
    if runtime_source is None or not runtime_source.exists():
        raise FileNotFoundError("no local OCR sidecar; pass --source/--sidecar or a readable --pdf")
    return runtime_source, image_dir or runtime_source.parent, runtime_dir


def main() -> int:
    parser = argparse.ArgumentParser(description="Read catalog-bound text and amount cells from local OCR")
    parser.add_argument("--pdf", type=Path, default=None, help="input PDF; used with the bundled local OCR helper when no sidecar is supplied")
    parser.add_argument("--source", "--sidecar", dest="source", type=Path, default=None)
    parser.add_argument("--image-dir", type=Path, default=None)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--keys", nargs="+", default=None)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--diagnostics", type=Path, required=True)
    args = parser.parse_args()
    runtime_source, runtime_image_dir, runtime_dir = _runtime_inputs(
        pdf=args.pdf, source=args.source, output=args.output, image_dir=args.image_dir,
    )
    predictions, diagnostics = extract_text(runtime_source, runtime_image_dir, args.catalog, args.keys)
    diagnostics["inputs"]["pdf"] = str(args.pdf) if args.pdf else None
    diagnostics["inputs"]["source"] = str(runtime_source)
    diagnostics["inputs"]["image_dir"] = str(runtime_image_dir)
    diagnostics["inputs"]["runtime_dir"] = str(runtime_dir) if runtime_dir else None
    diagnostics["pdf_sha256"] = sha256(args.pdf) if args.pdf and args.pdf.exists() else None
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.diagnostics.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
