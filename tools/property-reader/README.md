# Property reader R8 replay tools

This directory contains the portable, offline reader sources used for the
R8 property-form acceptance. It contains no customer documents, answer tables,
private paths, credentials, or runtime caches.

The application does not enable this local reader by default. Production and
ordinary development requests continue through the configured object-reader
provider. The tools below are for a separately configured local reproduction.

## Local run

Build the macOS OCR helper from `r8/multi/reader/c3-local-extract.swift`, then
run the R4 baseline and the bounded R7 augmentations with an explicitly
provided catalog and output directory. Do not use a customer document in a
repository checkout or commit generated output.

```sh
swiftc -O -o r8/multi/reader/c3-local-extract \
  r8/multi/reader/c3-local-extract.swift \
  -framework PDFKit -framework Vision -framework AppKit

python3 r8/multi/reader/r7_native.py \
  --catalog r2/reader/frozen_input/property-business-field-catalog.ts \
  --pdf /path/to/local-document.pdf \
  --output /path/to/private-output/predictions.json \
  --diagnostics /path/to/private-output/diagnostics.json
```

The application-side local adapter is disabled unless both
`BROKER_DESK_LOCAL_RUNTIME=1` and `BROKER_DESK_LOCAL_READER_COMMAND` are set.
The included `r8/run-local-reader.py` is the bridge for the normal local
adapter. Build the Swift helper first, then configure the adapter to invoke
the bridge; the adapter passes the selected PDF bytes to the bridge and reads
the resulting candidate JSON back through the normal mapping/review path:

```sh
READER_ROOT="$PWD/tools/property-reader"
swiftc -O -o "$READER_ROOT/r8/multi/reader/c3-local-extract" \
  "$READER_ROOT/r8/multi/reader/c3-local-extract.swift" \
  -framework PDFKit -framework Vision -framework AppKit

export BROKER_DESK_LOCAL_RUNTIME=1
export BROKER_DESK_LOCAL_READER_COMMAND=python3
export BROKER_DESK_LOCAL_READER_CWD="$PWD"
export BROKER_DESK_LOCAL_READER_ARGS='["tools/property-reader/r8/run-local-reader.py", "--pdf", "{pdf}"]'
```

The bridge requires only the selected PDF and the bundled catalog. It writes
predictions, diagnostics, road rows, section fields, and page statuses below
the adapter's temporary output directory. No URL, client-provided switch,
fixture path, sidecar, or pre-recorded answer can activate this path; a sidecar
is accepted only with an explicit `--source` QA argument.

Without the bridge, the lower-level adapter remains usable with any wrapper
that emits either a candidate array or `{ "fields": [...], "diagnostics": ...
}`. `{pdf}`, `{output}`, and `{filename}` are replaced only in the explicitly
configured argument list.

`r7_native.py` is conservative: it keeps source geometry and page evidence,
rejects ambiguous values, and applies the bounded rules for geometry, ratios,
boolean options, multi-selects, and repeated road rows. `r7_road.py`,
`r7_road_notes.py`, `r7_text.py`, `r7_option.py`, and
`r8/ruletext/pdf_ruletext_geometry.py` are invoked only when their inputs are
explicitly supplied by the local runner.

## Acceptance boundary

The reviewed R8 result had 101 of 124 catalog rows confirmed complete. The
remaining 23 rows are not an automatic-coverage claim: five are blank and
eighteen are partial or isolated for manual review. Repeated road rows,
shared-source references, multi-selects, and long legal text require their
object/row evidence to remain attached. See the separate private acceptance
record for field-level review; it is intentionally not part of this release.
