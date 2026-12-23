#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (relative) => readFileSync(resolve(root, relative), "utf8");
const center = read("src/components/notification-center.tsx");
const loader = read("src/components/notification-center-load.ts");

assert.match(loader, /SNAPSHOT_REQUEST_TIMEOUT_MS = 5000/u, "notification loading must have a finite timeout");
assert.match(loader, /const timeoutId = setTimeout\(\(\) => \{[\s\S]*timedOut = true;[\s\S]*controller\.abort\(\);[\s\S]*SNAPSHOT_REQUEST_TIMEOUT_MS/u, "the timed-out request must be aborted");
assert.match(loader, /if \(timedOut\) throw new NotificationSnapshotTimeoutError\(\);/u, "timeout aborts must become explicit errors");
assert.match(center, /error instanceof DOMException && error\.name === "AbortError"/u, "cleanup aborts must stay silent");
assert.match(center, /snapshotLoadStateRef\.current = "error";/u, "a timeout must leave an explicit error state");
assert.match(center, /document\.addEventListener\("visibilitychange", recoverSuspendedSnapshot\)/u);
assert.match(center, /window\.addEventListener\("pageshow", recoverSuspendedSnapshot\)/u);
assert.match(center, /resumeRetryQueuedRef\.current/u, "resume recovery must be one-shot, not polling");
assert.match(center, /const requestExpired = snapshotLoadState === "loading"[\s\S]*SNAPSHOT_REQUEST_TIMEOUT_MS/u, "reopening a stale loading panel must retry in place");
assert.match(center, /if \(snapshotLoadState === "error" \|\| requestExpired\)/u, "error and stale loading states must share the local retry path");
assert.match(center, /if \(disposed \|\| \(error instanceof DOMException && error\.name === "AbortError"\)\) return;/u, "late responses must remain fenced by the disposed guard");
assert.match(center, /if \(!preserveCurrentScope\) \{[\s\S]*setRecords\(\[\]\);/u, "only a scope change may clear visible records before loading");
assert.doesNotMatch(center, /setInterval\(/u, "recovery must not use an unbounded polling loop");

console.log(JSON.stringify({
  status: "passed",
  checks: [
    "notification requests have a bounded abort timeout",
    "Safari visibility/pageshow recovery retries at most once per request generation",
    "timeout/error and stale-loading reopen use the existing in-place retry path",
    "late responses remain fenced and failed refreshes do not masquerade as empty data",
  ],
}));
