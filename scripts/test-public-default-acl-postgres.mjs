#!/usr/bin/env node
/*
 * Second-batch PostgreSQL 17 regression probe.
 *
 * Default mode creates and removes its own PG17 cluster under /private/tmp.
 * BD_ACL_LDEV_OWNER_URL is an optional LQA maintenance-cluster mode, but it is
 * accepted only for a numeric loopback test database. No application .env is
 * read, no remote target is accepted, and only databases created by this
 * process are eligible for cleanup.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "pg";
import { runPostgresMigrations } from "./run-postgres-migrations.mjs";
import { buildEmptyDatabasePrerequisiteSql } from "./postgres-migration-runner-utils.mjs";
import {
  assertNoCommandLineOverrides,
  assertTemporaryDatabaseName,
  parseLocalMaintenanceUrl,
} from "./postgres-local-safety.mjs";

const SCRIPT_NAME = "test-public-default-acl-postgres.mjs";
const GUARD_MIGRATION = "20261221_003_public_table_default_acl_guard.sql";
const FIRST_BATCH_MIGRATION = "20261221_002_system_table_acl_rls.sql";
const PRE_BOUNDARY_MIGRATION = "20260904_001_runtime_external_auth_subject_execute.sql";
const API_ROLES = ["anon", "authenticated", "service_role"];
const FIXTURE_CREATOR_ROLES = ["postgres", "supabase_admin"];

assertNoCommandLineOverrides(SCRIPT_NAME);

const postgresBinCandidates = [
  "/opt/homebrew/opt/postgresql@17/bin",
  "/usr/local/opt/postgresql@17/bin",
];
const postgresBin = postgresBinCandidates.find((candidate) =>
  ["initdb", "pg_ctl"].every((name) => existsSync(join(candidate, name))),
);

if (!postgresBin) {
  console.log(JSON.stringify({ status: "blocked", reason: "PostgreSQL 17 binaries are unavailable" }));
  process.exit(0);
}

const suppliedOwnerUrl = process.env.BD_ACL_LDEV_OWNER_URL?.trim() || null;
const supplied = suppliedOwnerUrl ? parseLocalMaintenanceUrl(suppliedOwnerUrl, SCRIPT_NAME) : null;
const suppliedBaseUrl = supplied?.url ?? null;
const suppliedTemplateDatabase = supplied?.databaseName ?? null;
const tempRoot = suppliedBaseUrl ? null : mkdtempSync(join(tmpdir(), "brokerdesk-default-acl-pg17-"));
const dataDirectory = tempRoot ? join(tempRoot, "data") : null;
const logPath = tempRoot ? join(tempRoot, "postgres.log") : null;
const port = supplied?.port ?? 55518;
const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
const databaseOrdinary = `bd_acl_ldev_ordinary_${suffix}`;
const databaseProvider = `bd_acl_ldev_provider_${suffix}`;
const databaseRestricted = `bd_acl_ldev_restricted_${suffix}`;
for (const databaseName of [databaseOrdinary, databaseProvider, databaseRestricted]) {
  assertTemporaryDatabaseName(databaseName, SCRIPT_NAME);
}
const createdDatabases = new Set();

const ownerUrl = (database) => {
  const url = suppliedBaseUrl
    ? new URL(suppliedBaseUrl)
    : new URL(`postgresql://postgres@127.0.0.1:${port}/${database}`);
  url.pathname = `/${database}`;
  url.search = "";
  url.hash = "";
  return url.toString();
};

const runBinary = (name, args) => execFileSync(join(postgresBin, name), args, {
  cwd: tempRoot,
  encoding: "utf8",
  env: { PATH: `${postgresBin}:/usr/bin:/bin`, LANG: "C", HOME: process.env.HOME },
  stdio: ["ignore", "pipe", "pipe"],
});

async function connect(connectionString) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  return client;
}

async function createDatabase(databaseName) {
  assertTemporaryDatabaseName(databaseName, SCRIPT_NAME);
  const client = await connect(ownerUrl("postgres"));
  try {
    await client.query(`CREATE DATABASE ${databaseName}`);
    createdDatabases.add(databaseName);
  } finally {
    await client.end();
  }
}

async function createProviderRoles() {
  const client = await connect(ownerUrl("postgres"));
  try {
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
          CREATE ROLE supabase_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          CREATE ROLE service_role NOLOGIN;
        END IF;
      END $$;
    `);
  } finally {
    await client.end();
  }
}

async function existingRoles(databaseName, names) {
  const client = await connect(ownerUrl(databaseName));
  try {
    return (await client.query(
      "SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = ANY($1::TEXT[]) ORDER BY rolname",
      [names],
    )).rows.map(({ rolname }) => rolname);
  } finally {
    await client.end();
  }
}

async function assertProviderRolesPresent(databaseName) {
  const roles = await existingRoles(databaseName, [...FIXTURE_CREATOR_ROLES, ...API_ROLES]);
  assert.deepEqual(
    roles,
    [...FIXTURE_CREATOR_ROLES, ...API_ROLES].sort(),
    `${SCRIPT_NAME} will not create cluster-global roles in supplied maintenance mode; prepare the isolated LQA cluster first`,
  );
}

async function seedOverbroadDefaults(databaseName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    const creators = (await client.query(
      "SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = ANY($1::TEXT[]) ORDER BY rolname",
      [FIXTURE_CREATOR_ROLES],
    )).rows.map(({ rolname }) => rolname);
    assert.ok(creators.includes("postgres"), "the PostgreSQL owner role must exist");
    const grantees = (await client.query(
      "SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = ANY($1::TEXT[]) ORDER BY rolname",
      [API_ROLES],
    )).rows.map(({ rolname }) => rolname);
    for (const creator of creators) {
      await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${creator} IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO PUBLIC`);
      if (grantees.length) {
        await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${creator} IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO ${grantees.join(", ")}`);
      }
    }
    return { creators, grantees };
  } finally {
    await client.end();
  }
}

async function defaultAclState(databaseName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    return (await client.query(`
      SELECT creator,
             EXISTS (
               SELECT 1
               FROM pg_catalog.pg_default_acl d
               CROSS JOIN LATERAL aclexplode(COALESCE(d.defaclacl, ARRAY[]::aclitem[])) a
               LEFT JOIN pg_catalog.pg_roles grantee ON grantee.oid = a.grantee
               WHERE d.defaclrole = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = creator)
                 AND d.defaclnamespace = 'public'::regnamespace
                 AND d.defaclobjtype = 'r'
                 AND (a.grantee = 0 OR grantee.rolname = ANY($1::TEXT[]))
             ) AS overbroad
      FROM unnest($2::TEXT[]) AS creators(creator)
      ORDER BY creator
    `, [API_ROLES, FIXTURE_CREATOR_ROLES])).rows;
  } finally {
    await client.end();
  }
}

async function tableApiPrivileges(databaseName, tableName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    return (await client.query(`
      SELECT role_name,
             has_table_privilege(role_name, format('public.%I', $1::TEXT), 'SELECT') AS select,
             has_table_privilege(role_name, format('public.%I', $1::TEXT), 'INSERT') AS insert,
             has_table_privilege(role_name, format('public.%I', $1::TEXT), 'UPDATE') AS update,
             has_table_privilege(role_name, format('public.%I', $1::TEXT), 'DELETE') AS delete
      FROM unnest($2::TEXT[]) AS roles(role_name)
      ORDER BY role_name
    `, [tableName, API_ROLES])).rows;
  } finally {
    await client.end();
  }
}

async function createAndCheckFutureTables(databaseName, creators) {
  const postgresTable = `bd_acl_ldev_future_postgres_${suffix}`;
  const supabaseAdminTable = `bd_acl_ldev_future_supabase_${suffix}`;
  const createdTables = new Set();
  const client = await connect(ownerUrl(databaseName));
  try {
    await client.query(`CREATE TABLE public.${postgresTable} (id TEXT PRIMARY KEY)`);
    createdTables.add(postgresTable);
    if (creators.includes("supabase_admin")) {
      await client.query("GRANT CREATE ON SCHEMA public TO supabase_admin");
      await client.query("SET ROLE supabase_admin");
      await client.query(`CREATE TABLE public.${supabaseAdminTable} (id TEXT PRIMARY KEY)`);
      createdTables.add(supabaseAdminTable);
      await client.query("RESET ROLE");
      await client.query("REVOKE CREATE ON SCHEMA public FROM supabase_admin");
    }

    const postgresPrivileges = await tableApiPrivileges(databaseName, postgresTable);
    for (const row of postgresPrivileges) {
      assert.deepEqual(
        [row.select, row.insert, row.update, row.delete],
        [false, false, false, false],
        `${row.role_name} must not inherit a broad default ACL on ${postgresTable}`,
      );
    }
    if (createdTables.has(supabaseAdminTable)) {
      const excludedPrivileges = await tableApiPrivileges(databaseName, supabaseAdminTable);
      for (const row of excludedPrivileges) {
        assert.deepEqual(
          [row.select, row.insert, row.update, row.delete],
          [true, true, true, true],
          `${row.role_name} must retain the pre-existing excluded supabase_admin default ACL on ${supabaseAdminTable}`,
        );
      }
    }
    return { postgresTable, supabaseAdminTable: createdTables.has(supabaseAdminTable) ? supabaseAdminTable : null };
  } finally {
    await client.query("RESET ROLE").catch(() => undefined);
    for (const tableName of createdTables) {
      await client.query(`DROP TABLE IF EXISTS public.${tableName}`).catch(() => undefined);
    }
    await client.end();
  }
}

async function prepareFirstBatch(databaseName) {
  await createDatabase(databaseName);
  if (suppliedBaseUrl) {
    const preBoundary = await runPostgresMigrations({
      databaseUrl: ownerUrl(databaseName),
      migrationsDirectory: resolve(new URL("..", import.meta.url).pathname, "db/migrations"),
      stopAfter: PRE_BOUNDARY_MIGRATION,
      log: () => undefined,
    });
    assert.equal(preBoundary.stoppedAfter, PRE_BOUNDARY_MIGRATION);
    const owner = await connect(ownerUrl(databaseName));
    try {
      await owner.query(buildEmptyDatabasePrerequisiteSql({ ownershipRole: "brokerdesk_admin" }).ownership);
    } finally {
      await owner.end();
    }
    const firstBatch = await runPostgresMigrations({
      databaseUrl: ownerUrl(databaseName),
      migrationsDirectory: resolve(new URL("..", import.meta.url).pathname, "db/migrations"),
      stopAfter: FIRST_BATCH_MIGRATION,
      log: () => undefined,
    });
    return { preBoundaryAppliedCount: preBoundary.appliedCount, firstBatch };
  }
  return runPostgresMigrations({
    databaseUrl: ownerUrl(databaseName),
    migrationsDirectory: resolve(new URL("..", import.meta.url).pathname, "db/migrations"),
    stopAfter: FIRST_BATCH_MIGRATION,
    prepareEmptyDatabase: true,
    log: () => undefined,
  });
}

async function applySecondBatch(databaseName, migrationExecutionRole = null) {
  const options = {
    databaseUrl: ownerUrl(databaseName),
    migrationsDirectory: resolve(new URL("..", import.meta.url).pathname, "db/migrations"),
    log: () => undefined,
  };
  if (migrationExecutionRole) {
    options.migrationExecutionRole = migrationExecutionRole;
    options.roleSwitchMigrations = [GUARD_MIGRATION];
  }
  return runPostgresMigrations(options);
}

async function ledgerContains(databaseName, migrationName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    return (await client.query(
      "SELECT EXISTS (SELECT 1 FROM public.broker_desk_schema_migrations WHERE name = $1) AS present",
      [migrationName],
    )).rows[0].present;
  } finally {
    await client.end();
  }
}

let running = false;
try {
  if (suppliedBaseUrl) {
    const probe = await connect(suppliedOwnerUrl);
    try {
      const identity = (await probe.query("SELECT current_database(), current_user, session_user, split_part(version(), ' ', 2) AS version")).rows[0];
      assert.equal(identity.current_database, suppliedTemplateDatabase);
      assert.equal(identity.current_user, "postgres");
      assert.equal(identity.session_user, "postgres");
      assert.match(identity.version, /^17\./u);
    } finally {
      await probe.end();
    }
    await assertProviderRolesPresent(suppliedTemplateDatabase);
  } else {
    runBinary("initdb", ["-D", dataDirectory, "-U", "postgres", "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=trust", "-c", "shared_memory_type=mmap", "-c", "dynamic_shared_memory_type=mmap"]);
    runBinary("pg_ctl", ["-D", dataDirectory, "-o", `-F -p ${port} -h 127.0.0.1`, "-l", logPath, "-w", "start"]);
    running = true;
  }

  const ordinarySetup = await prepareFirstBatch(databaseOrdinary);
  const ordinarySeed = await seedOverbroadDefaults(databaseOrdinary);
  const ordinaryBefore = await defaultAclState(databaseOrdinary);
  const ordinaryMigration = await applySecondBatch(databaseOrdinary);
  const ordinaryAfter = await defaultAclState(databaseOrdinary);
  if (!suppliedBaseUrl) {
    assert.deepEqual(ordinarySeed.creators, ["postgres"], "fresh ordinary installation must not contain supabase_admin");
  }
  assert.deepEqual(
    ordinaryAfter,
    ordinaryBefore.map(({ creator, overbroad }) => ({
      creator,
      overbroad: creator === "postgres" ? false : overbroad,
    })),
    "the guard changes only postgres defaults in the ordinary fixture",
  );

  if (!suppliedBaseUrl) await createProviderRoles();
  const providerSetup = await prepareFirstBatch(databaseProvider);
  const providerSeed = await seedOverbroadDefaults(databaseProvider);
  const providerBefore = await defaultAclState(databaseProvider);
  assert.ok(providerBefore.every(({ overbroad }) => overbroad), "provider fixture must contain overbroad defaults before guard migration");
  const providerMigration = await applySecondBatch(databaseProvider);
  const providerAfter = await defaultAclState(databaseProvider);
  assert.deepEqual(providerAfter, [
    { creator: "postgres", overbroad: false },
    { creator: "supabase_admin", overbroad: true },
  ]);
  const futureTables = await createAndCheckFutureTables(databaseProvider, providerSeed.creators);

  const restrictedSetup = await prepareFirstBatch(databaseRestricted);
  const restrictedSeed = await seedOverbroadDefaults(databaseRestricted);
  const restrictedBefore = await defaultAclState(databaseRestricted);
  assert.ok(restrictedBefore.every(({ overbroad }) => overbroad), "restricted fixture must contain overbroad defaults before guard migration");
  await assert.rejects(
    () => applySecondBatch(databaseRestricted, "brokerdesk_admin"),
    (error) => error?.code === "42501",
    "a restricted migration executor must fail with 42501 rather than partially applying the guard",
  );
  const restrictedAfter = await defaultAclState(databaseRestricted);
  assert.deepEqual(restrictedAfter, restrictedBefore, "failed guard must roll back all default ACL changes");
  assert.equal(await ledgerContains(databaseRestricted, GUARD_MIGRATION), false, "failed guard must not be recorded in the migration ledger");

  console.log(JSON.stringify({
    status: "passed",
    postgres: "17",
    mode: suppliedBaseUrl ? "dedicated-PG17-loopback-maintenance-cluster" : "fresh-PG17-cluster",
    databases: {
      ordinary: databaseOrdinary,
      provider: databaseProvider,
      restricted: databaseRestricted,
    },
    checks: [
      "ordinary local installation without supabase roles applies the guard without creating platform roles",
      "postgres defaults revoke PUBLIC and all present API-role grants while supabase_admin defaults remain unchanged",
      "future tables created by postgres inherit no direct API table privileges; the excluded supabase_admin path remains unchanged",
      "a restricted migration executor fails with 42501, leaves default ACLs unchanged, and records no guard migration",
      "only process-created temporary databases are cleaned up",
    ],
    setup: { ordinarySetup, providerSetup, restrictedSetup },
    ordinary: { before: ordinaryBefore, after: ordinaryAfter, migration: ordinaryMigration },
    provider: { before: providerBefore, after: providerAfter, migration: providerMigration, futureTables },
    restricted: { before: restrictedBefore, after: restrictedAfter, seed: restrictedSeed },
  }));
} finally {
  if (suppliedBaseUrl) {
    try {
      const cleanup = await connect(ownerUrl("postgres"));
      for (const databaseName of createdDatabases) {
        await cleanup.query(`DROP DATABASE IF EXISTS ${databaseName}`);
      }
      await cleanup.end();
    } catch {
      // Preserve the assertion result if cleanup itself fails.
    }
  } else if (running) {
    try {
      runBinary("pg_ctl", ["-D", dataDirectory, "-m", "fast", "-w", "stop"]);
    } catch {
      // Preserve the assertion result if cleanup itself fails.
    }
  }
  if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
}
