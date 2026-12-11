// Synthetic regression for the object form save contract. No live database or PDF.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(name) {
  const file = new URL("../src/lib/" + name + ".ts", import.meta.url);
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: {module: ts.ModuleKind.CommonJS,target: ts.ScriptTarget.ES2022} }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", "require", js)(mod, mod.exports, key => key.startsWith("./") ? load(key.slice(2)) : require(key));
  return mod.exports;
}
const { readSubmittedPropertyReview, parsePropertyReviewState } = load("property-review-state");
const form = new FormData();
assert.equal(readSubmittedPropertyReview(form), undefined, "old callers must preserve stored review data");
const review = {version: 1, lockedByGroup: {"基本情報":true,"接道状況":false}, reviewed:{name:true},
  roadReviewed: {"left.c3_080":true,"right.c3_080":true,"right.c3_084":true}};
const roads = [{id:"left",label:"道1",fields:{c3_080:{value:"4.00",unit:"m",sourceText:"4.00m",pageNumber:5},c3_084:{value:"0"}}},
  {id:"right",label:"道2",fields:{c3_080:{value:"3.25",approximate:true}}}];
form.set("propertyReviewState", JSON.stringify(review)); form.set("roadRows", JSON.stringify(roads));
let state = readSubmittedPropertyReview(form);
assert.deepEqual(state.roadRows, roads);
assert.deepEqual(state.lockedByGroup, {"基本情報":true});
assert.deepEqual(state.roadReviewed, {"left.c3_080":true,"right.c3_080":true});
assert.deepEqual(parsePropertyReviewState(JSON.parse(JSON.stringify(state))), state);
form.set("roadRows", JSON.stringify([roads[1], roads[0]]));
assert.deepEqual(readSubmittedPropertyReview(form).roadRows.map(r=>r.fields.c3_084?.value), [undefined,"0"]);
form.set("roadRows", JSON.stringify([roads[0], roads[0]]));
assert.throws(() => readSubmittedPropertyReview(form));
form.set("roadRows","{");assert.throws(() => readSubmittedPropertyReview(form));
form.delete("roadRows"); form.set("propertyReviewState",JSON.stringify({...review, lockedByGroup: {}, roadReviewed:{}}));
state = readSubmittedPropertyReview(form);
assert.deepEqual(state.lockedByGroup, {}, "explicit unlock must remain unlocked");
assert.equal(state.roadRows, undefined, "legacy flat road fields stay on their original display path");
console.log("Property review state round-trip, independent rows, empty vs zero, lock/unlock and invalid rows: PASS");
