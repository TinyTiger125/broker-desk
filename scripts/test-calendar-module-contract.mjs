#!/usr/bin/env node
/*
 * Calendar module BE contract check.
 *
 * This is intentionally source-level: it cannot prove the running service or
 * database state. The PostgreSQL behavior probe is a separate script and
 * requires an explicitly isolated database.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const read = (relative) => readFileSync(resolve(root, relative), "utf8");
const migration = read("db/migrations/20261219_001_calendar_module_enablement.sql");
const moduleState = read("src/lib/calendar/module-state.ts");
const memory = read("src/lib/data.memory.ts");
const postgres = read("src/lib/data.postgres.ts");
const data = read("src/lib/data.ts");
const actions = read("src/app/actions.ts");
const service = read("src/lib/calendar/service.ts");
const route = read("src/app/api/calendar/route.ts");
const commandsRoute = read("src/app/api/calendar/commands/route.ts");
const accountPage = read("src/app/platform/accounts/page.tsx");

assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.tenant_module_states\b/u);
assert.match(migration, /module_key TEXT NOT NULL CHECK \(module_key = 'calendar'\)/u);
assert.match(migration, /enabled BOOLEAN NOT NULL DEFAULT TRUE/u);
assert.match(migration, /version INTEGER NOT NULL DEFAULT 1/u);
assert.match(migration, /PRIMARY KEY \(tenant_id, module_key\)/u);
assert.match(migration, /calendar_module_platform_owner/u);
assert.match(migration, /get_calendar_module_state/u);
assert.match(migration, /get_calendar_module_disable_summary/u);
assert.match(migration, /set_calendar_module_state/u);
assert.match(migration, /active_appointment_count INTEGER/u);
assert.match(migration, /pending_result_count INTEGER/u);
assert.match(migration, /scheduled_reminder_count INTEGER/u);
assert.match(migration, /INSERT INTO public\.audit_logs/u);
assert.doesNotMatch(migration, /DELETE FROM public\.(appointments|appointment_events|appointment_idempotency)/u);
assert.doesNotMatch(migration, /DROP TABLE/u);
assert.match(migration, /REVOKE ALL ON public\.tenant_module_states FROM PUBLIC/u);
assert.match(migration, /GRANT EXECUTE ON FUNCTION brokerdesk_private\.set_calendar_module_state/u);

for (const symbol of [
  "CALENDAR_MODULE_KEY",
  "CalendarModuleStateError",
  "getCalendarModuleState",
  "getCalendarModuleDisableSummary",
  "setCalendarModuleState",
  "assertCalendarModuleEnabled",
]) assert.match(moduleState, new RegExp(symbol, "u"));
assert.match(memory, /export type SetCalendarModuleStateResult = \{[\s\S]*?ok: true;/u);
assert.match(memory, /return \{ ok: true, state:/u);
assert.match(postgres, /return \{\s*ok: true,\s*state,/u);
for (const symbol of ["getCalendarModuleState", "getCalendarModuleDisableSummary", "setCalendarModuleState"]) {
  assert.match(memory, new RegExp(`export async function ${symbol}`, "u"));
  assert.match(postgres, new RegExp(`export async function ${symbol}`, "u"));
  assert.match(data, new RegExp(`export const ${symbol}`, "u"));
}

const actionInput = actions.match(/export type CalendarModuleActionInput = \{([\s\S]*?)\n\};/u)?.[1] ?? "";
assert.match(actions, /export async function setCalendarModuleStateAction\(input: CalendarModuleActionInput\)/u);
assert.match(actionInput, /tenantId: string/u);
assert.match(actionInput, /action: CalendarModuleStateAction/u);
assert.match(actionInput, /expectedVersion: number/u);
assert.doesNotMatch(actionInput, /actorUserId/u, "the browser/client action input must not carry actorUserId");
assert.match(actions, /requirePlatformOwnerSession\(\)/u);
assert.match(actions, /actorUserId: session\.user\.id/u);
assert.match(accountPage, /calendarModuleAction=\{setCalendarModuleStateAction\}/u);

const listGuard = service.indexOf("await requireCalendarModuleEnabled(input.context.tenantId);");
const listResources = service.indexOf("const resourcesValue = await resources(input.context);");
const commandGuard = service.indexOf("await requireCalendarModuleEnabled(input.context.tenantId);", listGuard + 1);
const commandValidation = service.indexOf("const command = input.command;", commandGuard);
assert.ok(listGuard >= 0 && listGuard < listResources, "calendar GET must guard before resource reads");
assert.ok(commandGuard >= 0 && commandGuard < commandValidation, "calendar command POST must guard before command processing");

assert.match(service, /new CalendarServiceError\("calendar_disabled", "业务日历已停用。", 403\)/u);
assert.match(route, /ok: false, error: error\.message, code: error\.code/u);
assert.match(commandsRoute, /export const POST = calendarPost/u);

console.log(JSON.stringify({
  status: "passed",
  scope: "calendar-module-be",
  checks: [
    "tenant-scoped default-enabled state",
    "platform-owner server action without client actor and account-page binding",
    "disable summary without private record fields",
    "server guard before calendar reads and writes",
    "stable disabled error JSON path",
    "audit-preserving state transition",
  ],
}));
