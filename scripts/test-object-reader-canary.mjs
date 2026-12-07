#!/usr/bin/env node
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Module = require("module");
const typescript = require("typescript");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const originalResolve = Module._resolveFilename;
const resolveCandidate = (value) => [value, `${value}.ts`, `${value}.tsx`, `${value}.mjs`, `${value}.js`].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
Module._resolveFilename = function(request, parent, ...rest) {
  const mapped = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  const relative = request.startsWith(".") && parent?.filename ? resolve(dirname(parent.filename), request) : mapped;
  return resolveCandidate(relative) ?? originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(typescript.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

const policy = require(resolve(root, "src/lib/object-reader-canary.ts"));
const enabled = {
  BROKER_DESK_OBJECT_READER_CANARY_ENABLED: "true",
  BROKER_DESK_OBJECT_READER_CANARY_SUBJECT_ALLOWLIST: "auth_subject_test_only",
};

assert.equal(policy.resolveObjectReaderModeForSubject(null, {}), "legacy", "missing config must stay on the old reader");
assert.equal(policy.resolveObjectReaderModeForSubject("auth_subject_test_only", {}), "legacy", "allowlist alone must not enable the canary");
assert.equal(policy.resolveObjectReaderModeForSubject("wrong_subject", enabled), "legacy", "an unlisted authenticated subject must stay on the old reader");
assert.equal(policy.resolveObjectReaderModeForSubject("auth_subject_test_only", enabled), "sparse_evidence", "only the exact server-side subject allowlist entry may enable the canary");
assert.equal(policy.resolveObjectReaderModeForSubject("auth_subject_test_only", { ...enabled, BROKER_DESK_OBJECT_READER_CANARY_SUBJECT_ALLOWLIST: " auth_subject_test_only, malformed entry " }), "sparse_evidence", "allowlist matching remains exact after trimming");
assert.equal(policy.resolveObjectReaderModeForSubject("auth_subject_test_only", { ...enabled, BROKER_DESK_OBJECT_READER_CANARY_ENABLED: "false" }), "legacy", "explicit disablement must override the subject list");
console.log("PASS: object reader canary defaults closed and is server-subject scoped");
