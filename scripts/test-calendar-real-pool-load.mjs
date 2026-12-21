#!/usr/bin/env node

/*
 * BD-CAL-MODULE-S56LOAD
 *
 * Local-only, synthetic PostgreSQL 17 pressure test. The parent creates a
 * fresh isolated database and a temporary NOSUPERUSER role with native
 * CONNECTION LIMIT 15; if that role cannot be created, the test stops rather
 * than substituting a fake pool or connection-layer limit. Pure old-4, pure
 * final-4 and pure final-6 groups each run three no-gate cold-start rounds.
 * The final-6 group also has a separate natural idle-timeout recovery round.
 * No .env file, customer data, password-bearing URL, or application credential
 * is read or printed.
 */

import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import ts from "typescript";

const OLD_SHA = "760c0a1078459e6138d202054d9be4c6a57f2c4e";
const WORK_ID = "BD-CAL-MODULE-S56LOAD";
const ROUND_COUNT = 3;
const OPERATIONS_PER_KIND = 4;
const EXTREME_CASE_COUNT = 6;
const INJECTED_CONNECTION_COUNT = 5;
const SLEEP_SECONDS = 0.35;
const NATURAL_RECOVERY_BUFFER_MS = 5_000;
const DEFAULT_OWNER_URL = "postgresql://postgres@127.0.0.1:55483/broker_desk_calendar_module_demo";
const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ownerUrl = process.env.BD_CAL_S56LOAD_OWNER_URL?.trim() || DEFAULT_OWNER_URL;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openInjectedConnections(connectionString, count) {
  assert.ok(Number.isInteger(count) && count > 0, "injected connection count must be positive");
  assertCredentialFreeUrl(connectionString);
  const clients = [];
  try {
    for (let index = 0; index < count; index += 1) {
      const client = new pg.Client({
        connectionString,
        connectionTimeoutMillis: 5_000,
        application_name: `${WORK_ID}-injected-${process.pid}-${index}`,
      });
      clients.push(client);
      await client.connect();
    }
    return clients;
  } catch (error) {
    await closeInjectedConnections(clients).catch(() => undefined);
    throw error;
  }
}

async function closeInjectedConnections(clients) {
  if (!clients?.length) return { requested: 0, released: 0 };
  const settled = await Promise.allSettled(clients.map((client) => client.end()));
  const rejected = settled.filter((item) => item.status === "rejected");
  if (rejected.length > 0) {
    const firstError = rejected[0].reason;
    throw Object.assign(new Error(`injected_connection_cleanup_failed_${rejected.length}`), { cause: firstError });
  }
  return { requested: clients.length, released: clients.length };
}

function assertCredentialFreeUrl(connectionString) {
  const parsed = new URL(connectionString);
  if (parsed.password) throw new Error("password_bearing_url_forbidden");
  return parsed;
}

function databaseUrl(baseUrl, databaseName, username = null) {
  const parsed = assertCredentialFreeUrl(baseUrl);
  parsed.pathname = `/${databaseName}`;
  parsed.password = "";
  if (username) parsed.username = username;
  return parsed.toString();
}

function quoteIdentifier(identifier) {
  assert.match(identifier, /^[a-z][a-z0-9_]{0,62}$/u);
  return `"${identifier}"`;
}

function sourceCandidates(base) {
  return [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, `${base}.cjs`, path.join(base, "index.ts")];
}

function resolveSourceModule(sourceRoot, fromFile, request) {
  const base = request.startsWith("@/")
    ? path.resolve(sourceRoot, "src", request.slice(2))
    : request.startsWith(".")
      ? path.resolve(path.dirname(fromFile), request)
      : null;
  if (!base) return null;
  return sourceCandidates(base).find((candidate) => existsSync(candidate)) ?? null;
}

function loadTypeScriptModule(sourceRoot, relativePath, appendedExports, cache = new Map()) {
  const absolutePath = path.resolve(sourceRoot, relativePath);
  if (cache.has(absolutePath)) return cache.get(absolutePath).exports;
  const source = `${readFileSync(absolutePath, "utf8")}\n${appendedExports}`;
  const compiled = ts.transpileModule(source, {
    fileName: absolutePath,
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const compiledModule = new Module(absolutePath);
  compiledModule.filename = absolutePath;
  compiledModule.paths = Module._nodeModulePaths(sourceRoot);
  cache.set(absolutePath, compiledModule);
  const originalRequire = compiledModule.require.bind(compiledModule);
  compiledModule.require = (request) => {
    if (request === "server-only") return {};
    const target = resolveSourceModule(sourceRoot, absolutePath, request);
    if (target?.endsWith(".ts") || target?.endsWith(".tsx")) return loadTypeScriptModule(sourceRoot, path.relative(sourceRoot, target), "", cache);
    return target ? originalRequire(target) : originalRequire(request);
  };
  compiledModule._compile(compiled, absolutePath);
  return compiledModule.exports;
}

function send(message) {
  if (typeof process.send === "function") process.send(message);
}

function waitForMessage(predicate) {
  return new Promise((resolve, reject) => {
    const onMessage = (message) => {
      if (!predicate(message)) return;
      process.off("message", onMessage);
      resolve(message);
    };
    process.on("message", onMessage);
    process.once("disconnect", () => {
      process.off("message", onMessage);
      reject(new Error("parent_disconnected"));
    });
  });
}

async function requestPermit(kind) {
  const requestId = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  send({ type: "acquire", requestId, kind });
  await waitForMessage((message) => message.type === "grant" && message.requestId === requestId);
  return requestId;
}

function releasePermit(requestId) {
  send({ type: "release", requestId });
}

function loadPools(sourceRoot, loadOrder) {
  const cache = new Map();
  let dataModule;
  let calendarModule;
  if (loadOrder === "data-first") {
    dataModule = loadTypeScriptModule(sourceRoot, "src/lib/data.postgres.ts", "export const __testGetRawPool = getRawPool;", cache);
    calendarModule = loadTypeScriptModule(sourceRoot, "src/lib/calendar/postgres-store.ts", "export const __testGetPool = getPool;", cache);
  } else {
    calendarModule = loadTypeScriptModule(sourceRoot, "src/lib/calendar/postgres-store.ts", "export const __testGetPool = getPool;", cache);
    dataModule = loadTypeScriptModule(sourceRoot, "src/lib/data.postgres.ts", "export const __testGetRawPool = getRawPool;", cache);
  }
  const dataPool = dataModule.__testGetRawPool();
  const calendarPool = calendarModule.__testGetPool();
  return { dataPool, calendarPool, sharedPool: dataPool === calendarPool };
}

async function endPools(dataPool, calendarPool) {
  if (calendarPool === dataPool) await dataPool.end();
  else await Promise.all([dataPool.end(), calendarPool.end()]);
  await sleep(40);
}

function poolSnapshot(dataPool, calendarPool) {
  return {
    dataTotal: Number(dataPool.totalCount),
    dataIdle: Number(dataPool.idleCount),
    dataWaiting: Number(dataPool.waitingCount),
    calendarTotal: Number(calendarPool.totalCount),
    calendarIdle: Number(calendarPool.idleCount),
    calendarWaiting: Number(calendarPool.waitingCount),
  };
}

function poolOptions(pool) {
  return {
    max: Number(pool.options.max),
    min: Number(pool.options.min),
    idleTimeoutMillis: Number(pool.options.idleTimeoutMillis),
    connectionTimeoutMillis: Number(pool.options.connectionTimeoutMillis),
  };
}

async function runBusinessRead({ pool, kind, tenantId, propertyId, appointmentId, subject }) {
  const permit = await requestPermit(kind);
  const startedAt = performance.now();
  let client = null;
  let connectionAcquired = false;
  let failed = false;
  try {
    client = await pool.connect();
    connectionAcquired = true;
    const pidResult = await client.query("SELECT pg_backend_pid() AS pid");
    const backendPid = Number(pidResult.rows[0]?.pid);
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.external_auth_subject', $1, true)", [subject]);
    let result;
    if (kind === "property") {
      result = await client.query(
        `WITH delay AS (SELECT pg_sleep($3::double precision) AS waited)
         SELECT p.* FROM public.properties p
         CROSS JOIN delay
         WHERE p.id = $1 AND p.tenant_id = $2
           AND p.owner_resolution_status = 'resolved'
           AND p.current_owner_user_id IS NOT NULL
         LIMIT 1`,
        [propertyId, tenantId, SLEEP_SECONDS],
      );
      assert.equal(result.rowCount, 1, "real property detail query must return the synthetic property");
      assert.equal(String(result.rows[0].id), propertyId, "property query returned an unexpected row");
    } else {
      result = await client.query(
        `WITH delay AS (SELECT pg_sleep($5::double precision) AS waited)
         SELECT a.id, a.tenant_id, a.property_ids, a.version, a.status, u.id AS assignee_id
           FROM public.appointments a
           JOIN public.users u ON u.id = a.assignee_id
           CROSS JOIN delay
          WHERE a.tenant_id = $1
            AND a.id = $2
            AND a.start_at < $3::timestamp
            AND a.end_at > $4::timestamp
          ORDER BY a.start_at, a.id`,
        [tenantId, appointmentId, "2097-01-03", "2097-01-01", SLEEP_SECONDS],
      );
      assert.equal(result.rowCount, 1, "real calendar query must return the synthetic appointment");
      assert.equal(String(result.rows[0].id), appointmentId, "calendar query returned an unexpected row");
      assert.ok((result.rows[0].property_ids ?? []).map(String).includes(propertyId), "calendar query lost the property relation");
    }
    await client.query("COMMIT");
    return { kind, backendPid, rowCount: result.rowCount, elapsedMs: Math.round(performance.now() - startedAt), retryCount: 0, connectionAcquired: true, released: true, failed: false };
  } catch (error) {
    failed = true;
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    return {
      kind,
      backendPid: null,
      rowCount: 0,
      elapsedMs: Math.round(performance.now() - startedAt),
      retryCount: 0,
      connectionAcquired,
      released: !connectionAcquired || Boolean(client),
      failed: true,
      errorCode: typeof error?.code === "string" ? error.code : "unknown",
      errorClass: error?.name || "Error",
    };
  } finally {
    if (client) client.release(failed);
    releasePermit(permit);
  }
}

async function workerMain() {
  const sourceRoot = process.env.BD_CAL_S56LOAD_SOURCE_ROOT;
  const variant = process.env.BD_CAL_S56LOAD_VARIANT;
  const loadOrder = process.env.BD_CAL_S56LOAD_ORDER;
  const tenantId = process.env.BD_CAL_S56LOAD_TENANT_ID;
  const propertyId = process.env.BD_CAL_S56LOAD_PROPERTY_ID;
  const appointmentId = process.env.BD_CAL_S56LOAD_APPOINTMENT_ID;
  const subject = process.env.BD_CAL_S56LOAD_SUBJECT;
  const databaseUrl = process.env.BD_CAL_S56LOAD_WORKER_URL;
  assert.ok(sourceRoot && existsSync(sourceRoot), "worker source root must exist");
  assert.ok(variant && loadOrder && tenantId && propertyId && appointmentId && subject && databaseUrl, "worker inputs must be complete");
  assertCredentialFreeUrl(databaseUrl);
  process.env.NODE_ENV = "production";
  process.env.DATA_DRIVER = "postgres";
  process.env.BROKER_DESK_LOCAL_RUNTIME = "1";
  process.env.BROKER_DESK_TEST_REQUEST_SCOPE = "1";
  process.env.BROKER_DESK_DEPLOYMENT_ENV = "preview";
  process.env.DATABASE_URL = databaseUrl;
  delete process.env.DATABASE_DEVELOPMENT_URL;
  delete globalThis.__brokerDeskPostgresPool;
  delete globalThis.__brokerDeskPostgresWarmup;
  delete globalThis.__brokerDeskPostgresSchemaEnsure;
  delete globalThis.__brokerDeskPostgresSchemaEnsured;

  let { dataPool, calendarPool, sharedPool } = loadPools(sourceRoot, loadOrder);
  assert.equal(sharedPool, variant === "final", `${variant} pool identity must match its expected lifecycle`);
  const poolConfiguration = { data: poolOptions(dataPool), calendar: poolOptions(calendarPool) };
  const coldAtReady = poolSnapshot(dataPool, calendarPool);
  send({ type: "ready", pid: process.pid, variant, loadOrder, sharedPool, poolConfiguration, coldAtReady, nodeEnv: process.env.NODE_ENV });
  const startMessage = await waitForMessage((message) => message.type === "start");
  await sleep(Math.max(0, Number(startMessage.startAt) - Date.now()));
  const actualStartAt = Date.now();
  const operations = [
    ...Array.from({ length: OPERATIONS_PER_KIND }, () => "property"),
    ...Array.from({ length: OPERATIONS_PER_KIND }, () => "calendar"),
  ];
  const results = await Promise.all(operations.map((kind) => runBusinessRead({ pool: kind === "property" ? dataPool : calendarPool, kind, tenantId, propertyId, appointmentId, subject })));
  const beforeEnd = poolSnapshot(dataPool, calendarPool);
  const recoveryOperations = [];
  let recoveryAfterEnd = null;
  let recoveryHeadroom = null;
  const naturalRecovery = process.env.BD_CAL_S56LOAD_NATURAL_RECOVERY === "1";
  if (naturalRecovery) {
    send({ type: "natural_recovery_ready", pid: process.pid, beforeEnd, poolConfiguration });
    const recoveryStart = await waitForMessage((message) => message.type === "natural_recovery_start");
    send({ type: "natural_recovery_started", pid: process.pid, startAt: Number(recoveryStart.startAt) });
    await sleep(Math.max(0, Number(recoveryStart.startAt) - Date.now()));
    recoveryOperations.push(...await Promise.all([
      runBusinessRead({ pool: dataPool, kind: "property", tenantId, propertyId, appointmentId, subject }),
      runBusinessRead({ pool: calendarPool, kind: "calendar", tenantId, propertyId, appointmentId, subject }),
    ]));
    recoveryHeadroom = { recoveryStartedAt: Date.now(), simultaneous: true, originalPool: true };
  }
  const afterRecovery = poolSnapshot(dataPool, calendarPool);
  await endPools(dataPool, calendarPool);
  recoveryAfterEnd = { beforeEnd: afterRecovery, dataTotal: Number(dataPool.totalCount), dataIdle: Number(dataPool.idleCount), calendarTotal: Number(calendarPool.totalCount), calendarIdle: Number(calendarPool.idleCount) };
  send({
    type: "result",
    pid: process.pid,
    variant,
    loadOrder,
    synchronizedStartAt: Number(startMessage.startAt),
    actualStartAt,
    sharedPool,
    poolConfiguration,
    coldAtReady,
    operations: results,
    recoveryOperations,
    beforeEnd,
    afterEnd: recoveryAfterEnd,
    recoveryAfterEnd,
    recoveryHeadroom,
  });
}

function createGate(limit) {
  let active = 0;
  let maxActive = 0;
  const waiting = [];
  const pump = () => {
    while (waiting.length > 0 && active < limit) {
      const { child, message } = waiting.shift();
      active += 1;
      maxActive = Math.max(maxActive, active);
      child.send({ type: "grant", requestId: message.requestId });
    }
  };
  return {
    acquire(child, message) { waiting.push({ child, message }); pump(); },
    release() { active = Math.max(0, active - 1); pump(); },
    snapshot() { return { limit: Number.isFinite(limit) ? limit : null, maxActive, queuedAtEnd: waiting.length, activeAtEnd: active }; },
  };
}

function startSynchronizedWorkers({ cases, sourceRootForVariant, ids, workerUrl, gate, adminClient, baselineDatabaseSessions, round, runMode, naturalRecovery, beforeNaturalRecovery = null }) {
  return new Promise((resolve, reject) => {
    const workers = [];
    const ready = [];
    const idleReady = [];
    const results = [];
    let settled = false;
    let naturalRecoveryStartSent = false;
    let naturalRecoveryPreparation = null;
    let recoveryHeadroom = null;
    const startAt = Date.now() + 500;
    const finish = () => {
      if (settled || results.length !== cases.length) return;
      settled = true;
      resolve({ results, readyCount: ready.length, synchronizedStartAt: startAt, recoveryHeadroom, readyMessages: ready.map((item) => item.message) });
      for (const child of workers) child.disconnect();
    };
    const resolveReady = (message, child) => {
      ready.push({ message, child });
      if (ready.length === cases.length) {
        for (const item of ready) item.child.send({ type: "start", startAt });
      }
    };
    const startNaturalRecoveryIfReady = async () => {
      if (!naturalRecovery || naturalRecoveryStartSent || idleReady.length !== cases.length) return;
      naturalRecoveryPreparation = beforeNaturalRecovery ? await beforeNaturalRecovery() : null;
      const observedIdleTimeouts = idleReady.flatMap((item) => [
        item.message.poolConfiguration.data.idleTimeoutMillis,
        item.message.poolConfiguration.calendar.idleTimeoutMillis,
      ]);
      assert.ok(observedIdleTimeouts.length > 0 && observedIdleTimeouts.every((value) => Number.isFinite(value) && value > 0), "natural recovery requires a positive observed idle timeout");
      assert.equal(new Set(observedIdleTimeouts).size, 1, "natural recovery requires one consistent observed idle timeout");
      const idleTimeoutMillis = observedIdleTimeouts[0];
      const waitStartedAt = Date.now();
      const waitUntil = waitStartedAt + idleTimeoutMillis + NATURAL_RECOVERY_BUFFER_MS;
      let snapshot = await serverSnapshot(adminClient);
      while (Date.now() < waitUntil || snapshot.databaseSessions > baselineDatabaseSessions) {
        await sleep(1000);
        snapshot = await serverSnapshot(adminClient);
      }
      recoveryHeadroom = {
        mode: "natural_original_pool",
        idleTimeoutMillis,
        bufferMillis: NATURAL_RECOVERY_BUFFER_MS,
        waitMillis: Date.now() - waitStartedAt,
        baselineDatabaseSessions,
        databaseSessionsBeforeRecovery: snapshot.databaseSessions,
        availableNativeConnections: 15 - snapshot.databaseSessions,
        injectedPressureRelease: naturalRecoveryPreparation,
        appPoolsClosedBeforeRecovery: false,
      };
      naturalRecoveryStartSent = true;
      const recoveryStartAt = Date.now() + 500;
      for (const item of idleReady) item.child.send({ type: "natural_recovery_start", startAt: recoveryStartAt });
    };
    for (const testCase of cases) {
      const child = fork(fileURLToPath(import.meta.url), ["--worker"], {
        cwd: SCRIPT_ROOT,
        env: {
          PATH: process.env.PATH || "",
          BD_CAL_S56LOAD_SOURCE_ROOT: sourceRootForVariant(testCase.variant),
          BD_CAL_S56LOAD_VARIANT: testCase.variant,
          BD_CAL_S56LOAD_ORDER: testCase.loadOrder,
          BD_CAL_S56LOAD_WORKER_URL: workerUrl,
          BD_CAL_S56LOAD_TENANT_ID: ids.tenantId,
          BD_CAL_S56LOAD_PROPERTY_ID: ids.propertyId,
          BD_CAL_S56LOAD_APPOINTMENT_ID: ids.appointmentId,
          BD_CAL_S56LOAD_SUBJECT: ids.subject,
          BD_CAL_S56LOAD_ROUND: String(round),
          BD_CAL_S56LOAD_RUN_MODE: runMode,
          BD_CAL_S56LOAD_NATURAL_RECOVERY: naturalRecovery ? "1" : "0",
        },
        silent: true,
      });
      workers.push(child);
      child.on("message", (message) => {
        if (message.type === "ready") resolveReady(message, child);
        else if (message.type === "acquire") gate.acquire(child, message);
        else if (message.type === "release") gate.release();
        else if (message.type === "natural_recovery_ready") {
          idleReady.push({ message, child });
          void startNaturalRecoveryIfReady().catch((error) => {
            if (settled) return;
            settled = true;
            for (const worker of workers) worker.disconnect();
            reject(error);
          });
        }
        else if (message.type === "result") {
          results.push({ ...message, round, runMode });
          finish();
        }
      });
      child.stderr?.on("data", () => undefined);
      child.on("error", (error) => { if (!settled) { settled = true; reject(error); } });
      child.on("exit", (code, signal) => {
        if (!settled && results.length !== cases.length) {
          settled = true;
          reject(new Error(`worker_exit_${code ?? "null"}_${signal ?? "none"}`));
        }
      });
    }
  });
}

async function serverSnapshot(client) {
  const result = await client.query(
    `SELECT current_database() AS database_name,
            current_user AS current_user_name,
            current_setting('server_version_num') AS server_version_num,
            current_setting('max_connections') AS max_connections,
            (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database())::int AS database_sessions`,
  );
  return {
    database: String(result.rows[0].database_name),
    role: String(result.rows[0].current_user_name),
    serverVersionNum: String(result.rows[0].server_version_num),
    maxConnections: Number(result.rows[0].max_connections),
    databaseSessions: Number(result.rows[0].database_sessions),
  };
}

async function setupSyntheticRows(client) {
  const suffix = `${Date.now()}_${process.pid}_${Math.random().toString(16).slice(2, 8)}`;
  const ids = {
    tenantId: `bd_s56load_tenant_${suffix}`,
    userId: `bd_s56load_user_${suffix}`,
    membershipId: `bd_s56load_membership_${suffix}`,
    propertyId: `bd_s56load_property_${suffix}`,
    appointmentId: `bd_s56load_appointment_${suffix}`,
    eventId: `bd_s56load_event_${suffix}`,
    subject: `synthetic:bd-cal-module-s56load:${suffix}`,
  };
  await client.query("BEGIN");
  try {
    await client.query(`INSERT INTO public.tenants (id,name,slug,account_type,status,purchased_seat_count) VALUES ($1,$2,$3,'company','active',1)`, [ids.tenantId, "BD-CAL-MODULE-S56LOAD synthetic tenant", `${ids.tenantId}-slug`]);
    await client.query(`INSERT INTO public.users (id,name,email,password_hash,external_auth_subject) VALUES ($1,$2,$3,'synthetic',$4)`, [ids.userId, "BD-CAL-MODULE-S56LOAD synthetic user", `${ids.userId}@example.invalid`, ids.subject]);
    await client.query(`INSERT INTO public.tenant_memberships (id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status) VALUES ($1,$2,$3,'tenant_owner','company_owner','active','manual','accepted')`, [ids.membershipId, ids.tenantId, ids.userId]);
    await client.query(`INSERT INTO public.properties (id,tenant_id,name,area,address,listing_price,notes,created_by_user_id,current_owner_user_id,visibility_scope,owner_resolution_status) VALUES ($1,$2,$3,'S56LOAD','S56LOAD synthetic address',100000,'S56LOAD synthetic property',$4,$4,'company_read','resolved')`, [ids.propertyId, ids.tenantId, "BD-CAL-MODULE-S56LOAD synthetic property", ids.userId]);
    await client.query(`INSERT INTO public.appointments (id,tenant_id,kind,start_at,end_at,property_ids,location,note,assignee_id,status,reminder_minutes,created_by_id) VALUES ($1,$2,'viewing','2097-01-02 09:00','2097-01-02 10:00',ARRAY[$3]::text[],'S56LOAD','S56LOAD synthetic appointment',$4,'confirmed',30,$4)`, [ids.appointmentId, ids.tenantId, ids.propertyId, ids.userId]);
    await client.query(`INSERT INTO public.appointment_events (id,tenant_id,appointment_id,operation_id,actor_id,source,action,summary,before_json,after_json) VALUES ($1,$2,$3,$4,$5,'human','create','S56LOAD synthetic event',NULL,'{}'::jsonb)`, [ids.eventId, ids.tenantId, ids.appointmentId, `${ids.eventId}_op`, ids.userId]);
    await client.query("COMMIT");
    return ids;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

async function cleanupSyntheticRows(client, ids) {
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM public.appointment_events WHERE tenant_id=$1", [ids.tenantId]);
    await client.query("DELETE FROM public.appointments WHERE tenant_id=$1", [ids.tenantId]);
    await client.query("DELETE FROM public.properties WHERE tenant_id=$1", [ids.tenantId]);
    await client.query("DELETE FROM public.tenant_memberships WHERE tenant_id=$1", [ids.tenantId]);
    await client.query("DELETE FROM public.users WHERE id=$1", [ids.userId]);
    await client.query("DELETE FROM public.tenants WHERE id=$1", [ids.tenantId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

async function createMinimalSchema(adminClient, role) {
  const roleName = quoteIdentifier(role);
  await adminClient.query(`GRANT USAGE ON SCHEMA public TO ${roleName}`);
  await adminClient.query(`
    CREATE TABLE public.tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, account_type TEXT NOT NULL, status TEXT NOT NULL, purchased_seat_count INTEGER NOT NULL);
    CREATE TABLE public.users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, password_hash TEXT NOT NULL, external_auth_subject TEXT);
    CREATE TABLE public.tenant_memberships (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, capability TEXT NOT NULL, status TEXT NOT NULL, invitation_provider TEXT NOT NULL, invitation_status TEXT NOT NULL);
    CREATE TABLE public.properties (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, area TEXT, address TEXT, listing_price INTEGER NOT NULL, notes TEXT, created_by_user_id TEXT, current_owner_user_id TEXT, visibility_scope TEXT, owner_resolution_status TEXT);
    CREATE TABLE public.appointments (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, kind TEXT NOT NULL, start_at TIMESTAMP NOT NULL, end_at TIMESTAMP NOT NULL, property_ids TEXT[] NOT NULL, location TEXT NOT NULL, note TEXT NOT NULL, assignee_id TEXT NOT NULL, status TEXT NOT NULL, reminder_minutes INTEGER NOT NULL, created_by_id TEXT NOT NULL);
    CREATE TABLE public.appointment_events (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, appointment_id TEXT NOT NULL, operation_id TEXT NOT NULL, actor_id TEXT NOT NULL, source TEXT NOT NULL, action TEXT NOT NULL, summary TEXT NOT NULL, before_json JSONB, after_json JSONB);
  `);
  await adminClient.query(`GRANT SELECT ON public.tenants, public.users, public.tenant_memberships, public.properties, public.appointments, public.appointment_events TO ${roleName}`);
}

async function tryNativeIsolation() {
  const suffix = `${Date.now()}_${process.pid}_${Math.random().toString(16).slice(2, 8)}`;
  const role = `bd_s56load_role_${suffix}`;
  const database = `bd_s56load_db_${suffix}`;
  const rootUrl = databaseUrl(ownerUrl, "postgres");
  let rootClient = null;
  let adminClient = null;
  let roleCreated = false;
  let databaseCreated = false;
  try {
    rootClient = new pg.Client({ connectionString: rootUrl, connectionTimeoutMillis: 5000, application_name: `${WORK_ID}-bootstrap` });
    await rootClient.connect();
    await rootClient.query(`CREATE ROLE ${quoteIdentifier(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 15`);
    roleCreated = true;
    await rootClient.query(`CREATE DATABASE ${quoteIdentifier(database)} OWNER postgres`);
    databaseCreated = true;
    await rootClient.query(`REVOKE CONNECT ON DATABASE ${quoteIdentifier(database)} FROM PUBLIC`);
    await rootClient.query(`GRANT CONNECT ON DATABASE ${quoteIdentifier(database)} TO ${quoteIdentifier(role)}`);
    const adminUrl = databaseUrl(ownerUrl, database);
    adminClient = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 5000, application_name: `${WORK_ID}-admin` });
    await adminClient.connect();
    await createMinimalSchema(adminClient, role);
    const workerUrl = databaseUrl(ownerUrl, database, role);
    const restricted = new pg.Client({ connectionString: workerUrl, connectionTimeoutMillis: 5000, application_name: `${WORK_ID}-restricted` });
    await restricted.connect();
    const roleState = await adminClient.query("SELECT rolsuper, rolconnlimit FROM pg_roles WHERE rolname=$1", [role]);
    assert.equal(roleState.rows[0]?.rolsuper, false, "temporary worker role must be NOSUPERUSER");
    assert.equal(Number(roleState.rows[0]?.rolconnlimit), 15, "temporary worker role must have native connection limit 15");
    await restricted.end();
    return { mode: "native_role_limit", role, database, workerUrl, adminClient, rootUrl, rootClient };
  } catch (error) {
    await adminClient?.end().catch(() => undefined);
    await rootClient?.end().catch(() => undefined);
    const cleanup = new pg.Client({ connectionString: rootUrl, connectionTimeoutMillis: 5000, application_name: `${WORK_ID}-cleanup` });
    await cleanup.connect().catch(() => undefined);
    if (databaseCreated) await cleanup.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(database)}`).catch(() => undefined);
    if (roleCreated) await cleanup.query(`DROP ROLE IF EXISTS ${quoteIdentifier(role)}`).catch(() => undefined);
    await cleanup.end().catch(() => undefined);
    return { mode: "fallback", reasonCode: typeof error?.code === "string" ? error.code : "unsupported" };
  }
}

async function dropNativeIsolation(native) {
  await native.adminClient?.end().catch(() => undefined);
  await native.rootClient?.end().catch(() => undefined);
  const cleanup = new pg.Client({ connectionString: native.rootUrl, connectionTimeoutMillis: 5000, application_name: `${WORK_ID}-cleanup` });
  await cleanup.connect();
  await cleanup.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(native.database)}`);
  await cleanup.query(`DROP ROLE IF EXISTS ${quoteIdentifier(native.role)}`);
  await cleanup.end();
}

function summarise(results) {
  const operations = results.flatMap((item) => item.operations);
  const recoveryOperations = results.flatMap((item) => item.recoveryOperations || []);
  const failures = operations.filter((item) => item.failed);
  const recoveryFailures = recoveryOperations.filter((item) => item.failed);
  return {
    totalOperations: operations.length,
    successfulOperations: operations.filter((item) => !item.failed).length,
    failedOperations: failures.length,
    failureTypes: [...new Set(failures.map((item) => `${item.errorCode}:${item.errorClass}`))],
    retryCount: operations.reduce((sum, item) => sum + Number(item.retryCount || 0), 0),
    propertyReads: operations.filter((item) => item.kind === "property" && !item.failed).length,
    calendarReads: operations.filter((item) => item.kind === "calendar" && !item.failed).length,
    backendPids: [...new Set(operations.map((item) => item.backendPid).filter(Boolean))].sort((a, b) => a - b),
    maxElapsedMs: Math.max(...operations.map((item) => item.elapsedMs), 0),
    allClientsReleased: results.every((item) => item.afterEnd.dataTotal === 0 && item.afterEnd.calendarTotal === 0),
    allOperationsReleased: operations.every((item) => item.released),
    startSkewMs: results.length > 0
      ? Math.max(...results.map((item) => item.actualStartAt)) - Math.min(...results.map((item) => item.actualStartAt))
      : null,
    recovery: {
      totalOperations: recoveryOperations.length,
      successfulOperations: recoveryOperations.filter((item) => !item.failed).length,
      failedOperations: recoveryFailures.length,
      failureTypes: [...new Set(recoveryFailures.map((item) => `${item.errorCode}:${item.errorClass}`))],
      retryCount: recoveryOperations.reduce((sum, item) => sum + Number(item.retryCount || 0), 0),
      allOperationsReleased: recoveryOperations.every((item) => item.released),
      allPoolsReleased: results.every((item) => item.recoveryAfterEnd
        && item.recoveryAfterEnd.dataTotal === 0
        && item.recoveryAfterEnd.calendarTotal === 0),
    },
    poolIdentity: results.map((item) => ({ variant: item.variant, loadOrder: item.loadOrder, sharedPool: item.sharedPool, poolConfiguration: item.poolConfiguration, coldAtReady: item.coldAtReady })),
    poolBeforeEnd: results.map((item) => ({ variant: item.variant, loadOrder: item.loadOrder, beforeEnd: item.beforeEnd })),
  };
}

async function runBatch({ cases, ids, workerUrl, adminClient, oldRoot, finalRoot, baselineDatabaseSessions, round, runMode, gateLimit, naturalRecovery = false, beforeNaturalRecovery = null }) {
  const gate = createGate(gateLimit);
  const startedAt = performance.now();
  const samples = [];
  let sampling = true;
  let sampleBusy = false;
  const sample = async () => {
    if (!sampling || sampleBusy) return;
    sampleBusy = true;
    try { samples.push((await serverSnapshot(adminClient)).databaseSessions); }
    finally { sampleBusy = false; }
  };
  const timer = setInterval(() => { void sample(); }, naturalRecovery ? 1000 : 10);
  await sample();
  const synchronized = await startSynchronizedWorkers({
    cases,
    sourceRootForVariant: (variant) => variant === "old" ? oldRoot : finalRoot,
    ids,
    workerUrl,
    adminClient,
    baselineDatabaseSessions,
    gate,
    round,
    runMode,
    naturalRecovery,
    beforeNaturalRecovery,
  });
  const results = synchronized.results;
  await sample();
  sampling = false;
  clearInterval(timer);
  const afterSnapshot = await serverSnapshot(adminClient);
  return {
    runMode,
    round,
    gate: gate.snapshot(),
    readyCount: synchronized.readyCount,
    synchronizedStartAt: synchronized.synchronizedStartAt,
    durationMs: Math.round(performance.now() - startedAt),
    peakDatabaseSessions: Math.max(...samples, 0),
    afterDatabaseSessions: afterSnapshot.databaseSessions,
    recoveryHeadroom: synchronized.recoveryHeadroom,
    readyMessages: synchronized.readyMessages,
    results,
    summary: summarise(results),
  };
}

async function main() {
  if (process.argv[2] === "--worker") {
    await workerMain();
    return;
  }
  assertCredentialFreeUrl(ownerUrl);
  const oldRoot = process.env.BD_CAL_S56LOAD_OLD_ROOT?.trim();
  const finalRoot = process.env.BD_CAL_S56LOAD_FINAL_ROOT?.trim() || SCRIPT_ROOT;
  assert.ok(oldRoot && existsSync(oldRoot), "old source root must be supplied from a local git archive");
  assert.ok(existsSync(finalRoot), "final source root must exist");
  const oldCases = [
    { variant: "old", loadOrder: "data-first" },
    { variant: "old", loadOrder: "calendar-first" },
    { variant: "old", loadOrder: "data-first" },
    { variant: "old", loadOrder: "calendar-first" },
  ];
  const finalCases = [
    { variant: "final", loadOrder: "data-first" },
    { variant: "final", loadOrder: "calendar-first" },
    { variant: "final", loadOrder: "data-first" },
    { variant: "final", loadOrder: "calendar-first" },
  ];
  let native = null;
  let adminClient = null;
  let ids = null;
  let workerUrl = ownerUrl;
  let before;
  const groupRuns = { old: [], final: [], final6: [] };
  let naturalRecoveryRun = null;
  let injectedConnections = null;
  let injectedPressureReady = null;
  let injectedPressureRelease = null;
  try {
    native = await tryNativeIsolation();
    assert.equal(native.mode, "native_role_limit", "this pressure test requires a fresh local NOSUPERUSER role with PostgreSQL CONNECTION LIMIT 15; no fake or connection-layer fallback is allowed");
    adminClient = native.adminClient;
    workerUrl = native.workerUrl;
    before = await serverSnapshot(adminClient);
    assert.match(before.serverVersionNum, /^17/u, "the target must be PostgreSQL 17");
    if (native.mode === "native_role_limit") assert.equal(before.database, native.database, "native mode must use the fresh isolated database");
    ids = await setupSyntheticRows(adminClient);
    const runPureGroup = async (variant, cases) => {
      const runs = [];
      for (let round = 1; round <= ROUND_COUNT; round += 1) {
        const run = await runBatch({
          cases,
          ids,
          workerUrl,
          adminClient,
          oldRoot,
          finalRoot,
          baselineDatabaseSessions: before.databaseSessions,
          round,
          runMode: `pure_${variant}_${cases.length}proc_cold_no_gate`,
          gateLimit: Number.POSITIVE_INFINITY,
        });
        assert.equal(run.readyCount, cases.length, `${variant} group must have all workers ready`);
        assert.ok(run.readyMessages.every((message) => message.variant === variant), `${variant} group must not mix source versions`);
        assert.ok(run.readyMessages.every((message) => message.coldAtReady.dataTotal === 0 && message.coldAtReady.calendarTotal === 0), `${variant} group must cold-start its pools`);
        assert.ok(run.summary.allClientsReleased && run.summary.allOperationsReleased, `${variant} group must release all clients`);
        assert.equal(run.afterDatabaseSessions, before.databaseSessions, `${variant} group must return sessions to baseline`);
        runs.push(run);
      }
      return runs;
    };
    groupRuns.old = await runPureGroup("old", oldCases);
    const betweenGroups = await serverSnapshot(adminClient);
    assert.equal(betweenGroups.databaseSessions, before.databaseSessions, "old group must release to baseline before final group");
    groupRuns.final = await runPureGroup("final", finalCases);
    const final6Cases = Array.from({ length: EXTREME_CASE_COUNT }, (_, index) => ({
      variant: "final",
      loadOrder: index % 2 === 0 ? "data-first" : "calendar-first",
    }));
    groupRuns.final6 = await runPureGroup("final", final6Cases);
    assert.ok(groupRuns.old.every((run) => run.summary.failedOperations > 0 && run.summary.failureTypes.length > 0 && run.summary.failureTypes.every((failureType) => failureType.startsWith("53300:"))), "old-4 control must retain native 53300 refusal");
    assert.ok(groupRuns.final.every((run) => run.summary.failedOperations === 0), "new-4 cold-start rounds must all succeed");
    assert.ok(groupRuns.final6.every((run) => run.summary.failedOperations === 0), "new-6 cold-start rounds must all succeed");
    if (native.mode === "native_role_limit") {
      injectedConnections = await openInjectedConnections(workerUrl, INJECTED_CONNECTION_COUNT);
      injectedPressureReady = await serverSnapshot(adminClient);
      assert.ok(
        injectedPressureReady.databaseSessions >= before.databaseSessions + INJECTED_CONNECTION_COUNT,
        "injected connections must be established before the six-worker pressure run",
      );
      naturalRecoveryRun = await runBatch({
        cases: final6Cases,
        ids,
        workerUrl,
        adminClient,
        oldRoot,
        finalRoot,
        baselineDatabaseSessions: before.databaseSessions,
        round: ROUND_COUNT + 1,
        runMode: "pure_final_6proc_natural_idle_recovery",
        gateLimit: Number.POSITIVE_INFINITY,
        naturalRecovery: true,
        beforeNaturalRecovery: async () => {
          injectedPressureRelease = await closeInjectedConnections(injectedConnections);
          injectedConnections = null;
          return injectedPressureRelease;
        },
      });
      assert.equal(naturalRecoveryRun.readyCount, final6Cases.length, "six-worker pressure run must have all workers ready");
      const pressureOperations = naturalRecoveryRun.results.flatMap((result) => result.operations);
      const pressureFailures = pressureOperations.filter((operation) => operation.failed);
      assert.ok(pressureFailures.length > 0, "six final workers must exercise the native connection-limit boundary");
      assert.ok(pressureFailures.every((operation) => operation.errorCode === "53300"), "injected pressure failures must be native 53300 refusals");
      assert.equal(naturalRecoveryRun.summary.recovery.totalOperations, final6Cases.length * 2, "natural recovery must issue two operations per final worker");
      assert.equal(naturalRecoveryRun.summary.recovery.successfulOperations, final6Cases.length * 2, "natural recovery must restore all 12 operations");
    }
    const afterWorkers = await serverSnapshot(adminClient);
    const allRuns = [...groupRuns.old, ...groupRuns.final, ...groupRuns.final6];
    const expectedOperations = ROUND_COUNT * (4 + 4 + EXTREME_CASE_COUNT) * OPERATIONS_PER_KIND * 2;
    const actualOperations = allRuns.reduce((sum, run) => sum + run.summary.totalOperations, 0);
    assert.equal(actualOperations, expectedOperations, "pure old and pure final groups must each issue three 4+4 rounds");
    assert.equal(afterWorkers.databaseSessions, before.databaseSessions, "all worker cleanup must return sessions to baseline");
    const mainFailures = allRuns.flatMap((run) => run.summary.failureTypes);
    const expectedOldBoundaryFailures = groupRuns.old.flatMap((run) => run.summary.failureTypes);
    const unexpectedMainFailures = [...groupRuns.final, ...groupRuns.final6].flatMap((run) => run.summary.failureTypes);
    const finalPassed = groupRuns.final.every((run) => run.summary.failedOperations === 0)
      && groupRuns.final6.every((run) => run.summary.failedOperations === 0);
    const pressureFailurePassed = !naturalRecoveryRun || (() => {
      const failures = naturalRecoveryRun.results.flatMap((result) => result.operations).filter((operation) => operation.failed);
      return failures.length > 0 && failures.every((operation) => operation.errorCode === "53300");
    })();
    const naturalRecoveryPassed = !naturalRecoveryRun || (
      naturalRecoveryRun.summary.recovery.failedOperations === 0
      && naturalRecoveryRun.summary.recovery.successfulOperations === final6Cases.length * 2
      && naturalRecoveryRun.summary.recovery.allOperationsReleased
      && naturalRecoveryRun.summary.recovery.allPoolsReleased
      && naturalRecoveryRun.recoveryHeadroom?.mode === "natural_original_pool"
      && naturalRecoveryRun.recoveryHeadroom?.appPoolsClosedBeforeRecovery === false
      && naturalRecoveryRun.recoveryHeadroom?.injectedPressureRelease?.released === INJECTED_CONNECTION_COUNT
    );
    const status = expectedOldBoundaryFailures.length > 0
      && expectedOldBoundaryFailures.every((failureType) => failureType.startsWith("53300:"))
      && unexpectedMainFailures.length === 0
      && finalPassed
      && pressureFailurePassed
      && naturalRecoveryPassed
      ? "passed"
      : "completed_with_boundary_failures";
    console.log(JSON.stringify({
      status,
      workId: WORK_ID,
      oldSha: OLD_SHA,
      finalSource: "T working-tree source copied to an independent temp entity",
      realPostgres: true,
      postgresMajor: 17,
      isolationMode: native.mode,
      nativeFallbackReasonCode: native.reasonCode || null,
      database: before.database,
      role: before.role,
      nativeConnectionLimit: native.mode === "native_role_limit" ? 15 : null,
      postgresMaxConnections: before.maxConnections,
      baselineDatabaseSessions: before.databaseSessions,
      afterDatabaseSessions: afterWorkers.databaseSessions,
      mainFailureTypes: mainFailures,
      expectedOldBoundaryFailureTypes: expectedOldBoundaryFailures,
      unexpectedMainFailureTypes: unexpectedMainFailures,
      injectedPressure: {
        requestedConnections: INJECTED_CONNECTION_COUNT,
        readyDatabaseSessions: injectedPressureReady?.databaseSessions ?? null,
        release: injectedPressureRelease,
      },
      runtimeParameterBranch: {
        nodeEnv: "production",
        databaseVariable: "DATABASE_URL",
        deploymentClassification: "preview_local_only",
        observed: {
          old: groupRuns.old[0]?.readyMessages?.map((message) => message.poolConfiguration),
          final: groupRuns.final[0]?.readyMessages?.map((message) => message.poolConfiguration),
        },
      },
      pureOldGroup: groupRuns.old.map((run) => ({ runMode: run.runMode, round: run.round, readyCount: run.readyCount, durationMs: run.durationMs, peakDatabaseSessions: run.peakDatabaseSessions, afterDatabaseSessions: run.afterDatabaseSessions, summary: run.summary })),
      pureFinalGroup: groupRuns.final.map((run) => ({ runMode: run.runMode, round: run.round, readyCount: run.readyCount, durationMs: run.durationMs, peakDatabaseSessions: run.peakDatabaseSessions, afterDatabaseSessions: run.afterDatabaseSessions, summary: run.summary })),
      pureFinal6Group: groupRuns.final6.map((run) => ({ runMode: run.runMode, round: run.round, readyCount: run.readyCount, durationMs: run.durationMs, peakDatabaseSessions: run.peakDatabaseSessions, afterDatabaseSessions: run.afterDatabaseSessions, summary: run.summary })),
      pureFinalNaturalRecovery: naturalRecoveryRun
        ? { runMode: naturalRecoveryRun.runMode, readyCount: naturalRecoveryRun.readyCount, durationMs: naturalRecoveryRun.durationMs, peakDatabaseSessions: naturalRecoveryRun.peakDatabaseSessions, recoveryHeadroom: naturalRecoveryRun.recoveryHeadroom, summary: naturalRecoveryRun.summary }
        : { skipped: true, reason: "native_role_limit_unavailable" },
      mixedReference: "旧混部结果仅作历史参考，不属于本轮纯旧/纯新主结果",
    }));
  } finally {
    const cleanupErrors = [];
    const attemptCleanup = async (label, action) => {
      try {
        await action();
      } catch (error) {
        cleanupErrors.push({ label, error });
      }
    };
    if (injectedConnections?.length) await attemptCleanup("injected_connections", () => closeInjectedConnections(injectedConnections));
    if (adminClient && ids) await attemptCleanup("synthetic_rows", () => cleanupSyntheticRows(adminClient, ids));
    if (native?.mode === "native_role_limit") await attemptCleanup("native_isolation", () => dropNativeIsolation(native));
    else await attemptCleanup("admin_client", () => adminClient?.end());
    if (cleanupErrors.length > 0) {
      const labels = cleanupErrors.map(({ label }) => label).join(",");
      throw Object.assign(new Error(`cleanup_failed:${labels}`), { code: "S56LOAD_CLEANUP_FAILED" });
    }
  }
}

main().catch((error) => {
  console.log(JSON.stringify({ status: "blocked_or_failed", workId: WORK_ID, errorCode: typeof error?.code === "string" ? error.code : "unknown", errorClass: error?.name || "Error", message: typeof error?.message === "string" ? error.message : "unknown" }));
  process.exitCode = 1;
});
