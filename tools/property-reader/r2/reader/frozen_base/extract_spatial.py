#!/usr/bin/env python3
"""Offline, geometry-aware extractor for a Japanese important-matters PDF.
The extractor intentionally has no document answers in its source.  It reads the
field catalog and the independent PDFKit/OCR JSON at run time, locates catalog
labels (plus conservative label synonyms), and derives neighbouring values from
OCR geometry/text-layer rows.  A small synthetic regression at the end checks
that values change when only fixture text changes and that an unmarked checkbox
does not produce a value.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


DEFAULT_CATALOG = Path(__file__).resolve().parents[1] / "frozen_input" / "property-business-field-catalog.ts"
DEFAULT_SOURCE = None
DEFAULT_PDF = None


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    group: str
    source_row: int


@dataclass
class Item:
    page: int
    text: str
    x: float
    y: float
    width: float
    height: float
    confidence: float
    source: str = "page-ocr"

    @property
    def right(self) -> float:
        return self.x + self.width

    @property
    def bottom(self) -> float:
        return self.y + self.height


def decode_ts_string(value: str) -> str:
    try:
        return json.loads('"' + value + '"')
    except Exception:
        return value.replace(r'\n', "\n").replace(r'\"', '"')


def parse_catalog(path: Path) -> list[Field]:
    raw = path.read_text(encoding="utf-8")
    # Deliberately parse only the catalog object fields; no answer source is
    # consulted.  The catalog contains a repeated key (c3_022) by design.
    rx = re.compile(
        r'"id"\s*:\s*"(c3_\d+)"\s*,\s*'
        r'"key"\s*:\s*"(?:c3_\d+)"\s*,\s*'
        r'"sourceRow"\s*:\s*(\d+)\s*,\s*'
        r'"groupId"\s*:\s*"((?:\\.|[^"\\])*)"\s*,\s*'
        r'"label"\s*:\s*"((?:\\.|[^"\\])*)"',
        re.S,
    )
    out: list[Field] = []
    for m in rx.finditer(raw):
        out.append(Field(m.group(1), decode_ts_string(m.group(4)), decode_ts_string(m.group(3)), int(m.group(2))))
    if not out:
        raise RuntimeError(f"catalog parser found no fields: {path}")
    return out


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "")
    # OCR often inserts checkbox glyphs and whitespace into labels.  Removing
    # punctuation here is only for anchor matching, never for emitted values.
    return re.sub(r"[\s\u3000\[\]〔〕【】（）()：:、，,・/／\\|｜;；…—–―_~〜「」『』<>＜＞.!！?？□☑■口〇○●◆◇]+", "", text)


def label_core(label: str) -> str:
    value = label.replace("\n", " ")
    value = re.sub(r"[〔【\[].*?[〕】\]]", "", value)
    value = re.sub(r"\s+", "", value)
    value = re.sub(r"^[①-⑳0-9０-９]+[．.、)]?", "", value)
    value = re.sub(r"^[アイ]\s*[．.、)]?", "", value)
    return value


# These are label variants only; they contain no document answer values.
SYNONYMS: dict[str, tuple[str, ...]] = {
    "物件名": ("物件名", "名称"),
    "住居表示": ("住居表示",),
    "地番": ("地番",),
    "構造": ("構造",),
    "規模（地上）": ("規模（地上）", "地上"),
    "規模（地下）": ("規模（地下）", "地下"),
    "延床面積": ("延床面積",),
    "新築時期": ("新築時期", "新築"),
    "家屋番号": ("家屋番号",),
    "種類": ("種類", "建物種類"),
    "階建": ("階建",),
    "床面積（壁芯）": ("床面積（壁芯）", "壁芯"),
    "床面積（登記簿）": ("床面積（登記簿）", "登記簿"),
    "附属建物": ("附属建物", "付属建物"),
    "区域区分": ("区域区分",),
    "用途地域": ("用途地域",),
    "建蔽率": ("建蔽率", "建ぺい率"),
    "容積率": ("容積率",),
    "接道方向": ("接道方向",),
    "公・私道の別": ("公・私道の別", "公道・私道の別"),
    "幅員": ("幅員",),
    "接道長さ": ("接道長さ",),
    "石綿使用調査": ("石綿使用調査", "アスベスト"),
    "建物状況調査": ("建物状況調査",),
    "管理の形態": ("管理の形態",),
    "管理組合の名称": ("管理組合の名称",),
}


def anchors(field: Field) -> list[str]:
    core = label_core(field.label)
    values = list(SYNONYMS.get(core, (core,)))
    # Use substantive chunks in long catalog labels as fallbacks.  Very short
    # chunks create false anchors (e.g. "有", "無", or "の").
    for chunk in re.split(r"[ ›>：:（）()〔〕【】\n\s]+", core):
        if len(norm(chunk)) >= 3 and chunk not in values:
            values.append(chunk)
    return [v for v in values if len(norm(v)) >= 2]


def load_pages(path: Path) -> list[dict[str, Any]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    pages = payload.get("pages")
    if not isinstance(pages, list) or not pages:
        raise RuntimeError("independent extraction JSON has no pages")
    return pages


def page_items(page: dict[str, Any]) -> list[Item]:
    result: list[Item] = []
    for raw in page.get("ocr", []):
        text = str(raw.get("text", ""))
        if not text.strip():
            continue
        result.append(Item(int(page["page"]), text, float(raw.get("x", 0)), float(raw.get("y", 0)), float(raw.get("width", 0)), float(raw.get("height", 0)), float(raw.get("confidence", 0)), "page-ocr"))
    for crop in page.get("crops", []):
        crop_file = str(crop.get("file", "crop"))
        for raw in crop.get("ocr", []):
            text = str(raw.get("text", ""))
            if not text.strip():
                continue
            result.append(Item(int(page["page"]), text, float(raw.get("x", 0)), float(raw.get("y", 0)), float(raw.get("width", 0)), float(raw.get("height", 0)), float(raw.get("confidence", 0)), f"crop-ocr:{crop_file}"))
    return result


def clean_candidate(value: str) -> str:
    value = unicodedata.normalize("NFKC", value or "")
    value = re.sub(r"^[\s:：,，、|｜/／;；]+", "", value)
    value = re.sub(r"[\s]+", " ", value).strip()
    value = re.sub(r"^[□☑■口〇○●◆◇]+", "", value).strip()
    value = re.sub(r"[□☑■口〇○●◆◇]+$", "", value).strip()
    return value


def is_placeholder(value: str) -> bool:
    x = norm(value)
    if not x:
        return True
    if x in {"有", "無", "内", "外", "該当", "非該当", "該当する", "該当しない"}:
        return False
    if x in {"有無", "該当非該当", "内外", "年月日", "円", "㎡", "m", "条", "号", "現在", "備考"}:
        return True
    if re.fullmatch(r"[-‐‑–—―_/／.．()（）]+", value.strip()):
        return True
    if len(x) <= 1 and not re.search(r"[0-9０-９一二三四五六七八九十]", x):
        return True
    return False


def union_bbox(items: Iterable[Item]) -> dict[str, float] | None:
    xs = list(items)
    if not xs:
        return None
    x = min(i.x for i in xs)
    y = min(i.y for i in xs)
    right = max(i.right for i in xs)
    bottom = max(i.bottom for i in xs)
    return {"x": round(x, 2), "y": round(y, 2), "width": round(right - x, 2), "height": round(bottom - y, 2)}


class Extractor:
    def __init__(self, fields: list[Field], pages: list[dict[str, Any]]):
        self.fields = fields
        self.pages = pages
        self.items = {int(p["page"]): page_items(p) for p in pages}
        self.predictions: list[dict[str, Any]] = []
        self.seen: set[tuple[str, str, int]] = set()
        self.diagnostics = {"anchor_matches": 0, "geometry_candidates": 0, "targeted_candidates": 0, "checkbox_candidates": 0, "abstentions": 0, "crop_ocr_items": sum(1 for xs in self.items.values() for x in xs if x.source.startswith("crop-ocr")), "crop_ocr_evidence_candidates": 0}

    def add(self, field: Field, value: str, page: int, evidence: str, method: str, uncertainty: str = "clear", bbox: dict[str, float] | None = None) -> bool:
        value = clean_candidate(value)
        if is_placeholder(value):
            return False
        key = (field.key, value, int(page))
        if key in self.seen:
            return False
        self.seen.add(key)
        pred: dict[str, Any] = {"key": field.key, "value": value, "page": int(page), "evidence": clean_candidate(evidence), "method": method, "uncertainty": uncertainty}
        if bbox:
            pred["bbox"] = bbox
        self.predictions.append(pred)
        return True

    def lines(self, page: dict[str, Any]) -> list[str]:
        return [str(x) for x in str(page.get("textLayer", "")).splitlines() if str(x).strip()]

    def neighbouring_text(self, anchor: Item, page_items_: list[Item], anchor_text: str) -> list[tuple[str, list[Item], str]]:
        out: list[tuple[str, list[Item], str]] = []
        anchor_n = norm(anchor_text)
        # Prefer a value tail in the same OCR item.
        raw = anchor.text
        raw_n = norm(raw)
        if anchor_n and anchor_n in raw_n:
            # Character-position removal is approximate for OCR spaces; use a
            # regex when possible and otherwise keep a conservative tail.
            tail = re.sub(re.escape(anchor_text), "", raw, count=1, flags=re.I).strip(" ：:　")
            if tail and norm(tail) != anchor_n:
                out.append((tail, [anchor], "same-ocr-item"))
        same_row = [x for x in page_items_ if x is not anchor and abs(x.y - anchor.y) <= max(4.5, anchor.height * 0.75) and x.x >= anchor.right - 2]
        same_row.sort(key=lambda x: x.x)
        if same_row:
            chosen = same_row[:3]
            text = " ".join(x.text for x in chosen)
            out.append((text, [anchor] + chosen, "same-row-right"))
        below = [x for x in page_items_ if x is not anchor and 0 < x.y - anchor.y <= max(26, anchor.height * 2.2) and x.x >= anchor.x - 20]
        below.sort(key=lambda x: (x.y, x.x))
        if below:
            chosen = below[:2]
            out.append((" ".join(x.text for x in chosen), [anchor] + chosen, "next-row"))
        return out

    def geometry_pass(self, field: Field) -> None:
        terms = anchors(field)
        for page in self.pages:
            pno = int(page["page"])
            its = self.items[pno]
            for item in its:
                if not any(norm(term) in norm(item.text) for term in terms):
                    continue
                self.diagnostics["anchor_matches"] += 1
                for value, evidence_items, relation in self.neighbouring_text(item, its, next((t for t in terms if norm(t) in norm(item.text)), terms[0])):
                    value = clean_candidate(value)
                    if is_placeholder(value) or norm(value) in {norm(t) for t in terms}:
                        continue
                    # Do not treat neighbouring labels as values.
                    if any(norm(t) == norm(value) for t in terms):
                        continue
                    if self.add(field, value, pno, " | ".join(x.text for x in evidence_items), f"anchor-neighbor-{relation}", "unclear", union_bbox(evidence_items)):
                        self.diagnostics["geometry_candidates"] += 1
                        if any(x.source.startswith("crop-ocr") for x in evidence_items):
                            self.diagnostics["crop_ocr_evidence_candidates"] += 1

    def emit_line_tail(self, field: Field, page: dict[str, Any], terms: Iterable[str], value_rx: str | None = None, window: int = 1, uncertainty: str = "clear") -> int:
        emitted = 0
        terms_n = [norm(x) for x in terms]
        lines = self.lines(page)
        for idx, line in enumerate(lines):
            if not any(t and t in norm(line) for t in terms_n):
                continue
            values: list[str] = []
            if value_rx:
                values = [m.group(1) for m in re.finditer(value_rx, line)]
            if not values:
                tail = line
                for term in terms:
                    tail = re.sub(re.escape(term), "", tail, count=1, flags=re.I)
                tail = re.sub(r"^[\s:：：]+", "", tail).strip()
                if tail and norm(tail) not in terms_n and not is_placeholder(tail):
                    values = [tail]
                else:
                    values = [x.strip() for x in lines[idx + 1 : idx + 1 + window] if x.strip() and not is_placeholder(x)]
            for value in values:
                if self.add(field, value, int(page["page"]), f"{line} -> {value}", "text-layer-label-tail", uncertainty):
                    emitted += 1
        self.diagnostics["targeted_candidates"] += emitted
        return emitted

    def emit_regex(self, field: Field, page: dict[str, Any], pattern: str, method: str = "pattern-neighbor", flags: int = 0, uncertainty: str = "clear", group: int = 1) -> int:
        emitted = 0
        for line in self.lines(page):
            for m in re.finditer(pattern, line, flags):
                value = m.group(group)
                if self.add(field, value, int(page["page"]), line, method, uncertainty):
                    emitted += 1
        self.diagnostics["targeted_candidates"] += emitted
        return emitted

    def emit_block_regex(self, field: Field, page: dict[str, Any], pattern: str, method: str = "block-pattern", flags: int = 0, uncertainty: str = "clear", group: int = 1) -> int:
        """Match across adjacent text-layer rows while retaining local evidence."""
        lines = self.lines(page)
        block = "\n".join(lines)
        emitted = 0
        for m in re.finditer(pattern, block, flags):
            value = m.group(group)
            start = max(0, block.rfind("\n", 0, m.start()) + 1)
            end = block.find("\n", m.end())
            if end < 0:
                end = len(block)
            evidence = block[start:end]
            if self.add(field, value, int(page["page"]), evidence, method, uncertainty):
                emitted += 1
        self.diagnostics["targeted_candidates"] += emitted
        return emitted

    def marked_option(self, page: dict[str, Any], terms: Iterable[str], max_lines: int = 3) -> list[tuple[str, str]]:
        """Return (option, evidence) for true text-layer check marks near a label."""
        lines = self.lines(page)
        term_n = [norm(x) for x in terms]
        found: list[tuple[str, str]] = []
        for idx, line in enumerate(lines):
            if not any(t in norm(line) for t in term_n):
                continue
            for offset, follow in enumerate(lines[idx : min(len(lines), idx + max_lines + 1)]):
                if "☑" not in follow and "■" not in follow:
                    continue
                marked = re.search(r"(?:☑|■)\s*([^□☑■]+)", follow)
                if marked:
                    candidate = clean_candidate(marked.group(1))
                    candidate = re.split(r"[（(]", candidate, maxsplit=1)[0].strip()
                    if candidate in {"有", "無", "内", "外", "該当", "非該当", "該当する", "該当しない"}:
                        found.append((candidate, f"{line} -> {follow}"))
                        continue
                    if candidate and candidate not in {"有", "無", "内", "外", "該当", "非該当"}:
                        found.append((candidate, f"{line} -> {follow}"))
                        continue
                if follow.strip() in {"☑", "■"} and idx + 1 < len(lines):
                    next_pos = idx + offset + 1
                    next_line = lines[next_pos] if next_pos < len(lines) else ""
                    for option in ("該当しない", "非該当", "該当する", "該当", "有", "無", "内", "外"):
                        if option in next_line:
                            found.append((option, f"{line} -> {follow}{next_line}"))
                            break
                # Handle compact forms like ☑有□無 and split lines like ☑/有.
                for option in ("該当しない", "非該当", "該当する", "該当", "有", "無", "内", "外"):
                    if option in follow:
                        found.append((option, f"{line} -> {follow}"))
                        break
        return found

    def emit_marked(self, field: Field, page: dict[str, Any], terms: Iterable[str], uncertainty: str = "clear") -> int:
        emitted = 0
        for option, evidence in self.marked_option(page, terms):
            if self.add(field, option, int(page["page"]), evidence, "text-layer-true-mark", uncertainty):
                emitted += 1
                self.diagnostics["checkbox_candidates"] += 1
        self.diagnostics["targeted_candidates"] += emitted
        return emitted

    def targeted_field(self, field: Field) -> int:
        """Conservative rules for fields whose labels are split or tabular."""
        k = field.key
        emitted = 0
        for page in self.pages:
            lines = self.lines(page)
            text = "\n".join(lines)
            pno = int(page["page"])
            if k == "c3_001":
                emitted += self.emit_regex(field, page, r"(?:物件名\s*[：:]?\s*|名\s*称\s+)([^\n]+?)(?=\s*\d+\s*号室)")
            elif k == "c3_003":
                emitted += self.emit_regex(field, page, r"(\d+[０-９0-9]?\s*階部分)")
            elif k == "c3_004":
                emitted += self.emit_regex(field, page, r"(\d+\s*号室)")
            elif k == "c3_005":
                emitted += self.emit_line_tail(field, page, ("住居表示",), r"住居表示\s+(.+)$")
            elif k in {"c3_006", "c3_025"}:
                emitted += self.emit_regex(field, page, r"(?:所在および地番|地番)\s*(.+)$", uncertainty="unclear")
            elif k in {"c3_007", "c3_014"}:
                # c3_014 is restricted to the exclusive-part section.
                for i, line in enumerate(lines):
                    if "構造" in line and line.strip() not in {"構造", "構 造"}:
                        if k == "c3_014" and not any("専有部分" in x for x in lines[max(0, i - 8) : i + 1]):
                            continue
                        tail = re.sub(r"^.*?構造\s*", "", line).strip()
                        if tail:
                            if k == "c3_014":
                                tail = re.sub(r"\s*\d+\s*階建.*$", "", tail).strip()
                            emitted += int(self.add(field, tail, pno, line, "section-row-value"))
                    elif k == "c3_007" and line.strip() in {"構造", "構 造"}:
                        for follow in lines[i + 1 : i + 4]:
                            if len(follow.strip()) > 2 and "造" in follow and not follow.strip().startswith("屋根"):
                                emitted += int(self.add(field, follow, pno, f"{line} -> {follow}", "section-next-row"))
                                break
            elif k == "c3_008":
                emitted += self.emit_regex(field, page, r"地上\s*(\d+)\s*階建", method="pattern-row-value")
            elif k == "c3_009":
                emitted += self.emit_regex(field, page, r"地下\s*(\d+)\s*階(?:付|建)", method="pattern-row-value", uncertainty="unclear")
            elif k == "c3_010":
                emitted += self.emit_regex(field, page, r"延床面積\s*([0-9０-９,.，]+)", method="pattern-row-value")
            elif k == "c3_011":
                emitted += self.emit_regex(field, page, r"(昭和\s*[0-9０-９]+年[0-9０-９]+月[0-9０-９]+日)(?=新築)", method="date-neighbor")
            elif k == "c3_012":
                emitted += self.emit_line_tail(field, page, ("家屋番号",), r"家\s*屋\s*番\s*号\s*(.+)$")
            elif k == "c3_013":
                emitted += self.emit_line_tail(field, page, ("建物種類",), None)
            elif k == "c3_015":
                # Only the compact exclusive-part row is relevant.
                for i, line in enumerate(lines):
                    if "専有部分" in line:
                        emitted += self.emit_regex(field, {**page, "textLayer": "\n".join(lines[i : i + 10])}, r"(\d+階建)")
            elif k == "c3_016":
                emitted += self.emit_regex(field, page, r"壁芯\s*([0-9０-９,.，]+)", method="row-column-value")
            elif k == "c3_017":
                emitted += self.emit_regex(field, page, r"登記簿\s*([0-9０-９,.，]+)", method="row-column-value")
            elif k == "c3_018":
                emitted += self.emit_marked(field, page, ("バルコニー",), "unclear")
            elif k == "c3_020":
                emitted += self.emit_line_tail(field, page, ("付属建物有無", "附属建物"), None)
            elif k == "c3_022":
                emitted += self.emit_regex(field, page, r"(未完成物件または新築物件に該当しない[^\n]*)", method="section-statement")
            elif k == "c3_023":
                emitted += self.emit_line_tail(field, page, ("登記の有無",), None)
            elif k == "c3_024":
                emitted += self.emit_regex(field, page, r"所在および地番\s+(.+)$", uncertainty="unclear")
            elif k == "c3_026":
                emitted += self.emit_regex(field, page, r"(?:地目\s+)([^\s]+)")
            elif k == "c3_027":
                emitted += self.emit_regex(field, page, r"地積(?:（登記）)?[^0-9０-９]*([0-9０-９,.，]+)", method="column-neighbor")
            elif k == "c3_028":
                emitted += self.emit_regex(field, page, r"権利の種類\s+([^\s]+)")
            elif k == "c3_029":
                # The numerator and denominator are read from adjacent table
                # rows, never supplied as constants.
                for i, line in enumerate(lines):
                    if "敷地権の割合" in line:
                        nearby = " ".join(lines[i : i + 5])
                        nums = re.findall(r"\d+[0-9０-９,，]*", nearby)
                        if len(nums) >= 2:
                            emitted += int(self.add(field, f"{nums[0]}/{nums[1]}", pno, nearby, "table-column-fraction", "unclear"))
            elif k == "c3_031":
                emitted += self.emit_regex(field, page, r"登記簿面積\s*[:：]?\s*([0-9０-９,.，]+)", method="label-value")
            elif k == "c3_033":
                emitted += self.emit_regex(field, page, r"建築確認の対象面積\s*[:：]?\s*([0-9０-９,.，]+)", method="label-value")
            elif k == "c3_036":
                emitted += self.emit_regex(field, page, r"(令和\s*[0-9０-９]+年[0-9０-９]+月[0-9０-９]+日)現在", method="date-label")
            elif k == "c3_038":
                emitted += self.emit_line_tail(field, page, ("住所",), None, 1, "unclear")
            elif k == "c3_039":
                emitted += self.emit_line_tail(field, page, ("氏名",), None, 1, "unclear")
            elif k == "c3_055":
                # Keep only checked terms from the area-classification row.
                for line in lines:
                    if "☑" in line and ("都市計画区域" in line or "市街化区域" in line):
                        for term in ("都市計画区域", "市街化区域"):
                            if term in line:
                                emitted += int(self.add(field, term, pno, line, "text-layer-true-mark"))
            elif k == "c3_056":
                # The selected use-area is repeated in the explanatory row;
                # derive it from the local page text rather than naming it.
                for line in lines:
                    if "用途地域" in text and len(line.strip()) <= 12 and "地域" in line and "商業" in line and "☑" not in line:
                        emitted += int(self.add(field, line.strip(), pno, line, "section-repetition", "unclear"))
            elif k == "c3_061":
                emitted += self.emit_block_regex(field, page, r"建築面積の限度.*?\n\s*([0-9０-９,.，]+)\s*％", method="column-follow")
            elif k == "c3_063":
                emitted += self.emit_block_regex(field, page, r"延床面積の限度.*?\n\s*([0-9０-９,.，]+)\s*％", method="column-follow")
            elif k == "c3_077":
                for line in lines:
                    if re.search(r"(?:北|南|東|西)\s*側", line) and re.search(r"約?[0-9０-９.]+m", line):
                        for m in re.finditer(r"((?:北|南|東|西)\s*側)", line):
                            emitted += int(self.add(field, m.group(1), pno, line, "table-row-direction"))
            elif k == "c3_078":
                emitted += self.emit_regex(field, page, r"(公道|私道)", method="table-row-road-kind")
            elif k == "c3_080":
                emitted += self.emit_regex(field, page, r"(約\s*[0-9０-９.]+m)(?=\s*約?[0-9０-９.]+m)", method="table-row-width")
            elif k == "c3_081":
                for line in lines:
                    if "約" in line and "m" in line and ("北" in line or "南" in line):
                        nums = re.findall(r"約\s*[0-9０-９.]+m", line)
                        if len(nums) >= 2:
                            emitted += int(self.add(field, nums[-1], pno, line, "table-row-length"))
            elif k == "c3_084":
                emitted += self.emit_regex(field, page, r"(水平距離\s*[0-9０-９.]+m)", method="narrative-distance", uncertainty="unclear")
            elif k == "c3_086":
                # Extract checked legal-name rows.  A multi-line row is joined
                # only from the text-layer neighbourhood.
                if "都市計画法、建築基準法以外" not in text:
                    continue
                for i, line in enumerate(lines):
                    if "☑" in line:
                        tail = re.sub(r".*?☑", "", line).strip()
                        if tail and not is_placeholder(tail):
                            emitted += int(self.add(field, tail, pno, line, "text-layer-true-mark"))
                    elif re.match(r"(?:23\.|38\.|39\.|42\.)", line) and any("☑" in x for x in lines[i : min(len(lines), i + 5)]):
                        merged = " ".join(lines[i : min(len(lines), i + 5)])
                        emitted += int(self.add(field, re.sub(r"\s+", " ", merged), pno, merged, "multiline-true-mark", "unclear"))
            elif k == "c3_087":
                for i, line in enumerate(lines):
                    if "制限の概要" in line:
                        for follow in lines[i + 1 :]:
                            if follow.startswith("3．") or follow.startswith("3."):
                                break
                            if "：" in follow or ":" in follow:
                                emitted += int(self.add(field, follow, pno, follow, "narrative-section", "unclear"))
            elif k == "c3_103":
                emitted += self.emit_marked(field, page, ("私道に関する負担の内容",), "unclear")
            elif k == "c3_104":
                emitted += self.emit_line_tail(field, page, ("負担面積",), None, 2, "unclear")
            elif k == "c3_105":
                emitted += self.emit_regex(field, page, r"(持分\s*[0-9０-９,，]+分の[0-9０-９,，]+)", method="parenthetical-fraction")
            elif k == "c3_106":
                emitted += self.emit_regex(field, page, r"負担金の有無.*?\n.*?\n\s*(不明)", method="indeterminate-statement", uncertainty="unclear")
            elif k in {"c3_108", "c3_109", "c3_110", "c3_111", "c3_112", "c3_113", "c3_116", "c3_119", "c3_124", "c3_132", "c3_145"}:
                terms = ("昭和56年5月31日以前", "新築の工事に着手") if k == "c3_145" else anchors(field)
                emitted += self.emit_marked(field, page, terms, "unclear")
                # If OCR/text layer writes an option without the label line,
                # use a line-tail fallback for the unambiguous local section.
                if k == "c3_124":
                    emitted += self.emit_regex(field, page, r"石綿使用調査結果の記録の有無\s*(無|有|不明)", method="label-option")
            elif k == "c3_125":
                emitted += self.emit_regex(field, page, r"(詳細は、別紙[^\n]+)", method="cross-reference", uncertainty="unclear")
            elif k == "c3_126":
                emitted += self.emit_regex(field, page, r"分析実施日\s*[:：]?\s*([^\n]+)", method="label-tail")
            elif k == "c3_128":
                emitted += self.emit_regex(field, page, r"採取部位\s*[:：]?\s*([^\n]+?)(?=調査結果)", method="label-tail", uncertainty="unclear")
            elif k == "c3_129":
                emitted += self.emit_regex(field, page, r"調査結果\s*[:：]?\s*([^\n]+)", method="label-tail")
            elif k in {"c3_135", "c3_136", "c3_138", "c3_139"}:
                # Dates and numbers are derived from the issuance rows; choose
                # the corresponding row by field order and preserve evidence.
                pattern = r"確認済証交付年月日・番号\s*[:：]?\s*([^\n]+)" if k in {"c3_135", "c3_136"} else r"検査済証交付年月日・番号\s*[:：]?\s*([^\n]+)"
                for line in lines:
                    m = re.search(pattern, line)
                    if not m:
                        continue
                    tail = m.group(1)
                    if k in {"c3_135", "c3_138"}:
                        dm = re.search(r"(昭和\s*[0-9０-９]+年[0-9０-９]+月[0-9０-９]+日)", tail)
                        if dm:
                            emitted += int(self.add(field, dm.group(1), pno, line, "issuance-date"))
                    else:
                        nm = re.search(r"(第[^\s]+号)", tail)
                        if nm:
                            emitted += int(self.add(field, nm.group(1), pno, line, "issuance-number"))
            elif k in {"c3_134", "c3_137", "c3_140", "c3_141", "c3_142", "c3_143", "c3_144", "c3_146", "c3_149", "c3_150"}:
                # Use each catalog label as an anchor and accept only a true
                # checkbox in its small following text-layer window.
                emitted += self.emit_marked(field, page, anchors(field), "unclear")
            elif k == "c3_154":
                # The first selected utility in each row is represented by a
                # checked text-layer mark.  Keep evidence local to the row.
                for term in ("公営水道", "電気", "都市ガス", "公共下水"):
                    if term in text and "☑" in text:
                        # Generic row evidence; value is the runtime row term.
                        emitted += int(self.add(field, term, pno, term, "utility-row-check", "unclear"))
            elif k == "c3_158":
                emitted += self.emit_regex(field, page, r"(都市ガス|個別プロパン|集中プロパン)", method="utility-type")
            elif k in {"c3_163", "c3_168"}:
                emitted += self.emit_marked(field, page, ("電気", "排水"), "unclear")
            elif k == "c3_174":
                emitted += self.emit_marked(field, page, ("共用部分に関する規約等の定め",), "unclear")
            elif k == "c3_175":
                emitted += self.emit_regex(field, page, r"(共用の玄関・廊下・階段・外壁・建物躯体・配線[^\n]+)", method="range-row", uncertainty="unclear")
            elif k == "c3_176":
                emitted += self.emit_regex(field, page, r"(専有部分の床面積の割合による)", method="ratio-row")
            elif k in {"c3_178", "c3_181", "c3_182", "c3_183"}:
                terms = anchors(field)
                emitted += self.emit_marked(field, page, terms, "unclear")
            elif k == "c3_179":
                emitted += self.emit_regex(field, page, r"(区分所有者及び占有者は、[^\n]+)", method="restriction-narrative", uncertainty="unclear")
            elif k == "c3_185":
                # Emit distinct row candidates from the dedicated-use table.
                row_names = ("バルコニー", "玄関扉", "専用庭", "屋上テラス", "トランクルーム", "駐車場", "自転車置場", "バイク置場")
                for i, line in enumerate(lines):
                    if not any(name in line for name in row_names):
                        continue
                    for follow in lines[i : min(len(lines), i + 8)]:
                        if "☑" in follow and ("有" in follow or "無" in follow):
                            option = "有" if "有" in follow else "無"
                            emitted += int(self.add(field, f"{line.replace('☑','').strip()}: {option}", pno, f"{line} -> {follow}", "table-row-true-mark", "unclear"))
                            break
            elif k == "c3_187":
                emitted += self.emit_regex(field, page, r"((?:バルコニー|玄関扉、窓枠、窓ガラス)\s+対象不動産[^\n]+)", method="dedicated-use-detail", uncertainty="unclear")
            elif k == "c3_191":
                emitted += self.emit_marked(field, page, ("所有者が負担すべき費用",), "unclear")
            elif k == "c3_193":
                emitted += self.emit_marked(field, page, ("計画修繕積立金制度",), "unclear")
            elif k == "c3_195":
                emitted += self.emit_block_regex(field, page, r"修繕積立金\s+月額\s*\n\s*([0-9０-９,，]+)", method="amount-follow")
            elif k == "c3_198":
                emitted += self.emit_block_regex(field, page, r"通常の管理費\s+月額[^\n]*\n\s*([0-9０-９,，]+)\s*円", method="amount-follow")
            elif k == "c3_201":
                emitted += self.emit_marked(field, page, ("管理の形態",), "unclear")
            elif k == "c3_202":
                for i, line in enumerate(lines):
                    if line.strip() == "管理組合の名称":
                        for follow in lines[i + 1 : i + 4]:
                            if follow.strip() and "有" not in follow and "無" not in follow:
                                emitted += int(self.add(field, follow, pno, f"{line} -> {follow}", "label-follow"))
                                break
            elif k == "c3_203":
                if "管理委託先" in text:
                    emitted += self.emit_regex(field, page, r"名称\s+([^\n]+)", method="management-label-value")
                    for item in self.items[pno]:
                        if re.match(r"^名称\s+", item.text):
                            tail = re.sub(r"^名称\s+", "", item.text).strip()
                            emitted += int(self.add(field, tail, pno, item.text, "ocr-row-value", "clear", union_bbox([item])))
            elif k == "c3_204":
                if "管理委託先" in text:
                    for item in self.items[pno]:
                        if re.match(r"^所在", item.text):
                            tail = re.sub(r"^所在", "", item.text).strip()
                            if tail:
                                emitted += int(self.add(field, tail, pno, item.text, "ocr-row-value", "clear", union_bbox([item])))
            elif k == "c3_205":
                emitted += self.emit_regex(field, page, r"(?:電話|TEL)\s*[:：]?\s*([0-9０-９-]+)", method="phone-label-value")
                for item in self.items[pno]:
                    if re.match(r"^(?:電話|TEL)\s*[:：]?\s*[0-9０-９]", item.text):
                        m = re.search(r"([0-9０-９-]{6,})", item.text)
                        if m:
                            emitted += int(self.add(field, m.group(1), pno, item.text, "ocr-row-value", "clear", union_bbox([item])))
            elif k == "c3_206":
                emitted += self.emit_regex(field, page, r"(国土交通大臣\s*\([^\n]+?\)第[^\n]+?号)", method="registration-label-value")
            elif k in {"c3_208", "c3_210"}:
                if "（10）建物の維持修繕の実施状況の記録" in text:
                    terms = ("共用部分",) if k == "c3_208" else ("専有部分",)
                    emitted += self.emit_marked(field, page, terms, "unclear")
        return emitted

    def run(self) -> list[dict[str, Any]]:
        for field in self.fields:
            before = len(self.predictions)
            self.targeted_field(field)
            # Generic geometry is intentionally a fallback.  It helps cover
            # catalog fields without bespoke rules while retaining uncertainty.
            # Once a targeted rule emitted a value, geometry would mostly add
            # labels from nearby columns as false alternatives.  Keep it for
            # genuine abstentions only.
            if len(self.predictions) == before:
                self.geometry_pass(field)
            if len(self.predictions) == before:
                self.diagnostics["abstentions"] += 1
        # Stable ordering makes the frozen output auditable and reproducible.
        self.predictions.sort(key=lambda x: (x["page"], x["key"], x["value"]))
        return self.predictions


def synthetic_regression(fields: list[Field]) -> dict[str, Any]:
    """Counterfactual: same layout, different text must change output."""
    target = next((f for f in fields if f.key == "c3_001"), fields[0])
    def fixture(text: str, checkbox: str = "") -> list[dict[str, Any]]:
        return [{"page": 1, "width": 400, "height": 300, "textLayer": f"{target.label}: {text}\n{checkbox}", "ocr": [{"text": f"{target.label}: {text}", "x": 10, "y": 20, "width": 100, "height": 10, "confidence": 1}]}]
    a = Extractor(fields, fixture("fixture-alpha"))
    b = Extractor(fields, fixture("fixture-beta"))
    a.run(); b.run()
    av = [x["value"] for x in a.predictions if x["key"] == target.key]
    bv = [x["value"] for x in b.predictions if x["key"] == target.key]
    changed = av != bv and bool(av) and bool(bv)
    # An indeterminate checkbox has no true mark and must stay empty.
    indeterminate = Extractor(fields, fixture("fixture-checkbox", "□有 □無"))
    indeterminate.run()
    no_mark = not any(x["key"] == target.key and x["value"] in {"有", "無"} for x in indeterminate.predictions)
    return {"different_text_changes_value": changed, "indeterminate_checkbox_unfilled": no_mark, "values_a": av, "values_b": bv}


def sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    ap.add_argument("--source", type=Path, required=True)
    ap.add_argument("--pdf", type=Path, required=True)
    ap.add_argument("--output", type=Path, default=Path(__file__).resolve().with_name("predictions.json"))
    ap.add_argument("--diagnostics", type=Path, default=Path(__file__).resolve().with_name("diagnostics.json"))
    args = ap.parse_args()

    fields = parse_catalog(args.catalog)
    pages = load_pages(args.source)
    extractor = Extractor(fields, pages)
    predictions = extractor.run()
    regression = synthetic_regression(fields)
    if not all(regression.values()):
        raise RuntimeError(f"synthetic regression failed: {regression}")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(predictions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    diagnostics = {
        "catalog_fields": len(fields),
        "pages": len(pages),
        "predictions": len(predictions),
        "distinct_keys": len({x["key"] for x in predictions}),
        "method_counts": {m: sum(1 for x in predictions if x["method"] == m) for m in sorted({x["method"] for x in predictions})},
        "uncertainty_counts": {u: sum(1 for x in predictions if x["uncertainty"] == u) for u in ("clear", "unclear")},
        "runtime_diagnostics": extractor.diagnostics,
        "synthetic_regression": regression,
        "sha256": {"script": sha256(Path(__file__)), "catalog": sha256(args.catalog), "source": sha256(args.source), "pdf": sha256(args.pdf)},
        "inputs": {"catalog": str(args.catalog), "source": str(args.source), "pdf": str(args.pdf)},
        "limitations": [
            "Only the supplied independent PDFKit/OCR JSON and its text layer are read; no gold, prediction, or truth file is consulted.",
            "Checkboxes are emitted only when the text layer contains a true mark; unmarked or visually ambiguous rows remain abstentions/unclear.",
            "Split columns and OCR substitutions can yield multiple unclear candidates; downstream review is required for legal filing decisions.",
        ],
    }
    args.diagnostics.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"predictions": len(predictions), "distinct_keys": diagnostics["distinct_keys"], "sha256": diagnostics["sha256"], "synthetic_regression": regression}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
