import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const route = read("src/app/api/calendar/notifications/route.ts");
const service = read("src/lib/calendar/service.ts");
const store = read("src/lib/calendar/postgres-store.ts");
const center = read("src/components/notification-center.tsx");
const workspace = read("src/components/calendar-workspace.tsx");
const page = read("src/app/calendar/page.tsx");
const nav = read("src/components/app-nav.tsx");
const migration = read("db/migrations/20261221_001_calendar_notification_reads.sql");

assert.match(route, /export async function GET\(\)/u);
assert.match(route, /export async function POST\(request: Request\)/u);
assert.match(route, /action === "read_all"/u);
assert.match(route, /notificationId: candidate\.notificationId/u);

assert.match(service, /visibleRecords\.map\(\(record\) => record\.id\)/u);
assert.match(service, /read: readIds\.has\(record\.id\)/u);
assert.match(service, /notification_not_found/u);
assert.match(service, /request\.action === "read_all"/u);
const markStart = service.indexOf("export async function markCalendarNotificationsRead");
const markEnd = service.indexOf("async function relationAccess", markStart);
const markBlock = service.slice(markStart, markEnd);
assert.doesNotMatch(markBlock, /updateAppointment\(/u, "read mutations must not complete or update appointments");

assert.match(store, /tenant_id = \$1[\s\S]*user_id = \$2/u);
assert.match(store, /ON CONFLICT \(tenant_id, user_id, notification_id\) DO NOTHING/u);

assert.doesNotMatch(center, /notification-read|localStorage\.(?:getItem|setItem|removeItem)/u, "notification read state must not use browser storage");
assert.match(center, /body: JSON\.stringify\(\{ action: "read", notificationId: record\.id \}\)/u);
assert.match(center, /body: JSON\.stringify\(\{ action: "read_all" \}\)/u);
assert.match(center, /record\.source === "pending-result"/u);

assert.match(page, /\[session\.tenant\.id, session\.user\.id\]\.join\(":"\)/u);
assert.match(nav, /const notificationScopeKey = tenantSession/u);
assert.match(nav, /\[tenantSession\.tenant\.id, tenantSession\.user\.id\]\.join\(":"\)/u);

assert.match(workspace, /calendarReminderId\(appointmentId: string, start: string, end: string, reminderMinutes: number\)/u);
assert.match(workspace, /calendar:reminder:\$\{appointmentId\}:\$\{start\}:\$\{end\}:\$\{reminderMinutes\}/u);
assert.match(workspace, /id: `calendar:event:\$\{result\.operationId\}`/u);

assert.match(migration, /PRIMARY KEY \(tenant_id, user_id, notification_id\)/u);
assert.match(migration, /ENABLE ROW LEVEL SECURITY/u);
assert.match(migration, /FORCE ROW LEVEL SECURITY/u);
assert.match(migration, /can_access_tenant\(tenant_id\)/u);
assert.match(migration, /user_id = brokerdesk_private\.current_user_id\(\)/u);
assert.match(migration, /GRANT SELECT, INSERT ON public\.calendar_notification_reads TO brokerdesk_runtime/u);

console.log("calendar notification read contract: passed");
