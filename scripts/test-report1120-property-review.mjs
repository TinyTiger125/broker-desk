import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const Module = require("module");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const originalResolve = Module._resolveFilename;
const resolveSource = (path) => [path, `${path}.ts`, `${path}.tsx`, `${path}.js`].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? resolve(dirname(parent.filename), request) : mapped;
  return resolveSource(relative) ?? originalResolve.call(this, request, parent, ...rest);
};
const transpile = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: filename,
}).outputText, filename);
require.extensions[".ts"] = transpile;
require.extensions[".tsx"] = transpile;

const { groupPropertyReviewCandidates, validatePropertyReviewValue } = require(resolve(root, "src/lib/property-entry-review.ts"));
const { PROPERTY_BUSINESS_FIELDS } = require(resolve(root, "src/lib/property-business-field-catalog.ts"));
const { getPropertyFieldSemantics } = require(resolve(root, "src/lib/property-business-semantics.ts"));
const { formatJapanesePostalCode, normalizeJapanesePostalCode } = require(resolve(root, "src/lib/japanese-postal-code-validation.ts"));
const { PropertyEntryCandidateReview } = require(resolve(root, "src/components/property-entry-candidate-review.tsx"));
const { selectAutoReadablePredictionRows } = require(resolve(root, "src/lib/local-property-reader-fixture.ts"));
const { renderToStaticMarkup } = require("react-dom/server");
const React = require("react");

const candidates = [
  { id: "area-1", key: "sizeSqm", label: "専有面積", value: "23.47", fileName: "synthetic-property.pdf", pageNumber: 3, uncertainty: "conflict" },
  { id: "area-2", key: "sizeSqm", label: "専有面積", value: "26.3", fileName: "synthetic-property.pdf", pageNumber: 3, uncertainty: "conflict" },
  { id: "name-1", key: "name", label: "物件名", value: "Synthetic Mansion", fileName: "synthetic-property.pdf", pageNumber: 1, uncertainty: "clear" },
  { id: "postal-1", key: "postalCode", label: "郵便番号", value: "８１３００１７", fileName: "登記資料.pdf", pageNumber: 2, uncertainty: "clear" },
  { id: "unknown", key: "wrongField", label: "未知", value: "do not write", fileName: "sample.pdf" },
];
const rows = groupPropertyReviewCandidates(candidates);
assert.deepEqual(rows.map((row) => [row.key, row.options.length]), [["sizeSqm", 2], ["name", 1], ["postalCode", 1]]);
assert.deepEqual(rows[0].options.map((option) => [option.value, option.fileName, option.pageNumber]), [["23.47", "synthetic-property.pdf", 3], ["26.3", "synthetic-property.pdf", 3]]);
assert.equal(validatePropertyReviewValue("sizeSqm", "26.8"), true, "a corrected scanned area can be accepted");
assert.equal(validatePropertyReviewValue("sizeSqm", "wrong"), false, "bad area stays pending");
assert.equal(validatePropertyReviewValue("sizeSqm", "1000001"), false, "out-of-range area stays pending");
assert.equal(validatePropertyReviewValue("listingPrice", "100.5"), false, "fractional yen cannot be confirmed");
assert.equal(validatePropertyReviewValue("listingPrice", "2147483648"), false, "oversize amount stays pending");
assert.equal(validatePropertyReviewValue("postalCode", "813-0017"), true);
assert.equal(validatePropertyReviewValue("postalCode", "813-00"), false);
assert.equal(validatePropertyReviewValue("wrongField", "value"), false, "unknown candidate keys cannot enter the form");
assert.equal(formatJapanesePostalCode("８１３００１７"), "813-0017");
assert.equal(formatJapanesePostalCode("8130017"), "813-0017");
assert.equal(formatJapanesePostalCode("813-0017"), "813-0017");
assert.equal(normalizeJapanesePostalCode(formatJapanesePostalCode("8130017")), "8130017", "display hyphen does not alter lookup key");
const c3ReviewCandidates = [
  { id: "c3-name-1", key: "c3_001", label: "物件名", value: "Synthetic Residence", fileName: "synthetic-property.pdf", pageNumber: 1, uncertainty: "clear" },
  { id: "c3-area-1", key: "c3_016", label: "壁芯面積", value: "42.10", fileName: "synthetic-property.pdf", pageNumber: 2, uncertainty: "clear" },
  { id: "c3-duplicate-1", key: "c3_022", label: "完成・未完成", value: "該当", fileName: "synthetic-property.pdf", pageNumber: 3, uncertainty: "clear" },
  { id: "c3-duplicate-2", key: "c3_022", label: "完成・未完成", value: "該当", fileName: "synthetic-annex.pdf", pageNumber: 1, uncertainty: "clear" },
];
assert.deepEqual(groupPropertyReviewCandidates(c3ReviewCandidates).map((row) => [row.key, row.options.length]), [["c3_001", 1], ["c3_016", 1], ["c3_022", 2]], "normal property review must expose canonical C3 rows once");
assert.equal(validatePropertyReviewValue("c3_016", "42.10"), true, "C3 numeric candidates can be confirmed");
assert.equal(validatePropertyReviewValue("c3_016", "not-a-number"), false, "invalid C3 numeric candidates stay pending");
assert.equal(PROPERTY_BUSINESS_FIELDS.find((field) => field.key === "c3_176")?.kind, "text", "共有部分持分の割合 is a semantic choice, not a numeric field");
assert.deepEqual(getPropertyFieldSemantics(179)?.options, ["各専有部分の面積の専有部分の合計床面積に対する割合による", "その他（規約の定めによる）"], "c3_176 options remain anchored to source row 179");
assert.equal(validatePropertyReviewValue("c3_176", "専有部分の床面積の割合による"), true, "the unique printed ratio-method candidate can enter the select");
assert.equal(validatePropertyReviewValue("c3_176", "123"), true, "legacy numeric c3_176 records remain storable");
assert.equal(validatePropertyReviewValue("c3_176", "管理規約10条参照"), false, "neighboring notes cannot be confirmed into c3_176");
assert.equal(validatePropertyReviewValue("c3_022", "該当しない"), true, "ordinary boolean fields keep the pre-R5 review path");
assert.equal(validatePropertyReviewValue("c3_140", "非該当"), true, "ordinary record-status fields are not gated by c3_176 options");

const landRow = (landRowId, value = "4247.36") => ({
  key: "c3_027", value, land_row_id: landRowId, uncertainty: "clear", page: 3, evidence: `registered land ${value}`,
});
assert.equal(selectAutoReadablePredictionRows([landRow("page-3-land-row-1")]).length, 1, "one physical land row may auto-fill c3_027");
assert.equal(selectAutoReadablePredictionRows([landRow("page-3-land-row-1"), landRow("page-3-land-row-1")]).length, 2, "duplicate evidence for one physical land row may be retained");
assert.equal(selectAutoReadablePredictionRows([landRow("page-3-land-row-1"), landRow("page-3-land-row-2")]).length, 0, "equal values from two physical land rows must not fill one c3_027 control");
assert.equal(selectAutoReadablePredictionRows([landRow("page-3-land-row-1"), landRow("")]).length, 0, "a known row plus an unknown physical row must remain unresolved");
assert.equal(selectAutoReadablePredictionRows([landRow("page-3-land-row-1"), landRow("page-3-land-row-2", "4247.37")]).length, 0, "different physical land values must not be collapsed");

const collapsed = renderToStaticMarkup(React.createElement(PropertyEntryCandidateReview, { candidates, appliedCandidateIds: [], locale: "ja", onApply: () => true }));
assert.match(collapsed, /未確認 3/);
assert.match(collapsed, /aria-expanded="false"/);
assert.doesNotMatch(collapsed, /資料間で不一致|競合|衝突/);
const c3Collapsed = renderToStaticMarkup(React.createElement(PropertyEntryCandidateReview, { candidates: c3ReviewCandidates, appliedCandidateIds: [], locale: "ja", onApply: () => true }));
assert.match(c3Collapsed, /未確認 3/, "canonical C3 candidates must be visible in the normal review panel");
const afterOneApply = renderToStaticMarkup(React.createElement(PropertyEntryCandidateReview, { candidates, appliedCandidateIds: ["area-1", "area-2"], locale: "ja", onApply: () => true }));
assert.match(afterOneApply, /未確認 2/);
const afterRetry = renderToStaticMarkup(React.createElement(PropertyEntryCandidateReview, { candidates: [...candidates, { ...candidates[0], id: "area-3", value: "26.8", fileName: "追加資料.pdf" }], appliedCandidateIds: ["area-1", "area-2"], locale: "ja", onApply: () => true }));
assert.match(afterRetry, /未確認 3/, "a new candidate from a retried file must remain reviewable");
console.log("Report1120 property review passed: one row per field, multiple sourced candidates, edit validation, pending count, and postal display.");
