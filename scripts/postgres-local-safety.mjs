import { isIP } from "node:net";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1"]);
const SAFE_DATABASE_TOKEN = /(?:^|[-_])(postgres|maintenance|maint|test|testing|qa|lqa|dev|development|local)(?:$|[-_])/iu;
const AMBIENT_TARGET_VARIABLES = [
  "PGHOST",
  "PGPORT",
  "PGDATABASE",
  "PGSERVICE",
  "PGSERVICEFILE",
  "PGUSER",
  "PGPASSWORD",
  "PGPASSFILE",
  "PGSSLMODE",
];

function normalizeHost(hostname) {
  return hostname.replace(/^\[|\]$/gu, "");
}

function isLoopbackHost(hostname) {
  const normalized = normalizeHost(hostname);
  return isIP(normalized) !== 0 && LOOPBACK_HOSTS.has(normalized);
}

function isAllowedDatabaseName(databaseName) {
  return SAFE_DATABASE_TOKEN.test(databaseName) && !/(?:^|[-_])(prod|production|staging)(?:$|[-_])/iu.test(databaseName);
}

export function assertNoCommandLineOverrides(scriptName) {
  if (process.argv.length > 2) {
    throw new Error(`${scriptName} accepts no command-line target overrides; use its documented local test environment only`);
  }
  const ambient = AMBIENT_TARGET_VARIABLES.filter((name) => process.env[name]);
  if (ambient.length) {
    throw new Error(`${scriptName} refuses ambient PostgreSQL target overrides: ${ambient.join(", ")}`);
  }
}

export function parseLocalMaintenanceUrl(rawUrl, scriptName) {
  if (!rawUrl) throw new Error(`${scriptName} requires BD_ACL_LDEV_OWNER_URL for a supplied maintenance cluster`);
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${scriptName} received an invalid BD_ACL_LDEV_OWNER_URL`);
  }
  if (!/^postgres(?:ql)?:$/iu.test(url.protocol)) {
    throw new Error(`${scriptName} accepts only a PostgreSQL connection URL`);
  }
  if (!isLoopbackHost(url.hostname)) {
    throw new Error(`${scriptName} accepts only numeric loopback hosts 127.0.0.1 or ::1; remote targets are refused`);
  }
  if (!/^\d+$/u.test(url.port) || Number(url.port) < 1 || Number(url.port) > 65535) {
    throw new Error(`${scriptName} requires an explicit numeric local PostgreSQL port`);
  }
  if (url.search || url.hash) {
    throw new Error(`${scriptName} does not accept URL query/hash overrides`);
  }
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//u, ""));
  if (!databaseName || databaseName.includes("/") || !isAllowedDatabaseName(databaseName)) {
    throw new Error(`${scriptName} accepts only a local test or maintenance database name`);
  }
  return { url, databaseName, port: Number(url.port) };
}

export function assertTemporaryDatabaseName(databaseName, scriptName) {
  if (!/^bd_acl_ldev_[a-z0-9_]+$/u.test(databaseName)) {
    throw new Error(`${scriptName} generated an unsafe temporary database name`);
  }
}

export function isLoopbackUrl(url) {
  return url instanceof URL && isLoopbackHost(url.hostname);
}
