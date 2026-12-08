#!/usr/bin/env python3
"""Direct PDF geometry reader for the three R8 page-7 rule rows.

Unlike the earlier sidecar adapter, this module takes the actual input PDF and
obtains Poppler ``-bbox-layout`` words at runtime.  Row membership is decided
from the printed label coordinates, option-column coordinates, and the next
printed row/footer boundary.  No OCR sidecar ordering is consumed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Iterable


RULES: dict[str, dict[str, Any]] = {
    # These are catalog label anchors, not source values.
    "c3_181": {"label": "ペットの飼育", "synonyms": ("ペットの飼育",)},
    "c3_182": {"label": "ピアノの使用", "synonyms": ("楽器の使用", "ピアノの使用")},
    "c3_183": {"label": "フローリング貼替工事", "synonyms": ("フローリング", "フローリング貼替工事")},
}

CHECKED = "☑■"
UNCHECKED = "□口"
OPTION_RE = re.compile(r"該当しない|非該当|該当する|該当|有|無|内|外")
ARTICLE_ONLY_RE = re.compile(r"^[\s　0-9０-９,，.．・、\-‐‑–—―ー条]+$")


def _norm(value: str) -> str:
    value = unicodedata.normalize("NFKC", str(value or ""))
    return re.sub(r"[\s　\[\]〔〕【】（）():：、，,・/／\\|｜;；…—–―_~〜「」『』<>＜＞.!！?？□☑■口〇○●◆◇]+", "", value)


@dataclass(frozen=True)
class Word:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float


@dataclass(frozen=True)
class GeometryRow:
    key: str
    page: int
    label: str
    selected_option: str | None
    option_status: str
    body: str | None
    body_status: str
    option_evidence: str
    body_evidence: str
    bbox: dict[str, float] | None
    method: str = "r8-pdf-bbox-row-geometry"

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_bbox_layout(xml_bytes: bytes) -> list[Word]:
    root = ET.fromstring(xml_bytes)
    words: list[Word] = []
    for node in root.iter():
        if _local_name(node.tag) != "word":
            continue
        text = "".join(node.itertext()).strip()
        if not text:
            continue
        try:
            words.append(
                Word(
                    text=text,
                    x0=float(node.attrib["xMin"]),
                    y0=float(node.attrib["yMin"]),
                    x1=float(node.attrib["xMax"]),
                    y1=float(node.attrib["yMax"]),
                )
            )
        except (KeyError, ValueError):
            continue
    return words


def pdf_words(pdf: Path, page: int, pdftotext: Path) -> list[Word]:
    command = [
        str(pdftotext),
        "-f",
        str(page),
        "-l",
        str(page),
        "-bbox-layout",
        "-enc",
        "UTF-8",
        str(pdf),
        "-",
    ]
    raw = subprocess.check_output(command)
    return parse_bbox_layout(raw)


def _find_label(words: list[Word], synonyms: Iterable[str]) -> Word | None:
    needles = {_norm(value) for value in synonyms}
    matches = [word for word in words if word.x0 < 125 and _norm(word.text) in needles]
    if len(matches) != 1:
        return None
    return matches[0]


def _footer_y(words: list[Word], after: float) -> float | None:
    matches = [
        word.y0
        for word in words
        if word.x0 < 125 and word.y0 > after and "その他制限について" in _norm(word.text)
    ]
    return min(matches) if matches else None


def _group_by_y(words: list[Word], tolerance: float = 1.8) -> list[list[Word]]:
    groups: list[list[Word]] = []
    for word in sorted(words, key=lambda item: (item.y0, item.x0)):
        if not groups or abs(word.y0 - groups[-1][0].y0) > tolerance:
            groups.append([word])
        else:
            groups[-1].append(word)
    return groups


def _option_from_group(group: list[Word]) -> tuple[str | None, str, str]:
    ordered = sorted(group, key=lambda item: item.x0)
    text = "".join(word.text for word in ordered)
    checked = any(char in text for char in CHECKED)
    unchecked = any(char in text for char in UNCHECKED)
    options = OPTION_RE.findall(text)
    # The target rows have one option per line. A mixed marked/unmarked group
    # is intentionally ambiguous, even if a text-layer token happens to look
    # parseable.
    if checked and unchecked:
        return None, "ambiguous", text
    if len(set(options)) != 1:
        return None, "ambiguous" if options else "unknown", text
    option = options[0]
    if checked:
        return option, "selected", text
    if unchecked:
        return None, "unselected", text
    return None, "unknown", text


def _is_article_reference(text: str) -> bool:
    return bool(ARTICLE_ONLY_RE.fullmatch(text.strip()))


def _line_text(groups: list[list[Word]]) -> list[tuple[str, list[Word]]]:
    out: list[tuple[str, list[Word]]] = []
    for group in groups:
        ordered = sorted(group, key=lambda item: item.x0)
        text = "".join(item.text for item in ordered).strip()
        if text:
            out.append((text, ordered))
    return out


def _bbox(words: list[Word]) -> dict[str, float] | None:
    if not words:
        return None
    x0 = min(word.x0 for word in words)
    y0 = min(word.y0 for word in words)
    x1 = max(word.x1 for word in words)
    y1 = max(word.y1 for word in words)
    return {"x": round(x0, 2), "y": round(y0, 2), "width": round(x1 - x0, 2), "height": round(y1 - y0, 2)}


def extract_geometry_rows(words: list[Word], page: int = 7) -> list[GeometryRow]:
    labels: dict[str, Word] = {}
    for key, spec in RULES.items():
        label = _find_label(words, spec["synonyms"])
        if label is None:
            continue
        labels[key] = label

    ordered_labels = sorted(labels.items(), key=lambda pair: pair[1].y0)
    output: list[GeometryRow] = []
    for position, (key, label) in enumerate(ordered_labels):
        next_label_y = ordered_labels[position + 1][1].y0 if position + 1 < len(ordered_labels) else None
        footer_y = _footer_y(words, label.y0)
        boundary_y = next_label_y if next_label_y is not None else footer_y
        # Both the printed body and option line can precede the label by about
        # 20 points. The following row's first body line also precedes its
        # label by about 20 points, so subtracting the same margin creates a
        # non-overlapping geometry band without using serial sidecar order.
        if boundary_y is None or boundary_y <= label.y0 + 20:
            continue
        top = label.y0 - 30.0
        bottom = boundary_y - 30.0
        # Controls can extend below the last body line (the final ``□無`` is
        # below the piano clause). Keep the body band tight, but allow the
        # option column to reach the same row's control baseline without
        # crossing the next row's first option.
        option_bottom = boundary_y - 10.0
        if bottom <= top:
            continue

        option_words = [word for word in words if 100 <= word.x0 < 130 and top <= word.y0 < option_bottom]
        option_groups = _group_by_y(option_words)
        option_results = [_option_from_group(group) for group in option_groups]
        selected = [(option, text) for option, status, text in option_results if status == "selected" and option]
        statuses = {status for _, status, _ in option_results}
        if len(selected) == 1 and not ({"ambiguous"} & statuses):
            selected_option, _ = selected[0]
            option_status = "selected"
        elif len(selected) > 1 or "ambiguous" in statuses:
            selected_option, option_status = None, "ambiguous"
        elif "unselected" in statuses:
            selected_option, option_status = None, "unselected"
        else:
            selected_option, option_status = None, "unknown"

        body_words = [
            word
            for word in words
            if 125 <= word.x0 < 420 and top <= word.y0 < bottom and not _is_article_reference(word.text)
        ]
        body_lines = _line_text(_group_by_y(body_words))
        body = " ".join(text for text, _ in body_lines).strip() or None
        body_evidence = " | ".join(text for text, _ in body_lines)
        bbox = _bbox([label] + option_words + body_words)
        output.append(
            GeometryRow(
                key=key,
                page=page,
                label=RULES[key]["label"],
                selected_option=selected_option,
                option_status=option_status,
                body=body,
                body_status="present" if body else "empty",
                option_evidence=" | ".join(text for _, _, text in option_results),
                body_evidence=body_evidence,
                bbox=bbox,
            )
        )
    # Ordering is presentation-only and follows the catalog key order. Row
    # membership above was already decided solely from each word's geometry;
    # this sort never assigns a body by serial text position.
    return sorted(output, key=lambda row: tuple(RULES).index(row.key))


def row_to_candidate(row: GeometryRow) -> dict[str, Any] | None:
    if row.selected_option is None or row.body is None:
        return None
    return {
        "key": row.key,
        "value": f"{row.selected_option}；{row.body}",
        "page": row.page,
        "evidence": f"行内勾选: {row.option_evidence} | 条款正文: {row.body_evidence}",
        "method": row.method,
        "uncertainty": "clear",
        **({"bbox": row.bbox} if row.bbox else {}),
    }


def run_pdf(pdf: Path, page: int, pdftotext: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    rows = extract_geometry_rows(pdf_words(pdf, page, pdftotext), page)
    return [candidate for row in rows if (candidate := row_to_candidate(row)) is not None], [row.as_dict() for row in rows]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--diagnostics", type=Path)
    parser.add_argument("--catalog", type=Path, help="Accepted for runner compatibility; labels remain fixed catalog anchors.")
    parser.add_argument("--page", type=int, default=7)
    parser.add_argument(
        "--pdftotext",
        type=Path,
        default=None,
        help="path to pdftotext; required because installations differ by host",
    )
    args = parser.parse_args()
    if args.pdftotext is None:
        parser.error("--pdftotext is required")
    if not args.pdf.is_file():
        parser.error(f"PDF not found: {args.pdf}")
    if not args.pdftotext.is_file():
        parser.error(f"pdftotext not found: {args.pdftotext}")
    candidates, rows = run_pdf(args.pdf, args.page, args.pdftotext)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(candidates, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.diagnostics:
        args.diagnostics.parent.mkdir(parents=True, exist_ok=True)
        diagnostics = {
            "pdf": str(args.pdf),
            "pdf_sha256": hashlib.sha256(args.pdf.read_bytes()).hexdigest(),
            "page": args.page,
            "method": "pdftotext-bbox-layout-direct-pdf-row-bands",
            "sidecar_used": False,
            "rows": rows,
            "candidate_count": len(candidates),
        }
        args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
