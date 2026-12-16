#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const actions = read("src/app/actions.ts");
const page = read("src/app/platform/accounts/page.tsx");
const memoryData = read("src/lib/data.memory.ts");
const postgresMigration = read("db/migrations/20260828_001_tenant_service_period.sql");

assert.match(actions, /const session = await requirePlatformOwnerSession\(\);[\s\S]*?try \{[\s\S]*?createTenantAccount\(/, "create must authenticate before parsing and mutating");
assert.match(actions, /const session = await requirePlatformOwnerSession\(\);[\s\S]*?try \{[\s\S]*?updateTenantAccountLifecycle\(/, "update must authenticate before parsing and mutating");
assert.match(actions, /redirectPlatformAccountMutationError\(formData, error, "create"\)/, "create expected failures must use the safe redirect contract");
assert.match(actions, /const errorState = platformAccountMutationErrorState\(error, "update"\);/, "update expected failures must use an inline action state");
assert.match(actions, /if \(errorState\) return errorState;/, "update failures must return the typed inline action state without redirecting");
const updateActionStart = actions.indexOf("export async function updateTenantAccountLifecycleAction");
const updateActionEnd = actions.indexOf("export async function sendPlatformTenantMemberInvitationAction", updateActionStart);
assert.ok(updateActionStart >= 0 && updateActionEnd > updateActionStart, "update action boundary must remain readable");
const updateAction = actions.slice(updateActionStart, updateActionEnd);
assert.doesNotMatch(updateAction, /redirectPlatformAccountMutationError\(formData, error, "update"\)/, "update conflict and validation failures must not redirect away from the draft");
assert.match(actions, /if \(!account\) return \{ status: "error", flash: "tenant_not_found" \};/, "missing update target must use a safe localized action state");
assert.doesNotMatch(actions, /platformAccountsRedirect\(formData,\s*[^)]*error\.message/, "raw exception text must not enter the flash redirect");
assert.match(actions, /readOperations\(formData, false\)/, "create must preserve the account operations payload");
assert.match(actions, /readOperations\(formData, true\)/, "update must preserve the account operations payload");

for (const token of [
  "tenant_update_conflict",
  "tenant_validation_failed",
  "tenant_create_required",
  "tenant_service_dates_invalid",
  "tenant_seat_limit",
  "tenant_duplicate",
  "tenant_not_found",
]) {
  assert.ok(page.includes(token), "page must render localized feedback for " + token);
}
assert.match(page, /flex flex-wrap items-center gap-3/, "title and create entry must share a wrapping row");
assert.match(page, /<details className="group w-full shrink-0 lg:contents">/, "create entry must become a wide-screen sibling of the title");
assert.match(page, /className="mt-3 w-full min-w-0 flex-none rounded-lg border/, "expanded form must use a full-width row");
assert.match(page, /<span>\{ui\.customerKind\}<\/span>[\s\S]*name="customerKind"[\s\S]*defaultValue="trial"/, "customer type must be explicit and default to trial");
assert.match(page, /updatedAt: account\.updatedAt\.toISOString\(\)/, "page must pass raw UTC ISO timestamps to the UI formatter");

const createStart = memoryData.indexOf("export async function createTenantAccount(input:");
const closedBetaStart = memoryData.indexOf("export async function createClosedBetaTenantAccount(input:");
assert.ok(createStart >= 0 && closedBetaStart > createStart, "normal and closed-beta creation paths must both be present");
const normalCreate = memoryData.slice(createStart, closedBetaStart);
assert.match(normalCreate, /const existingOwner = nextDb\.users\.find/, "normal account creation must reuse an existing responsible user");
assert.doesNotMatch(normalCreate, /closed_beta_owner_email_in_use/, "normal account creation must not reject an owner email already used by another institution");
const postgresCreateStart = postgresMigration.indexOf("CREATE OR REPLACE FUNCTION brokerdesk_private.create_platform_tenant_account(");
const postgresUpdateStart = postgresMigration.indexOf("CREATE OR REPLACE FUNCTION brokerdesk_private.update_platform_tenant_account(");
assert.ok(postgresCreateStart >= 0 && postgresUpdateStart > postgresCreateStart, "the normal Postgres creation function must be present");
const postgresCreate = postgresMigration.slice(postgresCreateStart, postgresUpdateStart);
assert.match(postgresCreate, /FROM public\.users AS users[\s\S]*lower\(users\.email\) = normalized_owner_email/, "normal Postgres account creation must look up an existing responsible user");
assert.doesNotMatch(postgresCreate, /closed_beta_owner_email_in_use/, "normal Postgres account creation must not reject a responsible email reused across institutions");

console.log("Platform account expected-error and layout contract: PASS");
