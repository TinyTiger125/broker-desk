import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const readSource = (relativePath) => fs.readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

function loadCalendarReadModule() {
  const source = readSource("src/components/calendar-read.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    AbortController,
    DOMException,
    setTimeout,
    clearTimeout,
    fetch: async () => { throw new Error("fetch stub not configured"); },
  };
  vm.runInNewContext(compiled, context, { filename: "calendar-read.ts" });
  return { api: module.exports, context };
}

function loadCalendarNavigationModule() {
  const source = readSource("src/components/calendar-navigation.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const context = { module, exports: module.exports, AbortController };
  vm.runInNewContext(compiled, context, { filename: "calendar-navigation.ts" });
  return module.exports;
}

const { api, context } = loadCalendarReadModule();
const { CalendarReadTimeoutError, fetchCalendarJson } = api;
const { CalendarNavigationCoordinator } = loadCalendarNavigationModule();

async function assertTimeout(label, fetchStub) {
  context.fetch = fetchStub;
  await assert.rejects(
    fetchCalendarJson("/api/calendar", {}, 20),
    (error) => error instanceof CalendarReadTimeoutError,
    `${label}: expected a bounded timeout`,
  );
}

await assertTimeout("hanging headers", async () => new Promise(() => {}));

let bodySignal;
await assertTimeout("hanging response body", async (_input, init) => {
  bodySignal = init.signal;
  return { json: async () => new Promise(() => {}) };
});
assert.equal(bodySignal.aborted, true, "response-body timeout must abort the request signal");

const upstream = new AbortController();
context.fetch = async (_input, init) => new Promise((_, reject) => {
  init.signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")), { once: true });
});
const cancelled = fetchCalendarJson("/api/calendar", { signal: upstream.signal }, 1000);
upstream.abort();
await assert.rejects(cancelled, (error) => error instanceof DOMException && error.name === "AbortError", "caller cancellation must remain cancellation");

context.fetch = async () => ({ ok: true, json: async () => ({ appointments: [] }) });
const successful = await fetchCalendarJson("/api/calendar", {}, 1000);
assert.deepEqual(successful.body, { appointments: [] }, "fast valid response must pass through");

const navigation = new CalendarNavigationCoordinator();
const staleTarget = navigation.start();
const staleTargetCommit = new Promise((resolve) => {
  setTimeout(() => resolve(navigation.isCurrent(staleTarget)), 25);
});
await new Promise((resolve) => setTimeout(() => {
  navigation.invalidate();
  resolve();
}, 5));
assert.equal(staleTarget.controller.signal.aborted, true, "date intent must abort the active target request");
assert.equal(await staleTargetCommit, false, "stale target completion must lose the race to a later date intent");
const freshTarget = navigation.start();
assert.equal(navigation.isCurrent(freshTarget), true, "the next target request must remain current");
const initialTarget = navigation.start();
navigation.abandonUserNavigation();
assert.equal(navigation.initialTargetMayRetry(), false, "a later date intent must abandon the initial URL target");
assert.equal(navigation.isCurrent(initialTarget), false, "the abandoned initial target must not commit after date intent");
const retryableInitial = new CalendarNavigationCoordinator();
retryableInitial.start();
assert.equal(retryableInitial.initialTargetMayRetry(), true, "an untouched initial target may still be manually retried");

const workspace = readSource("src/components/calendar-workspace.tsx");
const page = readSource("src/app/calendar/page.tsx");
const loading = readSource("src/app/loading.tsx");
const layout = readSource("src/app/layout.tsx");
const loadingRecovery = readSource("src/components/calendar-loading-recovery.tsx");
assert.match(workspace, /fetchCalendarJson/, "calendar body reads must use the bounded reader");
assert.match(workspace, /loadSequenceRef/, "calendar loads must reject stale completion");
assert.match(workspace, /setRetryMode\("calendar"\)/, "body read failure must expose a retry state");
assert.match(workspace, /data-calendar-gate="unknown"/, "unknown precheck state must render a no-data gate");
assert.match(page, /requireCalendarTenantSession/, "page must retain its permission guard");
assert.match(page, /getCalendarModuleState/, "page must retain its module-state guard");
assert.match(page, /const session = await requireCalendarTenantSession\(\{ permission: "record\.read" \}\)/, "page must keep the strict permission precheck");
assert.doesNotMatch(page, /Promise\.race|CALENDAR_PAGE_PRECHECK_TIMEOUT/, "page precheck must not leave a detached Promise.race");
assert.match(workspace, /CalendarNavigationCoordinator/, "calendar navigation must use a shared stale-request coordinator");
assert.match(workspace, /invalidateNavigationRequest\(\)/, "date/view intent must invalidate target navigation");
assert.match(workspace, /initialTargetMayRetry\(\)/, "manual retry must distinguish an abandoned initial URL target");
assert.match(workspace, /if \(initialAppointmentId && !navigationCoordinatorRef\.current\.initialTargetMayRetry\(\)\) return;/, "an abandoned initial URL target must not re-consume a matching appointment from a later date range");
assert.match(workspace, /if \(initialAppointmentId && !selected && navigationCoordinatorRef\.current\.initialTargetMayRetry\(\)\)/, "initial URL resolution must not restart after a later date intent");
assert.match(workspace, /function navigateToCursor\(nextCursor: string\)[\s\S]*clearCalendarNavigationTarget\(\);[\s\S]*syncCalendarUrl\(nextCursor, view\)/, "date intent must clear the old URL target before retry fallback");
assert.match(workspace, /function changeView\(nextView: CalendarView\)[\s\S]*clearCalendarNavigationTarget\(\);[\s\S]*syncCalendarUrl\(cursor, nextView\)/, "view intent must clear the old URL target before retry fallback");
assert.doesNotMatch(workspace, /navigationSequenceRef|navigationAbortRef/, "legacy split navigation refs must be removed");
assert.doesNotMatch(loading, /CalendarLoadingRecovery/, "global loading must not own the calendar recovery guard");
assert.match(layout, /CalendarLoadingRecovery/, "stable root layout must mount the calendar recovery guard");
assert.match(workspace, /data-calendar-workspace-root/, "calendar workspace must expose a root marker");
assert.match(workspace, /root\.dataset\.calendarWorkspace = \"mounted\"/, "calendar workspace must mark itself only after client mount");
assert.match(loadingRecovery, /CALENDAR_LOADING_RECOVERY_TIMEOUT_MS/, "calendar recovery must have a finite deadline");
assert.match(loadingRecovery, /usePathname|useSearchParams|useRouter/, "recovery must run from the stable client shell");
assert.match(loadingRecovery, /calendarLoadingVisible/, "recovery must require a visible calendar loading state");
assert.match(loadingRecovery, /focusedUserInput/, "recovery must protect focused user input");
assert.match(loadingRecovery, /MutationObserver/, "recovery must detect a streamed loading shell independently of the page client");
assert.match(loadingRecovery, /router\.replace\(markRecoveryAttempt\(\)/, "automatic recovery must use client-side route replacement");
assert.match(loadingRecovery, /router\.replace\(href, \{ scroll: false \}\)/, "manual recovery must use client-side route replacement");
assert.match(loadingRecovery, /recoveryAttemptKeyRef/, "recovery budget must be owned by the current page runtime");
assert.match(loadingRecovery, /recoveryAttemptKeyRef\.current === currentKey/, "a full reload must not inherit the previous page's automatic-attempt budget");
assert.match(loadingRecovery, /searchParams\.delete\("calendarRecovery"\)/, "successful mount must remove only the internal recovery marker");
assert.match(loadingRecovery, /window\.history\.replaceState/, "recovery marker cleanup must not trigger a second route navigation");
assert.doesNotMatch(loadingRecovery, /const alreadyRetried = searchParams\.has\("calendarRecovery"\)/, "the URL marker alone must not consume a fresh page-load recovery budget");
assert.match(loadingRecovery, /router\.replace\(\"\/\"/, "recovery must provide a client-side safe exit");
assert.match(loadingRecovery, /alreadyRetried|automaticAttemptRef/, "automatic recovery must be one-shot and non-looping");
assert.doesNotMatch(loadingRecovery, /window\.location\.(assign|replace|reload)|location\.reload/, "recovery must not use full-page navigation");
assert.doesNotMatch(loadingRecovery, /<script|dangerouslySetInnerHTML/, "recovery must not use an inline script");
assert.doesNotMatch(loadingRecovery, /fetch\(|XMLHttpRequest|\.post\(/, "recovery must not fetch data or replay writes");
assert.match(workspace, /if \(moduleState === "unknown"\) \{/, "unknown module state must render a fail-closed gate even when stale data exists");
assert.doesNotMatch(workspace, /moduleState === "unknown" && !data/, "unknown state must not conditionally expose the business surface based on stale data");
assert.doesNotMatch(workspace, /moduleState === "unknown" && Boolean\(data\)/, "unknown state must not be promoted to enabled by stale data");
assert.match(workspace, /if \(moduleState !== "enabled" \|\| disabled\)/, "unknown state must not start calendar reads");
assert.match(workspace, /\{error \? <div className=\{`\$\{styles\.message\} \$\{styles\.errorMessage\}`\} role="alert">/, "read errors must render an alert independently of existing calendar data");
assert.match(workspace, /retryMode === "calendar"/, "read errors with existing data must keep an in-place retry action");
const initialRetryBlock = workspace.match(/if \(retryMode === "target" && target\?\.mode === "initial"[\s\S]*?setReloadToken\(\(value\) => value \+ 1\);/);
assert.ok(initialRetryBlock, "initial target retry branch must remain present");
assert.match(initialRetryBlock[0], /initialTargetResolutionRef\.current = null;[\s\S]*initialOpenHandledRef\.current = false;/, "initial target retry must reopen the target after a failed first attempt");
const initialResolutionSuccess = workspace.match(/const targetDate = resolved\.appointment\.start\.slice\(0, 10\);[\s\S]*?setRetryMode\(null\);/);
assert.ok(initialResolutionSuccess, "initial target resolution success branch must remain present");
assert.doesNotMatch(initialResolutionSuccess[0], /consumeInitialTarget\(\)/, "successful target resolution must not consume the URL target before the appointment is mounted");
const initialOpenBlock = workspace.match(/if \(initialAppointmentId && !initialOpenHandledRef\.current\)[\s\S]*?if \(initialPendingResult\) setFullEditorOpen\(true\);/);
assert.ok(initialOpenBlock, "initial target DOM-open branch must remain present");
assert.match(initialOpenBlock[0], /openAppointment\(selected, \{ element: anchor \}\);[\s\S]*initialOpenHandledRef\.current = true;[\s\S]*consumeInitialTarget\(\);[\s\S]*clearCalendarNavigationTarget\(\);/, "the target must be consumed and removed from the URL only after openAppointment");
for (const locale of ["ja", "zh", "ko"]) assert.match(loadingRecovery, new RegExp(`${locale}:`), `${locale} recovery copy must remain present`);
console.log(JSON.stringify({
  status: "passed",
  checks: [
    "hanging headers time out and abort",
    "hanging response body time out and abort",
    "caller cancellation remains AbortError",
    "fast valid response passes through",
    "permission and module guards remain present",
    "stale target completion loses a real timed race after date intent",
    "manual retry cannot re-consume an abandoned initial URL target",
    "initial target retry reopens the target after a failed first attempt",
    "stale-load and visible-retry contracts are present",
    "layout-guarded calendar recovery is bounded, localized, one-shot, input-safe and read/write inert",
  ],
}));
