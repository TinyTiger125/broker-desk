import { createHash, randomUUID } from "node:crypto";
import {
  addTokyoWallClockDays, isTokyoWallClock, nowTokyoWallClock, todayTokyoWallClock,
  wallClockDurationMinutes, wallClockMinutes,
} from "@/lib/calendar/time";
import {
  CALENDAR_COMMANDS, CALENDAR_KINDS, CALENDAR_STATUSES,
  type CalendarAppointment, type CalendarAppointmentFields, type CalendarCommandRequest,
  type CalendarCommandResult, type CalendarCommandSuccess, type CalendarCommandSource, type CalendarFeedbackPayload,
  type CalendarFollowUpPayload, type CalendarHistoryEntry, type CalendarKind, type CalendarListResponse,
  type CalendarNotificationReadRequest, type CalendarNotificationSnapshot,
  type CalendarOption, type CalendarPendingResult, type CalendarReschedulePayload, type CalendarStatus,
} from "@/lib/calendar/contract";
import { isExternalCalendarNotificationEvent } from "@/lib/calendar/notification";
import {
  appendFollowUpInTransaction, findIdempotency, insertAppointment,
  insertCalendarNotificationReads, insertEvent, insertIdempotency, listAppointments, listCalendarNotificationEvents, listCalendarNotificationReadIds, listCalendarPendingAppointments, listCalendarReminderAppointments, loadActiveAppointments, loadAppointment, loadConflictAppointments,
  updateAppointment, withCalendarRead, withCalendarTransaction,
} from "@/lib/calendar/postgres-store";
import {
  getTenantMembershipWithClient, getUserByIdWithClient, listBrokerageCasesForContext, listClientsForContext, listPropertiesForContext,
  resolveCaseVisibilityForContextWithClient, resolveClientVisibilityForContextWithClient,
  resolvePropertyVisibilityForContextWithClient,
} from "@/lib/data";
import type { PoolClient } from "pg";
import { capabilityHasTenantPermission } from "@/lib/tenant-permissions";
import { getTenantCapability, type TenantSession } from "@/lib/tenant-session";
import type { RequestContext, VisibilityResolution } from "@/lib/visibility-resolver";
import { CalendarStoreError } from "@/lib/calendar/postgres-store";
import { assertCalendarModuleEnabled, CalendarModuleStateError } from "@/lib/calendar/module-state";

const ACTIVE_STATUSES = new Set<CalendarStatus>(["tentative", "confirmed", "ongoing"]);
const MIN_DURATION_MINUTES = 5;
const MAX_DURATION_MINUTES = 12 * 60;
const TRAVEL_WARNING_MINUTES = 30;
const CALENDAR_NOTIFICATION_ACTIONS = ["create", "update", "reschedule", "resize"] as const;
const CALENDAR_NOTIFICATION_HISTORY_LIMIT = 50;
const CALENDAR_NOTIFICATION_REMINDER_LIMIT = 50;
const KIND_LABELS: Record<CalendarKind, string> = {
  viewing: "内见", visit: "来店", online: "オンライン面談", call: "電話", disclosure: "重要事項説明",
  signing: "契約", keys: "引き渡し", inspection: "現地対応", internal: "社内予定", other: "その他",
};

export class CalendarServiceError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 422, public readonly suggestions?: string[]) {
    super(message); this.name = "CalendarServiceError";
  }
}

type CalendarRequest = { session: TenantSession; context: RequestContext };
type ResourceBundle = {
  clients: CalendarOption[]; properties: CalendarOption[]; cases: CalendarOption[];
  clientLabels: Map<string, string>; propertyLabels: Map<string, string>; caseLabels: Map<string, string>;
};

async function requireCalendarModuleEnabled(tenantId: string): Promise<void> {
  try {
    await assertCalendarModuleEnabled(tenantId);
  } catch (error) {
    if (error instanceof CalendarModuleStateError && error.code === "calendar_disabled") {
      throw new CalendarServiceError("calendar_disabled", "业务日历已停用。", 403);
    }
    throw error;
  }
}

function normalizeId(value: unknown, label: string, required = false): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (required) throw new CalendarServiceError("invalid_input", `${label} 必须填写。`);
    return undefined;
  }
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 200) throw new CalendarServiceError("invalid_input", `${label} 无效。`);
  return value.trim();
}
function normalizeText(value: unknown, label: string, max: number, fallback = ""): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" || value.length > max) throw new CalendarServiceError("invalid_input", `${label} 无效。`);
  return value.trim();
}
function normalizeReminder(value: unknown): number {
  if (value === undefined) return 30;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 10080) throw new CalendarServiceError("invalid_input", "提前提醒时间无效。");
  return n;
}
function normalizeWallClock(value: unknown, label: string): string {
  if (!isTokyoWallClock(value)) throw new CalendarServiceError("invalid_input", `${label} 必须是东京时间 YYYY-MM-DDTHH:mm。`);
  return value;
}
function normalizeTimeRange(startValue: unknown, endValue: unknown): { start: string; end: string } {
  const start = normalizeWallClock(startValue, "开始时间");
  const end = normalizeWallClock(endValue, "结束时间");
  const minutes = wallClockDurationMinutes(start, end);
  if (minutes < MIN_DURATION_MINUTES || minutes > MAX_DURATION_MINUTES) throw new CalendarServiceError("invalid_time_range", "结束时间必须晚于开始时间，且时长为 5 分钟至 12 小时。");
  return { start, end };
}
function propertyIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 30) throw new CalendarServiceError("invalid_input", "物件分站无效。");
  const ids = value.map((item) => normalizeId(item, "物件分站", true)!);
  if (new Set(ids).size !== ids.length) throw new CalendarServiceError("invalid_input", "物件分站不能重复。");
  return ids;
}
function normalizeFields(payload: unknown, current?: CalendarAppointment): CalendarAppointmentFields {
  const input = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const time = normalizeTimeRange(input.start ?? current?.start, input.end ?? current?.end);
  const kind = input.kind ?? current?.kind;
  if (typeof kind !== "string" || !(CALENDAR_KINDS as readonly string[]).includes(kind)) throw new CalendarServiceError("invalid_input", "预约类型无效。");
  if (input.status !== undefined && (input.status !== "tentative")) throw new CalendarServiceError("invalid_status_change", "状态必须通过专用动作接口变更。");
  return {
    kind: kind as CalendarKind, start: time.start, end: time.end,
    clientId: normalizeId(input.clientId ?? current?.clientId, "客户"),
    caseId: normalizeId(input.caseId ?? current?.caseId, "案件"),
    propertyIds: input.propertyIds === undefined ? current?.propertyIds ?? [] : propertyIds(input.propertyIds),
    location: normalizeText(input.location ?? current?.location, "集合地点", 500),
    note: normalizeText(input.note ?? current?.note, "备注", 5000),
    reminderMinutes: normalizeReminder(input.reminderMinutes ?? current?.reminderMinutes),
    assigneeId: normalizeId(input.assigneeId ?? current?.assigneeId, "负责人", true)!,
  };
}
function snapshot(appointment: CalendarAppointment | null): Record<string, unknown> | null {
  if (!appointment) return null;
  return { id: appointment.id, version: appointment.version, kind: appointment.kind, start: appointment.start, end: appointment.end,
    clientId: appointment.clientId, caseId: appointment.caseId, propertyIds: [...appointment.propertyIds], location: appointment.location,
    note: appointment.note, assigneeId: appointment.assigneeId, status: appointment.status, reminderMinutes: appointment.reminderMinutes,
    proposal: appointment.proposal, feedback: appointment.feedback, followUpId: appointment.followUpId };
}
function addHistory(appointment: CalendarAppointment, input: { operationId: string; actorId: string; actorName: string; action: string; summary: string; before: Record<string, unknown> | null }): void {
  const item: CalendarHistoryEntry = { id: `cal_evt_${randomUUID()}`, operationId: input.operationId, at: nowTokyoWallClock(), actor: input.actorName, actorId: input.actorId, action: input.action, summary: input.summary, before: input.before, after: snapshot(appointment) };
  appointment.history = [item, ...appointment.history].slice(0, 100);
}
function publicAppointment(appointment: CalendarAppointment, canWrite: boolean): CalendarAppointment {
  return { ...appointment, propertyIds: [...appointment.propertyIds], history: [...appointment.history], can: { read: true, write: canWrite } };
}
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
}
function payloadHash(value: unknown): string { return createHash("sha256").update(stableJson(value), "utf8").digest("hex"); }
function active(appointment: CalendarAppointment): boolean { return ACTIVE_STATUSES.has(appointment.status); }
function overlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean { return wallClockMinutes(aStart) < wallClockMinutes(bEnd) && wallClockMinutes(bStart) < wallClockMinutes(aEnd); }
function occupied(appointment: CalendarAppointment): Array<{ start: string; end: string }> { return appointment.proposal ? [{ start: appointment.start, end: appointment.end }, appointment.proposal] : [{ start: appointment.start, end: appointment.end }]; }
function gap(aStart: string, aEnd: string, bStart: string, bEnd: string): number | null {
  if (overlap(aStart, aEnd, bStart, bEnd)) return null;
  if (wallClockMinutes(aEnd) <= wallClockMinutes(bStart)) return wallClockMinutes(bStart) - wallClockMinutes(aEnd);
  if (wallClockMinutes(bEnd) <= wallClockMinutes(aStart)) return wallClockMinutes(aStart) - wallClockMinutes(bEnd);
  return null;
}
function suggestions(items: CalendarAppointment[], assigneeId: string, start: string, end: string, ignored?: string): string[] {
  const duration = wallClockDurationMinutes(start, end); const result: string[] = [];
  for (let offset = 30; offset <= 14 * 24 * 60 && result.length < 3; offset += 30) {
    const minutes = wallClockMinutes(start) + offset;
    const day = new Date(minutes * 60000);
    const candidateStart = `${day.getUTCFullYear().toString().padStart(4, "0")}-${(day.getUTCMonth() + 1).toString().padStart(2, "0")}-${day.getUTCDate().toString().padStart(2, "0")}T${day.getUTCHours().toString().padStart(2, "0")}:${day.getUTCMinutes().toString().padStart(2, "0")}`;
    const endDate = new Date((minutes + duration) * 60000);
    const candidateEnd = `${endDate.getUTCFullYear().toString().padStart(4, "0")}-${(endDate.getUTCMonth() + 1).toString().padStart(2, "0")}-${endDate.getUTCDate().toString().padStart(2, "0")}T${endDate.getUTCHours().toString().padStart(2, "0")}:${endDate.getUTCMinutes().toString().padStart(2, "0")}`;
    if (!items.some((item) => item.id !== ignored && item.assigneeId === assigneeId && active(item) && occupied(item).some((range) => overlap(candidateStart, candidateEnd, range.start, range.end)))) result.push(`${candidateStart}–${candidateEnd}`);
  }
  return result;
}
function conflict(items: CalendarAppointment[], candidate: Pick<CalendarAppointment, "id" | "tenantId" | "assigneeId" | "clientId" | "propertyIds" | "start" | "end">): { hard: CalendarAppointment[]; warnings: string[] } {
  const hard: CalendarAppointment[] = []; const warnings = new Set<string>();
  for (const item of items) {
    if (item.id === candidate.id || item.tenantId !== candidate.tenantId || !active(item)) continue;
    const intersects = occupied(item).some((range) => overlap(candidate.start, candidate.end, range.start, range.end));
    if (item.assigneeId === candidate.assigneeId && intersects) hard.push(item);
    if (intersects && candidate.clientId && item.clientId === candidate.clientId) warnings.add("客户已有重叠预约。");
    if (intersects && candidate.propertyIds.some((id) => item.propertyIds.includes(id))) warnings.add("物件已有重叠预约。");
    if (item.assigneeId === candidate.assigneeId && !intersects && occupied(item).some((range) => { const value = gap(candidate.start, candidate.end, range.start, range.end); return value !== null && value < TRAVEL_WARNING_MINUTES; })) warnings.add("负责人相邻预约间隔不足 30 分钟，请确认移动时间。");
  }
  return { hard, warnings: [...warnings] };
}
function assertNoConflict(items: CalendarAppointment[], candidate: Pick<CalendarAppointment, "id" | "tenantId" | "assigneeId" | "clientId" | "propertyIds" | "start" | "end">): string[] {
  const found = conflict(items, candidate);
  if (found.hard.length) throw new CalendarServiceError("assignee_conflict", "负责人在该时间已有预约，保存已阻止。", 409, suggestions(items, candidate.assigneeId, candidate.start, candidate.end, candidate.id));
  return found.warnings;
}
async function resources(context: RequestContext): Promise<ResourceBundle> {
  const [clients, properties, cases] = await Promise.all([
    listClientsForContext({ context, filter: { lifecycleStatus: "active", sort: "recent_created" } }),
    listPropertiesForContext({ context, lifecycleStatus: "active" }),
    listBrokerageCasesForContext({ context, lifecycleStatus: "active" }),
  ]);
  return {
    clients: clients.map((item) => ({ id: item.client.id, label: item.client.name, href: `/clients/${encodeURIComponent(item.client.id)}` })),
    properties: properties.map((item) => ({ id: item.property.id, label: item.property.name, href: `/properties/${encodeURIComponent(item.property.id)}/edit` })),
    cases: cases.flatMap((item) => item.brokerageCase ? [{ id: item.brokerageCase.id, label: item.brokerageCase.caseTitle || "共有案件", href: `/cases/${encodeURIComponent(item.brokerageCase.id)}` }] : []),
    clientLabels: new Map(clients.map((item) => [item.client.id, item.client.name] as const)),
    propertyLabels: new Map(properties.map((item) => [item.property.id, item.property.name] as const)),
    caseLabels: new Map(cases.flatMap((item) => item.brokerageCase ? [[item.brokerageCase.id, item.brokerageCase.caseTitle || "共有案件"] as const] : [])),
  };
}
async function relationResolutions(context: RequestContext, appointment: CalendarAppointment, client: PoolClient): Promise<VisibilityResolution[]> {
  const result: VisibilityResolution[] = [];
  if (appointment.clientId) result.push((await resolveClientVisibilityForContextWithClient({ client, context, clientId: appointment.clientId })).resolution);
  for (const id of appointment.propertyIds) result.push((await resolvePropertyVisibilityForContextWithClient({ client, context, propertyId: id })).resolution);
  if (appointment.caseId) result.push((await resolveCaseVisibilityForContextWithClient({ client, context, caseId: appointment.caseId })).resolution);
  return result;
}
async function canRead(context: RequestContext, appointment: CalendarAppointment, client: PoolClient): Promise<boolean> {
  if (appointment.tenantId !== context.tenantId) return false;
  if (appointment.assigneeId === context.userId) return true;
  return (await relationResolutions(context, appointment, client)).some((item) => item.canRead);
}
function canWrite(context: RequestContext, appointment: CalendarAppointment): boolean { return appointment.tenantId === context.tenantId && appointment.assigneeId === context.userId; }
function queryList(value: string | null): string[] { return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean); }
function defaultRange(): { from: string; to: string } { const from = `${todayTokyoWallClock()}T00:00`; return { from, to: `${addTokyoWallClockDays(from, 1).slice(0, 10)}T00:00` }; }
function rangeBoundary(value: string | null, label: string): string | undefined {
  if (!value) return undefined;
  const normalized = /^\d{4}-\d{2}-\d{2}$/u.test(value) ? `${value}T00:00` : value;
  return normalizeWallClock(normalized, label);
}

function tokyoEpoch(value: string): number | null {
  const parsed = Date.parse(`${value}+09:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

function snapshotString(value: Record<string, unknown> | null | undefined, key: string, fallback: string): string {
  return typeof value?.[key] === "string" && value[key].trim() ? value[key] as string : fallback;
}

function snapshotVersion(value: Record<string, unknown> | null | undefined, fallback: number): number {
  return typeof value?.version === "number" && Number.isInteger(value.version) && value.version > 0 ? value.version : fallback;
}

export async function listCalendar(input: CalendarRequest & { url: URL }): Promise<CalendarListResponse> {
  await requireCalendarModuleEnabled(input.context.tenantId);
  const resourcesValue = await resources(input.context);
  const query = input.url.searchParams; const fallback = defaultRange();
  const from = rangeBoundary(query.get("from"), "起始范围") ?? fallback.from;
  const to = rangeBoundary(query.get("to"), "结束范围") ?? fallback.to;
  if (wallClockMinutes(to) <= wallClockMinutes(from)) throw new CalendarServiceError("invalid_range", "查询范围无效。");
  const kinds = queryList(query.get("type")); const statuses = queryList(query.get("status"));
  if (kinds.some((item) => !(CALENDAR_KINDS as readonly string[]).includes(item))) throw new CalendarServiceError("invalid_filter", "预约类型筛选无效。");
  if (statuses.some((item) => !(CALENDAR_STATUSES as readonly string[]).includes(item))) throw new CalendarServiceError("invalid_filter", "预约状态筛选无效。");
  const search = (query.get("search") ?? "").trim().toLocaleLowerCase();
  try {
    return await withCalendarRead(input.context, async (client) => {
      const rows = await listAppointments(client, input.context, { from, to, appointmentId: query.get("appointmentId") ?? undefined, kinds, statuses, clientId: query.get("clientId") ?? undefined, propertyId: query.get("propertyId") ?? undefined, caseId: query.get("caseId") ?? undefined, assigneeId: query.get("assigneeId") ?? undefined });
      const appointments: CalendarAppointment[] = [];
      for (const appointment of rows) {
        if (!(await canRead(input.context, appointment, client))) continue;
        if (search) {
          const haystack = [appointment.id, appointment.kind, KIND_LABELS[appointment.kind], appointment.location, appointment.note,
            appointment.clientId ? resourcesValue.clientLabels.get(appointment.clientId) : "", appointment.caseId ? resourcesValue.caseLabels.get(appointment.caseId) : "",
            ...appointment.propertyIds.map((id) => resourcesValue.propertyLabels.get(id) ?? "")].join(" ").toLocaleLowerCase();
          if (!haystack.includes(search)) continue;
        }
        appointments.push(publicAppointment(appointment, canWrite(input.context, appointment)));
      }
      const now = nowTokyoWallClock(); const pendingResults: CalendarPendingResult[] = [];
      const activeRows = await loadActiveAppointments(client, input.context);
      for (const appointment of activeRows) {
        if (appointment.end >= now || !canWrite(input.context, appointment)) continue;
        pendingResults.push({ appointmentId: appointment.id, start: appointment.start, end: appointment.end, kind: appointment.kind, status: appointment.status as CalendarPendingResult["status"], clientId: appointment.clientId, clientLabel: appointment.clientId ? resourcesValue.clientLabels.get(appointment.clientId) : undefined });
      }
      const overdue = appointments.filter((item) => item.end < now && active(item)).map((item) => `预约 ${item.start} 的${KIND_LABELS[item.kind]}尚未登记结果。`);
      return { appointments, pendingResults, clients: resourcesValue.clients, properties: resourcesValue.properties, cases: resourcesValue.cases, actorName: input.session.user.name, actorId: input.session.user.id, tenantId: input.session.tenant.id, timezone: "Asia/Tokyo", dataMode: "postgres", storage: "postgres", calendarEnabled: true, warnings: overdue.length ? overdue : undefined };
    });
  } catch (error) {
    if (error instanceof CalendarStoreError) throw new CalendarServiceError(error.code, error.message, error.status);
    throw error;
  }
}

async function buildCalendarNotificationSnapshot(
  client: PoolClient,
  input: CalendarRequest,
): Promise<CalendarNotificationSnapshot> {
  const now = nowTokyoWallClock();
  const [notificationEvents, reminderAppointments, pendingAppointments] = await Promise.all([
    listCalendarNotificationEvents(client, input.context, { assigneeId: input.context.userId, actions: [...CALENDAR_NOTIFICATION_ACTIONS], limit: CALENDAR_NOTIFICATION_HISTORY_LIMIT }),
    listCalendarReminderAppointments(client, input.context, now, CALENDAR_NOTIFICATION_REMINDER_LIMIT),
    listCalendarPendingAppointments(client, input.context, now),
  ]);
  const records: CalendarNotificationSnapshot["records"] = [];
  const readableCache = new Map<string, boolean>();
  const canReadOnce = async (appointment: CalendarAppointment): Promise<boolean> => {
    const cached = readableCache.get(appointment.id);
    if (cached !== undefined) return cached;
    const readable = await canRead(input.context, appointment, client);
    readableCache.set(appointment.id, readable);
    return readable;
  };
  for (const { appointment, event } of notificationEvents) {
    if (!(await canReadOnce(appointment))) continue;
    const ownEvent = event.actorId === input.context.userId;
    if (!ownEvent && !isExternalCalendarNotificationEvent(event, input.context.userId)) continue;
    const createdAt = tokyoEpoch(event.at);
    if (createdAt === null) continue;
    const start = snapshotString(event.after, "start", appointment.start);
    const end = snapshotString(event.after, "end", appointment.end);
    const version = snapshotVersion(event.after, appointment.version);
    records.push({
      id: `calendar:event:${event.operationId || event.id}`,
      dedupeKey: `calendar:${event.action}:${appointment.id}:${version}`,
      kind: "success",
      source: "event",
      actorName: ownEvent ? undefined : event.actor,
      message: ownEvent ? event.summary : `${event.actor}：${event.summary}`,
      createdAt,
      read: ownEvent,
      target: { module: "calendar", appointmentId: appointment.id, date: start.slice(0, 10), start, end },
    });
  }
  const nowEpoch = tokyoEpoch(now);
  if (nowEpoch !== null) {
    for (const appointment of reminderAppointments) {
      if (appointment.reminderMinutes <= 0 || !(await canReadOnce(appointment))) continue;
      const startEpoch = tokyoEpoch(appointment.start);
      const endEpoch = tokyoEpoch(appointment.end);
      if (startEpoch === null || endEpoch === null) continue;
      const reminderAt = startEpoch - appointment.reminderMinutes * 60_000;
      if (reminderAt > nowEpoch || nowEpoch >= endEpoch) continue;
      const reminderInstance = `calendar:reminder:${appointment.id}:${appointment.start}:${appointment.end}:${appointment.reminderMinutes}`;
      records.push({
        id: reminderInstance,
        dedupeKey: reminderInstance,
        kind: "reminder",
        source: "event",
        message: "预约时间快到了。",
        createdAt: reminderAt,
        read: true,
        target: { module: "calendar", appointmentId: appointment.id, date: appointment.start.slice(0, 10), start: appointment.start, end: appointment.end },
      });
    }
  }
  const pendingResults: CalendarPendingResult[] = pendingAppointments
    .filter((appointment) => appointment.end < now && canWrite(input.context, appointment))
    .map((appointment) => ({
      appointmentId: appointment.id,
      start: appointment.start,
      end: appointment.end,
      kind: appointment.kind,
      status: appointment.status as CalendarPendingResult["status"],
      clientId: appointment.clientId,
    }));
  records.sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id));
  const visibleRecords = records.slice(0, 50);
  const readIds = await listCalendarNotificationReadIds(client, input.context, visibleRecords.map((record) => record.id));
  return {
    records: visibleRecords.map((record) => ({ ...record, read: record.read || readIds.has(record.id) })),
    pendingResults,
    calendarEnabled: true,
  };
}

export async function getCalendarNotificationSnapshot(input: CalendarRequest): Promise<CalendarNotificationSnapshot> {
  await requireCalendarModuleEnabled(input.context.tenantId);
  try {
    return await withCalendarRead(input.context, (client) => buildCalendarNotificationSnapshot(client, input));
  } catch (error) {
    if (error instanceof CalendarStoreError) throw new CalendarServiceError(error.code, error.message, error.status);
    throw error;
  }
}

export async function markCalendarNotificationsRead(
  input: CalendarRequest,
  request: CalendarNotificationReadRequest,
): Promise<{ ok: true; marked: number; inserted: number }> {
  await requireCalendarModuleEnabled(input.context.tenantId);
  try {
    return await withCalendarTransaction(input.context, async (client) => {
      const snapshot = await buildCalendarNotificationSnapshot(client, input);
      const notificationIds = request.action === "read_all"
        ? snapshot.records.map((record) => record.id)
        : [request.notificationId.trim()];
      if (notificationIds.some((notificationId) => notificationId.length === 0 || notificationId.length > 200)) {
        throw new CalendarServiceError("invalid_notification", "通知标识无效。", 400);
      }
      if (request.action === "read" && !snapshot.records.some((record) => record.id === notificationIds[0])) {
        throw new CalendarServiceError("notification_not_found", "通知不存在或当前成员不可见。", 404);
      }
      const inserted = await insertCalendarNotificationReads(client, input.context, notificationIds);
      return { ok: true, marked: notificationIds.length, inserted };
    });
  } catch (error) {
    if (error instanceof CalendarStoreError) throw new CalendarServiceError(error.code, error.message, error.status);
    throw error;
  }
}

async function relationAccess(context: RequestContext, fields: CalendarAppointmentFields, client: PoolClient, requireClientWrite = false): Promise<void> {
  if (fields.clientId) {
    const result = await resolveClientVisibilityForContextWithClient({ client, context, clientId: fields.clientId });
    if (!result.resolution.canRead || (requireClientWrite && !result.resolution.canWrite)) throw new CalendarServiceError("relation_forbidden", "客户关联未经授权。", 403);
  }
  for (const id of fields.propertyIds) if (!(await resolvePropertyVisibilityForContextWithClient({ client, context, propertyId: id })).resolution.canRead) throw new CalendarServiceError("relation_forbidden", "物件关联未经授权。", 403);
  if (fields.caseId && !(await resolveCaseVisibilityForContextWithClient({ client, context, caseId: fields.caseId })).resolution.canRead) throw new CalendarServiceError("relation_forbidden", "案件关联未经授权。", 403);
}
async function assigneeAccess(input: CalendarRequest, assigneeId: string, client: PoolClient): Promise<string> {
  const member = await getTenantMembershipWithClient({ client, tenantId: input.context.tenantId, userId: assigneeId });
  if (!member || member.status !== "active") throw new CalendarServiceError("assignee_forbidden", "负责人不属于当前工作区。", 403);
  const mayAssign = capabilityHasTenantPermission(getTenantCapability(input.session.membership), "case.assign");
  if (assigneeId !== input.context.userId && !mayAssign) throw new CalendarServiceError("assignee_forbidden", "当前成员无权指定其他负责人。", 403);
  const user = await getUserByIdWithClient({ client, userId: assigneeId }); if (!user) throw new CalendarServiceError("assignee_forbidden", "负责人不存在。", 403);
  return user.name;
}
function expectedVersion(appointment: CalendarAppointment, value: unknown): void {
  if (value !== undefined && (!Number.isInteger(value) || value !== appointment.version)) throw new CalendarServiceError("version_conflict", "预约已被其他操作修改，请刷新后重试。", 409);
}
function reschedulePayload(payload: Record<string, unknown>): CalendarReschedulePayload {
  if (Object.keys(payload).sort().join(",") !== "confirmation,end,start") throw new CalendarServiceError("invalid_input", "改期参数仅支持开始时间、结束时间和确认状态。");
  const time = normalizeTimeRange(payload.start, payload.end);
  if (payload.confirmation !== "tentative" && payload.confirmation !== "customer_confirmed") throw new CalendarServiceError("invalid_input", "改期确认状态无效。");
  return { ...time, confirmation: payload.confirmation };
}
function requireCommandPayload(type: string, payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new CalendarServiceError("invalid_input", "操作参数必须是对象。");
  const value = payload as Record<string, unknown>;
  if (type === "reschedule" || type === "resize") reschedulePayload(value);
  if (type === "feedback" && (!value.feedback || typeof value.feedback !== "object" || Array.isArray(value.feedback))) throw new CalendarServiceError("invalid_input", "分站反馈格式无效。");
  return value;
}
function humanSource(value: unknown): CalendarCommandSource {
  if (value === undefined) return "human";
  if (value === "ai") throw new CalendarServiceError("ai_disabled", "正式日历不接受 AI 直接写入。", 403);
  if (value !== "human") throw new CalendarServiceError("invalid_source", "操作来源无效。");
  return "human";
}

export async function executeCalendarCommand(input: CalendarRequest & { command: CalendarCommandRequest }): Promise<CalendarCommandResult> {
  await requireCalendarModuleEnabled(input.context.tenantId);
  const command = input.command;
  if (!command || !CALENDAR_COMMANDS.includes(command.type)) throw new CalendarServiceError("invalid_command", "操作类型无效。");
  const source = humanSource(command.source); void source;
  const key = normalizeId(command.idempotencyKey, "幂等键", true)!;
  if (key.length > 160) throw new CalendarServiceError("invalid_input", "幂等键过长。");
  const payload = requireCommandPayload(command.type, command.payload);
  const hash = payloadHash({ type: command.type, id: command.id, expectedVersion: command.expectedVersion, payload });
  try {
    return await withCalendarTransaction(input.context, async (client) => {
      const prior = await findIdempotency(client, input.context, key);
      if (prior) {
        if (String(prior.actor_id) !== input.context.userId || String(prior.payload_hash) !== hash) throw new CalendarServiceError("idempotency_conflict", "幂等键已被其他操作使用。", 409);
        const stored = prior.response_json as CalendarCommandResult;
        if (!stored || stored.ok !== true) throw new CalendarServiceError("idempotency_state_missing", "幂等操作记录缺少预约。", 500);
        return stored;
      }
      const operationId = `cal_op_${randomUUID()}`; let appointment: CalendarAppointment; let warnings: string[] = []; let followUp: CalendarCommandSuccess["followUp"];
      if (command.type === "create") {
        if (command.id) throw new CalendarServiceError("invalid_input", "创建操作不应携带预约 ID。");
        const fields = normalizeFields({ ...payload, assigneeId: payload.assigneeId ?? input.context.userId });
        if (!capabilityHasTenantPermission(getTenantCapability(input.session.membership), "record.update")) throw new CalendarServiceError("permission_denied", "当前成员无权创建预约。", 403);
        const assigneeName = await assigneeAccess(input, fields.assigneeId, client); await relationAccess(input.context, fields, client);
        const current = await loadConflictAppointments(client, input.context);
        warnings = assertNoConflict(current, { id: "__new__", tenantId: input.context.tenantId, assigneeId: fields.assigneeId, clientId: fields.clientId, propertyIds: fields.propertyIds, start: fields.start, end: fields.end });
        appointment = { id: `cal_${randomUUID()}`, tenantId: input.context.tenantId, version: 1, kind: fields.kind, start: fields.start, end: fields.end, clientId: fields.clientId, caseId: fields.caseId, propertyIds: [...fields.propertyIds], location: fields.location, note: fields.note, assigneeId: fields.assigneeId, assigneeName, status: "tentative", reminderMinutes: fields.reminderMinutes, createdAt: nowTokyoWallClock(), updatedAt: nowTokyoWallClock(), history: [] };
        addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: "create", summary: "创建预约", before: null });
        await insertAppointment(client, appointment, input.context.userId); await insertEvent(client, { appointment, operationId, actorId: input.context.userId, source, action: "create", summary: "创建预约", before: null });
      } else {
        if (!command.id) throw new CalendarServiceError("invalid_input", "该操作必须携带预约 ID。");
        appointment = await loadAppointment(client, input.context, command.id, true) as CalendarAppointment;
        if (!appointment || !(await canWrite(input.context, appointment))) throw new CalendarServiceError("permission_denied", "当前成员不能修改该预约。", 403);
        expectedVersion(appointment, command.expectedVersion); const before = snapshot(appointment); let changed = true;
        if (["update", "reschedule", "resize", "propose", "accept", "reject"].includes(command.type)) {
          const current = await loadConflictAppointments(client, input.context);
          if (command.type === "update") {
            if (!capabilityHasTenantPermission(getTenantCapability(input.session.membership), "record.update")) throw new CalendarServiceError("permission_denied", "当前成员无权编辑预约。", 403);
            if (Object.prototype.hasOwnProperty.call(payload, "status")) throw new CalendarServiceError("invalid_status_change", "状态必须通过专用动作接口变更。");
            const fields = normalizeFields(payload, appointment); if (appointment.status === "confirmed" && (fields.start !== appointment.start || fields.end !== appointment.end)) throw new CalendarServiceError("confirmed_time_locked", "已确认预约不能直接修改时间，请使用改期提议。");
            const assigneeName = await assigneeAccess(input, fields.assigneeId, client); await relationAccess(input.context, fields, client);
            warnings = assertNoConflict(current, { id: appointment.id, tenantId: appointment.tenantId, assigneeId: fields.assigneeId, clientId: fields.clientId, propertyIds: fields.propertyIds, start: fields.start, end: fields.end });
            Object.assign(appointment, fields, { propertyIds: [...fields.propertyIds], assigneeName, version: appointment.version + 1, updatedAt: nowTokyoWallClock() });
            addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: "update", summary: "编辑预约", before });
          } else if (command.type === "reschedule" || command.type === "resize") {
            if (!Number.isInteger(command.expectedVersion)) throw new CalendarServiceError("invalid_input", `${command.type === "resize" ? "缩放" : "改期"}必须携带当前预约版本。`);
            const next = reschedulePayload(payload); const expectedStatus = next.confirmation === "tentative" ? "tentative" : "confirmed";
            if (appointment.status !== expectedStatus) throw new CalendarServiceError("reschedule_status_mismatch", "预约当前状态与改期确认状态不匹配。");
            if (appointment.proposal) throw new CalendarServiceError("reschedule_proposal_pending", "当前预约已有待确认的改期提议，请先处理该提议。");
            if (next.start === appointment.start && next.end === appointment.end) throw new CalendarServiceError(`${command.type}_noop`, "调整后的时段不能与原时段相同。");
            if (command.type === "reschedule" && wallClockDurationMinutes(next.start, next.end) !== wallClockDurationMinutes(appointment.start, appointment.end)) throw new CalendarServiceError("reschedule_duration_mismatch", "改期必须保留原预约时长。");
            if (command.type === "resize" && next.start !== appointment.start && next.end !== appointment.end) throw new CalendarServiceError("resize_endpoint_mismatch", "缩放只能修改开始或结束时间其中一个端点。");
            const start = next.start; const end = next.end; warnings = assertNoConflict(current, { id: appointment.id, tenantId: appointment.tenantId, assigneeId: appointment.assigneeId, clientId: appointment.clientId, propertyIds: appointment.propertyIds, start, end });
            appointment.start = start; appointment.end = end; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock();
            addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: command.type, summary: `${command.type === "resize" ? "调整" : "改期"}至 ${start}–${end}`, before });
          } else if (command.type === "propose") {
            const next = normalizeTimeRange(payload.start, payload.end); warnings = assertNoConflict(current, { id: appointment.id, tenantId: appointment.tenantId, assigneeId: appointment.assigneeId, clientId: appointment.clientId, propertyIds: appointment.propertyIds, start: next.start, end: next.end });
            appointment.proposal = next; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock(); addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: "propose", summary: `提出改期至 ${next.start}–${next.end}`, before });
          } else {
            if (!appointment.proposal) throw new CalendarServiceError("proposal_missing", "当前预约没有待确认的新时间。");
            if (command.type === "accept") { const next = appointment.proposal; warnings = assertNoConflict(current, { id: appointment.id, tenantId: appointment.tenantId, assigneeId: appointment.assigneeId, clientId: appointment.clientId, propertyIds: appointment.propertyIds, start: next.start, end: next.end }); appointment.start = next.start; appointment.end = next.end; }
            delete appointment.proposal; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock(); addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: command.type, summary: command.type === "accept" ? "确认改期" : "拒绝改期", before });
          }
        } else if (command.type === "feedback") {
          const feedback = (payload as CalendarFeedbackPayload).feedback; const allowed = new Set(appointment.propertyIds);
          for (const [id, value] of Object.entries(feedback)) if (!allowed.has(id) || typeof value !== "string" || value.trim().length > 500) throw new CalendarServiceError("invalid_feedback", "分站反馈必须对应预约中的物件，且不超过 500 字。");
          const normalized = Object.fromEntries(Object.entries(feedback).map(([id, value]) => [id, value.trim()])); if (Object.entries(normalized).some(([id, value]) => appointment.feedback?.[id] !== value)) { appointment.feedback = { ...(appointment.feedback ?? {}), ...normalized }; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock(); addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: "feedback", summary: "保存分站反馈", before }); } else changed = false;
        } else if (command.type === "followup") {
          if (!appointment.clientId) throw new CalendarServiceError("client_required", "创建预约后跟进必须先关联客户。");
          const clientVisibility = (await resolveClientVisibilityForContextWithClient({ client, context: input.context, clientId: appointment.clientId })).resolution; if (!clientVisibility.canWrite) throw new CalendarServiceError("relation_forbidden", "当前成员不能为该客户创建跟进。", 403);
          if (appointment.followUpId) throw new CalendarServiceError("followup_exists", "该预约已创建跟进，不能重复创建。", 409);
          const follow = payload as CalendarFollowUpPayload; const nextAt = follow.nextFollowUpAt ? normalizeWallClock(follow.nextFollowUpAt, "跟进时间") : addTokyoWallClockDays(nowTokyoWallClock(), 1); const content = normalizeText(follow.content, "跟进内容", 1000, `预约后跟进：${KIND_LABELS[appointment.kind]}`); const appended = await appendFollowUpInTransaction(client, { context: input.context, clientId: appointment.clientId, type: appointment.kind === "call" ? "call" : "meeting", content, nextAction: normalizeText(follow.nextAction, "下一步", 500), nextFollowUpAt: new Date(`${nextAt}:00+09:00`) });
          appointment.followUpId = appended.id; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock(); followUp = { id: appended.id, clientId: appointment.clientId, nextFollowUpAt: nextAt, content, nextAction: appended.nextAction }; addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: "followup", summary: `创建跟进，计划 ${nextAt}`, before });
        } else {
          const nextStatus: Partial<Record<string, CalendarStatus>> = { confirm: "confirmed", start: "ongoing", cancel: "cancelled", complete: "completed", no_show: "no_show" }; const status = nextStatus[command.type]; if (!status) throw new CalendarServiceError("invalid_command", "操作类型不支持。");
          if (status === "confirmed" && appointment.status !== "tentative") throw new CalendarServiceError("invalid_transition", "只有暂定预约可以确认。");
          if (status === "ongoing" && !["tentative", "confirmed"].includes(appointment.status)) throw new CalendarServiceError("invalid_transition", "当前状态不能开始。");
          if (["completed", "no_show"].includes(status) && !active(appointment)) throw new CalendarServiceError("invalid_transition", "当前状态不能登记结果。");
          if (status === "cancelled" && ["cancelled", "completed", "no_show"].includes(appointment.status)) throw new CalendarServiceError("invalid_transition", "当前状态不能取消。");
          appointment.status = status; appointment.version += 1; appointment.updatedAt = nowTokyoWallClock(); addHistory(appointment, { operationId, actorId: input.context.userId, actorName: input.session.user.name, action: command.type, summary: `状态变更为 ${status}`, before });
        }
        if (changed) await updateAppointment(client, appointment);
        if (changed) await insertEvent(client, { appointment, operationId, actorId: input.context.userId, source, action: command.type, summary: appointment.history[0]?.summary ?? (command.type === "cancel" ? "取消预约并释放提醒" : command.type), before });
      }
      const result: CalendarCommandResult = { ok: true, appointment: publicAppointment(appointment, canWrite(input.context, appointment)), warnings: warnings.length ? warnings : undefined, operationId, ...(followUp ? { followUp } : {}) };
      await insertIdempotency(client, { context: input.context, key, commandType: command.type, payloadHash: hash, appointmentId: appointment.id, operationId, response: result });
      return result;
    });
  } catch (error) {
    if (error instanceof CalendarStoreError) throw new CalendarServiceError(error.code, error.message, error.status);
    throw error;
  }
}
