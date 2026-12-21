#!/usr/bin/env node

/*
 * Local-only calendar connection lifecycle regression.
 *
 * The application module is loaded with a synthetic Pool. No database URL,
 * environment file, customer data, or write request is used. The pg-pool
 * checks use the real installed node-postgres Pool with synthetic clients.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const context = { externalAuthSubject: "synthetic:calendar-stability", __syntheticCalendarContext: true };

// Satisfy the module's explicit Postgres readiness gate with a fake target.
// The synthetic Pool below intercepts all connection attempts, so this never
// reads or contacts an application database.
process.env.NODE_ENV = "development";
process.env.DATA_DRIVER = "postgres";
process.env.DATABASE_URL = "postgresql://synthetic.invalid/brokerdesk";
process.env.DATABASE_DEVELOPMENT_URL = process.env.DATABASE_URL;

const connectionError = (code, message = code) => Object.assign(new Error(message), { code });

class SyntheticClient {
  constructor({ broken = false, rollbackFails = false } = {}) {
    this.broken = broken;
    this.rollbackFails = rollbackFails;
    this.releaseCalls = [];
    this.queries = [];
    this.pool = null;
  }

  async query(sql) {
    this.queries.push(sql);
    if (this.rollbackFails && sql === "ROLLBACK") throw connectionError("ECONNRESET", "synthetic rollback cleanup failure");
    if (this.broken) throw connectionError("ECONNRESET", "synthetic socket closed after checkout");
    if (sql.includes("current_setting('app.external_auth_subject'")) {
      return { rows: [{ external_auth_subject: context.externalAuthSubject }] };
    }
    return { rows: [] };
  }

  release(remove = false) {
    this.releaseCalls.push(remove);
    this.pool.release(this, remove);
  }
}

function loadCalendarStore(plan) {
  delete globalThis.__brokerDeskPostgresPool;
  const moduleCache = new Map();
  let poolInstance;

  class SyntheticPool {
    constructor() {
      this.plan = [...plan];
      this.connectCalls = 0;
      this.idleClient = null;
      poolInstance = this;
    }

    on() {
      return this;
    }

    async connect() {
      this.connectCalls += 1;
      if (this.idleClient) {
        const client = this.idleClient;
        this.idleClient = null;
        return client;
      }
      const next = this.plan.shift();
      if (next instanceof Error) throw next;
      if (!next) throw new Error("synthetic pool plan exhausted");
      next.pool = this;
      return next;
    }

    release(client, remove) {
      if (remove) return;
      this.idleClient = client;
    }
  }

  const resolveAlias = (request) => {
    const relative = request.slice(2);
    const candidates = [".ts", ".tsx", ".mjs", ".js", ".cjs"].map((extension) => path.resolve(repoRoot, "src", `${relative}${extension}`));
    return candidates.find((candidate) => {
      try {
        readFileSync(candidate);
        return true;
      } catch {
        return false;
      }
    }) ?? candidates[0];
  };
  const loadTs = (sourcePath) => {
    const absolutePath = path.resolve(repoRoot, sourcePath);
    if (moduleCache.has(absolutePath)) return moduleCache.get(absolutePath).exports;
    const compiled = ts.transpileModule(readFileSync(absolutePath, "utf8"), {
      fileName: absolutePath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    const compiledModule = new Module(absolutePath);
    compiledModule.filename = absolutePath;
    compiledModule.paths = Module._nodeModulePaths(repoRoot);
    moduleCache.set(absolutePath, compiledModule);
    const originalRequire = compiledModule.require.bind(compiledModule);
    compiledModule.require = (request) => {
      if (request === "@/lib/visibility-resolver") {
        return { isRequestContext: (value) => value?.__syntheticCalendarContext === true };
      }
      return request.startsWith("@/") ? loadTs(resolveAlias(request)) : originalRequire(request);
    };
    compiledModule._compile(compiled, absolutePath);
    return compiledModule.exports;
  };

  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === "pg" && parent?.filename?.endsWith("src/lib/calendar/postgres-store.ts")) return { Pool: SyntheticPool };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return { store: loadTs("src/lib/calendar/postgres-store.ts"), getPool: () => poolInstance };
  } finally {
    Module._load = originalLoad;
  }
}

async function assertConnectionAcquireRetry() {
  const { store, getPool } = loadCalendarStore([
    connectionError("ECONNRESET", "synthetic Supavisor handshake reset"),
    new SyntheticClient(),
  ]);
  const value = await store.withCalendarRead(context, async () => "recovered-after-connect-only-failure");
  assert.equal(value, "recovered-after-connect-only-failure");
  assert.equal(getPool().connectCalls, 2, "only the connection acquisition may be retried once");
  return { connectCalls: getPool().connectCalls };
}

async function assertNonTransientSchemaErrorIsNotRetried() {
  const { store, getPool } = loadCalendarStore([
    connectionError("3F000", "database schema does not exist"),
    new SyntheticClient(),
  ]);
  await assert.rejects(
    () => store.withCalendarRead(context, async () => "must not run"),
    (error) => error?.code === "3F000",
  );
  assert.equal(getPool().connectCalls, 1, "3F000 is not a connection-transient retry class");
  return { connectCalls: getPool().connectCalls, code: "3F000" };
}

async function assertPoolExhaustionIsNotRetried() {
  const { store, getPool } = loadCalendarStore([
    connectionError("EMAXCONNSESSION", "synthetic upstream session cap"),
    new SyntheticClient(),
  ]);
  await assert.rejects(
    () => store.withCalendarRead(context, async () => "must not run"),
    (error) => error?.code === "calendar_store_unavailable" && error?.message === "日历服务暂时不可用。",
  );
  assert.equal(getPool().connectCalls, 1, "pool exhaustion must be classified, not retried");
  return { connectCalls: getPool().connectCalls, code: "calendar_store_unavailable" };
}

async function assertBrokenCheckedOutClientIsRemoved() {
  const broken = new SyntheticClient({ broken: true, rollbackFails: true });
  const { store, getPool } = loadCalendarStore([broken, new SyntheticClient()]);
  const primary = connectionError("ECONNRESET", "synthetic socket closed during transaction");
  await assert.rejects(
    () => store.withCalendarRead(context, async (client) => {
      client.broken = true;
      throw primary;
    }),
    (error) => error?.code === "calendar_store_unavailable" && error?.message === "日历服务暂时不可用。",
  );
  assert.deepEqual(broken.releaseCalls, [true], "a broken checked-out client must be released with removal");
  const value = await store.withCalendarRead(context, async () => "fresh-client");
  assert.equal(value, "fresh-client", "the next request must not reuse the broken client");
  assert.equal(getPool().connectCalls, 2);
  return { releaseWithError: broken.releaseCalls[0], connectCalls: getPool().connectCalls, safeConnectionClassification: true };
}

async function assertPermissionErrorIsNotRetried() {
  const { store, getPool } = loadCalendarStore([new SyntheticClient(), new SyntheticClient()]);
  const permission = connectionError("42501", "synthetic permission denied");
  await assert.rejects(
    () => store.withCalendarRead(context, async () => { throw permission; }),
    (error) => error === permission,
  );
  assert.equal(getPool().connectCalls, 1, "permission errors must not retry the transaction");
  return { connectCalls: getPool().connectCalls, preservedPermissionError: true };
}

async function assertInstalledPgPoolBehavior() {
  const { Pool } = pg;

  class FailingConnectClient extends EventEmitter {
    constructor() {
      super();
      this.connection = null;
      this._queryable = true;
      this._ending = false;
    }

    connect(callback) {
      callback(connectionError("ECONNRESET", "synthetic driver handshake failure"));
    }

    isConnected() {
      return false;
    }

    end(callback) {
      this._ending = true;
      callback?.();
    }
  }

  const failedPool = new Pool({ Client: FailingConnectClient, max: 1, connectionTimeoutMillis: 100 });
  await assert.rejects(() => failedPool.connect(), (error) => error?.code === "ECONNRESET");
  const failedCounts = { total: failedPool.totalCount, idle: failedPool.idleCount };
  await failedPool.end();
  assert.deepEqual(failedCounts, { total: 0, idle: 0 }, "pg-pool removes a client whose connect callback fails");

  class ConnectedClient extends EventEmitter {
    constructor() {
      super();
      this.connection = {};
      this._queryable = true;
      this._ending = false;
    }

    connect(callback) {
      this.connected = true;
      callback();
    }

    isConnected() {
      return this.connected === true;
    }

    end(callback) {
      this._ending = true;
      this.connected = false;
      callback?.();
    }
  }

  const checkedOutPool = new Pool({ Client: ConnectedClient, max: 1, idleTimeoutMillis: 1000 });
  const client = await checkedOutPool.connect();
  client.release(connectionError("ECONNRESET", "synthetic checked-out client failure"));
  const removedCounts = { total: checkedOutPool.totalCount, idle: checkedOutPool.idleCount };
  await checkedOutPool.end();
  assert.deepEqual(removedCounts, { total: 0, idle: 0 }, "pg-pool removes a released client when release receives an error");
  return { connectFailure: failedCounts, releaseError: removedCounts, driverVersion: pg.version ?? "unknown" };
}

async function assertPoolExhaustionIsBoundedByOneSharedPool() {
  const sessionServer = { active: 0, peak: 0, max: 6 };

  class SessionClient extends EventEmitter {
    constructor() {
      super();
      this.connection = {};
      this._queryable = true;
      this._ending = false;
      this.acquired = false;
    }

    connect(callback) {
      setImmediate(() => {
        if (sessionServer.active >= sessionServer.max) {
          callback(connectionError("EMAXCONNSESSION", "synthetic session cap reached"));
          return;
        }
        sessionServer.active += 1;
        sessionServer.peak = Math.max(sessionServer.peak, sessionServer.active);
        this.acquired = true;
        callback();
      });
    }

    isConnected() {
      return this.acquired;
    }

    query(_sql, _values, callback) {
      const cb = typeof _values === "function" ? _values : callback;
      setTimeout(() => cb?.(null, { rows: [] }), 25);
    }

    end(callback) {
      this._ending = true;
      if (this.acquired) {
        this.acquired = false;
        sessionServer.active -= 1;
      }
      callback?.();
    }
  }

  const queryBatch = (pool, count) => Promise.allSettled(
    Array.from({ length: count }, () => pool.query("SELECT 1")),
  );

  const oldDataPool = new pg.Pool({ Client: SessionClient, max: 4, connectionTimeoutMillis: 500, idleTimeoutMillis: 1000 });
  const oldCalendarPool = new pg.Pool({ Client: SessionClient, max: 4, connectionTimeoutMillis: 500, idleTimeoutMillis: 1000 });
  const oldResults = await Promise.all([queryBatch(oldDataPool, 4), queryBatch(oldCalendarPool, 4)]);
  const oldFailures = oldResults.flat().filter((result) => result.status === "rejected");
  const oldPeak = sessionServer.peak;
  await oldDataPool.end();
  await oldCalendarPool.end();

  sessionServer.active = 0;
  sessionServer.peak = 0;
  const sharedPool = new pg.Pool({ Client: SessionClient, max: 4, connectionTimeoutMillis: 500, idleTimeoutMillis: 1000 });
  const sharedResults = await queryBatch(sharedPool, 8);
  const sharedFailures = sharedResults.filter((result) => result.status === "rejected");
  const sharedPeak = sessionServer.peak;
  await sharedPool.end();

  assert(oldFailures.length > 0, "two independent same-role pools must reproduce session-cap failures");
  assert.equal(oldPeak, 6, "the synthetic session cap must be hit without exceeding it");
  assert.equal(sharedFailures.length, 0, "one bounded shared pool must queue within the session cap");
  assert.equal(sharedPeak, 4, "the shared pool must cap peak sessions at its max");
  return {
    syntheticSessionLimit: sessionServer.max,
    oldSeparatePools: { failures: oldFailures.length, peak: oldPeak },
    newSharedPool: { failures: sharedFailures.length, peak: sharedPeak },
  };
}

async function assertFourInstanceSessionCap() {
  const sessionServer = { active: 0, peak: 0, max: 15 };

  class SessionClient extends EventEmitter {
    constructor() {
      super();
      this.connection = {};
      this._queryable = true;
      this._ending = false;
      this.acquired = false;
    }

    connect(callback) {
      setImmediate(() => {
        if (sessionServer.active >= sessionServer.max) {
          callback(connectionError("EMAXCONNSESSION", "synthetic cap=15 reached"));
          return;
        }
        sessionServer.active += 1;
        sessionServer.peak = Math.max(sessionServer.peak, sessionServer.active);
        this.acquired = true;
        callback();
      });
    }

    isConnected() {
      return this.acquired;
    }

    query(_sql, _values, callback) {
      const cb = typeof _values === "function" ? _values : callback;
      setTimeout(() => cb?.(null, { rows: [] }), 25);
    }

    end(callback) {
      this._ending = true;
      if (this.acquired) {
        this.acquired = false;
        sessionServer.active -= 1;
      }
      callback?.();
    }
  }

  const queryBatch = (pool, count) => Promise.allSettled(
    Array.from({ length: count }, () => pool.query("SELECT 1")),
  );

  const oldInstances = Array.from({ length: 4 }, () => ({
    dataPool: new pg.Pool({ Client: SessionClient, max: 4, connectionTimeoutMillis: 500, idleTimeoutMillis: 1000 }),
    calendarPool: new pg.Pool({ Client: SessionClient, max: 4, connectionTimeoutMillis: 500, idleTimeoutMillis: 1000 }),
  }));
  const oldResults = await Promise.all(oldInstances.map(({ dataPool, calendarPool }) => Promise.all([
    queryBatch(dataPool, 4),
    queryBatch(calendarPool, 4),
  ])));
  const oldFailures = oldResults.flat(2).filter((result) => result.status === "rejected");
  const oldPeak = sessionServer.peak;
  await Promise.all(oldInstances.flatMap(({ dataPool, calendarPool }) => [dataPool.end(), calendarPool.end()]));
  const oldActiveAfterEnd = sessionServer.active;

  sessionServer.active = 0;
  sessionServer.peak = 0;
  const newInstances = Array.from({ length: 6 }, () => new pg.Pool({
    Client: SessionClient,
    max: 2,
    connectionTimeoutMillis: 1000,
    idleTimeoutMillis: 1000,
  }));
  const newStartedAt = performance.now();
  const newResults = await Promise.all(newInstances.map((pool) => queryBatch(pool, 8)));
  const newQueueElapsedMs = Math.round(performance.now() - newStartedAt);
  const newFailures = newResults.flat().filter((result) => result.status === "rejected");
  const newPeak = sessionServer.peak;
  await Promise.all(newInstances.map((pool) => pool.end()));
  const newActiveAfterEnd = sessionServer.active;

  assert(oldFailures.length > 0, "four old two-pool instances must reproduce cap=15 failures");
  assert.equal(oldPeak, 15, "old instances must reach, but not exceed, the upstream cap");
  assert.equal(oldActiveAfterEnd, 0, "old pool clients must be released after pool shutdown");
  assert.equal(newFailures.length, 0, "four bounded shared pools must queue below cap=15");
  assert.equal(newPeak, 12, "six instances times max=2 must peak at 12 sessions");
  assert(newQueueElapsedMs > 25 && newQueueElapsedMs < 1000, "new bounded pools must queue within the one-second checkout timeout");
  assert.equal(newActiveAfterEnd, 0, "new pool clients must be released after pool shutdown");
  return {
    syntheticSessionLimit: sessionServer.max,
    instances: 6,
    oldTwoPoolsPerInstance: { maxPerPool: 4, failures: oldFailures.length, peak: oldPeak, activeAfterEnd: oldActiveAfterEnd },
    newSharedPoolPerInstance: { maxPerPool: 2, failures: newFailures.length, peak: newPeak, spareSessions: 3, queueElapsedMs: newQueueElapsedMs, activeAfterEnd: newActiveAfterEnd },
  };
}

const storeSource = readFileSync(path.resolve(repoRoot, "src/lib/calendar/postgres-store.ts"), "utf8");
const migrationSource = readFileSync(path.resolve(repoRoot, "db/migrations/20261219_001_calendar_module_enablement.sql"), "utf8");
const readinessSource = readFileSync(path.resolve(repoRoot, "src/lib/production-readiness.ts"), "utf8");
const postgresDataSource = readFileSync(path.resolve(repoRoot, "src/lib/data.postgres.ts"), "utf8");
assert.match(storeSource, /FROM public\.appointments/u, "calendar appointment reads must use an explicit schema");
assert.match(storeSource, /FROM public\.appointment_events/u, "calendar event reads must use an explicit schema");
assert.match(storeSource, /__brokerDeskPostgresPool/u, "calendar store must reuse the same-role application pool");
assert.match(storeSource, /max: getDatabasePoolMax\(2\)/u, "calendar pool default must leave session-cap headroom");
assert.match(postgresDataSource, /max: getDatabasePoolMax\(2\)/u, "shared data pool default must leave session-cap headroom");
assert.equal((migrationSource.match(/SET search_path = pg_catalog, public, pg_temp/g) ?? []).length, 4, "calendar security functions must fix search_path");
assert.match(readinessSource, /production_database_unavailable/u, "database availability must have a safe readiness class");
assert.match(readinessSource, /EMAXCONNSESSION/u, "session-cap failures must be recognized explicitly");
assert.match(readinessSource, /code === "XX000"/u, "XX000 must have an explicit classification branch");
assert.match(readinessSource, /MaxClientsInSessionMode/u, "XX000 session-capacity wording must be whitelisted");
assert.match(readinessSource, /production_database_query_failed/u, "unknown database errors must retain a separate safe readiness class");
assert.match(postgresDataSource, /classifyProductionDatabaseError\(error, \{ allowMigrationClassification \}\)/u, "migration readiness must distinguish schema absence from query failure");

const results = {
  status: "passed",
  syntheticOnly: true,
  schemaSearchPath: "explicit public tables; four fixed SECURITY DEFINER search_path clauses",
  connectOnlyFailure: await assertConnectionAcquireRetry(),
  nonTransientSchemaFailure: await assertNonTransientSchemaErrorIsNotRetried(),
  poolExhaustionNotRetried: await assertPoolExhaustionIsNotRetried(),
  checkedOutClientFailure: await assertBrokenCheckedOutClientIsRemoved(),
  permissionFailure: await assertPermissionErrorIsNotRetried(),
  installedPgPool: await assertInstalledPgPoolBehavior(),
  poolExhaustion: await assertPoolExhaustionIsBoundedByOneSharedPool(),
  fourInstanceCap15: await assertFourInstanceSessionCap(),
};
console.log(JSON.stringify(results));
