#!/usr/bin/env node

/*
 * Calendar direct-read SQL regression.
 *
 * This test loads the store with a synthetic client only. It does not read
 * database configuration, start a service, or connect to PostgreSQL.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const moduleCache = new Map();

function resolveAlias(request) {
  const relative = request.slice(2);
  const candidates = [".ts", ".tsx", ".mjs", ".js", ".cjs"].map((extension) => path.resolve(repoRoot, "src", `${relative}${extension}`));
  return candidates.find((candidate) => {
    try {
      readFileSync(candidate);
      return true;
    } catch {
      return false;
    }
  }) ?? candidates[0];
}

function loadTsModule(sourcePath) {
  const absolutePath = path.resolve(repoRoot, sourcePath);
  if (moduleCache.has(absolutePath)) return moduleCache.get(absolutePath).exports;
  const compiled = ts.transpileModule(readFileSync(absolutePath, "utf8"), {
    fileName: absolutePath,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiledModule = new Module(absolutePath);
  compiledModule.filename = absolutePath;
  compiledModule.paths = Module._nodeModulePaths(repoRoot);
  moduleCache.set(absolutePath, compiledModule);
  const originalRequire = compiledModule.require.bind(compiledModule);
  compiledModule.require = (request) => request.startsWith("@/")
    ? loadTsModule(resolveAlias(request))
    : originalRequire(request);
  compiledModule._compile(compiled, absolutePath);
  return compiledModule.exports;
}

const { listAppointments } = loadTsModule("src/lib/calendar/postgres-store.ts");
const context = { tenantId: "synthetic-tenant" };
const range = { from: "2097-01-01T00:00", to: "2097-01-03T00:00" };
const row = {
  id: "synthetic-appointment",
  tenant_id: context.tenantId,
  version: 1,
  kind: "call",
  start: "2097-01-02T11:00",
  end: "2097-01-02T12:00",
  property_ids: [],
  location: "synthetic",
  note: "synthetic",
  assignee_id: "synthetic-user",
  status: "confirmed",
  reminder_minutes: 30,
  created_at: "2097-01-01T00:00:00",
  updated_at: "2097-01-01T00:00:00",
};

function syntheticClient() {
  const calls = [];
  return {
    calls,
    client: {
      async query(text, values) {
        calls.push({ text, values });
        return calls.length === 1 ? { rows: [row] } : { rows: [] };
      },
    },
  };
}

const direct = syntheticClient();
const directRows = await listAppointments(direct.client, context, { ...range, appointmentId: row.id });
assert.equal(directRows.length, 1, "appointmentId direct read must return the matching appointment");
assert.equal(directRows[0].id, row.id);
assert.deepEqual(direct.calls[0].values, [context.tenantId, row.id], "direct read must not send unused range parameters");
assert.match(direct.calls[0].text, /a\.id = \$2/u, "direct read must bind appointmentId as the next parameter");
assert.doesNotMatch(direct.calls[0].text, /\$3::timestamp|\$4/u, "direct read must not retain stale range placeholders");

const ranged = syntheticClient();
const rangedRows = await listAppointments(ranged.client, context, range);
assert.equal(rangedRows.length, 1, "range read must still return the appointment");
assert.deepEqual(ranged.calls[0].values, [context.tenantId, range.from, range.to], "range read must retain both range parameters");
assert.match(ranged.calls[0].text, /a\.start_at < \$3::timestamp/u);
assert.match(ranged.calls[0].text, /a\.end_at > \$2::timestamp/u);

console.log(JSON.stringify({
  status: "passed",
  checks: [
    "appointmentId direct read uses contiguous SQL parameters",
    "range read retains from/to overlap predicates",
    "synthetic client only; no service or PostgreSQL connection",
  ],
}));
