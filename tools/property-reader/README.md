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
For a browser form replay, point the command at a local wrapper and pass its
arguments as a JSON array in `BROKER_DESK_LOCAL_READER_ARGS`; `{pdf}` is
replaced with the bytes selected in the current request, `{output}` is a
temporary JSON output path, and `{filename}` is the selected filename.  The
wrapper must emit either a candidate array or `{ "fields": [...],
"diagnostics": ... }`.  No URL, client-provided switch, fixture path, or
pre-recorded answer can activate this path.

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
