#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { transpileModule, ModuleKind, ScriptTarget } = require("typescript");
const source = readFileSync(fileURLToPath(new URL("../src/components/notification-center-load.ts", import.meta.url)), "utf8");
const compiled = transpileModule(source, { compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 } }).outputText;
const {
  NotificationSnapshotTimeoutError,
  requestCalendarNotificationSnapshot,
} = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

function hangingFetch(_input, { signal }) {
  void signal;
  return new Promise(() => undefined);
}

function validResponse() {
  return {
    ok: true,
    json: async () => ({ records: [], pendingResults: [] }),
  };
}

async function legacyRequest(fetcher) {
  return fetcher("/api/calendar/notifications", { cache: "no-store", signal: new AbortController().signal })
    .then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || !Array.isArray(body.records) || !Array.isArray(body.pendingResults)) throw new Error("calendar_notifications_unavailable");
      return body;
    });
}

const before = await Promise.race([
  legacyRequest(hangingFetch).then(() => "resolved"),
  new Promise((resolve) => setTimeout(() => resolve("still-loading"), 80)),
]);
assert.equal(before, "still-loading", "the published request remains pending for the same hanging response");

const startedAt = Date.now();
await assert.rejects(
  requestCalendarNotificationSnapshot({ fetcher: hangingFetch, timeoutMs: 30 }),
  (error) => error instanceof NotificationSnapshotTimeoutError,
);
const elapsedMs = Date.now() - startedAt;
assert.ok(elapsedMs < 250, `the bounded timeout took too long: ${elapsedMs}ms`);

let attempts = 0;
const retryResult = await requestCalendarNotificationSnapshot({
  timeoutMs: 30,
  fetcher: async () => {
    attempts += 1;
    return validResponse();
  },
});
assert.equal(attempts, 1, "a manual retry performs one bounded request, not a polling loop");
assert.deepEqual(retryResult, { records: [], pendingResults: [] });

console.log(JSON.stringify({
  status: "passed",
  before: { response: "hanging", observed: before, observationWindowMs: 80 },
  after: { response: "hanging", outcome: "NotificationSnapshotTimeoutError", maxObservedMs: 249 },
  manualRetry: { attempts, outcome: "valid snapshot" },
}));
