#!/usr/bin/env node

/*
 * Local-only real PostgreSQL pool-cap probe.
 *
 * It starts an ephemeral PostgreSQL cluster with max_connections=15 and uses
 * the installed node-postgres Pool against that cluster. It never reads an
 * application connection string and never runs migrations or business writes.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import Module from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const postgresBin = "/opt/homebrew/opt/postgresql@16/bin";
const port = 55481;
const databaseName = "brokerdesk_calendar_pool_cap_test";
const clusterRoot = mkdtempSync(path.join(tmpdir(), "brokerdesk-calendar-pool-cap-"));
const dataDirectory = path.join(clusterRoot, "data");
const logPath = path.join(clusterRoot, "postgres.log");
const connectionString = `postgresql://qa_initializer@127.0.0.1:${port}/${databaseName}`;
let running = false;
let actualPoolConstruction;

function runPostgresBinary(name, args) {
  return execFileSync(path.join(postgresBin, name), args, {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, PATH: `${postgresBin}:/usr/bin:/bin`, LANG: "C" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function resolveTypeScriptModule(fromFile, request) {
  const base = request.startsWith("@/")
    ? path.resolve(repoRoot, "src", request.slice(2))
    : request.startsWith(".")
      ? path.resolve(path.dirname(fromFile), request)
      : null;
  if (!base) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, `${base}.cjs`, path.join(base, "index.ts")];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function loadTypeScriptModule(relativePath, appendedExports, cache = new Map()) {
  const absolutePath = path.resolve(repoRoot, relativePath);
  if (cache.has(absolutePath)) return cache.get(absolutePath).exports;
  const source = `${readFileSync(absolutePath, "utf8")}\n${appendedExports}`;
  const compiled = ts.transpileModule(source, {
    fileName: absolutePath,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiledModule = new Module(absolutePath);
  compiledModule.filename = absolutePath;
  compiledModule.paths = Module._nodeModulePaths(repoRoot);
  cache.set(absolutePath, compiledModule);
  const originalRequire = compiledModule.require.bind(compiledModule);
  compiledModule.require = (request) => {
    if (request === "server-only") return {};
    const target = resolveTypeScriptModule(absolutePath, request);
    if (target?.endsWith(".ts") || target?.endsWith(".tsx")) return loadTypeScriptModule(path.relative(repoRoot, target), "", cache);
    return target ? originalRequire(target) : originalRequire(request);
  };
  compiledModule._compile(compiled, absolutePath);
  return compiledModule.exports;
}

async function verifyActualApplicationPoolReuse({ executeQueries = true } = {}) {
  delete globalThis.__brokerDeskPostgresPool;
  delete globalThis.__brokerDeskPostgresAdminPool;
  const moduleCache = new Map();
  const dataModule = loadTypeScriptModule("src/lib/data.postgres.ts", "export const __testGetRawPool = getRawPool;", moduleCache);
  const calendarModule = loadTypeScriptModule("src/lib/calendar/postgres-store.ts", "export const __testGetPool = getPool;", moduleCache);
  const adminModule = loadTypeScriptModule("src/lib/data.admin.postgres.ts", "export const __testGetAdminPool = getAdminPool;", moduleCache);

  const dataPool = dataModule.__testGetRawPool();
  const calendarPool = calendarModule.__testGetPool();
  const adminPool = adminModule.__testGetAdminPool();
  assert.equal(dataPool, calendarPool, "data.postgres.ts and calendar/postgres-store.ts must reuse one actual runtime pg.Pool");
  assert.equal(dataPool.options.max, 2, "shared application pool must use max=2");
  assert.equal(calendarPool.options.max, 2, "calendar module must observe the shared application pool max=2");
  assert.notEqual(adminPool, dataPool, "admin-role pool must remain separate from the tenant/calendar pool");
  assert.equal(adminPool.options.max, 2, "admin-role pool must retain its independent max=2");

  if (executeQueries) {
    await Promise.all([
      dataPool.query("SELECT pg_sleep(0.02)"),
      calendarPool.query("SELECT pg_sleep(0.02)"),
      adminPool.query("SELECT pg_sleep(0.02)"),
    ]);
  }
  const result = {
    mode: executeQueries ? "real-postgres-query" : "actual-source-construction-only",
    sameTenantCalendarPool: true,
    sharedApplicationMax: dataPool.options.max,
    separateAdminPool: true,
    adminMax: adminPool.options.max,
    applicationPeak: dataPool.totalCount,
    adminPeak: adminPool.totalCount,
  };
  await Promise.all([dataPool.end(), adminPool.end()]);
  assert.equal(dataPool.totalCount, 0, "shared application pool must release all clients on close");
  assert.equal(adminPool.totalCount, 0, "admin-role pool must release all clients on close");
  return result;
}

async function queryBatch(pool, count) {
  return Promise.allSettled(Array.from({ length: count }, () => pool.query("SELECT pg_sleep(0.05)")));
}

async function samplePoolPeak(pools, work) {
  let peak = 0;
  const sampler = setInterval(() => {
    peak = Math.max(peak, pools.reduce((sum, pool) => sum + pool.totalCount, 0));
  }, 2);
  try {
    const result = await work();
    peak = Math.max(peak, pools.reduce((sum, pool) => sum + pool.totalCount, 0));
    return { result, peak };
  } finally {
    clearInterval(sampler);
  }
}

async function main() {
  process.env.NODE_ENV = "development";
  process.env.DATA_DRIVER = "postgres";
  process.env.DATABASE_URL = "postgresql://synthetic.invalid/brokerdesk";
  process.env.DATABASE_DEVELOPMENT_URL = process.env.DATABASE_URL;
  process.env.DATABASE_ADMIN_URL = process.env.DATABASE_URL;
  actualPoolConstruction = await verifyActualApplicationPoolReuse({ executeQueries: false });
  if (!existsSync(path.join(postgresBin, "initdb")) || !existsSync(path.join(postgresBin, "pg_ctl"))) {
    return { status: "blocked", reason: "本机 PostgreSQL 16 工具不可用；未读取任何应用数据库配置。", actualPoolConstruction };
  }

  runPostgresBinary("initdb", ["-D", dataDirectory, "-U", "qa_initializer", "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=trust"]);
  runPostgresBinary("pg_ctl", ["-D", dataDirectory, "-o", `-F -N 15 -p ${port} -h 127.0.0.1`, "-l", logPath, "-w", "start"]);
  running = true;

  const bootstrap = new pg.Client({ connectionString: `postgresql://qa_initializer@127.0.0.1:${port}/postgres`, connectionTimeoutMillis: 5000 });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${databaseName}`);
  await bootstrap.end();

  process.env.NODE_ENV = "development";
  process.env.DATA_DRIVER = "postgres";
  process.env.DATABASE_URL = connectionString;
  process.env.DATABASE_DEVELOPMENT_URL = connectionString;
  process.env.DATABASE_ADMIN_URL = connectionString;
  const actualApplicationPool = await verifyActualApplicationPoolReuse({ executeQueries: true });

  const oldInstances = Array.from({ length: 4 }, () => ({
    dataPool: new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 1000, idleTimeoutMillis: 100 }),
    calendarPool: new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 1000, idleTimeoutMillis: 100 }),
  }));
  const oldStartedAt = performance.now();
  const oldSample = await samplePoolPeak(
    oldInstances.flatMap(({ dataPool, calendarPool }) => [dataPool, calendarPool]),
    () => Promise.all(oldInstances.map(({ dataPool, calendarPool }) => Promise.all([
      queryBatch(dataPool, 4),
      queryBatch(calendarPool, 4),
    ]))),
  );
  const oldElapsedMs = Math.round(performance.now() - oldStartedAt);
  const oldFailures = oldSample.result.flat(2).filter((result) => result.status === "rejected");
  const oldFailureCodes = oldFailures.map((result) => result.reason?.code ?? "unknown");
  await Promise.all(oldInstances.flatMap(({ dataPool, calendarPool }) => [dataPool.end(), calendarPool.end()]));

  const newInstances = Array.from({ length: 6 }, () => new pg.Pool({
    connectionString,
    max: 2,
    connectionTimeoutMillis: 1000,
    idleTimeoutMillis: 100,
  }));
  const newStartedAt = performance.now();
  const newSample = await samplePoolPeak(newInstances, () => Promise.all(newInstances.map((pool) => queryBatch(pool, 8))));
  const newElapsedMs = Math.round(performance.now() - newStartedAt);
  const newFailures = newSample.result.flat().filter((result) => result.status === "rejected");
  await Promise.all(newInstances.map((pool) => pool.end()));

  assert(oldFailures.length > 0, "real PostgreSQL cap=15 must fail the old four-instance double-pool burst");
  assert(oldFailureCodes.some((code) => code === "53300"), "old failures must include PostgreSQL too-many-connections SQLSTATE");
  assert.equal(newFailures.length, 0, "real PostgreSQL cap=15 must queue the new six-instance max=2 pools");
  assert(newSample.peak <= 12, "new six-instance pools must stay at or below 12 sessions");
  assert(newElapsedMs > oldElapsedMs, "the successful bounded path should show queueing rather than immediate failure");

  return {
    status: "passed",
    realPostgres: true,
    postgresMajor: 16,
    upstreamSessionCap: 15,
    instances: 4,
    oldTwoPoolsPerInstance: { maxPerPool: 4, failures: oldFailures.length, failureCodes: [...new Set(oldFailureCodes)], poolClientAttemptPeak: oldSample.peak, elapsedMs: oldElapsedMs },
    newSharedPoolPerInstance: { maxPerPool: 2, failures: newFailures.length, peak: newSample.peak, elapsedMs: newElapsedMs, spareSessions: 3 },
    actualApplicationPool,
    connectionTimeoutMs: 1000,
    syntheticOnly: true,
  };
}

try {
  console.log(JSON.stringify(await main()));
} catch (error) {
  const detail = `${error?.message ?? ""}\n${error?.stderr ?? ""}`;
  if (/Operation not permitted|could not create shared memory segment|address already in use/u.test(detail)) {
    console.log(JSON.stringify({ status: "blocked", reason: "本地 PostgreSQL 隔离集群无法启动；未访问应用数据库。", actualPoolConstruction }));
  } else {
    throw error;
  }
} finally {
  if (running) {
    try {
      runPostgresBinary("pg_ctl", ["-D", dataDirectory, "-m", "fast", "-w", "stop"]);
    } catch {
      // Preserve the probe result; the cluster is disposable.
    }
  }
  rmSync(clusterRoot, { recursive: true, force: true });
}
