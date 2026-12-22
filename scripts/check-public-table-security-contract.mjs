#!/usr/bin/env node
/*
 * Future public-table security gate.
 *
 * Historical migrations are intentionally out of scope. Only migrations
 * lexically after the second-batch default-ACL guard are checked; this keeps
 * the gate from rewriting the meaning of old, already-reviewed migrations.
 *
 * The parser is deliberately small and fail-closed. It recognizes only the
 * ordinary PostgreSQL forms needed by the contract. A future table privilege
 * form that is not recognized is rejected instead of being treated as safe.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const GUARD_MIGRATION = "20261221_003_public_table_default_acl_guard.sql";
export const FIRST_BATCH_MIGRATION = "20261221_002_system_table_acl_rls.sql";
const API_ROLES = ["anon", "authenticated", "service_role"];
const migrationsDirectory = path.resolve("db/migrations");

function stripSqlComments(sql) {
  return sql
    .replace(/--[^\n]*(?:\n|$)/gu, "\n")
    .replace(/\/\*[\s\S]*?\*\//gu, " ");
}

export function validateGuardMigration(sql) {
  const executableText = stripSqlComments(sql);
  if (!/WHERE\s+rolname\s*=\s*'postgres'/iu.test(executableText)) {
    throw new Error(`${GUARD_MIGRATION}: the default-ACL guard must select only the postgres creator role`);
  }
  if (/\bsupabase_admin\b/iu.test(executableText)) {
    throw new Error(`${GUARD_MIGRATION}: supabase_admin and other excluded principals must not receive default-privilege writes`);
  }
  if (/WHERE\s+rolname\s+IN\s*\(/iu.test(executableText)) {
    throw new Error(`${GUARD_MIGRATION}: creator-role selection must not widen to a role list`);
  }
  return { guardedCreator: "postgres", excludedPrincipals: ["supabase_admin", "other creators"] };
}

function token(type, value) {
  return { type, value };
}

function readDollarTag(sql, start) {
  if (sql[start] !== "$") return null;
  const match = sql.slice(start).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/u);
  return match ? match[0] : null;
}

function readQuoted(sql, start, quote) {
  let index = start + 1;
  let value = "";
  while (index < sql.length) {
    if (sql[index] === quote) {
      if (sql[index + 1] === quote) {
        value += quote;
        index += 2;
        continue;
      }
      return { value, end: index + 1 };
    }
    value += sql[index];
    index += 1;
  }
  throw new Error("unterminated quoted SQL token");
}

function readDollarQuoted(sql, start, tag) {
  const end = sql.indexOf(tag, start + tag.length);
  if (end < 0) throw new Error("unterminated dollar-quoted SQL token");
  return { value: sql.slice(start + tag.length, end), end: end + tag.length };
}

function tokenize(sql) {
  const tokens = [];
  let index = 0;
  while (index < sql.length) {
    const current = sql[index];
    const next = sql[index + 1];
    if (/\s/u.test(current)) {
      index += 1;
      continue;
    }
    if (current === "-" && next === "-") {
      const newline = sql.indexOf("\n", index + 2);
      index = newline < 0 ? sql.length : newline + 1;
      continue;
    }
    if (current === "/" && next === "*") {
      const end = sql.indexOf("*/", index + 2);
      if (end < 0) throw new Error("unterminated SQL block comment");
      index = end + 2;
      continue;
    }
    if (current === '"') {
      const quoted = readQuoted(sql, index, '"');
      tokens.push(token("identifier", quoted.value));
      index = quoted.end;
      continue;
    }
    if (current === "'") {
      const quoted = readQuoted(sql, index, "'");
      tokens.push(token("string", quoted.value));
      index = quoted.end;
      continue;
    }
    const dollarTag = readDollarTag(sql, index);
    if (dollarTag) {
      const quoted = readDollarQuoted(sql, index, dollarTag);
      tokens.push(token("string", quoted.value));
      index = quoted.end;
      continue;
    }
    if (/[A-Za-z_]/u.test(current)) {
      const start = index;
      index += 1;
      while (index < sql.length && /[A-Za-z0-9_$]/u.test(sql[index])) index += 1;
      tokens.push(token("word", sql.slice(start, index).toLowerCase()));
      continue;
    }
    if (/[0-9]/u.test(current)) {
      const start = index;
      index += 1;
      while (index < sql.length && /[A-Za-z0-9_$]/u.test(sql[index])) index += 1;
      tokens.push(token("word", sql.slice(start, index).toLowerCase()));
      continue;
    }
    tokens.push(token("symbol", current));
    index += 1;
  }
  return tokens;
}

function splitStatements(sql) {
  const statements = [];
  let current = [];
  for (const item of tokenize(sql)) {
    if (item.type === "symbol" && item.value === ";") {
      if (current.length) statements.push(current);
      current = [];
    } else {
      current.push(item);
    }
  }
  if (current.length) statements.push(current);
  return statements;
}

function word(item) {
  return item?.type === "word" || item?.type === "identifier" ? item.value.toLowerCase() : null;
}

function isWord(item, value) {
  return (word(item) ?? item?.value?.toLowerCase()) === value.toLowerCase();
}

function identifierAt(tokens, index, context) {
  if (tokens[index]?.type !== "word" && tokens[index]?.type !== "identifier") {
    throw new Error(`${context}: expected an identifier`);
  }
  return { value: tokens[index].value, next: index + 1 };
}

function relationAt(tokens, index, context) {
  const first = identifierAt(tokens, index, context);
  if (isWord(tokens[first.next], ".")) {
    const second = identifierAt(tokens, first.next + 1, context);
    return { schema: first.value, name: second.value, qualified: true, next: second.next };
  }
  return { schema: null, name: first.value, qualified: false, next: first.next };
}

function relationKey(relation) {
  return `${relation.schema ?? ""}.${relation.name}`;
}

function parseCreateTable(statement) {
  let index = 0;
  if (!isWord(statement[index], "create")) return null;
  index += 1;
  if (isWord(statement[index], "or")) return null;
  if (isWord(statement[index], "unlogged") || isWord(statement[index], "temporary") || isWord(statement[index], "temp")) index += 1;
  if (!isWord(statement[index], "table")) return null;
  index += 1;
  if (isWord(statement[index], "if")) {
    if (!isWord(statement[index + 1], "not") || !isWord(statement[index + 2], "exists")) {
      throw new Error("unsupported CREATE TABLE IF form");
    }
    index += 3;
  }
  const relation = relationAt(statement, index, "CREATE TABLE");
  if (!relation.qualified) {
    throw new Error(`CREATE TABLE ${relation.name} must qualify its schema; public-table security cannot infer an unqualified target`);
  }
  return relation;
}

function parseRelationList(statement, start, delimiter, context) {
  const relations = [];
  let index = start;
  if (isWord(statement[index], "all") && isWord(statement[index + 1], "tables") && isWord(statement[index + 2], "in") && isWord(statement[index + 3], "schema")) {
    throw new Error(`${context}: ALL TABLES IN SCHEMA is not an exact per-table privilege statement`);
  }
  while (true) {
    if (isWord(statement[index], "only")) index += 1;
    const relation = relationAt(statement, index, context);
    if (!relation.qualified) {
      throw new Error(`${context}: ${relation.name} must qualify its schema`);
    }
    relations.push(relation);
    index = relation.next;
    if (isWord(statement[index], ",")) {
      index += 1;
      continue;
    }
    break;
  }
  if (!isWord(statement[index], delimiter)) {
    throw new Error(`${context}: expected ${delimiter} after the exact table list`);
  }
  return { relations, next: index + 1 };
}

function parseRoleList(statement, start, context) {
  const roles = [];
  let index = start;
  while (index < statement.length) {
    if (isWord(statement[index], "cascade") || isWord(statement[index], "restrict")) {
      index += 1;
      break;
    }
    if (isWord(statement[index], ",")) {
      index += 1;
      continue;
    }
    const role = identifierAt(statement, index, context);
    roles.push(role.value);
    index = role.next;
  }
  if (!roles.length) throw new Error(`${context}: the grantee list is empty or unsupported`);
  if (index < statement.length) throw new Error(`${context}: unsupported tokens after the grantee list`);
  return roles;
}

function parsePrivilegeStatement(statement) {
  const kind = word(statement[0]);
  if (kind !== "grant" && kind !== "revoke") return null;
  const onIndex = statement.findIndex((item) => isWord(item, "on"));
  if (onIndex < 0) return null;
  let index = onIndex + 1;
  if (isWord(statement[index], "table")) index += 1;
  const delimiter = kind === "grant" ? "to" : "from";
  const relations = parseRelationList(statement, index, delimiter, `${kind.toUpperCase()} table privilege`);
  const roles = parseRoleList(statement, relations.next, `${kind.toUpperCase()} table privilege`);
  return {
    kind,
    relations: relations.relations,
    roles,
    allTablePrivileges: statement.slice(1, onIndex).every((item) => item.type === "word" && ["all", "privileges"].includes(item.value)),
    hasColumnList: statement.slice(1, onIndex).some((item) => isWord(item, "(")),
  };
}

function parseAlterTableAction(statement) {
  if (!isWord(statement[0], "alter") || !isWord(statement[1], "table")) return null;
  const relation = relationAt(statement, 2, "ALTER TABLE");
  if (!relation.qualified) return null;
  const tail = statement.slice(relation.next).map((item) => word(item) ?? item.value);
  return { relation, action: tail.join(" ") };
}

function hasAction(statements, table, action) {
  return statements.some((statement) => {
    const parsed = parseAlterTableAction(statement);
    return parsed && relationKey(parsed.relation) === relationKey(table)
      && parsed.action === action;
  });
}

function publicRelation(relation) {
  return relation.schema === "public";
}

function directApiRole(role) {
  return role === "public" || API_ROLES.includes(role);
}

export function findCreatedTables(sql) {
  const statements = splitStatements(sql);
  const tables = [];
  for (const statement of statements) {
    const dynamicCreate = statement.some((item) => item.type === "string" && /\bcreate\s+(?:unlogged\s+|temporary\s+|temp\s+)?table\b/iu.test(item.value));
    if (dynamicCreate) throw new Error("dynamic CREATE TABLE text cannot be audited safely");
    const table = parseCreateTable(statement);
    if (table) tables.push({ schema: table.schema, name: table.name });
  }
  return tables;
}

function validatePrivilegeStatements(name, statements, publicTables) {
  const publicTableKeys = new Set(publicTables.map(relationKey));
  const required = new Map(publicTables.map((table) => [relationKey(table), {
    public: false,
    api: new Map(API_ROLES.map((role) => [role, false])),
  }]));

  for (const statement of statements) {
    const parsed = parsePrivilegeStatement(statement);
    if (!parsed) continue;
    const matchingRelations = parsed.relations.filter((relation) => publicRelation(relation) && publicTableKeys.has(relationKey(relation)));
    if (!matchingRelations.length) continue;

    const unsafeRoles = parsed.roles.filter(directApiRole);
    if (parsed.kind === "grant" && unsafeRoles.length) {
      throw new Error(`${name}: ${matchingRelations.map(relationKey).join(", ")} directly grants table privileges to ${unsafeRoles.join(", ")}; only exact revocation is allowed`);
    }
    if (parsed.kind !== "revoke" || !parsed.allTablePrivileges || parsed.hasColumnList) continue;
    for (const relation of matchingRelations) {
      const state = required.get(relationKey(relation));
      for (const role of parsed.roles) {
        if (role === "public") state.public = true;
        if (state.api.has(role)) state.api.set(role, true);
      }
    }
  }

  for (const table of publicTables) {
    const state = required.get(relationKey(table));
    if (!state.public) throw new Error(`${name}: public.${table.name} must explicitly revoke ALL table privileges from PUBLIC`);
    for (const role of API_ROLES) {
      if (!state.api.get(role)) {
        throw new Error(`${name}: public.${table.name} must explicitly revoke ALL table privileges from ${role}; role mentions in comments or other statements do not count`);
      }
    }
  }
}

export function validateFutureMigration(name, sql) {
  const statements = splitStatements(sql);
  const createdTables = findCreatedTables(sql);
  const publicTables = createdTables.filter((table) => table.schema === "public");

  for (const table of publicTables) {
    if (!hasAction(statements, table, "enable row level security")) {
      throw new Error(`${name}: public.${table.name} must explicitly ENABLE ROW LEVEL SECURITY`);
    }
    if (!hasAction(statements, table, "force row level security")) {
      throw new Error(`${name}: public.${table.name} must explicitly FORCE ROW LEVEL SECURITY`);
    }
  }
  validatePrivilegeStatements(name, statements, publicTables);
  return { name, publicTables: publicTables.map((table) => table.name) };
}

function runFixtures() {
  const positive = `
    CREATE TABLE "public"."fixture_secure" (id TEXT PRIMARY KEY);
    CREATE TABLE public.fixture_secure_two (id TEXT PRIMARY KEY);
    ALTER TABLE public.fixture_secure_two FORCE ROW LEVEL SECURITY;
    REVOKE ALL PRIVILEGES ON TABLE "public"."fixture_secure", public.fixture_secure_two FROM PUBLIC;
    REVOKE ALL ON TABLE public.fixture_secure, "public"."fixture_secure_two" FROM anon, authenticated;
    REVOKE ALL PRIVILEGES ON TABLE public.fixture_secure, public.fixture_secure_two FROM service_role;
    ALTER TABLE "public"."fixture_secure" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "public"."fixture_secure" FORCE ROW LEVEL SECURITY;
    ALTER TABLE public.fixture_secure_two ENABLE ROW LEVEL SECURITY;
  `;
  assert.doesNotThrow(() => validateFutureMigration("fixture-positive.sql", positive));

  assert.throws(
    () => validateFutureMigration("fixture-missing-rls.sql", "CREATE TABLE public.fixture_bad (id TEXT PRIMARY KEY); REVOKE ALL ON TABLE public.fixture_bad FROM PUBLIC, anon, authenticated, service_role;"),
    /ENABLE ROW LEVEL SECURITY/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-direct-select.sql", "CREATE TABLE public.fixture_bad (id TEXT PRIMARY KEY); ALTER TABLE public.fixture_bad ENABLE ROW LEVEL SECURITY; ALTER TABLE public.fixture_bad FORCE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.fixture_bad FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.fixture_bad TO authenticated;"),
    /directly grants table privileges/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-column-select.sql", "CREATE TABLE \"public\".\"fixture_bad\" (id TEXT PRIMARY KEY); ALTER TABLE \"public\".\"fixture_bad\" ENABLE ROW LEVEL SECURITY; ALTER TABLE \"public\".\"fixture_bad\" FORCE ROW LEVEL SECURITY; REVOKE ALL ON TABLE \"public\".\"fixture_bad\" FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT (id) ON TABLE \"public\".\"fixture_bad\" TO \"authenticated\";"),
    /directly grants table privileges/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-comment-roles.sql", "-- anon authenticated service_role\nCREATE TABLE public.fixture_bad (id TEXT PRIMARY KEY); ALTER TABLE public.fixture_bad ENABLE ROW LEVEL SECURITY; ALTER TABLE public.fixture_bad FORCE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.fixture_bad FROM PUBLIC;"),
    /must explicitly revoke ALL table privileges from anon/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-unqualified.sql", "CREATE TABLE public.fixture_bad (id TEXT PRIMARY KEY); ALTER TABLE public.fixture_bad ENABLE ROW LEVEL SECURITY; ALTER TABLE public.fixture_bad FORCE ROW LEVEL SECURITY; REVOKE ALL ON TABLE fixture_bad FROM PUBLIC, anon, authenticated, service_role;"),
    /must qualify its schema/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-all-tables.sql", "CREATE TABLE public.fixture_bad (id TEXT PRIMARY KEY); ALTER TABLE public.fixture_bad ENABLE ROW LEVEL SECURITY; ALTER TABLE public.fixture_bad FORCE ROW LEVEL SECURITY; REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;"),
    /ALL TABLES IN SCHEMA/u,
  );
  assert.throws(
    () => validateFutureMigration("fixture-dynamic.sql", "DO $$ BEGIN EXECUTE 'CREATE TABLE public.fixture_bad (id TEXT)'; END $$;"),
    /dynamic CREATE TABLE/u,
  );
}

async function run() {
  runFixtures();
  const names = (await readdir(migrationsDirectory))
    .filter((name) => /^\d{8}_\d{3}_.+\.sql$/u.test(name))
    .sort();
  assert.ok(names.includes(FIRST_BATCH_MIGRATION), `missing ${FIRST_BATCH_MIGRATION}`);
  assert.ok(names.includes(GUARD_MIGRATION), `missing ${GUARD_MIGRATION}`);
  validateGuardMigration(await readFile(path.join(migrationsDirectory, GUARD_MIGRATION), "utf8"));
  const futureNames = names.filter((name) => name > GUARD_MIGRATION);
  const scanned = [];
  for (const name of futureNames) {
    scanned.push(validateFutureMigration(name, await readFile(path.join(migrationsDirectory, name), "utf8")));
  }

  if (scanned.length === 0) {
    console.log(JSON.stringify({
      status: "passed",
      guard: GUARD_MIGRATION,
      baselineMigrations: [FIRST_BATCH_MIGRATION, GUARD_MIGRATION],
      scannedMigrations: [],
      scanStatus: "not_applicable",
      reason: "no migration exists after the guard; future-table enforcement is not applicable to this repository state",
      fixtures: "passed",
    }));
    return;
  }

  console.log(JSON.stringify({
    status: "passed",
    guard: GUARD_MIGRATION,
    baselineMigrations: [FIRST_BATCH_MIGRATION, GUARD_MIGRATION],
    scannedMigrations: scanned,
    fixtures: "passed",
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) await run();
