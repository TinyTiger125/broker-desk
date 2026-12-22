import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { randomUUID } from "node:crypto";
import { buildDatabasePoolConnectionConfig, getDatabasePoolMax } from "@/lib/database-connection";
import { assertProductionDataStoreReady, isPostgresDataStoreConfigured, isProductionRuntime, ProductionReadinessError } from "@/lib/production-readiness";
import { isRequestContext, type RequestContext } from "@/lib/visibility-resolver";
import type { CalendarAppointment, CalendarHistoryEntry } from "@/lib/calendar/contract";

const ACTIVE_STATUSES = ["tentative", "confirmed", "ongoing"] as const;
const MAX_HISTORY = 100;
const MAX_NOTIFICATION_HISTORY_LIMIT = 100;

type BrokerDeskGlobal = typeof globalThis & { __brokerDeskPostgresPool?: Pool };
const brokerDeskGlobal = globalThis as BrokerDeskGlobal;
let pool: Pool | null = brokerDeskGlobal.__brokerDeskPostgresPool ?? null;
const CALENDAR_CONNECT_RETRY_LIMIT = 1;
const TRANSIENT_CONNECTION_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "ETIMEDOUT",
  "57P01",
  "57P02",
  "57P03",
]);
const NON_RETRYABLE_CONNECTION_CODES = new Set(["53300", "EMAXCONNSESSION", "pool_exhaustion"]);

export class CalendarStoreError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 503) {
    super(message);
    this.name = "CalendarStoreError";
  }
}

function getPool(): Pool {
  pool = pool ?? brokerDeskGlobal.__brokerDeskPostgresPool ?? null;
  if (!pool) {
    if (!isPostgresDataStoreConfigured()) {
      throw new CalendarStoreError("calendar_postgres_required", "正式日历要求 PostgreSQL 数据存储，未配置数据库。", 503);
    }
    if (isProductionRuntime()) assertProductionDataStoreReady();
    const raw = isProductionRuntime() ? process.env.DATABASE_URL : process.env.DATABASE_DEVELOPMENT_URL ?? process.env.DATABASE_URL;
    pool = new Pool({
      ...buildDatabasePoolConnectionConfig(raw),
      max: getDatabasePoolMax(2),
      min: process.env.NODE_ENV === "development" ? 1 : 0,
      idleTimeoutMillis: process.env.NODE_ENV === "development" ? 15 * 60 * 1000 : 60 * 1000,
      connectionTimeoutMillis: 10_000,
    });
    brokerDeskGlobal.__brokerDeskPostgresPool = pool;
    pool.on("error", () => undefined);
  }
  return pool;
}

function isCalendarConnectionError(error: unknown): boolean {
  const candidate = error as { code?: unknown; message?: unknown } | null;
  const code = typeof candidate?.code === "string" ? candidate.code : "";
  const message = typeof candidate?.message === "string" ? candidate.message : "";
  if (code === "3F000") return false;
  if (/^08[A-Z0-9]{3}$/u.test(code)) return true;
  if (TRANSIENT_CONNECTION_CODES.has(code)) return true;
  if (NON_RETRYABLE_CONNECTION_CODES.has(code)) return true;
  return /(?:handshake|connection terminated|timeout exceeded when trying to connect)/iu.test(message);
}

function isTransientCalendarConnectionError(error: unknown): boolean {
  const candidate = error as { code?: unknown } | null;
  const code = typeof candidate?.code === "string" ? candidate.code : "";
  if (NON_RETRYABLE_CONNECTION_CODES.has(code)) return false;
  return isCalendarConnectionError(error);
}

async function acquireCalendarClient(): Promise<PoolClient> {
  let attempts = 0;
  while (true) {
    try {
      return await getPool().connect();
    } catch (error) {
      if (attempts >= CALENDAR_CONNECT_RETRY_LIMIT || !isTransientCalendarConnectionError(error)) throw error;
      attempts += 1;
    }
  }
}

export async function withCalendarTransaction<T>(context: RequestContext, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient | null = null;
  let transactionStarted = false;
  let releaseWithError = false;
  try {
    client = await acquireCalendarClient();
    await client.query("BEGIN");
    transactionStarted = true;
    if (!isRequestContext(context)) throw new ProductionReadinessError("production_tenant_scope_required");
    await client.query("SELECT set_config('app.external_auth_subject', $1, true)", [context.externalAuthSubject]);
    const scopeResult = await client.query("SELECT current_setting('app.external_auth_subject', true) AS external_auth_subject");
    if (String(scopeResult.rows[0]?.external_auth_subject ?? "") !== context.externalAuthSubject) {
      throw new ProductionReadinessError("production_tenant_scope_required");
    }
    const result = await operation(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    releaseWithError = true;
    if (client && transactionStarted) await client.query("ROLLBACK").catch(() => undefined);
    if (isCalendarConnectionError(error)) {
      throw new CalendarStoreError("calendar_store_unavailable", "日历服务暂时不可用。", 503);
    }
    throw error;
  } finally {
    if (client) {
      if (transactionStarted) releaseWithError = true;
      client.release(releaseWithError);
    }
  }
}

export async function withCalendarRead<T>(context: RequestContext, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  return withCalendarTransaction(context, operation);
}

function stringValue(value: unknown, fallback = ""): string {
  return value == null ? fallback : String(value);
}

function arrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function jsonObject(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, String(item)]));
}

function snapshotValue(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function mapHistory(row: QueryResultRow): CalendarHistoryEntry {
  return {
    id: stringValue(row.id),
    operationId: stringValue(row.operation_id),
    at: stringValue(row.at),
    actor: stringValue(row.actor_name, stringValue(row.actor_id)),
    actorId: stringValue(row.actor_id),
    action: stringValue(row.action),
    summary: stringValue(row.summary),
    before: snapshotValue(row.before_json),
    after: snapshotValue(row.after_json),
  };
}

function mapAppointment(row: QueryResultRow, history: CalendarHistoryEntry[] = []): CalendarAppointment {
  const proposalStart = row.proposal_start == null ? (row.proposal_start_at == null ? undefined : String(row.proposal_start_at)) : String(row.proposal_start);
  const proposalEnd = row.proposal_end == null ? (row.proposal_end_at == null ? undefined : String(row.proposal_end_at)) : String(row.proposal_end);
  return {
    id: stringValue(row.id),
    tenantId: stringValue(row.tenant_id),
    version: Number(row.version),
    kind: row.kind as CalendarAppointment["kind"],
    start: stringValue(row.start ?? row.start_at),
    end: stringValue(row.end ?? row.end_at),
    clientId: row.client_id == null ? undefined : String(row.client_id),
    caseId: row.case_id == null ? undefined : String(row.case_id),
    propertyIds: arrayValue(row.property_ids),
    location: stringValue(row.location),
    note: stringValue(row.note),
    assigneeId: stringValue(row.assignee_id),
    assigneeName: stringValue(row.assignee_name, stringValue(row.assignee_id)),
    status: row.status as CalendarAppointment["status"],
    reminderMinutes: Number(row.reminder_minutes),
    ...(proposalStart && proposalEnd ? { proposal: { start: proposalStart, end: proposalEnd } } : {}),
    feedback: jsonObject(row.feedback),
    followUpId: row.follow_up_id == null ? undefined : String(row.follow_up_id),
    createdAt: stringValue(row.created_at),
    updatedAt: stringValue(row.updated_at),
    history,
  };
}

const APPOINTMENT_SELECT = `
  SELECT a.*,
    u.name AS assignee_name,
    to_char(a.start_at, 'YYYY-MM-DD"T"HH24:MI') AS start,
    to_char(a.end_at, 'YYYY-MM-DD"T"HH24:MI') AS end,
    CASE WHEN a.proposal_start_at IS NULL THEN NULL ELSE to_char(a.proposal_start_at, 'YYYY-MM-DD"T"HH24:MI') END AS proposal_start,
    CASE WHEN a.proposal_end_at IS NULL THEN NULL ELSE to_char(a.proposal_end_at, 'YYYY-MM-DD"T"HH24:MI') END AS proposal_end,
    to_char(a.created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at,
    to_char(a.updated_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS updated_at
  FROM public.appointments a
  JOIN public.users u ON u.id = a.assignee_id
`;

const NOTIFICATION_APPOINTMENT_COLUMNS = `
    a.id,
    a.tenant_id,
    a.version,
    a.kind,
    to_char(a.start_at, 'YYYY-MM-DD"T"HH24:MI') AS start,
    to_char(a.end_at, 'YYYY-MM-DD"T"HH24:MI') AS end,
    a.client_id,
    a.case_id,
    a.property_ids,
    a.location,
    a.note,
    a.assignee_id,
    u.name AS assignee_name,
    a.status,
    a.reminder_minutes,
    to_char(a.created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at,
    to_char(a.updated_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS updated_at
`;

function notificationLimit(value: number): number {
  return Math.max(1, Math.min(MAX_NOTIFICATION_HISTORY_LIMIT, Math.trunc(value)));
}

async function loadHistory(client: PoolClient, context: RequestContext, appointmentIds: string[]): Promise<Map<string, CalendarHistoryEntry[]>> {
  if (appointmentIds.length === 0) return new Map();
  const result = await client.query(
    `SELECT e.*, u.name AS actor_name,
       to_char(e.created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS at
       FROM public.appointment_events e
       JOIN public.users u ON u.id = e.actor_id
      WHERE e.tenant_id = $1 AND e.appointment_id = ANY($2::text[])
      ORDER BY e.created_at DESC, e.id DESC`,
    [context.tenantId, appointmentIds],
  );
  const history = new Map<string, CalendarHistoryEntry[]>();
  for (const row of result.rows) {
    const key = String(row.appointment_id);
    const list = history.get(key) ?? [];
    if (list.length < MAX_HISTORY) list.push(mapHistory(row));
    history.set(key, list);
  }
  return history;
}

export async function listAppointments(
  client: PoolClient,
  context: RequestContext,
  input: { from: string; to: string; appointmentId?: string; kinds?: string[]; statuses?: string[]; clientId?: string; propertyId?: string; caseId?: string; assigneeId?: string },
): Promise<CalendarAppointment[]> {
  const values: unknown[] = [context.tenantId];
  const clauses = ["a.tenant_id = $1"];
  if (input.appointmentId) {
    values.push(input.appointmentId);
    clauses.push(`a.id = $${values.length}`);
  } else {
    values.push(input.from, input.to);
    clauses.push(`a.start_at < $${values.length}::timestamp`, `a.end_at > $${values.length - 1}::timestamp`);
  }
  if (input.kinds?.length) { values.push(input.kinds); clauses.push(`a.kind = ANY($${values.length}::text[])`); }
  if (input.statuses?.length) { values.push(input.statuses); clauses.push(`a.status = ANY($${values.length}::text[])`); }
  if (input.clientId) { values.push(input.clientId); clauses.push(`a.client_id = $${values.length}`); }
  if (input.propertyId) { values.push(input.propertyId); clauses.push(`$${values.length} = ANY(a.property_ids)`); }
  if (input.caseId) { values.push(input.caseId); clauses.push(`a.case_id = $${values.length}`); }
  if (input.assigneeId) { values.push(input.assigneeId); clauses.push(`a.assignee_id = $${values.length}`); }
  const result = await client.query(`${APPOINTMENT_SELECT} WHERE ${clauses.join(" AND ")} ORDER BY a.start_at, a.id`, values);
  const history = await loadHistory(client, context, result.rows.map((row) => String(row.id)));
  return result.rows.map((row) => mapAppointment(row, history.get(String(row.id)) ?? []));
}

export async function listCalendarNotificationEvents(
  client: PoolClient,
  context: RequestContext,
  input: { assigneeId: string; actions: string[]; limit?: number },
): Promise<Array<{ appointment: CalendarAppointment; event: CalendarHistoryEntry }>> {
  if (input.actions.length === 0) return [];
  const result = await client.query(
    `WITH selected_events AS (
       SELECT e.id AS event_id,
              e.operation_id AS event_operation_id,
              e.actor_id AS event_actor_id,
              e.action AS event_action,
              e.summary AS event_summary,
              e.before_json AS event_before_json,
              e.after_json AS event_after_json,
              e.created_at AS event_created_at,
              e.appointment_id
         FROM public.appointment_events e
         JOIN public.appointments a_filter
           ON a_filter.id = e.appointment_id
          AND a_filter.tenant_id = e.tenant_id
          AND a_filter.assignee_id = $2
        WHERE e.tenant_id = $1
          AND e.action = ANY($3::text[])
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT $4
     )
     SELECT ${NOTIFICATION_APPOINTMENT_COLUMNS},
            se.event_id,
            se.event_operation_id,
            se.event_actor_id,
            event_actor.name AS event_actor_name,
            se.event_action,
            se.event_summary,
            se.event_before_json,
            se.event_after_json,
            to_char(se.event_created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD"T"HH24:MI:SS') AS event_at
       FROM selected_events se
       JOIN public.appointments a ON a.id = se.appointment_id AND a.tenant_id = $1 AND a.assignee_id = $2
       JOIN public.users u ON u.id = a.assignee_id
       JOIN public.tenant_memberships event_actor_membership
         ON event_actor_membership.tenant_id = $1
        AND event_actor_membership.user_id = se.event_actor_id
        AND event_actor_membership.status = 'active'
       JOIN public.users event_actor ON event_actor.id = se.event_actor_id
      WHERE a.tenant_id = $1
      ORDER BY se.event_created_at DESC, se.event_id DESC`,
    [context.tenantId, input.assigneeId, input.actions, notificationLimit(input.limit ?? 50)],
  );
  return result.rows.map((row) => ({
    appointment: mapAppointment(row),
    event: {
      id: stringValue(row.event_id),
      operationId: stringValue(row.event_operation_id),
      at: stringValue(row.event_at),
      actor: stringValue(row.event_actor_name, stringValue(row.event_actor_id)),
      actorId: stringValue(row.event_actor_id),
      action: stringValue(row.event_action),
      summary: stringValue(row.event_summary),
      before: snapshotValue(row.event_before_json),
      after: snapshotValue(row.event_after_json),
    },
  }));
}

export async function listCalendarNotificationReadIds(
  client: PoolClient,
  context: RequestContext,
  notificationIds: string[],
): Promise<Set<string>> {
  if (notificationIds.length === 0) return new Set();
  const result = await client.query(
    `SELECT notification_id
       FROM public.calendar_notification_reads
      WHERE tenant_id = $1
        AND user_id = $2
        AND notification_id = ANY($3::text[])`,
    [context.tenantId, context.userId, notificationIds],
  );
  return new Set(result.rows.map((row) => stringValue(row.notification_id)).filter(Boolean));
}

export async function insertCalendarNotificationReads(
  client: PoolClient,
  context: RequestContext,
  notificationIds: string[],
): Promise<number> {
  if (notificationIds.length === 0) return 0;
  const result = await client.query(
    `INSERT INTO public.calendar_notification_reads (tenant_id, user_id, notification_id)
     SELECT $1, $2, notification_id
       FROM unnest($3::text[]) AS notification_id
     ON CONFLICT (tenant_id, user_id, notification_id) DO NOTHING`,
    [context.tenantId, context.userId, notificationIds],
  );
  return result.rowCount ?? 0;
}

export async function listCalendarReminderAppointments(
  client: PoolClient,
  context: RequestContext,
  now: string,
  limit = 50,
): Promise<CalendarAppointment[]> {
  const result = await client.query(
    `SELECT ${NOTIFICATION_APPOINTMENT_COLUMNS}
       FROM public.appointments a
       JOIN public.users u ON u.id = a.assignee_id
      WHERE a.tenant_id = $1
        AND a.status = ANY($2::text[])
        AND a.reminder_minutes > 0
        AND a.start_at - (a.reminder_minutes * INTERVAL '1 minute') <= $3::timestamp
        AND a.end_at > $3::timestamp
      ORDER BY a.start_at - (a.reminder_minutes * INTERVAL '1 minute'), a.id
      LIMIT $4`,
    [context.tenantId, ACTIVE_STATUSES, now, notificationLimit(limit)],
  );
  return result.rows.map((row) => mapAppointment(row));
}

export async function listCalendarPendingAppointments(client: PoolClient, context: RequestContext, now: string): Promise<CalendarAppointment[]> {
  const result = await client.query(
    `SELECT ${NOTIFICATION_APPOINTMENT_COLUMNS}
       FROM public.appointments a
       JOIN public.users u ON u.id = a.assignee_id
      WHERE a.tenant_id = $1
        AND a.assignee_id = $2
        AND a.status = ANY($3::text[])
        AND a.end_at < $4::timestamp
      ORDER BY a.end_at DESC, a.id`,
    [context.tenantId, context.userId, ACTIVE_STATUSES, now],
  );
  return result.rows.map((row) => mapAppointment(row));
}

export async function loadAppointment(client: PoolClient, context: RequestContext, id: string, forUpdate = false): Promise<CalendarAppointment | null> {
  const result = await client.query(`${APPOINTMENT_SELECT} WHERE a.id = $1 AND a.tenant_id = $2 ${forUpdate ? "FOR UPDATE OF a" : ""}`, [id, context.tenantId]);
  if (!result.rows[0]) return null;
  const history = await loadHistory(client, context, [id]);
  return mapAppointment(result.rows[0], history.get(id) ?? []);
}

export async function loadActiveAppointments(client: PoolClient, context: RequestContext): Promise<CalendarAppointment[]> {
  const result = await client.query(`${APPOINTMENT_SELECT} WHERE a.tenant_id = $1 AND a.status = ANY($2::text[]) ORDER BY a.start_at, a.id`, [context.tenantId, ACTIVE_STATUSES]);
  return result.rows.map((row) => mapAppointment(row));
}

export async function loadConflictAppointments(client: PoolClient, context: RequestContext): Promise<CalendarAppointment[]> {
  const result = await client.query("SELECT * FROM brokerdesk_private.calendar_active_conflicts($1)", [context.tenantId]);
  return result.rows.map((row) => mapAppointment(row));
}

function sqlTimestamp(value: string): string { return `${value}:00`; }

export async function insertAppointment(client: PoolClient, appointment: CalendarAppointment, createdById = appointment.assigneeId): Promise<void> {
  await client.query(
    `INSERT INTO public.appointments
      (id, tenant_id, version, kind, start_at, end_at, client_id, case_id, property_ids, location, note, assignee_id, status, reminder_minutes, proposal_start_at, proposal_end_at, feedback, follow_up_id, created_by_id, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5::timestamp,$6::timestamp,$7,$8,$9,$10,$11,$12,$13,$14,$15::timestamp,$16::timestamp,$17,$18,$19,NOW(),NOW())`,
    [appointment.id, appointment.tenantId, appointment.version, appointment.kind, sqlTimestamp(appointment.start), sqlTimestamp(appointment.end), appointment.clientId ?? null, appointment.caseId ?? null, appointment.propertyIds, appointment.location, appointment.note, appointment.assigneeId, appointment.status, appointment.reminderMinutes, appointment.proposal ? sqlTimestamp(appointment.proposal.start) : null, appointment.proposal ? sqlTimestamp(appointment.proposal.end) : null, appointment.feedback ?? null, appointment.followUpId ?? null, createdById],
  );
}

export async function updateAppointment(client: PoolClient, appointment: CalendarAppointment): Promise<void> {
  await client.query(
    `UPDATE public.appointments SET
      version=$3, kind=$4, start_at=$5::timestamp, end_at=$6::timestamp, client_id=$7, case_id=$8,
      property_ids=$9, location=$10, note=$11, assignee_id=$12, status=$13, reminder_minutes=$14,
      proposal_start_at=$15::timestamp, proposal_end_at=$16::timestamp, feedback=$17, follow_up_id=$18, updated_at=NOW()
     WHERE id=$1 AND tenant_id=$2 AND version=$19`,
    [appointment.id, appointment.tenantId, appointment.version, appointment.kind, sqlTimestamp(appointment.start), sqlTimestamp(appointment.end), appointment.clientId ?? null, appointment.caseId ?? null, appointment.propertyIds, appointment.location, appointment.note, appointment.assigneeId, appointment.status, appointment.reminderMinutes, appointment.proposal ? sqlTimestamp(appointment.proposal.start) : null, appointment.proposal ? sqlTimestamp(appointment.proposal.end) : null, appointment.feedback ?? null, appointment.followUpId ?? null, appointment.version - 1],
  ).then((result) => {
    if (result.rowCount !== 1) throw new CalendarStoreError("version_conflict", "预约已被其他操作修改，请刷新后重试。", 409);
  });
}

export async function insertEvent(client: PoolClient, input: { appointment: CalendarAppointment; operationId: string; actorId: string; source?: "human" | "ai"; action: string; summary: string; before: Record<string, unknown> | null }): Promise<void> {
  await client.query(
    `INSERT INTO public.appointment_events (id,tenant_id,appointment_id,operation_id,actor_id,source,action,summary,before_json,after_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [`cal_evt_${randomUUID()}`, input.appointment.tenantId, input.appointment.id, input.operationId, input.actorId, input.source ?? "human", input.action, input.summary, input.before, appointmentSnapshot(input.appointment)],
  );
}

function appointmentSnapshot(appointment: CalendarAppointment): Record<string, unknown> {
  return {
    id: appointment.id,
    version: appointment.version,
    kind: appointment.kind,
    start: appointment.start,
    end: appointment.end,
    clientId: appointment.clientId,
    caseId: appointment.caseId,
    propertyIds: [...appointment.propertyIds],
    location: appointment.location,
    note: appointment.note,
    assigneeId: appointment.assigneeId,
    status: appointment.status,
    reminderMinutes: appointment.reminderMinutes,
    proposal: appointment.proposal,
    feedback: appointment.feedback,
    followUpId: appointment.followUpId,
  };
}

export async function findIdempotency(client: PoolClient, context: RequestContext, key: string) {
  const result = await client.query(`SELECT * FROM public.appointment_idempotency WHERE tenant_id=$1 AND key=$2 FOR UPDATE`, [context.tenantId, key]);
  return result.rows[0] as QueryResultRow | undefined;
}

export async function insertIdempotency(client: PoolClient, input: { context: RequestContext; key: string; commandType: string; payloadHash: string; appointmentId: string; operationId: string; response: unknown }): Promise<void> {
  await client.query(
    `INSERT INTO public.appointment_idempotency (tenant_id,key,actor_id,command_type,payload_hash,appointment_id,operation_id,response_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [input.context.tenantId, input.key, input.context.userId, input.commandType, input.payloadHash, input.appointmentId, input.operationId, input.response],
  );
}

export async function appendFollowUpInTransaction(client: PoolClient, input: { context: RequestContext; clientId: string; type: string; content: string; nextAction?: string; nextFollowUpAt: Date }): Promise<{ id: string; nextAction?: string }> {
  const id = `followup_cal_${randomUUID()}`;
  const result = await client.query(
    `INSERT INTO public.follow_ups (id,tenant_id,client_id,type,content,next_action,next_follow_up_at,created_by_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,next_action`,
    [id, input.context.tenantId, input.clientId, input.type, input.content, input.nextAction ?? null, input.nextFollowUpAt, input.context.userId],
  );
  await client.query(`UPDATE public.clients SET last_contacted_at=NOW(), next_follow_up_at=$1, updated_at=NOW() WHERE id=$2 AND tenant_id=$3`, [input.nextFollowUpAt, input.clientId, input.context.tenantId]);
  return { id, nextAction: result.rows[0]?.next_action == null ? undefined : String(result.rows[0].next_action) };
}

export function appointmentFromIdempotency(row: QueryResultRow): CalendarAppointment | null {
  const raw = row.response_json as { appointment?: CalendarAppointment } | undefined;
  return raw?.appointment ?? null;
}

export { appointmentSnapshot };
