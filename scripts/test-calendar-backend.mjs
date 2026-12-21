#!/usr/bin/env node
/*
 * Calendar Stage 1 backend contract and isolated-schema probe.
 *
 * The database run is deliberately isolated. It creates a disposable local
 * PostgreSQL cluster when the bundled local binaries are available, and never
 * falls back to DATABASE_URL or DATABASE_DEVELOPMENT_URL.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import Module from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { Client } from "pg";
import { runPostgresMigrations } from "./run-postgres-migrations.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (relative) => readFileSync(resolve(root, relative), "utf8");
const service = read("src/lib/calendar/service.ts");
const store = read("src/lib/calendar/postgres-store.ts");
const routes = `${read("src/app/api/calendar/route.ts")}\n${read("src/app/api/calendar/commands/route.ts")}`;
const contract = read("src/lib/calendar/contract.ts");
const migrations = readdirSync(resolve(root, "db/migrations")).filter((file) => /calendar_stage1\.sql$/u.test(file));
assert.deepEqual(migrations, ["20261218_001_calendar_stage1.sql"], "calendar Stage 1 must have exactly one additive migration");
const migration = read(`db/migrations/${migrations[0]}`);

for (const table of ["appointments", "appointment_events", "appointment_idempotency"]) {
  assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`));
  assert.match(migration, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
}
assert.match(migration, /CREATE TRIGGER appointments_relation_guard/u);
assert.match(migration, /source TEXT NOT NULL DEFAULT 'human'/u);
assert.match(migration, /UNIQUE \(tenant_id, operation_id\)/u);
assert.match(migration, /PRIMARY KEY \(tenant_id, key\)/u);
assert.doesNotMatch(migration, /ALTER TABLE public\.(clients|properties|brokerage_cases)\b/u, "calendar migration must not alter existing record tables");
assert.doesNotMatch(`${service}\n${routes}`, /local-runtime|local-store|local-synthetic|storage:\s*["']local-file/u, "formal calendar must not retain local fallback");
assert.match(contract, /dataMode:\s*["']postgres["']/u);
assert.match(contract, /storage:\s*["']postgres["']/u);
assert.match(store, /set_config\('app\.external_auth_subject'/u, "the PostgreSQL transaction must bind the authenticated subject");
assert.match(service, /idempotency_conflict/u);
assert.match(service, /version_conflict/u);
assert.match(service, /relation_forbidden/u);
assert.match(service, /appendFollowUpInTransaction/u);
assert.doesNotMatch(routes, /isLoopbackRequest|calendarLocalRuntimeStatus/u, "formal route must rely on the formal proxy and session gates");

const postgresBin = "/opt/homebrew/opt/postgresql@16/bin";
const databaseName = "broker_desk_calendar_stage1_test";
const runtimePassword = "calendar-stage1-runtime-test";
const canStartPostgres = ["initdb", "pg_ctl"].every((name) => existsSync(join(postgresBin, name)));
let database = { status: "blocked", reason: "本机 PostgreSQL 16 工具不可用；未接触任何数据库。" };

function runPostgresBinary(name, args, cwd) {
  return execFileSync(join(postgresBin, name), args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PATH: `${postgresBin}:/usr/bin:/bin`, LANG: "C" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function loadTypeScriptModule(filename, cache = new Map()) {
  const absolute = resolve(root, filename);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const compiled = ts.transpileModule(readFileSync(absolute, "utf8"), {
    fileName: absolute,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiledModule = new Module(absolute);
  compiledModule.filename = absolute;
  compiledModule.paths = Module._nodeModulePaths(root);
  cache.set(absolute, compiledModule);
  const originalRequire = compiledModule.require.bind(compiledModule);
  compiledModule.require = (request) => {
    if (request.startsWith("@/")) {
      const target = resolve(root, "src", request.slice(2));
      const candidate = [target, `${target}.ts`, `${target}.tsx`, `${target}.mjs`, `${target}.js`].find((item) => existsSync(item));
      return loadTypeScriptModule(candidate, cache);
    }
    if (request.startsWith(".")) {
      const target = resolve(dirname(absolute), request);
      const candidate = [target, `${target}.ts`, `${target}.tsx`, `${target}.mjs`, `${target}.js`].find((item) => existsSync(item));
      if (candidate?.endsWith(".ts") || candidate?.endsWith(".tsx")) return loadTypeScriptModule(candidate, cache);
      if (candidate) return originalRequire(candidate);
    }
    return originalRequire(request);
  };
  compiledModule._compile(compiled, absolute);
  return compiledModule.exports;
}

async function expectServiceError(run, code) {
  try {
    await run();
    assert.fail(`expected ${code}`);
  } catch (error) {
    assert.equal(error?.code, code, `expected ${code}, got ${error?.code ?? error}`);
  }
}

async function runIsolatedPostgres() {
  if (!canStartPostgres) return database;
  const tempRoot = mkdtempSync(join(tmpdir(), "brokerdesk-calendar-stage1-pg-"));
  const dataDirectory = join(tempRoot, "data");
  const logPath = join(tempRoot, "postgres.log");
  const port = 55478;
  const ownerUrl = `postgresql://postgres@127.0.0.1:${port}/${databaseName}`;
  const runtimeUrl = `postgresql://brokerdesk_runtime:${runtimePassword}@127.0.0.1:${port}/${databaseName}`;
  let running = false;
  try {
    runPostgresBinary("initdb", ["-D", dataDirectory, "-U", "qa_initializer", "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=trust"], tempRoot);
    runPostgresBinary("pg_ctl", ["-D", dataDirectory, "-o", `-F -p ${port} -h 127.0.0.1`, "-l", logPath, "-w", "start"], tempRoot);
    running = true;
    const bootstrap = new Client({ connectionString: `postgresql://qa_initializer@127.0.0.1:${port}/postgres`, connectionTimeoutMillis: 5000 });
    await bootstrap.connect();
    await bootstrap.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='postgres') THEN CREATE ROLE postgres LOGIN SUPERUSER CREATEDB CREATEROLE BYPASSRLS; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='brokerdesk_admin') THEN CREATE ROLE brokerdesk_admin NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='brokerdesk_runtime') THEN CREATE ROLE brokerdesk_runtime NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; END $$");
    await bootstrap.query(`CREATE DATABASE ${databaseName} OWNER postgres`);
    await bootstrap.end();

    const migrationResult = await runPostgresMigrations({ databaseUrl: ownerUrl, migrationsDirectory: resolve(root, "db/migrations"), prepareEmptyDatabase: true, log: () => undefined });
    const owner = new Client({ connectionString: ownerUrl, connectionTimeoutMillis: 5000 });
    await owner.connect();
    await owner.query(`ALTER ROLE brokerdesk_runtime LOGIN PASSWORD '${runtimePassword}'`);
    await owner.query(`
      INSERT INTO public.tenants (id,name,slug,account_type,status,purchased_seat_count)
      VALUES ('calendar_stage1_tenant','Calendar Stage 1 Synthetic','calendar-stage1-synthetic','company','active',3)
      ON CONFLICT (id) DO NOTHING
    `);
    await owner.query(`
      INSERT INTO public.users (id,name,email,password_hash,external_auth_subject)
      VALUES ('calendar_stage1_actor','Calendar Synthetic Actor','calendar-stage1-actor@example.invalid','synthetic','demo:calendar_stage1_actor'),
             ('calendar_stage1_other','Calendar Synthetic Other','calendar-stage1-other@example.invalid','synthetic','demo:calendar_stage1_other'),
             ('user_demo','Calendar Synthetic Repository Bridge','calendar-stage1-bridge@example.invalid','synthetic','demo:user_demo')
      ON CONFLICT (id) DO NOTHING
    `);
    await owner.query(`
      INSERT INTO public.tenant_memberships (id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status)
      VALUES ('calendar_stage1_membership','calendar_stage1_tenant','calendar_stage1_actor','broker','ordinary_member','active','manual','accepted'),
             ('calendar_stage1_other_membership','calendar_stage1_tenant','calendar_stage1_other','broker','ordinary_member','active','manual','accepted'),
             ('calendar_stage1_bridge_membership','calendar_stage1_tenant','user_demo','broker','ordinary_member','active','manual','accepted')
      ON CONFLICT (id) DO NOTHING
    `);
    await owner.end();

    process.env.NODE_ENV = "development";
    process.env.DATA_DRIVER = "postgres";
    process.env.DATABASE_URL = runtimeUrl;
    process.env.DATABASE_DEVELOPMENT_URL = runtimeUrl;
    process.env.BROKER_DESK_DEPLOYMENT_ENV = "staging";
    process.env.BROKER_DESK_TEST_REQUEST_SCOPE = "1";
    process.env.BROKER_DESK_AUTH_MODE = "demo";
    process.env.BROKER_DESK_LOCAL_RUNTIME = "1";
    const originalModuleLoad = Module._load;
    Module._load = function(request, parent, isMain) {
      if (request === "server-only") return {};
      return originalModuleLoad.call(this, request, parent, isMain);
    };
    const moduleCache = new Map();
    const serviceModule = loadTypeScriptModule("src/lib/calendar/service.ts", moduleCache);
    const storeModule = loadTypeScriptModule("src/lib/calendar/postgres-store.ts", moduleCache);
    const visibility = loadTypeScriptModule("src/lib/visibility-resolver.ts", moduleCache);
    const provenance = loadTypeScriptModule("src/lib/tenant-session-provenance.ts", moduleCache);
    const session = {
      externalAuthSubject: "demo:calendar_stage1_actor",
      user: { id: "calendar_stage1_actor", name: "Calendar Synthetic Actor", externalAuthSubject: "demo:calendar_stage1_actor" },
      tenant: { id: "calendar_stage1_tenant", status: "active" },
      membership: { id: "calendar_stage1_membership", tenantId: "calendar_stage1_tenant", userId: "calendar_stage1_actor", role: "broker", capability: "ordinary_member", status: "active" },
      serviceState: { status: "active", remainingDays: null },
    };
    provenance.registerTenantSessionProvenance(session);
    const context = visibility.createRequestContext(session);
    const otherSession = {
      externalAuthSubject: "demo:calendar_stage1_other",
      user: { id: "calendar_stage1_other", name: "Calendar Synthetic Other", externalAuthSubject: "demo:calendar_stage1_other" },
      tenant: { id: "calendar_stage1_tenant", status: "active" },
      membership: { id: "calendar_stage1_other_membership", tenantId: "calendar_stage1_tenant", userId: "calendar_stage1_other", role: "broker", capability: "ordinary_member", status: "active" },
      serviceState: { status: "active", remainingDays: null },
    };
    provenance.registerTenantSessionProvenance(otherSession);
    const otherContext = visibility.createRequestContext(otherSession);
    const command = (overrides = {}) => ({ type: "create", idempotencyKey: "calendar-stage1-create", payload: { kind: "call", start: "2030-01-02T09:00", end: "2030-01-02T10:00", location: "synthetic", note: "synthetic", propertyIds: [], reminderMinutes: 30, ...overrides } });
    const created = await serviceModule.executeCalendarCommand({ session, context, command: command() });
    assert.equal(created.ok, true);
    const appointmentId = created.appointment.id;
    const partiallyUpdated = await serviceModule.executeCalendarCommand({
      session,
      context,
      command: {
        type: "update",
        id: appointmentId,
        expectedVersion: 1,
        idempotencyKey: "calendar-stage1-partial-update",
        payload: { location: "synthetic updated location" },
      },
    });
    assert.equal(partiallyUpdated.ok, true);
    assert.equal(partiallyUpdated.appointment.version, 2);
    assert.equal(partiallyUpdated.appointment.status, "tentative", "partial update must preserve the existing status");
    assert.equal(partiallyUpdated.appointment.kind, "call", "partial update must preserve the existing kind");
    assert.equal(partiallyUpdated.appointment.start, "2030-01-02T09:00", "partial update must preserve the existing start");
    assert.equal(partiallyUpdated.appointment.end, "2030-01-02T10:00", "partial update must preserve the existing end");
    assert.equal(partiallyUpdated.appointment.location, "synthetic updated location");
    assert.equal(partiallyUpdated.appointment.note, "synthetic", "partial update must preserve the existing note");
    assert.deepEqual(partiallyUpdated.appointment.propertyIds, [], "partial update must preserve the existing property relations");
    assert.equal(partiallyUpdated.appointment.assigneeId, "calendar_stage1_actor", "partial update must preserve the existing assignee");
    assert.equal(partiallyUpdated.appointment.reminderMinutes, 30, "partial update must preserve the existing reminder");
    const explicitlyCleared = await serviceModule.executeCalendarCommand({
      session,
      context,
      command: {
        type: "update",
        id: appointmentId,
        expectedVersion: 2,
        idempotencyKey: "calendar-stage1-explicit-clear",
        payload: { note: "" },
      },
    });
    assert.equal(explicitlyCleared.ok, true);
    assert.equal(explicitlyCleared.appointment.version, 3);
    assert.equal(explicitlyCleared.appointment.note, "", "explicitly clearing note must remain an explicit clear");
    assert.equal(explicitlyCleared.appointment.status, "tentative", "explicit field clear must preserve status");
    const rescheduled = await serviceModule.executeCalendarCommand({
      session,
      context,
      command: {
        type: "reschedule",
        id: appointmentId,
        expectedVersion: 3,
        idempotencyKey: "calendar-stage1-reschedule",
        payload: { start: "2030-01-02T11:00", end: "2030-01-02T12:00", confirmation: "tentative" },
      },
    });
    assert.equal(rescheduled.ok, true);
    assert.equal(rescheduled.appointment.version, 4);
    assert.equal(rescheduled.appointment.status, "tentative", "reschedule must preserve the appointment status");
    assert.equal(rescheduled.appointment.start, "2030-01-02T11:00");
    assert.equal(rescheduled.appointment.end, "2030-01-02T12:00");
    assert.equal(rescheduled.appointment.location, "synthetic updated location", "reschedule must preserve non-time fields");
    assert.equal(rescheduled.appointment.note, "", "reschedule must preserve an explicitly cleared field");
    assert.equal(rescheduled.appointment.reminderMinutes, 30, "reschedule must preserve the reminder");
    const reopenedAfterReschedule = await serviceModule.listCalendar({ session, context, url: new URL("http://127.0.0.1/api/calendar?from=2030-01-02&to=2030-01-03") });
    const reopenedAppointment = reopenedAfterReschedule.appointments.find((item) => item.id === appointmentId);
    assert.ok(reopenedAppointment, "the rescheduled appointment must persist and reopen from PostgreSQL");
    assert.equal(reopenedAppointment.start, "2030-01-02T11:00");
    assert.equal(reopenedAppointment.end, "2030-01-02T12:00");
    assert.equal(reopenedAppointment.status, "tentative");
    assert.equal(reopenedAppointment.note, "");
    assert.equal(reopenedAppointment.can?.write, true, "the current assignee must retain write permission after reopen");
    await expectServiceError(() => serviceModule.executeCalendarCommand({
      session: otherSession,
      context: otherContext,
      command: { type: "update", id: appointmentId, expectedVersion: 4, idempotencyKey: "calendar-stage1-other-update", payload: { location: "unauthorized" } },
    }), "permission_denied");
    const otherList = await serviceModule.listCalendar({ session: otherSession, context: otherContext, url: new URL("http://127.0.0.1/api/calendar?from=2030-01-02&to=2030-01-03") });
    assert.equal(otherList.appointments.length, 0, "another ordinary member must not read the private appointment");
    const replayed = await serviceModule.executeCalendarCommand({ session, context, command: command() });
    assert.equal(replayed.ok, true);
    assert.equal(replayed.operationId, created.operationId, "same idempotency key must replay the stored operation");
    const listed = await serviceModule.listCalendar({ session, context, url: new URL("http://127.0.0.1/api/calendar?from=2030-01-02&to=2030-01-03") });
    assert.equal(listed.dataMode, "postgres");
    assert.equal(listed.storage, "postgres");
    assert.equal(listed.appointments.length, 1, "the appointment must persist and reopen from PostgreSQL");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { ...command({ start: "2030-01-02T11:00", end: "2030-01-02T12:00" }), idempotencyKey: "calendar-stage1-create" } }), "idempotency_conflict");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { type: "update", id: appointmentId, expectedVersion: 0, idempotencyKey: "calendar-stage1-version", payload: {} } }), "version_conflict");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { type: "create", idempotencyKey: "calendar-stage1-ai", source: "ai", payload: { kind: "call", start: "2030-01-02T11:00", end: "2030-01-02T12:00" } } }), "ai_disabled");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { type: "create", idempotencyKey: "calendar-stage1-forged-relation", payload: { kind: "call", start: "2030-01-02T11:00", end: "2030-01-02T12:00", clientId: "synthetic-client-does-not-exist" } } }), "relation_forbidden");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { type: "create", idempotencyKey: "calendar-stage1-overlap", payload: { kind: "call", start: "2030-01-02T11:30", end: "2030-01-02T12:30" } } }), "assignee_conflict");
    await expectServiceError(() => serviceModule.executeCalendarCommand({ session, context, command: { type: "create", idempotencyKey: "calendar-stage1-other-assignee", payload: { kind: "call", start: "2030-01-02T11:00", end: "2030-01-02T12:00", assigneeId: "calendar_stage1_other" } } }), "assignee_forbidden");

    const runtime = new Client({ connectionString: runtimeUrl, connectionTimeoutMillis: 5000 });
    await runtime.connect();
    await runtime.query("BEGIN");
    await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", ["demo:calendar_stage1_actor"]);
    const visible = await runtime.query("SELECT id,version FROM public.appointments WHERE id=$1", [appointmentId]);
    assert.equal(visible.rowCount, 1, "authenticated owner must read the appointment through RLS");
    await runtime.query("COMMIT");
    await runtime.query("BEGIN");
    await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", ["demo:calendar_stage1_other"]);
    const hidden = await runtime.query("SELECT id FROM public.appointments WHERE id=$1", [appointmentId]);
    assert.equal(hidden.rowCount, 0, "another tenant member must not read an owner-private appointment");
    await runtime.query("COMMIT");
    await runtime.end();

    const beforeRollback = await serviceModule.listCalendar({ session, context, url: new URL("http://127.0.0.1/api/calendar?from=2030-01-02&to=2030-01-03") });
    try {
      await storeModule.withCalendarTransaction(context, async () => { throw new Error("synthetic_transaction_rollback"); });
      assert.fail("expected synthetic transaction rollback");
    } catch (error) {
      assert.match(error.message, /synthetic_transaction_rollback/u);
    }
    const afterRollback = await serviceModule.listCalendar({ session, context, url: new URL("http://127.0.0.1/api/calendar?from=2030-01-02&to=2030-01-03") });
    assert.equal(afterRollback.appointments.length, beforeRollback.appointments.length, "failed transaction must not change persisted appointments");
    database = { status: "passed", migrationApplied: migrationResult.appliedCount, useCases: ["create", "list/reopen", "idempotent replay", "version conflict", "AI rejection", "forged relation rejection", "assignee overlap", "RLS isolation", "transaction rollback"] };
  } finally {
    if (running) runPostgresBinary("pg_ctl", ["-D", dataDirectory, "-m", "fast", "-w", "stop"], tempRoot);
    rmSync(tempRoot, { recursive: true, force: true });
  }
  return database;
}

if (canStartPostgres) {
  try {
    database = await runIsolatedPostgres();
  } catch (error) {
    const detail = `${error?.message ?? ""}\n${error?.stderr ?? ""}`;
    if (/Operation not permitted|could not create shared memory segment/u.test(detail)) {
      database = { status: "blocked", reason: "沙箱禁止本机 PostgreSQL 创建共享内存段；未连接现成或远端数据库。" };
    } else {
      throw error;
    }
  }
}

console.log(JSON.stringify({
  static: {
    status: "passed",
    migration: migrations[0],
    postgresOnly: true,
    sameOriginDelegatedToProxy: true,
    syntheticOnly: true,
  },
  database,
}));
