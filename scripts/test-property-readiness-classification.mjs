#!/usr/bin/env node

import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const sourcePath = path.join(repoRoot, "src/lib/production-readiness.ts");
const source = readFileSync(sourcePath, "utf8");
const healthSourcePath = path.join(repoRoot, "src/lib/health-diagnostics.ts");
const healthSource = readFileSync(healthSourcePath, "utf8");

assert.match(source, /code === "XX000"/u, "XX000 must have an explicit branch");
assert.match(source, /MaxClientsInSessionMode/u, "known pooler session-capacity wording must be whitelisted");
assert.match(source, /code === "42P01" \|\| code === "3F000"/u, "schema SQLSTATEs must stay outside availability classification");
const dataSource = readFileSync(path.join(repoRoot, "src/lib/data.postgres.ts"), "utf8");
assert.match(source, /production_database_query_failed/u, "unknown database errors need a separate safe readiness class");
assert.match(dataSource, /classifyProductionDatabaseError\(error, \{ allowMigrationClassification \}\)/u, "caller must use the shared classifier");
assert.match(dataSource, /buildHealthFailureCause\(error, "ledger_query"\)/u, "caller must retain a redacted cause for diagnostics");
assert.match(dataSource, /Object\.defineProperty\(readinessError, "cause"/u, "caller must attach the redacted cause to the readiness error");

const compiled = ts.transpileModule(source, {
  fileName: sourcePath,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const moduleRecord = new Module(sourcePath);
moduleRecord.filename = sourcePath;
moduleRecord.paths = Module._nodeModulePaths(repoRoot);
const originalRequire = moduleRecord.require.bind(moduleRecord);
moduleRecord.require = (request) => {
  if (request === "@/lib/auth-mode") return { getAuthMode: () => "clerk", isSupabaseAuthConfigured: () => false };
  if (request === "@/lib/ai/model-routing") return { DEFAULT_AI_BASE_URL: "https://synthetic.invalid", resolveAiRuntimeConfig: () => ({}) };
  return originalRequire(request);
};
moduleRecord._compile(compiled, sourcePath);

const healthCompiled = ts.transpileModule(healthSource, {
  fileName: healthSourcePath,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const healthModuleRecord = new Module(healthSourcePath);
healthModuleRecord.filename = healthSourcePath;
healthModuleRecord.paths = Module._nodeModulePaths(repoRoot);
healthModuleRecord._compile(healthCompiled, healthSourcePath);

const { classifyProductionDatabaseError, isProductionDatabaseAvailabilityError } = moduleRecord.exports;
assert.equal(isProductionDatabaseAvailabilityError({ code: "XX000", message: "MaxClientsInSessionMode: synthetic session cap" }), true);
assert.equal(isProductionDatabaseAvailabilityError({ code: "XX000", message: "synthetic unknown internal error" }), false);
assert.equal(isProductionDatabaseAvailabilityError({ code: "3F000", message: "pooler handshake failed" }), false);
assert.equal(isProductionDatabaseAvailabilityError({ code: "42P01", message: "too many connections" }), false);
assert.equal(isProductionDatabaseAvailabilityError({ code: "53300", message: "too many connections" }), true);
assert.equal(classifyProductionDatabaseError({ code: "XX000", message: "MaxClientsInSessionMode" }), "production_database_unavailable");
assert.equal(classifyProductionDatabaseError({ code: "XX000", message: "unknown internal error" }), "production_database_query_failed");
assert.equal(classifyProductionDatabaseError({ code: "3F000", message: "pooler handshake failed" }, { allowMigrationClassification: true }), "production_migrations_required");
assert.equal(classifyProductionDatabaseError({ code: "3F000", message: "pooler handshake failed" }), "production_database_query_failed");
const redactedCause = healthModuleRecord.exports.buildHealthFailureCause(
  { name: "Error", code: "XX000", message: "secret pooler text must not be copied" },
  "ledger_query",
);
assert.deepEqual(redactedCause, { errorClass: "Error", phase: "ledger_query", sqlState: "XX000" });
assert.equal("message" in redactedCause, false);

console.log(JSON.stringify({
  status: "passed",
  xx000KnownSessionCap: true,
  xx000UnknownPreserved: true,
  schemaSqlStatesNotAvailability: true,
  sqlState53300Availability: true,
  callerClassificationWired: true,
  redactedCausePreserved: true,
  rawMessagesExposed: false,
}));
