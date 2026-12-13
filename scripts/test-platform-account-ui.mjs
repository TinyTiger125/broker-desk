#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), "utf8");
const uiSources = [
  "src/app/platform/accounts/page.tsx",
  "src/app/platform/closed-beta/page.tsx",
  "src/components/platform-account-management.tsx",
  "src/components/platform-account-navigation.tsx",
  "src/components/platform-account-query.ts",
  "src/components/closed-beta-access-management.tsx",
];

for (const sourcePath of uiSources) {
  const bytes = fs.readFileSync(path.join(ROOT, sourcePath));
  assert.equal(bytes.includes(0), false, `${sourcePath} must not contain NUL bytes`);
}

const pageSource = read("src/components/platform-account-query.ts");
const compiled = ts.transpileModule(pageSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  fileName: "platform-account-query.ts",
}).outputText;
const module = { exports: {} };
new Function("exports", "module", compiled)(module.exports, module);
const { getPlatformAccountPage } = module.exports;

function account(index, overrides = {}) {
  const number = String(index).padStart(2, "0");
  return {
    id: `tenant_${number}`,
    name: `合成机构 ${number}`,
    slug: `synthetic-org-${number}`,
    accountType: index % 2 === 0 ? "company" : "individual",
    status: index % 3 === 0 ? "trial" : "active",
    purchasedSeatCount: index % 4 === 0 ? 2 : 5,
    activeSeatCount: index % 4 === 0 ? 2 : 1,
    invitedSeatCount: 0,
    suspendedSeatCount: 0,
    usedSeatCount: index % 4 === 0 ? 2 : 1,
    availableSeatCount: index % 4 === 0 ? 0 : 4,
    serviceStartAt: "2026-12-01",
    serviceEndAt: `2027-01-${String((index % 9) + 1).padStart(2, "0")}`,
    updatedAt: `2026-12-${String((index % 9) + 1).padStart(2, "0")}T00:00:00.000Z`,
    serviceStatus: index % 3 === 0 ? "expiring" : "active",
    remainingDays: index % 3 === 0 ? 12 : 80,
    ownerMembers: [{
      id: `membership_${number}`,
      name: `测试负责人 ${number}`,
      email: `owner-${number}@example.test`,
      status: "active",
      invitationStatus: "accepted",
      invitationDeliveryState: "ready",
      isBoundToExternalAuth: true,
    }],
    ...overrides,
  };
}

const records = Array.from({ length: 12 }, (_, index) => account(index + 1));
records[10] = account(11, {
  name: "大阪合成机构",
  ownerMembers: [{
    id: "membership_osaka",
    name: "佐藤テスト",
    email: "qa-osaka-owner@example.test",
    status: "invited",
    invitationStatus: "pending",
    invitationDeliveryState: "provider_accepted",
    isBoundToExternalAuth: false,
  }],
  serviceStatus: "expiring",
  remainingDays: 8,
  serviceEndAt: "2026-12-21",
});

const base = { query: "", accountStatus: "all", serviceStatus: "all", seatStatus: "all", sort: "updated_desc", page: 1, pageSize: 5 };
assert.equal(getPlatformAccountPage(records, { ...base, query: "qa-osaka-owner@example.test" }).matches.length, 1, "owner email search must find an organization");
assert.equal(getPlatformAccountPage(records, { ...base, query: "tenant_11" }).matches.length, 1, "account id search must find an organization");
assert.equal(getPlatformAccountPage(records, { ...base, serviceStatus: "expiring" }).matches.length, 5, "service status filter must include expiring accounts");
assert.equal(getPlatformAccountPage(records, { ...base, seatStatus: "full" }).matches.length, 3, "full-seat filter must keep only accounts without capacity");
const sortedByExpiry = getPlatformAccountPage(records, { ...base, sort: "service_end_asc" });
assert.equal(sortedByExpiry.items[0].serviceEndAt, "2026-12-21", "expiry sort must put the nearest service end first");
assert.equal(sortedByExpiry.pageCount, 3, "multi-organization result must paginate");
assert.equal(sortedByExpiry.items.length, 5, "first page must respect the page size");
const lastPage = getPlatformAccountPage(records, { ...base, page: 99 });
assert.equal(lastPage.page, 3, "page selection must clamp to the last page");
assert.equal(lastPage.items.length, 2, "last page must retain the remaining records");

for (const token of ["ListReportShell", "aria-expanded", "window.confirm", "sendInvitationAction", "handleLifecycleSubmit", "suspended", "cancelled", "serviceEndAt"]) {
  assert.ok(read("src/components/platform-account-management.tsx").includes(token), `account UI must retain ${token}`);
}
for (const token of ["ListReportShell", "window.confirm", "operation", "extend", "revoke", "ClosedBetaRecoveryForm"]) {
  assert.ok(read("src/components/closed-beta-access-management.tsx").includes(token), `closed-beta UI must retain ${token}`);
}

console.log("Platform account UI multi-organization simulation: PASS");
