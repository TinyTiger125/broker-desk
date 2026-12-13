#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const dataSource = fs.readFileSync(path.resolve(root, "src/lib/data.ts"), "utf8");
const policySource = fs.readFileSync(path.resolve(root, "src/lib/staging-access-policy.ts"), "utf8");
const sessionLookupStart = dataSource.indexOf("const resolveTenantSessionLookupsByExternalAuthSubject = cache");
const sessionLookupEnd = dataSource.indexOf("\n\nconst resolveDefaultUser", sessionLookupStart);
const resolveStart = dataSource.indexOf("const resolveDefaultUser = cache");
const externalStart = dataSource.indexOf('if (isExternalAuthEnabled()) {', resolveStart);
const resolveEnd = dataSource.indexOf("\n  if (isTrustedHeaderAuthEnabled())", externalStart);
const externalBranch = dataSource.slice(externalStart, resolveEnd);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(sessionLookupStart >= 0 && sessionLookupEnd > sessionLookupStart, "tenant session lookup boundary is missing");
const sessionLookup = dataSource.slice(sessionLookupStart, sessionLookupEnd);
assert(sessionLookup.includes("getAuthIdentity()"), "tenant session lookup must verify the current external identity");
const sessionAllowlistPosition = sessionLookup.indexOf("isStagingAllowlistEnforced()");
assert(sessionLookup.includes("identity.subject !== normalized") &&
  sessionLookup.includes("!isEmailOnStagingAllowlist(identity.email)") &&
  sessionAllowlistPosition > sessionLookup.indexOf("getAuthIdentity()"), "session identity and allowlist must be bound before repository reads");
for (const laterRead of [
  "repo.listTenantSessionLookupsByExternalAuthSubject(normalized)",
  "repo.getUserByExternalAuthSubject(normalized)",
]) {
  assert(sessionLookup.indexOf(laterRead) > sessionAllowlistPosition, `allowlist guard must precede ${laterRead}`);
}

assert(resolveStart >= 0 && externalStart > resolveStart && resolveEnd > externalStart, "External identity resolver boundary is missing");
assert(externalBranch.includes("getAuthIdentity()"), "External identity resolver must obtain the current identity before local access");
assert(externalBranch.includes("isStagingAllowlistEnforced()"), "External identity resolver must enforce the staging allowlist");
assert(externalBranch.includes("isEmailOnStagingAllowlist(identity.email)"), "allowlist must use the authenticated identity email");
const guardPosition = externalBranch.indexOf("isStagingAllowlistEnforced()");
assert(guardPosition > externalBranch.indexOf("getAuthIdentity()"), "allowlist must inspect a resolved identity");
for (const laterCall of [
  "repo.getUserByExternalAuthSubject(subject)",
  "bindCurrentClerkIdentityToPendingInvitation",
  "bindCurrentSupabaseIdentityToPendingInvitation",
  "repo.ensureUserForExternalAuth(identity)",
]) {
  assert(externalBranch.indexOf(laterCall) > guardPosition, `allowlist guard must precede ${laterCall}`);
}
assert(policySource.includes('new Set(["preview", "staging"])'), "only preview/staging deployments may enforce the gate");
assert(policySource.includes("entries.length === 0"), "missing allowlist must fail closed");
assert(policySource.includes("entries.some((entry) => !EMAIL_PATTERN.test(entry))"), "malformed allowlist must fail closed");
assert(!dataSource.includes("BROKER_DESK_STAGING_AUTH_ALLOWLIST"), "data resolver must not parse policy configuration itself");
assert(dataSource.includes("createTenantAccountForUser"), "workspace creation must remain behind the authenticated data boundary");

console.log("Staging access contract: PASS");
