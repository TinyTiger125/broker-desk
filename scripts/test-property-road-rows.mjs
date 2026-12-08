import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chmodSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

const require = createRequire(import.meta.url);
const modulePath = resolve(process.cwd(), "src/lib/property-road-rows.ts");
const source = readFileSync(modulePath, "utf8");
const module = { exports: {} };
new Function("module", "exports", "require", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(module, module.exports, require);
const { parsePropertyRoadRows, serializePropertyRoadRows } = module.exports;

const before = [
  { id: "road-north", label: "接道1（北側）", fields: {
    c3_077: { value: "北", sourceText: "接道方向 北", pageNumber: 5 },
    c3_080: { value: "4.00", unit: "m", sourceText: "幅員 約4.00m", pageNumber: 5, approximate: true },
    c3_084: { value: "0.50", unit: "m", sourceText: "後退距離 0.50m", pageNumber: 5 },
  } },
  { id: "road-east", label: "接道2（東側）", fields: {
    c3_077: { value: "東", sourceText: "接道方向 東", pageNumber: 6 },
    c3_080: { value: "3.00", unit: "m", sourceText: "幅員 3.00m", pageNumber: 6 },
  } },
];
const serialized = serializePropertyRoadRows(before);
const after = parsePropertyRoadRows(serialized);
assert.equal(after.length, 2);
assert.equal(after[0].fields.c3_080?.value, "4.00");
assert.equal(after[0].fields.c3_080?.approximate, true);
assert.equal(after[0].fields.c3_080?.sourceText, "幅員 約4.00m");
assert.equal(after[1].fields.c3_080?.value, "3.00");
assert.equal(after[1].fields.c3_084, undefined, "unrecorded value remains absent on the second road");
const edited = parsePropertyRoadRows(serializePropertyRoadRows(after.map((row) => row.id === "road-north" ? { ...row, fields: { ...row.fields, c3_080: { ...row.fields.c3_080, value: "4.25" } } } : row)));
assert.equal(edited[0].fields.c3_080?.value, "4.25");
assert.equal(edited[1].fields.c3_080?.value, "3.00", "editing one road cannot alter another road");

const outPath = process.env.BROKER_DESK_R3_ROUNDTRIP_OUT;
if (!outPath) {
  throw new Error("BROKER_DESK_R3_ROUNDTRIP_OUT must point to an explicit local evidence file");
}
mkdirSync(resolve(outPath, ".."), { recursive: true, mode: 0o700 });
writeFileSync(outPath, JSON.stringify({ workId: "BD-1207-R3-APP", before, serialized, after, edited }, null, 2), { mode: 0o600 });
chmodSync(outPath, 0o600);
console.log(JSON.stringify({ outPath, rows: after.length, preservedApproximation: after[0].fields.c3_080?.approximate === true, missingSecondRoadSetback: after[1].fields.c3_084 === undefined }));
