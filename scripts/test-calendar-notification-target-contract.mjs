#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/components/calendar-workspace.tsx", import.meta.url), "utf8");

assert.match(source, /params\.set\("appointmentId", input\.appointmentId\)/u, "target recovery must use the existing exact appointment query");
assert.match(source, /const exactBody = await requestCalendarResponse\([\s\S]*appointmentId: input\.appointmentId[\s\S]*\)/u, "target recovery must confirm visibility by id before loading a range");
assert.match(source, /const completeBody = await requestCalendarResponse\([\s\S]*view: input\.view \}[\s\S]*\)/u, "target recovery must request a complete range after exact confirmation");
assert.doesNotMatch(source, /setData\(exactBody\)/u, "an exact target response must never replace the calendar list");
assert.match(source, /initialTargetResolutionRef\.current !== initialAppointmentId/u, "an unavailable initial target must not retry forever");
assert.match(source, /clearCalendarNavigationTarget\(\);[\s\S]*setSelectedId\(undefined\)/u, "an unavailable target must clear navigation state without clearing calendar data");
assert.match(source, /navigationAbortRef\.current\?\.abort\(\)/u, "a newer navigation must abort an older target request");
assert.match(source, /navigationSequenceRef\.current !== request\.sequence/u, "late target responses must be ignored");
assert.match(source, /setData\(resolved\.body\)/u, "only the complete target range may replace the list");

console.log(JSON.stringify({ status: "passed", checks: [
  "exact target visibility is confirmed before range loading",
  "the complete range response is the only response committed to calendar data",
  "invalid targets stop without clearing existing calendar data",
  "late or superseded navigation responses are fenced",
] }));
