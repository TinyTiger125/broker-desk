import assert from "node:assert/strict";
import { mock } from "node:test";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Module = require("module");
const ts = require("typescript");
const root = fileURLToPath(new URL("..", import.meta.url));
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, ...rest) {
  if (request.startsWith("@/")) request = resolve(root, "src", request.slice(2));
  if (existsSync(`${request}.ts`)) request += ".ts";
  return originalResolve.call(this, request, parent, ...rest);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const load = Module._load;
Module._load = function(request, parent, ...rest) {
  if (request === "@/lib/operational-logging") return { logOperationalEvent() {} };
  return load.call(this, request, parent, ...rest);
};
// Exercise the actual reader and Responses request; replace only network and time.
process.env.OPENAI_API_KEY = "synthetic-test-only";
process.env.BROKER_DESK_AI_ENABLED = "true";
const { readObjectDocumentWithOpenAi } = require(resolve(root, "src/lib/openai-object-reader.ts"));
const base = { buffer: Buffer.from("synthetic image"), filename: "test.jpg" };
let calls = 0;
let signal;
let body;
let delay = 70_000;
const originalFetch = globalThis.fetch;
mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
globalThis.fetch = async (_url, options) => {
  calls++;
  signal = options.signal;
  body = JSON.parse(options.body);
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(new Response(JSON.stringify({ model: body.model, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ documentType: "unknown_property_document", pages: [{ pageNumber: 1, lines: ["synthetic evidence"] }], candidates: [] }) }] }] }), { status: 200 })), delay);
    const abort = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
};
try {
  const successful = readObjectDocumentWithOpenAi({ ...base, deadlineAt: Date.now() + 270_000 });
  successful.catch(() => {});
  mock.timers.tick(50_001);
  assert.equal(signal.aborted, false, "a valid 15-page read must survive the old 50-second cutoff");
  mock.timers.tick(19_999);
  await successful;
  assert.equal(signal.aborted, false);
  assert.equal(body.max_output_tokens, 12_000);
  assert.equal(body.reasoning.effort, "medium");
  assert.equal(body.store, false);

  delay = 500_000;
  let pending = readObjectDocumentWithOpenAi({ ...base, deadlineAt: Date.now() + 270_000 });
  let rejected = assert.rejects(pending, (error) => error.reason === "timeout");
  mock.timers.tick(240_000);
  await rejected;
  assert.equal(signal.aborted, true, "per-file budget remains bounded");

  pending = readObjectDocumentWithOpenAi(base);
  rejected = assert.rejects(pending, (error) => error.reason === "timeout");
  mock.timers.tick(50_000);
  await rejected;
  assert.equal(signal.aborted, true, "queue callers keep their original 50-second budget");

  pending = readObjectDocumentWithOpenAi({ ...base, deadlineAt: Date.now() + 30_000 });
  rejected = assert.rejects(pending, (error) => error.reason === "timeout");
  mock.timers.tick(30_000);
  await rejected;
  const before = calls;
  await assert.rejects(readObjectDocumentWithOpenAi({ ...base, deadlineAt: Date.now() }), (error) => error.reason === "timeout");
  assert.equal(calls, before, "an exhausted batch must not start another paid request");

  const cancelled = new AbortController();
  pending = readObjectDocumentWithOpenAi({ ...base, signal: cancelled.signal });
  rejected = assert.rejects(pending, (error) => error.reason === "timeout");
  cancelled.abort();
  await rejected;
  for (const path of ["src/app/properties/new/page.tsx", "src/app/properties/[id]/edit/page.tsx"]) {
    assert.match(readFileSync(resolve(root, path), "utf8"), /export const maxDuration = 300;/);
  }
  console.log("PASS: >50s response, bounded file/batch deadline, expired batch, external cancellation, page headroom");
} finally {
  globalThis.fetch = originalFetch;
  mock.timers.reset();
}
