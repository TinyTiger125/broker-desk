#!/usr/bin/env python3
"""Bridge the local app adapter to the bundled R7 reader.

The Next.js adapter supplies the selected PDF through ``{pdf}`` and exposes
its temporary output path in ``BROKER_DESK_LOCAL_READER_OUTPUT``.  This small
bridge keeps the Python reader and the Swift PDFKit/Vision helper behind one
stable command, so a clean checkout can reproduce the actual PDF -> candidates
contract without a fixture, sidecar, answer table, or network service.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys


ROOT = Path(__file__).resolve().parent
READER = ROOT / "multi" / "reader" / "r7_native.py"
DEFAULT_CATALOG = ROOT.parent / "r2" / "reader" / "frozen_input" / "property-business-field-catalog.ts"


def env_path(name: str) -> Path | None:
    value = os.environ.get(name, "").strip()
    return Path(value) if value else None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path, default=env_path("BROKER_DESK_LOCAL_READER_INPUT"))
    parser.add_argument("--output", type=Path, default=env_path("BROKER_DESK_LOCAL_READER_OUTPUT"))
    parser.add_argument("--diagnostics", type=Path, default=env_path("BROKER_DESK_LOCAL_READER_DIAGNOSTICS"))
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--source", type=Path, default=None, help="explicit local sidecar for QA only")
    args = parser.parse_args()

    if args.pdf is None or args.output is None:
        parser.error("--pdf and --output are required (or provide adapter environment paths)")
    if not args.pdf.is_file():
        parser.error(f"PDF not found: {args.pdf}")
    if not args.catalog.is_file():
        parser.error(f"catalog not found: {args.catalog}")
    if not READER.is_file():
        parser.error(f"reader not found: {READER}")

    output = args.output
    diagnostics = args.diagnostics or output.with_name(f"{output.stem}.diagnostics.json")
    road_rows = output.with_name(f"{output.stem}.road-rows.json")
    section_fields = output.with_name(f"{output.stem}.section-fields.json")
    page_status = output.with_name(f"{output.stem}.page-status.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.parent.chmod(0o700)

    command = [
        sys.executable,
        str(READER),
        "--catalog", str(args.catalog),
        "--pdf", str(args.pdf),
        "--output", str(output),
        "--diagnostics", str(diagnostics),
        "--road-rows", str(road_rows),
        "--section-fields", str(section_fields),
        "--page-status", str(page_status),
    ]
    if args.source is not None:
        command.extend(["--source", str(args.source)])

    # No shell, URL, or external provider is involved. The reader receives
    # exactly the selected PDF path from the adapter and writes only to the
    # adapter's temporary output directory.
    subprocess.run(command, check=True)

    # The Next.js adapter reads one JSON document.  The Python reader keeps
    # diagnostics and page statuses in separate private files so its CLI can
    # remain useful on its own; merge them here without copying any PDF bytes.
    candidates = json.loads(output.read_text(encoding="utf-8"))
    reader_diagnostics = json.loads(diagnostics.read_text(encoding="utf-8")) if diagnostics.exists() else {}
    page_status_path = output.with_name(f"{output.stem}.page-status.json")
    page_statuses = json.loads(page_status_path.read_text(encoding="utf-8")) if page_status_path.exists() else []
    reader_diagnostics["page_read_statuses"] = page_statuses
    output.write_text(json.dumps({
        "fields": candidates,
        "diagnostics": reader_diagnostics,
        "pages": page_statuses,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
