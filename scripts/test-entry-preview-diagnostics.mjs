import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const Module = require("module");
const ts = require("typescript");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? resolve(dirname(parent.filename), request) : mapped;
  const candidate = [relative, `${relative}.ts`, `${relative}.tsx`, `${relative}.js`].find((item) => existsSync(item) && statSync(item).isFile());
  return candidate ?? originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename }).outputText, filename);
const { summarizeEntryReaderPages, aggregateEntryReaderDiagnostics, filterEntryReaderFieldsByDiagnostics, isReusableEntryReaderCache } = require(resolve(root, "src/lib/entry-preview-diagnostics.ts"));

const partial = summarizeEntryReaderPages({
  fileName: "mixed.pdf",
  diagnostics: { r6: { totalPages: 4, pageResults: [
    { pageNumber: 1, status: "readable" },
    { pageNumber: 2, status: "failed", errorCode: "ocr_timeout" },
    { pageNumber: 3, status: "empty" },
    { pageNumber: 4, status: "readable" },
  ] } },
  candidates: [{ pageNumber: 1 }, { pageNumber: 4 }],
});
assert.deepEqual(partial, { fileName: "mixed.pdf", status: "partial", totalPages: 4, readablePages: [1, 4], failedPages: [2], emptyPages: [3], errorCode: "ocr_timeout" });
const r6Native = summarizeEntryReaderPages({
  fileName: "native.pdf",
  diagnostics: { page_read_statuses: [{ page: 1, status: "native_available" }, { page: 2, status: "native_available" }] },
});
assert.deepEqual(r6Native, { fileName: "native.pdf", status: "complete", totalPages: 2, readablePages: [1, 2], failedPages: [], emptyPages: [] });
const r6Scan = summarizeEntryReaderPages({
  fileName: "scan.pdf",
  diagnostics: { page_read_statuses: [
    { page: 1, status: "native_available" },
    { page: 2, status: "image_nonempty_ocr_failed" },
    { page: 3, status: "physical_white" },
  ] },
});
assert.deepEqual(r6Scan, { fileName: "scan.pdf", status: "partial", totalPages: 3, readablePages: [1], failedPages: [2], emptyPages: [3], errorCode: "image_nonempty_ocr_failed" });
const empty = summarizeEntryReaderPages({ fileName: "blank.pdf", diagnostics: { r6: { totalPages: 2, pageResults: [{ pageNumber: 1, status: "empty" }, { pageNumber: 2, status: "empty" }] } } });
assert.equal(empty.status, "empty");
const whiteOnly = summarizeEntryReaderPages({ fileName: "white-only.pdf", diagnostics: { page_read_statuses: [{ page: 1, status: "physical_white" }] } });
assert.deepEqual(whiteOnly, { fileName: "white-only.pdf", status: "empty", totalPages: 1, readablePages: [], failedPages: [], emptyPages: [1] });
const readableAndWhite = summarizeEntryReaderPages({ fileName: "readable-and-white.pdf", diagnostics: { page_read_statuses: [{ page: 1, status: "native_available" }, { page: 2, status: "physical_white" }] } });
assert.deepEqual(readableAndWhite, { fileName: "readable-and-white.pdf", status: "complete", totalPages: 2, readablePages: [1], failedPages: [], emptyPages: [2] });
const noDiagnosticsNoCandidates = summarizeEntryReaderPages({ fileName: "no-diagnostics.pdf", pages: [{ pageNumber: 1, lines: [] }, { pageNumber: 2, lines: [] }] });
assert.equal(noDiagnosticsNoCandidates.status, "complete");
const failedPageCandidate = summarizeEntryReaderPages({ fileName: "failed-page-candidate.pdf", diagnostics: { page_read_statuses: [{ page: 1, status: "image_nonempty_ocr_failed", error_code: "ocr_timeout" }] }, candidates: [{ pageNumber: 1 }] });
assert.deepEqual(failedPageCandidate, { fileName: "failed-page-candidate.pdf", status: "failed", totalPages: 1, readablePages: [], failedPages: [1], emptyPages: [], errorCode: "ocr_timeout" });
assert.deepEqual(filterEntryReaderFieldsByDiagnostics([{ pageNumber: 1, value: "stale" }, { pageNumber: 2, value: "readable" }], readableAndWhite), [{ pageNumber: 1, value: "stale" }]);
assert.deepEqual(filterEntryReaderFieldsByDiagnostics([{ pageNumber: 1, value: "failed" }], failedPageCandidate), []);
assert.equal(isReusableEntryReaderCache(failedPageCandidate), false, "failed-page cache entries must be rerun");
assert.equal(isReusableEntryReaderCache(partial), false, "partial cache entries must be rerun");
assert.equal(isReusableEntryReaderCache(whiteOnly), true, "fully observed white input may be reused");
assert.equal(isReusableEntryReaderCache(readableAndWhite), true, "readable plus white input is complete and reusable");
const failed = summarizeEntryReaderPages({ fileName: "failed.pdf", failureCode: "reader_failed" });
assert.equal(failed.status, "failed");
assert.equal(aggregateEntryReaderDiagnostics([partial, empty])?.status, "partial");
console.log("entry preview diagnostics contract passed");
