#!/usr/bin/env node
/*
 * First-batch system-table ACL/RLS regression probe.
 *
 * By default this script creates and removes its own PostgreSQL 17 cluster under
 * /private/tmp. An optional BD_ACL_LDEV_OWNER_URL is accepted only for a numeric
 * loopback test/maintenance database; it is never accepted for a remote target.
 * The script never reads application environment files.
 * Two databases cover both required role states:
 *   1. Supabase API roles absent before an empty local migration.
 *   2. Provider-like default table grants present before the migration.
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

assertNoCommandLineOverrides("test-calendar-system-table-acl-postgres.mjs");

const root = resolve(new URL("..", import.meta.url).pathname);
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
const supplied = suppliedOwnerUrl
  ? parseLocalMaintenanceUrl(suppliedOwnerUrl, "test-calendar-system-table-acl-postgres.mjs")
  : null;
const suppliedBaseUrl = supplied?.url ?? null;
const suppliedTemplateDatabase = supplied?.databaseName ?? null;
const tempRoot = suppliedBaseUrl ? null : mkdtempSync(join(tmpdir(), "brokerdesk-calendar-acl-pg17-"));
const dataDirectory = tempRoot ? join(tempRoot, "data") : null;
const logPath = tempRoot ? join(tempRoot, "postgres.log") : null;
const port = supplied?.port ?? 55517;
const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
const databaseMissingRoles = `bd_acl_ldev_missing_${suffix}`;
const databaseProviderRoles = `bd_acl_ldev_provider_${suffix}`;
assertTemporaryDatabaseName(databaseMissingRoles, "test-calendar-system-table-acl-postgres.mjs");
assertTemporaryDatabaseName(databaseProviderRoles, "test-calendar-system-table-acl-postgres.mjs");
const createdDatabases = new Set();
const ownerUrl = (databaseName) => {
  const url = suppliedBaseUrl ? new URL(suppliedBaseUrl) : new URL(`postgresql://postgres@127.0.0.1:${port}/${databaseName}`);
  url.pathname = `/${databaseName}`;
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

async function createDatabase(databaseName, templateDatabase = null) {
  assertTemporaryDatabaseName(databaseName, "test-calendar-system-table-acl-postgres.mjs");
  const client = await connect(ownerUrl("postgres"));
  try {
    await client.query(templateDatabase
      ? `CREATE DATABASE ${databaseName} TEMPLATE ${templateDatabase}`
      : `CREATE DATABASE ${databaseName}`);
    createdDatabases.add(databaseName);
  } finally {
    await client.end();
  }
}

async function createSupabaseRoles(databaseName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    await client.query(`
      DO $$
      BEGIN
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
    await client.query("ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role");
  } finally {
    await client.end();
  }
}

async function createInitializationMarker(databaseName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.broker_desk_initialization_control (
        id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
        project_ref TEXT NOT NULL,
        phase TEXT NOT NULL CHECK (phase IN ('initializing', 'complete')),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      INSERT INTO public.broker_desk_initialization_control (id, project_ref, phase)
      VALUES (TRUE, 'ilujuwuzaqwcbpnqixen', 'initializing')
      ON CONFLICT (id) DO UPDATE SET project_ref = EXCLUDED.project_ref, phase = EXCLUDED.phase
    `);
  } finally {
    await client.end();
  }
}

async function prepareProviderLikeGrants(databaseName, includeMarker) {
  const client = await connect(ownerUrl(databaseName));
  try {
    const roles = (await client.query(
      "SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') ORDER BY rolname",
    )).rows.map(({ rolname }) => rolname);
    assert.deepEqual(roles, ["anon", "authenticated", "service_role"], "shared synthetic PG17 must already provide the API roles");
    await client.query("GRANT ALL PRIVILEGES ON TABLE public.broker_desk_schema_migrations, public.guarantee_template_layout_versions TO anon, authenticated, service_role");
    if (includeMarker) {
      await client.query("GRANT ALL PRIVILEGES ON TABLE public.broker_desk_initialization_control TO anon, authenticated, service_role");
    }
  } finally {
    await client.end();
  }
}

async function inspectSystemTables(databaseName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    const tableState = (await client.query(`
      SELECT c.relname,
             pg_get_userbyid(c.relowner) AS owner,
             c.relrowsecurity AS rls,
             c.relforcerowsecurity AS force_rls
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'broker_desk_initialization_control',
          'broker_desk_schema_migrations',
          'guarantee_template_layout_versions'
        )
      ORDER BY c.relname
    `)).rows;
    const policies = (await client.query(`
      SELECT c.relname, p.polname, p.polcmd
      FROM pg_policy p
      JOIN pg_class c ON c.oid = p.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'broker_desk_initialization_control',
          'broker_desk_schema_migrations',
          'guarantee_template_layout_versions'
        )
      ORDER BY c.relname, p.polname
    `)).rows;
    const orderedMigrations = (await client.query(`
      SELECT name,
             row_number() OVER (ORDER BY name)::INTEGER AS position
      FROM public.broker_desk_schema_migrations
      WHERE name IN (
        '20260805_003_guarantee_template_layout_versions.sql',
        '20261221_002_system_table_acl_rls.sql'
      )
      ORDER BY name
    `)).rows;
    return { tableState, policies, orderedMigrations };
  } finally {
    await client.end();
  }
}

async function tablePrivileges(databaseName, roleName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    const rows = (await client.query(`
      SELECT table_name,
             has_table_privilege($1, format('public.%I', table_name), 'SELECT') AS select,
             has_table_privilege($1, format('public.%I', table_name), 'INSERT') AS insert,
             has_table_privilege($1, format('public.%I', table_name), 'UPDATE') AS update,
             has_table_privilege($1, format('public.%I', table_name), 'DELETE') AS delete,
             has_table_privilege($1, format('public.%I', table_name), 'TRUNCATE') AS truncate,
             has_table_privilege($1, format('public.%I', table_name), 'REFERENCES') AS references,
             has_table_privilege($1, format('public.%I', table_name), 'TRIGGER') AS trigger
      FROM unnest(ARRAY[
        'broker_desk_initialization_control',
        'broker_desk_schema_migrations',
        'guarantee_template_layout_versions'
      ]::TEXT[]) AS tables(table_name)
      ORDER BY table_name
    `, [roleName])).rows;
    return rows;
  } finally {
    await client.end();
  }
}

async function expectDenied(databaseName, roleName, tableName) {
  const client = await connect(ownerUrl(databaseName));
  try {
    await client.query(`SET ROLE ${roleName}`);
    await assert.rejects(
      () => client.query(`SELECT 1 FROM public.${tableName} LIMIT 1`),
      (error) => error?.code === "42501",
      `${roleName} must not read ${tableName}`,
    );
  } finally {
    await client.query("RESET ROLE").catch(() => undefined);
    await client.end();
  }
}

async function verifyRuntime(databaseName) {
  const runtime = await connect(ownerUrl(databaseName));
  try {
    await runtime.query("SET ROLE brokerdesk_runtime");
    const ledger = await runtime.query("SELECT count(*)::INTEGER AS count FROM public.broker_desk_schema_migrations");
    const layouts = await runtime.query("SELECT count(*)::INTEGER AS count FROM public.guarantee_template_layout_versions");
    assert.ok(ledger.rows[0].count > 0, "runtime must read the migration ledger");
    assert.ok(layouts.rows[0].count > 0, "runtime must read the template layout catalog");
    await assert.rejects(
      () => runtime.query("INSERT INTO public.broker_desk_schema_migrations (name, checksum) VALUES ('acl-denied', 'acl-denied')"),
      (error) => error?.code === "42501",
      "runtime must not write the migration ledger",
    );
    await assert.rejects(
      () => runtime.query("INSERT INTO public.guarantee_template_layout_versions (id, template_id, version_number, baseline_version, asset_fingerprint, layout_snapshot) VALUES ('acl-denied', 'zenhoren_individual_v1', 9999, 'acl', 'acl', '{}'::jsonb)"),
      (error) => error?.code === "42501",
      "runtime must not write the template layout catalog directly",
    );
    await assert.rejects(
      () => runtime.query("SELECT 1 FROM public.broker_desk_initialization_control LIMIT 1"),
      (error) => error?.code === "42501" || error?.code === "42P01",
      "runtime must not read the initialization marker",
    );
  } finally {
    await runtime.query("RESET ROLE").catch(() => undefined);
    await runtime.end();
  }
}

async function verifyPublicationFunction(databaseName) {
  const suffixValue = `acl_ldev_${suffix}`;
  const tenantId = `${suffixValue}_tenant`;
  const userId = `${suffixValue}_user`;
  const membershipId = `${suffixValue}_membership`;
  const subject = `${suffixValue}_subject`;
  const owner = await connect(ownerUrl(databaseName));
  try {
    await owner.query(
      `INSERT INTO public.users (id, name, email, password_hash, external_auth_subject)
       VALUES ($1, 'ACL synthetic platform owner', $2, 'synthetic', $3)`,
      [userId, `${userId}@example.invalid`, subject],
    );
    await owner.query(
      `INSERT INTO public.tenants (id, name, slug, account_type, status, purchased_seat_count)
       VALUES ($1, 'ACL synthetic tenant', $2, 'company', 'active', 1)`,
      [tenantId, `${tenantId}-slug`],
    );
    await owner.query(
      `INSERT INTO public.tenant_memberships
        (id, tenant_id, user_id, role, capability, status, invitation_provider, invitation_status)
       VALUES ($1, $2, $3, 'platform_owner', 'ordinary_member', 'active', 'manual', 'accepted')`,
      [membershipId, tenantId, userId],
    );
  } finally {
    await owner.end();
  }

  const runtime = await connect(ownerUrl(databaseName));
  try {
    await runtime.query("SET ROLE brokerdesk_runtime");
    await runtime.query("SELECT set_config('app.external_auth_subject', $1, false)", [subject]);
    const snapshot = {
      templateId: "zenhoren_individual_v1",
      baselineVersion: "acl_ldev_baseline_v1",
      assetFingerprint: "sha256:acl_ldev_synthetic",
      layoutOverrides: {},
      deletedOverlayFieldKeys: [],
      customOverlayFields: [],
    };
    const result = await runtime.query(
      `SELECT id, version_number
       FROM brokerdesk_private.publish_official_template_layout($1, $2, $3, $4, $5::JSONB, $6)`,
      [tenantId, snapshot.templateId, snapshot.baselineVersion, snapshot.assetFingerprint, JSON.stringify(snapshot), "ACL local regression"],
    );
    assert.equal(result.rowCount, 1, "the controlled template publication function must remain callable");
    assert.ok(result.rows[0].version_number > 1, "publication must append a new version through the function");
  } finally {
    await runtime.query("RESET ROLE").catch(() => undefined);
    await runtime.end();
  }

  const cleanup = await connect(ownerUrl(databaseName));
  try {
    await cleanup.query("DELETE FROM public.guarantee_template_layout_versions WHERE published_by_user_id = $1", [userId]);
    await cleanup.query("DELETE FROM public.audit_logs WHERE tenant_id = $1 OR user_id = $2 OR actor_id = $2", [tenantId, userId]);
    await cleanup.query("DELETE FROM public.tenant_memberships WHERE id = $1", [membershipId]);
    await cleanup.query("DELETE FROM public.tenants WHERE id = $1", [tenantId]);
    await cleanup.query("DELETE FROM public.users WHERE id = $1", [userId]);
  } finally {
    await cleanup.end();
  }
}

async function runDatabase(databaseName, { providerRoles, marker }) {
  await createDatabase(databaseName);
  if (marker) await createInitializationMarker(databaseName);
  let migrationResult;
  if (suppliedBaseUrl) {
    const preBoundary = await runPostgresMigrations({
      databaseUrl: ownerUrl(databaseName),
      migrationsDirectory: resolve(root, "db/migrations"),
      stopAfter: "20260904_001_runtime_external_auth_subject_execute.sql",
      log: () => undefined,
    });
    assert.equal(preBoundary.stoppedAfter, "20260904_001_runtime_external_auth_subject_execute.sql");
    const owner = await connect(ownerUrl(databaseName));
    try {
      await owner.query(buildEmptyDatabasePrerequisiteSql({ ownershipRole: "brokerdesk_admin" }).ownership);
    } finally {
      await owner.end();
    }
    if (providerRoles) await prepareProviderLikeGrants(databaseName, marker);
    migrationResult = await runPostgresMigrations({
      databaseUrl: ownerUrl(databaseName),
      migrationsDirectory: resolve(root, "db/migrations"),
      log: () => undefined,
    });
    migrationResult = { ...migrationResult, preBoundaryAppliedCount: preBoundary.appliedCount };
  } else {
    if (providerRoles) await createSupabaseRoles(databaseName);
    migrationResult = await runPostgresMigrations({
      databaseUrl: ownerUrl(databaseName),
      migrationsDirectory: resolve(root, "db/migrations"),
      prepareEmptyDatabase: true,
      log: () => undefined,
    });
  }
  assert.equal(migrationResult.stoppedAfter, null);
  if (marker) {
    const owner = await connect(ownerUrl(databaseName));
    try {
      await owner.query("UPDATE public.broker_desk_initialization_control SET phase = 'complete' WHERE id = TRUE");
    } finally {
      await owner.end();
    }
  }
  return migrationResult;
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
  } else {
    runBinary("initdb", ["-D", dataDirectory, "-U", "postgres", "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=trust", "-c", "shared_memory_type=mmap", "-c", "dynamic_shared_memory_type=mmap"]);
    runBinary("pg_ctl", ["-D", dataDirectory, "-o", `-F -p ${port} -h 127.0.0.1`, "-l", logPath, "-w", "start"]);
    running = true;
  }

  const missingResult = await runDatabase(databaseMissingRoles, { providerRoles: false, marker: false });
  const providerResult = await runDatabase(databaseProviderRoles, { providerRoles: true, marker: true });

  const missingState = await inspectSystemTables(databaseMissingRoles);
  const providerState = await inspectSystemTables(databaseProviderRoles);
  for (const state of [missingState, providerState]) {
    assert.deepEqual(
      state.tableState.map(({ relname, owner, rls, force_rls }) => ({ relname, owner, rls, force_rls })),
      [
        { relname: "broker_desk_initialization_control", owner: "postgres", rls: true, force_rls: true },
        { relname: "broker_desk_schema_migrations", owner: "postgres", rls: true, force_rls: true },
        { relname: "guarantee_template_layout_versions", owner: "postgres", rls: true, force_rls: true },
      ].filter(({ relname }) => state.tableState.some((row) => row.relname === relname)),
      "system-table owners and FORCE RLS state must be explicit",
    );
    assert.ok(state.policies.some(({ polname }) => polname === "brokerdesk_system_table_owner"));
    assert.ok(state.policies.some(({ polname }) => polname === "brokerdesk_system_table_runtime_read"));
    assert.deepEqual(state.orderedMigrations.map(({ name }) => name), [
      "20260805_003_guarantee_template_layout_versions.sql",
      "20261221_002_system_table_acl_rls.sql",
    ]);
  }

  const providerRoles = {};
  for (const role of ["anon", "authenticated", "service_role", "brokerdesk_runtime"]) {
    providerRoles[role] = await tablePrivileges(databaseProviderRoles, role);
  }
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const row of providerRoles[role]) {
      assert.deepEqual(
        Object.values(row).slice(1),
        [false, false, false, false, false, false, false],
        `${role} must have no direct privilege on ${row.table_name}`,
      );
    }
  }
  for (const row of providerRoles.brokerdesk_runtime) {
    const expected = row.table_name === "broker_desk_schema_migrations"
      || row.table_name === "guarantee_template_layout_versions";
    assert.equal(row.select, expected, `runtime SELECT ACL mismatch on ${row.table_name}`);
    assert.deepEqual(
      [row.insert, row.update, row.delete, row.truncate, row.references, row.trigger],
      [false, false, false, false, false, false],
      `runtime must not have non-SELECT privileges on ${row.table_name}`,
    );
  }

  await verifyRuntime(databaseProviderRoles);
  await verifyPublicationFunction(databaseProviderRoles);
  await expectDenied(databaseProviderRoles, "anon", "broker_desk_schema_migrations");
  await expectDenied(databaseProviderRoles, "authenticated", "guarantee_template_layout_versions");
  await expectDenied(databaseProviderRoles, "service_role", "broker_desk_initialization_control");

  console.log(JSON.stringify({
    status: "passed",
    postgres: "17",
    mode: suppliedBaseUrl ? "dedicated-PG17-temporary-databases" : "fresh-PG17-cluster",
    databases: {
      ordinaryRunner: databaseMissingRoles,
      providerDefaultPrivileges: databaseProviderRoles,
    },
    migration: {
      ordinaryRunner: missingResult,
      providerDefaultPrivileges: providerResult,
    },
    checks: [
      suppliedBaseUrl
        ? "ordinary runner applies the new migration in a cloned dedicated PG17 temporary database without requiring the Tokyo marker"
        : "empty local migration succeeds before anon/authenticated/service_role exist",
      "provider-like default table grants are removed from all three target tables",
      "all present target tables retain their original postgres owner and receive ENABLE + FORCE RLS",
      "brokerdesk_runtime reads only the ledger and template layout catalog",
      "brokerdesk_runtime cannot directly write either read-only target table or read the initialization marker",
      "the owner-controlled template publication function still inserts under FORCE RLS",
      "initialization marker owner update succeeds after FORCE RLS",
      "migration order places the template catalog before the new ACL migration",
    ],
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
      // Preserve the assertion result if temporary-database cleanup fails.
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
