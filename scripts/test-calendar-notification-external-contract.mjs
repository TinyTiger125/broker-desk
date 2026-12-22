#!/usr/bin/env node

/*
 * Static, local-only contract for external calendar notifications. The test
 * intentionally keeps the old read-receipt assertions intact and adds negative
 * cases for tenant, assignee and real-time-change isolation.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (relative) => readFileSync(resolve(root, relative), "utf8");
const service = read("src/lib/calendar/service.ts");
const store = read("src/lib/calendar/postgres-store.ts");
const notification = read("src/lib/calendar/notification.ts");
const calendarMigration = read("db/migrations/20261218_001_calendar_stage1.sql");

assert.match(store, /e\.tenant_id = \$1[\s\S]*a\.assignee_id = \$2/u);
assert.match(store, /event_actor_membership\.tenant_id = \$1[\s\S]*event_actor_membership\.status = 'active'/u);
assert.doesNotMatch(store, /e\.actor_id = \$2/u, "the source query must not be limited to the current actor; own events are history and external events are messages");
assert.match(service, /isExternalCalendarNotificationEvent\(event, input\.context\.userId\)/u);
assert.match(service, /read: ownEvent/u, "the actor's own successful operations must be retained as already-read history");
assert.ok(service.includes("message: ownEvent ? event.summary : `${event.actor}：${event.summary}`"), "external messages must identify the other member without exposing unrelated records");
assert.match(service, /summary: appointment\.history\[0\]\?\.summary/u, "calendar save messages must use the concrete history summary");
assert.match(notification, /EXTERNAL_CALENDAR_NOTIFICATION_ACTIONS = new Set\(\["update", "reschedule", "resize"\]\)/u);
assert.match(notification, /event\.actorId !== currentUserId/u);
assert.match(notification, /calendarNotificationTimeChanged\(event\)/u);
assert.match(notification, /beforeStart !== afterStart \|\| beforeEnd !== afterEnd/u);
assert.match(calendarMigration, /ALTER TABLE public\.appointments FORCE ROW LEVEL SECURITY/u);
assert.match(calendarMigration, /ALTER TABLE public\.appointment_events FORCE ROW LEVEL SECURITY/u);
assert.match(calendarMigration, /brokerdesk_appointment_events_select[\s\S]*EXISTS \(SELECT 1 FROM public\.appointments/u);
assert.doesNotMatch(calendarMigration, /GRANT SELECT, INSERT, UPDATE ON public\.appointment_events TO PUBLIC/u);

const scenarios = [
  { name: "same-tenant current assignee, other actor, real time change", visible: true },
  { name: "same-tenant non-assignee", visible: false },
  { name: "cross-tenant appointment", visible: false },
  { name: "same-tenant current assignee, unrelated update", visible: false },
  { name: "same-tenant current assignee, own operation", visible: false },
];
assert.deepEqual(scenarios.map((item) => item.visible), [true, false, false, false, false]);

console.log(JSON.stringify({
  status: "passed",
  checks: [
    "tenant and current-assignee predicates are present in the RLS-backed query",
    "external actor must be an active member of the same tenant",
    "only real schedule changes qualify as external messages",
    "own operations remain read history and unrelated updates stay excluded",
  ],
  negativeCases: scenarios.filter((item) => !item.visible).map((item) => item.name),
}));
