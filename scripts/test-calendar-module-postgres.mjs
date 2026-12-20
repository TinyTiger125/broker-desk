#!/usr/bin/env node
/*
 * Calendar module PostgreSQL acceptance probe.
 *
 * It never reads DATABASE_URL or any application database setting. By default
 * it creates a disposable local PostgreSQL 16 cluster. An already-created
 * isolated database may be supplied explicitly with:
 *   CALENDAR_MODULE_TEST_DATABASE_URL=...
 *   CALENDAR_MODULE_TEST_RUNTIME_DATABASE_URL=...
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "pg";
import { runPostgresMigrations } from "./run-postgres-migrations.mjs";

const root = resolve(new URL("..", import.meta.url).pathname);
const postgresBin = "/opt/homebrew/opt/postgresql@16/bin";
const canStartPostgres = ["initdb", "pg_ctl"].every((name) => existsSync(join(postgresBin, name)));
const suppliedOwnerUrl = process.env.CALENDAR_MODULE_TEST_DATABASE_URL?.trim();
const suppliedRuntimeUrl = process.env.CALENDAR_MODULE_TEST_RUNTIME_DATABASE_URL?.trim();

function runPostgresBinary(name, args, cwd) {
  return execFileSync(join(postgresBin, name), args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PATH: `${postgresBin}:/usr/bin:/bin`, LANG: "C" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function withTransaction(client, operation) {
  await client.query("BEGIN");
  try {
    const result = await operation();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function expectSqlState(client, subject, expectedCode, operation) {
  await client.query("BEGIN");
  await client.query("SELECT set_config('app.external_auth_subject',$1,true)", [subject]);
  try {
    await operation();
    assert.fail(`expected SQLSTATE ${expectedCode}`);
  } catch (error) {
    assert.equal(error?.code, expectedCode, `expected SQLSTATE ${expectedCode}, got ${error?.code ?? error}`);
  } finally {
    await client.query("ROLLBACK");
  }
}

async function runProbe({ ownerUrl, runtimeUrl, stopCluster = null }) {
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  const tenantA = `calendar_module_a_${suffix}`;
  const tenantB = `calendar_module_b_${suffix}`;
  const ownerId = `calendar_module_owner_${suffix}`;
  const memberId = `calendar_module_member_${suffix}`;
  const subjectOwner = `synthetic:calendar-module-owner:${suffix}`;
  const subjectMember = `synthetic:calendar-module-member:${suffix}`;
  const appointmentPast = `calendar_module_appointment_past_${suffix}`;
  const appointmentFuture = `calendar_module_appointment_future_${suffix}`;
  const appointmentCompleted = `calendar_module_appointment_completed_${suffix}`;
  const appointmentEventPast = `calendar_module_event_past_${suffix}`;
  const appointmentEventFuture = `calendar_module_event_future_${suffix}`;
  const membershipOwner = `calendar_module_membership_owner_${suffix}`;
  const membershipMember = `calendar_module_membership_member_${suffix}`;

  const owner = new Client({ connectionString: ownerUrl, connectionTimeoutMillis: 5000 });
  let runtime = new Client({ connectionString: runtimeUrl, connectionTimeoutMillis: 5000 });
  try {
    await owner.connect();
    await runtime.connect();
    const migration = await owner.query(
      "SELECT 1 FROM broker_desk_schema_migrations WHERE name=$1 LIMIT 1",
      ["20261219_001_calendar_module_enablement.sql"],
    );
    assert.equal(migration.rowCount, 1, "calendar module migration must be applied");

    await owner.query(
      `INSERT INTO public.tenants (id,name,slug,account_type,status,purchased_seat_count)
       VALUES ($1,$2,$3,'company','active',3),($4,$5,$6,'company','active',3)`,
      [tenantA, "Synthetic Calendar Module A", `${tenantA}-slug`, tenantB, "Synthetic Calendar Module B", `${tenantB}-slug`],
    );
    await owner.query(
      `INSERT INTO public.users (id,name,email,password_hash,external_auth_subject)
       VALUES ($1,'Synthetic Platform Owner',$2,'synthetic',$3),
              ($4,'Synthetic Ordinary Member',$5,'synthetic',$6)`,
      [ownerId, `${ownerId}@example.invalid`, subjectOwner, memberId, `${memberId}@example.invalid`, subjectMember],
    );
    await owner.query(
      `INSERT INTO public.tenant_memberships
        (id,tenant_id,user_id,role,capability,status,invitation_provider,invitation_status)
       VALUES ($1,$2,$3,'platform_owner','ordinary_member','active','manual','accepted'),
              ($4,$2,$5,'broker','ordinary_member','active','manual','accepted')`,
      [membershipOwner, tenantA, ownerId, membershipMember, memberId],
    );
    await owner.query(
      `INSERT INTO public.appointments
        (id,tenant_id,kind,start_at,end_at,property_ids,location,note,assignee_id,status,reminder_minutes,created_by_id)
       VALUES
        ($1,$2,'call','2000-01-02 09:00','2000-01-02 10:00','{}','synthetic','synthetic',$3,'confirmed',30,$3),
        ($4,$2,'call','2099-01-02 09:00','2099-01-02 10:00','{}','synthetic','synthetic',$3,'tentative',45,$3),
        ($5,$2,'call','2000-01-03 09:00','2000-01-03 10:00','{}','synthetic','synthetic',$3,'completed',60,$3)`,
      [appointmentPast, tenantA, ownerId, appointmentFuture, appointmentCompleted],
    );
    await owner.query(
      `INSERT INTO public.appointment_events
        (id,tenant_id,appointment_id,operation_id,actor_id,source,action,summary,before_json,after_json)
       VALUES
        ($1,$2,$3,$4,$5,'human','create','synthetic past history',NULL,'{"status":"confirmed"}'::jsonb),
        ($6,$2,$7,$8,$5,'human','create','synthetic future history',NULL,'{"status":"tentative"}'::jsonb)`,
      [appointmentEventPast, tenantA, appointmentPast, `${appointmentEventPast}_op`, ownerId, appointmentEventFuture, appointmentFuture, `${appointmentEventFuture}_op`],
    );

    const readRetainedSnapshot = async () => {
      const [appointments, events] = await Promise.all([
        owner.query(
          `SELECT id,status,reminder_minutes,location,note,property_ids,version
           FROM public.appointments WHERE tenant_id=$1 ORDER BY id`,
          [tenantA],
        ),
        owner.query(
          `SELECT id,appointment_id,operation_id,action,summary,before_json,after_json
           FROM public.appointment_events WHERE tenant_id=$1 ORDER BY id`,
          [tenantA],
        ),
      ]);
      return { appointments: appointments.rows, events: events.rows };
    };
    const retainedBefore = await readRetainedSnapshot();

    await withTransaction(runtime, async () => {
      await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", [subjectOwner]);
      const defaultA = await runtime.query("SELECT * FROM brokerdesk_private.get_calendar_module_state($1)", [tenantA]);
      const defaultB = await runtime.query("SELECT * FROM brokerdesk_private.get_calendar_module_state($1)", [tenantB]);
      assert.equal(defaultA.rows[0].enabled, true, "existing tenant A must default enabled");
      assert.equal(defaultA.rows[0].version, 1, "default state version must be 1");
      assert.equal(defaultB.rows[0].enabled, true, "new tenant B must default enabled");
      assert.equal(defaultB.rows[0].version, 1, "new tenant default version must be 1");

      const summary = await runtime.query("SELECT * FROM brokerdesk_private.get_calendar_module_disable_summary($1)", [tenantA]);
      assert.deepEqual(
        summary.rows[0],
        {
          tenant_id: tenantA,
          module_key: "calendar",
          active_appointment_count: 2,
          pending_result_count: 1,
          scheduled_reminder_count: 1,
        },
        "disable summary must expose counts only",
      );
    });

    const disabled = await withTransaction(runtime, async () => {
      await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", [subjectOwner]);
      const result = await runtime.query(
        "SELECT * FROM brokerdesk_private.set_calendar_module_state($1,'disable',1,$2)",
        [tenantA, ownerId],
      );
      assert.equal(result.rows[0].enabled, false);
      assert.equal(result.rows[0].version, 2);
      assert.equal(result.rows[0].active_appointment_count, 2);
      assert.equal(result.rows[0].pending_result_count, 1);
      assert.equal(result.rows[0].scheduled_reminder_count, 1);
      return result.rows[0];
    });
    assert.equal(disabled.enabled, false);

    await expectSqlState(runtime, "", "42501", () => runtime.query(
      "SELECT * FROM brokerdesk_private.get_calendar_module_state($1)",
      [tenantA],
    ));
    await expectSqlState(runtime, "", "42501", () => runtime.query(
      "SELECT * FROM brokerdesk_private.get_calendar_module_disable_summary($1)",
      [tenantA],
    ));
    await expectSqlState(runtime, "", "42501", () => runtime.query(
      "SELECT * FROM brokerdesk_private.set_calendar_module_state($1,'enable',2,$2)",
      [tenantA, ownerId],
    ));

    await expectSqlState(runtime, subjectOwner, "40001", () => runtime.query(
      "SELECT * FROM brokerdesk_private.set_calendar_module_state($1,'enable',1,$2)",
      [tenantA, ownerId],
    ));
    await expectSqlState(runtime, subjectMember, "42501", () => runtime.query(
      "SELECT * FROM brokerdesk_private.set_calendar_module_state($1,'enable',2,$2)",
      [tenantA, memberId],
    ));

    const retained = await withTransaction(runtime, async () => {
      await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", [subjectOwner]);
      const rows = await runtime.query(
        `SELECT id,status,reminder_minutes FROM public.appointments
         WHERE tenant_id=$1 ORDER BY id`,
        [tenantA],
      );
      assert.equal(rows.rowCount, 3, "disable must retain all appointments");
      return rows.rows;
    });
    assert.deepEqual(retained.map((row) => [row.id, row.status, row.reminder_minutes]), [
      [appointmentCompleted, "completed", 60],
      [appointmentFuture, "tentative", 45],
      [appointmentPast, "confirmed", 30],
    ]);

    await runtime.end();
    runtime = new Client({ connectionString: runtimeUrl, connectionTimeoutMillis: 5000 });
    await runtime.connect();

    const reenabled = await withTransaction(runtime, async () => {
      await runtime.query("SELECT set_config('app.external_auth_subject',$1,true)", [subjectOwner]);
      const result = await runtime.query(
        "SELECT * FROM brokerdesk_private.set_calendar_module_state($1,'enable',2,$2)",
        [tenantA, ownerId],
      );
      assert.equal(result.rows[0].enabled, true);
      assert.equal(result.rows[0].version, 3);
      assert.equal(result.rows[0].active_appointment_count, null, "re-enable must not return a disable summary");
      return result.rows[0];
    });
    assert.equal(reenabled.enabled, true);

    const retainedAfter = await readRetainedSnapshot();
    assert.deepEqual(retainedAfter, retainedBefore, "re-enable must not change appointments or history");

    const audit = await owner.query(
      `SELECT action, target_type, target_id, context_json
       FROM public.audit_logs
       WHERE tenant_id=$1 AND target_id=$1 AND action IN ('calendar_module_disabled','calendar_module_enabled')
       ORDER BY created_at ASC`,
      [tenantA],
    );
    assert.equal(audit.rowCount, 2, "disable and re-enable must each append one audit entry");
    assert.deepEqual(audit.rows.map((row) => [row.action, row.target_type, row.target_id]), [
      ["calendar_module_disabled", "tenant", tenantA],
      ["calendar_module_enabled", "tenant", tenantA],
    ]);
    for (const row of audit.rows) {
      assert.equal(Object.prototype.hasOwnProperty.call(row.context_json ?? {}, "email"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(row.context_json ?? {}, "name"), false);
    }

    return {
      status: "passed",
      database: "isolated-postgres",
      checks: [
        "A disabled and B remained default-enabled",
        "summary counted active, past-result, and scheduled-reminder buckets",
        "missing identity rejected for state read, disable summary, and state write",
        "ordinary member rejected and stale version rejected",
        "appointments, reminder configuration, and statuses retained",
        "cold-connection re-enable preserved appointment history exactly",
        "re-enable restored state without synthetic reminder writes",
        "disable/re-enable audit entries appended without private fields",
      ],
    };
  } finally {
    try {
      await owner.query(
        `DELETE FROM public.appointments WHERE id IN ($1,$2,$3);
         DELETE FROM public.tenant_memberships WHERE id IN ($4,$5);
         DELETE FROM public.tenants WHERE id IN ($6,$7);
         DELETE FROM public.users WHERE id IN ($8,$9);`,
        [appointmentPast, appointmentFuture, appointmentCompleted, membershipOwner, membershipMember, tenantA, tenantB, ownerId, memberId],
      );
    } catch {
      // The result must not hide a failed acceptance assertion. The temporary
      // cluster is removed below; an explicitly supplied DB keeps only the
      // namespaced synthetic rows if cleanup itself is unavailable.
    }
    await runtime.end().catch(() => undefined);
    await owner.end().catch(() => undefined);
    if (stopCluster) {
      try {
        runPostgresBinary("pg_ctl", ["-D", stopCluster.dataDirectory, "-m", "fast", "-w", "stop"], stopCluster.tempRoot);
      } catch {
        // The acceptance result is already settled; cleanup failure must not
        // replace the database assertion result.
      }
      rmSync(stopCluster.tempRoot, { recursive: true, force: true });
    }
  }
}

async function run() {
  if (suppliedOwnerUrl) {
    if (!suppliedRuntimeUrl) throw new Error("CALENDAR_MODULE_TEST_RUNTIME_DATABASE_URL is required with CALENDAR_MODULE_TEST_DATABASE_URL");
    return runProbe({ ownerUrl: suppliedOwnerUrl, runtimeUrl: suppliedRuntimeUrl });
  }
  if (!canStartPostgres) {
    return { status: "blocked", reason: "本机 PostgreSQL 16 工具不可用；未读取任何应用数据库配置。" };
  }

  const tempRoot = mkdtempSync(join(tmpdir(), "brokerdesk-calendar-module-pg-"));
  const dataDirectory = join(tempRoot, "data");
  const logPath = join(tempRoot, "postgres.log");
  const databaseName = "broker_desk_calendar_module_test";
  const port = 55479;
  const ownerUrl = `postgresql://postgres@127.0.0.1:${port}/${databaseName}`;
  const runtimeUrl = `postgresql://brokerdesk_runtime:calendar-module-runtime-test@127.0.0.1:${port}/${databaseName}`;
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
    await runPostgresMigrations({ databaseUrl: ownerUrl, migrationsDirectory: resolve(root, "db/migrations"), prepareEmptyDatabase: true, log: () => undefined });
    const owner = new Client({ connectionString: ownerUrl, connectionTimeoutMillis: 5000 });
    await owner.connect();
    await owner.query("ALTER ROLE brokerdesk_runtime LOGIN PASSWORD 'calendar-module-runtime-test'");
    await owner.end();
    return await runProbe({
      ownerUrl,
      runtimeUrl,
      stopCluster: { tempRoot, dataDirectory },
    });
  } catch (error) {
    if (running) {
      try {
        runPostgresBinary("pg_ctl", ["-D", dataDirectory, "-m", "fast", "-w", "stop"], tempRoot);
      } catch {
        // Continue to remove the disposable cluster and surface the original error.
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
    const detail = `${error?.message ?? ""}\n${error?.stderr ?? ""}`;
    if (/Operation not permitted|could not create shared memory segment/u.test(detail)) {
      return { status: "blocked", reason: "沙箱禁止本机 PostgreSQL 创建共享内存段；未连接现成或远端数据库。" };
    }
    throw error;
  }
}

console.log(JSON.stringify(await run()));
