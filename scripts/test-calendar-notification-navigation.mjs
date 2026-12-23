import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const baseUrl = process.env.CALENDAR_BASE_URL ?? "http://127.0.0.1:3015";
const targetId = process.env.CALENDAR_NAV_TARGET_ID ?? "calendar_bell_unread";
const targetDate = process.env.CALENDAR_NAV_TARGET_DATE ?? "2026-12-23";
const source = await readFile(new URL("../src/components/calendar-workspace.tsx", import.meta.url), "utf8");
const broadResponse = await fetch(`${baseUrl}/api/calendar?view=day&from=${targetDate}&to=2026-12-24&timezone=Asia%2FTokyo`);
assert.equal(broadResponse.status, 200, "calendar API must be available in the local test runtime");
const broadBody = await broadResponse.json();
const sameDayAppointments = broadBody.appointments.filter((appointment) => appointment.start.slice(0, 10) === targetDate);
assert.ok(sameDayAppointments.length >= 2, `fixture must contain at least two visible appointments on ${targetDate}`);

const exactResponse = await fetch(`${baseUrl}/api/calendar?view=day&from=${targetDate}&to=2026-12-24&timezone=Asia%2FTokyo&appointmentId=${targetId}`);
assert.equal(exactResponse.status, 200, "exact target lookup must remain readable for the root-cause contract");
const exactBody = await exactResponse.json();
assert.equal(exactBody.appointments.length, 1, "the current server contract proves appointmentId is an exact-id query");
assert.ok(exactBody.appointments.length < sameDayAppointments.length, "the fixture must expose the range-truncation difference");

const loadDataStart = source.indexOf("const loadData = useCallback");
const loadDataEnd = source.indexOf("useEffect(() => {", loadDataStart);
const loadDataSource = source.slice(loadDataStart, loadDataEnd);
assert.doesNotMatch(loadDataSource, /params\.set\("appointmentId"/, "normal range loading must not replace the range with an exact target query");

const openPendingStart = source.indexOf("async function openPendingResult");
const openPendingEnd = source.indexOf("function shiftCursor", openPendingStart);
const openPendingSource = source.slice(openPendingStart, openPendingEnd);
assert.match(source, /const targetRange = calendarFetchRangeFor\(exactAppointment\.start\.slice\(0, 10\), input\.view\)/, "target navigation must calculate a complete target range from the exact result");
assert.match(openPendingSource, /resolveCalendarTarget\(\{ appointmentId: item\.appointmentId/, "target navigation must confirm the target by exact id before loading its range");
assert.doesNotMatch(openPendingSource, /setData\(exactBody\)/, "the exact target response must never replace the calendar list");
assert.match(openPendingSource, /setData\(resolved\.body\)/, "target navigation must replace stale data only with the complete target range");

const initialNavigationGuard = "if (initialAppointmentId && !selected && navigationCoordinatorRef.current.initialTargetMayRetry())";
const initialNavigationStart = source.indexOf(initialNavigationGuard);
assert.notEqual(initialNavigationStart, -1, "initial deep-link navigation must be protected by initialTargetMayRetry()");
const initialNavigationEnd = source.indexOf("useEffect(() => subscribeToBrokerDeskNotificationNavigation", initialNavigationStart);
assert.notEqual(initialNavigationEnd, -1, "initial deep-link navigation block must have a stable end marker");
const initialNavigationSource = source.slice(initialNavigationStart, initialNavigationEnd);
assert.match(initialNavigationSource, /resolveCalendarTarget\(\{ appointmentId: initialAppointmentId/, "a deep link outside the initial date must recover by exact id before clearing navigation state");
assert.doesNotMatch(initialNavigationSource, /if \(!loading && data\) \{\s*clearCalendarNavigationTarget\(\);/u, "a missing target must not be cleared before exact recovery");

assert.match(source, /url\.searchParams\.delete\("appointmentId"\)/, "closing must consume the target id");
assert.match(source, /url\.searchParams\.delete\("pendingResult"\)/, "closing must consume the pending-result marker");
const closeDrawerStart = source.indexOf("function closeDrawer()");
const closeDrawerEnd = source.indexOf("\n  function closeFullEditor", closeDrawerStart);
assert.notEqual(closeDrawerStart, -1, "calendar workspace must define closeDrawer()");
assert.notEqual(closeDrawerEnd, -1, "closeDrawer() must have a stable end marker");
const closeDrawerSource = source.slice(closeDrawerStart, closeDrawerEnd);
assert.match(closeDrawerSource, /clearCalendarNavigationTarget\(\);/, "closing the appointment must clear only navigation state");
console.log(JSON.stringify({ targetId, targetDate, sameDayCount: sameDayAppointments.length, exactQueryCount: exactBody.appointments.length, status: "passed" }));
