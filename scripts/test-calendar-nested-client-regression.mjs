#!/usr/bin/env node

/*
 * Local-only application-code regression for calendar transaction nesting.
 *
 * The real calendar service, calendar store, and PostgreSQL visibility
 * adapters are loaded. PostgreSQL itself is not started or contacted: the
 * store receives a synthetic Pool whose client is deliberately capped at two
 * sessions. This exercises the production call graph without credentials,
 * customer data, or a database.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.NODE_ENV = "development";
process.env.DATA_DRIVER = "postgres";
process.env.DATABASE_URL = "postgresql://synthetic.invalid/brokerdesk";
process.env.DATABASE_DEVELOPMENT_URL = process.env.DATABASE_URL;
process.env.BROKER_DESK_AUTH_MODE = "demo";
delete globalThis.__brokerDeskPostgresPool;

const tenantId = "tenant-calendar-synthetic";
const actorId = "user-calendar-synthetic";
const subject = "demo:calendar-synthetic";

function connectionError(code, message = code) {
  return Object.assign(new Error(message), { code });
}

function appointmentRow(values) {
  return {
    id: String(values[0]), tenant_id: tenantId, version: Number(values[2]), kind: values[3],
    start: String(values[4]).replace(/:00$/u, ""), end: String(values[5]).replace(/:00$/u, ""),
    client_id: values[6], case_id: values[7], property_ids: values[8] ?? [], location: values[9], note: values[10],
    assignee_id: values[11], assignee_name: "Calendar Synthetic Actor", status: values[12], reminder_minutes: values[13],
    created_at: "2030-01-01T00:00:00", updated_at: "2030-01-01T00:00:00", follow_up_id: values[17],
  };
}

class SyntheticClient {
  constructor(pool) {
    this.pool = pool;
    this.releaseCalls = [];
    this.queries = [];
    this.released = false;
  }

  async query(sql, values = []) {
    const normalized = String(sql).replace(/\s+/gu, " ").trim();
    this.queries.push({ sql: normalized, values });
    await new Promise((resolve) => setImmediate(resolve));

    if (normalized === "BEGIN" || normalized === "COMMIT" || normalized === "ROLLBACK") return { rows: [], rowCount: 0 };
    if (normalized.includes("set_config('app.external_auth_subject'")) return { rows: [], rowCount: 1 };
    if (normalized.includes("current_setting('app.external_auth_subject'")) {
      return { rows: [{ external_auth_subject: subject }], rowCount: 1 };
    }
    if (normalized.includes("FROM public.appointment_idempotency")) return { rows: [], rowCount: 0 };
    if (normalized.includes("FROM public.appointment_events")) return { rows: [], rowCount: 0 };
    if (normalized.includes("FROM brokerdesk_private.calendar_active_conflicts")) return { rows: [], rowCount: 0 };
    if (normalized.includes("FROM public.appointments")) {
      return { rows: this.pool.storedAppointment ? [this.pool.storedAppointment] : [], rowCount: this.pool.storedAppointment ? 1 : 0 };
    }
    if (normalized.startsWith("SELECT * FROM tenant_memberships")) {
      return {
        rows: [{ id: "membership-calendar-synthetic", tenant_id: tenantId, user_id: String(values[0]), role: "broker", capability: "ordinary_member", status: "active", invitation_provider: "manual", invitation_status: "accepted" }],
        rowCount: 1,
      };
    }
    if (normalized.startsWith("SELECT * FROM users WHERE id")) {
      return { rows: [{ id: String(values[0]), name: "Calendar Synthetic Actor", email: "calendar-synthetic@example.invalid", password_hash: "synthetic" }], rowCount: 1 };
    }
    if (normalized.startsWith("SELECT * FROM clients WHERE id")) {
      const id = String(values[0]);
      return {
        rows: [{
          id,
          tenant_id: id === "cross-tenant-client" ? "tenant-other" : tenantId,
          name: "Synthetic Client",
          phone: "",
          purpose: "purchase",
          stage: "contacted",
          temperature: "warm",
          owner_user_id: actorId,
          current_owner_user_id: actorId,
          visibility_scope: "private",
          owner_resolution_status: "resolved",
        }],
        rowCount: 1,
      };
    }
    if (normalized.startsWith("INSERT INTO public.appointments")) {
      this.pool.storedAppointment = appointmentRow(values);
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith("UPDATE public.appointments SET")) {
      if (this.pool.storedAppointment && this.pool.storedAppointment.id === String(values[0])) {
        Object.assign(this.pool.storedAppointment, {
          version: Number(values[2]), kind: values[3], start: String(values[4]).replace(/:00$/u, ""), end: String(values[5]).replace(/:00$/u, ""),
          client_id: values[6], case_id: values[7], property_ids: values[8] ?? [], location: values[9], note: values[10],
          assignee_id: values[11], status: values[12], reminder_minutes: values[13], follow_up_id: values[17],
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith("INSERT INTO public.appointment_events")) return { rows: [], rowCount: 1 };
    if (normalized.startsWith("INSERT INTO public.appointment_idempotency")) return { rows: [], rowCount: 1 };
    if (normalized.startsWith("INSERT INTO public.follow_ups")) return { rows: [{ id: values[0], next_action: values[5] }], rowCount: 1 };
    if (normalized.startsWith("UPDATE public.clients SET")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  }

  release(remove = false) {
    if (this.released) throw new Error("synthetic client released twice");
    this.released = true;
    this.releaseCalls.push(remove);
    this.pool.active -= 1;
  }
}

class SyntheticPool {
  constructor(options) {
    this.options = options;
    this.max = Number(options.max);
    this.active = 0;
    this.peak = 0;
    this.connectCalls = 0;
    this.clients = [];
    this.storedAppointment = null;
  }

  on() { return this; }

  async connect() {
    this.connectCalls += 1;
    if (this.active >= this.max) throw connectionError("pool_exhaustion", "synthetic same-pool nested checkout blocked");
    this.active += 1;
    this.peak = Math.max(this.peak, this.active);
    const client = new SyntheticClient(this);
    this.clients.push(client);
    return client;
  }
}

function resolveModule(fromFile, request) {
  const base = request.startsWith("@/")
    ? path.resolve(repoRoot, "src", request.slice(2))
    : request.startsWith(".")
      ? path.resolve(path.dirname(fromFile), request)
      : null;
  if (!base) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, `${base}.cjs`];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function loadTypeScriptModule(relativePath, cache, overrides = {}) {
  const absolutePath = path.resolve(repoRoot, relativePath);
  if (cache.has(absolutePath)) return cache.get(absolutePath).exports;
  const compiled = ts.transpileModule(readFileSync(absolutePath, "utf8"), {
    fileName: absolutePath,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiledModule = new Module(absolutePath);
  compiledModule.filename = absolutePath;
  compiledModule.paths = Module._nodeModulePaths(repoRoot);
  cache.set(absolutePath, compiledModule);
  const originalRequire = compiledModule.require.bind(compiledModule);
  compiledModule.require = (request) => {
    if (Object.prototype.hasOwnProperty.call(overrides, request)) return overrides[request];
    const target = resolveModule(absolutePath, request);
    if (target?.endsWith(".ts") || target?.endsWith(".tsx")) return loadTypeScriptModule(path.relative(repoRoot, target), cache, overrides);
    return target ? originalRequire(target) : originalRequire(request);
  };
  compiledModule._compile(compiled, absolutePath);
  return compiledModule.exports;
}

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "pg" && parent?.filename?.endsWith("src/lib/calendar/postgres-store.ts")) return { Pool: SyntheticPool };
  return originalLoad.call(this, request, parent, isMain);
};

try {
  const cache = new Map();
  const dataPostgres = loadTypeScriptModule("src/lib/data.postgres.ts", cache);
  const store = loadTypeScriptModule("src/lib/calendar/postgres-store.ts", cache);
  const visibility = loadTypeScriptModule("src/lib/visibility-resolver.ts", cache);
  const provenance = loadTypeScriptModule("src/lib/tenant-session-provenance.ts", cache);
  const dataApi = {
    getTenantMembershipWithClient: dataPostgres.getTenantMembershipWithClient,
    getUserByIdWithClient: dataPostgres.getUserByIdWithClient,
    resolveClientVisibilityForContextWithClient: dataPostgres.resolveClientVisibilityForContextWithClient,
    resolvePropertyVisibilityForContextWithClient: dataPostgres.resolvePropertyVisibilityForContextWithClient,
    resolveCaseVisibilityForContextWithClient: dataPostgres.resolveCaseVisibilityForContextWithClient,
    listClientsForContext: async () => [],
    listPropertiesForContext: async () => [],
    listBrokerageCasesForContext: async () => [],
  };
  const moduleState = { assertCalendarModuleEnabled: async () => undefined, CalendarModuleStateError: class CalendarModuleStateError extends Error {} };
  const sessionModule = { getTenantCapability: (membership) => membership.capability ?? "ordinary_member" };
  const permissionModule = { capabilityHasTenantPermission: () => true };
  const service = loadTypeScriptModule("src/lib/calendar/service.ts", cache, {
    "@/lib/data": dataApi,
    "@/lib/calendar/module-state": moduleState,
    "@/lib/tenant-session": sessionModule,
    "@/lib/tenant-permissions": permissionModule,
  });

  const session = {
    externalAuthSubject: subject,
    user: { id: actorId, name: "Calendar Synthetic Actor", externalAuthSubject: subject },
    tenant: { id: tenantId, status: "active" },
    membership: { id: "membership-calendar-synthetic", tenantId, userId: actorId, role: "broker", capability: "ordinary_member", status: "active" },
    serviceState: { status: "active", remainingDays: null },
  };
  provenance.registerTenantSessionProvenance(session);
  const context = visibility.createRequestContext(session);
  const command = (idempotencyKey, overrides = {}) => ({
    type: "create", idempotencyKey,
    payload: { kind: "call", start: "2030-01-02T09:00", end: "2030-01-02T10:00", location: "synthetic", note: "synthetic", clientId: "client-1", propertyIds: [], reminderMinutes: 30, ...overrides },
  });

  const source = readFileSync(path.resolve(repoRoot, "src/lib/calendar/service.ts"), "utf8");
  assert.match(source, /resolveClientVisibilityForContextWithClient/u);
  assert.match(source, /assigneeAccess\(input, fields\.assigneeId, client\)/u);
  assert.doesNotMatch(source, /resolveClientVisibilityForContext\(\{ context:/u, "calendar service must not reopen the data pool from an outer transaction");

  await store.withCalendarRead(context, async () => undefined);
  const pool = globalThis.__brokerDeskPostgresPool;
  assert.equal(pool.options.max, 2, "the real calendar store must construct the shared application pool with max=2");

  const held = await Promise.all([pool.connect(), pool.connect()]);
  await assert.rejects(() => pool.connect(), (error) => error?.code === "pool_exhaustion", "two held outer transactions must reproduce legacy same-pool nested starvation");
  held.forEach((client) => client.release(true));
  assert.equal(pool.active, 0, "legacy reproduction clients must be released");

  const concurrent = await Promise.all([
    service.executeCalendarCommand({ session, context, command: command("concurrent-a") }),
    service.executeCalendarCommand({ session, context, command: command("concurrent-b", { note: "synthetic b" }) }),
  ]);
  assert.equal(concurrent.length, 2);
  assert(concurrent.every((result) => result.ok), "two concurrent real service writes must complete with max=2");
  assert.equal(pool.active, 0, "successful concurrent writes must release both outer clients");
  assert.equal(pool.peak, 2, "concurrent writes must use at most the six-process budget per instance");

  const created = await service.executeCalendarCommand({ session, context, command: command("write-read-followup") });
  assert.equal(created.ok, true);
  const appointmentId = created.appointment.id;
  pool.storedAppointment.assignee_id = "another-user";
  const listed = await service.listCalendar({ session, context, url: new URL("http://synthetic.invalid/api/calendar?from=2030-01-02&to=2030-01-03") });
  assert.equal(listed.appointments.length, 1, "the read path must use the same transaction client for relation visibility");
  assert.equal(listed.appointments[0].id, appointmentId);

  pool.storedAppointment.assignee_id = actorId;
  const updated = await service.executeCalendarCommand({
    session, context,
    command: { type: "update", id: appointmentId, expectedVersion: 1, idempotencyKey: "same-client-update", payload: { note: "updated on outer client" } },
  });
  assert.equal(updated.ok, true, "the write relation path must reuse the outer client");
  const followup = await service.executeCalendarCommand({
    session, context,
    command: { type: "followup", id: appointmentId, expectedVersion: 2, idempotencyKey: "same-client-followup", payload: { content: "follow up", nextAction: "call" } },
  });
  assert.equal(followup.ok, true, "the follow-up visibility and write path must reuse the outer client");
  assert.equal(pool.active, 0);

  await assert.rejects(
    () => service.executeCalendarCommand({ session, context, command: command("cross-tenant-reject", { clientId: "cross-tenant-client" }) }),
    (error) => error?.code === "relation_forbidden",
    "a cross-tenant relation must fail closed inside the outer transaction",
  );
  assert.equal(pool.active, 0, "authorization rollback must release the outer client");

  const invalidContext = { ...context };
  await assert.rejects(
    () => store.withCalendarRead(invalidContext, async () => "must not run"),
    (error) => error?.code === "production_tenant_scope_required",
    "an unbranded context must not enter a calendar transaction",
  );
  assert.equal(pool.active, 0, "invalid context must rollback and release");

  const usedClients = pool.clients.filter((client) => client.queries.length > 0);
  assert(usedClients.length >= 6, "read, write, follow-up, rejection and concurrency paths must all exercise real outer clients");
  for (const client of usedClients) {
    const transactionStatements = client.queries.filter(({ sql }) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)).map(({ sql }) => sql);
    assert.equal(transactionStatements.filter((sql) => sql === "BEGIN").length, 1);
    assert.equal(transactionStatements.filter((sql) => sql === "COMMIT").length + transactionStatements.filter((sql) => sql === "ROLLBACK").length, 1);
    assert.equal(client.releaseCalls.length, 1, "only the outer transaction may release its client");
  }
  assert(pool.clients.some((client) => client.releaseCalls.includes(true)), "authorization and invalid-context failures must release with removal");

  console.log(JSON.stringify({
    status: "passed",
    databaseAccessed: false,
    applicationModules: ["calendar/service.ts", "calendar/postgres-store.ts", "data.postgres.ts"],
    defaultPoolMax: pool.options.max,
    legacyNestedStarvation: "reproduced at two held clients",
    concurrentWrites: concurrent.length,
    readPath: "same-client visibility",
    writePath: "same-client membership/user/relation",
    followUpPath: "same-client visibility plus append",
    crossTenantRejected: true,
    rollbackAndReleaseVerified: true,
    innerTransactionOrRelease: false,
    peakHeldClients: pool.peak,
  }));
} finally {
  Module._load = originalLoad;
}
