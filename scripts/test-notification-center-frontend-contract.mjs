#!/usr/bin/env node

/*
 * Local static contract for the notification-center front end.
 * It deliberately avoids starting a server: the back end owns the loopback
 * demo and this test only protects the browser-facing split between pending
 * work, unread messages, navigation and read receipts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (relative) => readFileSync(resolve(root, relative), "utf8");

const center = read("src/components/notification-center.tsx");
const events = read("src/components/notification-events.ts");
const styles = read("src/components/notification-center.module.css");
const calendar = read("src/components/calendar-workspace.tsx");
const page = read("src/app/calendar/page.tsx");

assert.match(events, /read: event\.read,/u, "event records must preserve the raw read state");
assert.doesNotMatch(events, /read: event\.kind === "success"/u, "success must not imply read");
assert.match(events, /only an explicit false is an unread signal/u, "missing read must remain unknown");
assert.match(center, /const attention = scopedRecords\.filter\(\(record\) => record\.source === "pending-result"\)/u);
assert.match(center, /const recent = scopedRecords\.filter\(\(record\) => record\.source !== "pending-result"\)/u);
assert.match(center, /const unreadMessages = recent\.filter\(\(record\) => record\.read === false\)/u);
assert.doesNotMatch(center, /const unreadMessages = recent\.filter\(\(record\) => !record\.read\)/u, "missing read must not become unread");
assert.match(center, /type SnapshotLoadState = "loading" \| "ready" \| "error"/u, "notification fetch needs explicit load states");
assert.match(center, /useState<SnapshotLoadState>\("loading"\)/u, "the first render must be loading, not empty");
assert.match(center, /snapshotRetryToken/u, "notification fetch must have a retry generation");
assert.match(center, /setSnapshotLoadState\("ready"\)/u, "only a valid response or explicit disabled state may become ready");
assert.match(center, /setSnapshotLoadState\("error"\)/u, "fetch failure must have a distinct error state");
assert.match(center, /setSnapshotLoadState\("loading"\);[\s\S]*snapshotRetryToken/u, "retries must return to loading before replacing data");
assert.match(center, /setRecords\(\[\]\);\n\s*setCollapsingAttention\(\[\]\);\n\s*setRestoredScopeKey\(null\)/u, "scope changes must clear the visible scope before loading");
assert.doesNotMatch(center, /setRecords\(\[\]\);\n\s*seenKeysRef\.current\.clear\(\);\n\s*setSnapshotLoadState\("error"\)/u, "failed refresh must retain existing records");
assert.match(center, /aria-busy=\{snapshotLoadState === "loading"\}/u, "loading must be exposed to assistive technology");
assert.match(center, /data-notification-state=\{snapshotLoadState\}/u, "the panel must expose the fetch state for regression checks");
assert.match(center, /className=\{styles\.loadingSkeleton\}/u, "loading needs a lightweight skeleton");
assert.match(center, /onClick=\{retrySnapshot\}/u, "fetch failure must provide a retry action");
assert.match(center, /const retryDisabled = snapshotLoadState === "loading"/u, "retry must be protected against repeated clicks");
assert.match(center, /disabled=\{retryDisabled\}/u, "retry must be disabled while the request is active");
assert.match(center, /retryFocusPendingRef\.current = document\.activeElement === retryButtonRef\.current/u, "retry must remember keyboard focus before replacing its button");
assert.match(center, /loadStatusRef\.current\?\.focus\(\)/u, "loading replacement must receive focus when retry was keyboard-initiated");
assert.match(center, /tabIndex=\{-1\}/u, "loading status must be focusable without entering the tab order");
assert.match(center, /snapshotLoadState === "ready" \? <p className=\{styles\.empty\}>/u, "empty state is allowed only after ready");
assert.match(center, /next\.read === false\) \{\n        triggerBellMotion\(\);/u, "missing read must not trigger unread bell motion");
assert.match(center, /record\.actorName\?\.trim\(\)/u, "external messages should have clear local-language copy");
assert.match(center, /action: \{ id: "open", label: copyFor\(locale\)\.resultAction \}/u);
assert.match(center, /intent: "pending-result"/u);
assert.match(events, /target\.intent === "pending-result"\) params\.set\("pendingResult", "1"\)/u);

assert.match(center, /body: JSON\.stringify\(\{ action: "read", notificationId: record\.id \}\)/u);
assert.match(center, /body: JSON\.stringify\(\{ action: "read_all" \}\)/u);
assert.match(center, /keepalive: true/u);
assert.match(center, /if \(record\.source === "pending-result" \|\| record\.read !== false\) return/u);
assert.match(center, /props\.moduleStatus === "enabled" && slot/u);
assert.match(center, /data-unread=\{unread \? "true" : undefined\}/u);
assert.match(center, /\{copy\.unread\}/u);

assert.match(calendar, /read: true,/u, "successful local calendar saves must enter history as read");
assert.match(calendar, /calendarSaveCopy\(locale, type\)/u);
assert.match(calendar, /予定の日時を変更しました。/u);
assert.match(calendar, /setReloadToken\(\(value\) => value \+ 1\)/u, "successful commands must refresh pending results");
assert.match(calendar, /emitCalendarSaveError\(type, expectedVersion, commandId, effectiveIdempotencyKey\)/u, "failed saves must retain a retry path");
assert.doesNotMatch(calendar, /title: locale === "ja" \? "予定"/u, "save events must not use the generic title");
assert.doesNotMatch(center, /[×✕✖]/u, "close controls must use an icon element, not a glyph");
assert.match(center, /function CloseIcon\(\)/u);
assert.match(center, /function StatusIcon\(/u);
assert.match(styles, /transition: background-color 160ms ease/u);
assert.match(styles, /\.loadStatus\[data-state="error"\]/u);
assert.match(styles, /@keyframes notification-skeleton/u);
assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/u);
assert.match(styles, /max-width: calc\(100vw - 1rem\)/u);
assert.match(page, /initialPendingResult=\{params\.pendingResult === "1"\}/u);

console.log(JSON.stringify({
  status: "passed",
  checks: [
    "pending results and unread messages stay on separate signals",
    "read and read_all use the existing server contract with keepalive",
    "calendar result navigation carries pendingResult intent",
    "successful local saves are explicit read history with concrete copy",
    "disabled calendar, reduced motion and narrow-screen safeguards are present",
  ],
}));
