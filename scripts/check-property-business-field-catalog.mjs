import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const catalog = await readFile("src/lib/property-business-field-catalog.ts", "utf8");
const semantics = await readFile("src/lib/property-business-semantics.ts", "utf8");
const form = await readFile("src/components/property-responsive-form.tsx", "utf8");
const readOnly = await readFile("src/components/property-profile-read-only.tsx", "utf8");
const migration = await readFile("db/migrations/20261204_001_property_business_fields.sql", "utf8");

assert.equal((catalog.match(/"sourceRow":/g) ?? []).length, 211, "catalog must preserve 211 成果 rows");
assert.match(catalog, /PROPERTY_BUSINESS_GROUP_COUNT = 23/);
assert.match(catalog, /"sourceRow": 25,[\s\S]*?"duplicateOf": "c3_022"/);
assert.match(semantics, /25: \{[\s\S]*?該当します/);
assert.match(semantics, /127: \{[\s\S]*?options: \["無", "不明", "有"\]/);
assert.match(semantics, /213: \{[\s\S]*?専有部分（売買対象部分）/);
assert.match(semantics, /multiple: true/);
assert.equal((form.match(/aria-labelledby="property-business-fields-heading"/g) ?? []).length, 1, "form must have one business catalog entry point");
assert.doesNotMatch(form, /《成果》の211行/);
assert.doesNotMatch(readOnly, /《成果》の211行/);
assert.match(migration, /business_fields JSONB NOT NULL DEFAULT '\{\}'::jsonb/);
console.log("property business field catalog contract: ok (211 rows, 23 groups, semantic selects/multi-selects, single entry point)");
