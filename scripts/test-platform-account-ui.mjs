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
  "src/components/platform-account-operations.tsx",
  "src/components/platform-account-query.ts",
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
    customerKind: index % 5 === 0 ? "internal" : index % 3 === 0 ? "trial" : "standard",
    operationsNote: "",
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

const base = {
  query: "",
  customerKind: "all",
  accountStatus: "all",
  serviceStatus: "all",
  memberStatus: "all",
  seatStatus: "all",
  quickFilter: "all",
  sort: "updated_desc",
  page: 1,
  pageSize: 5,
  today: "2026-12-15",
};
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

const metricRecords = [
  account(21, { customerKind: "standard", serviceStatus: "active", serviceEndAt: "2026-12-15" }),
  account(22, { customerKind: "trial", serviceStatus: "expiring", serviceEndAt: "2026-12-17" }),
  account(23, { customerKind: "standard", serviceStatus: "expired", serviceEndAt: "2026-12-01" }),
  account(24, { customerKind: "internal", serviceStatus: "active", serviceEndAt: "2026-12-15" }),
  account(25, { customerKind: "unclassified", serviceStatus: "active", serviceEndAt: "2027-01-15" }),
];
const { getPlatformAccountQuickCounts } = module.exports;
const counts = getPlatformAccountQuickCounts(metricRecords, "2026-12-15");
assert.equal(counts.total, 5, "all institutions metric must include internal and unclassified");
assert.equal(counts.service, 2, "service metric must include only non-expired standard/trial accounts");
assert.equal(counts.trial, 1, "trial metric must use customer kind and service state");
assert.equal(counts.expiring7, 2, "seven-day metric must include today");
assert.equal(counts.expired, 1, "expired metric must use only commercial customer kinds");
for (const [quickFilter, countKey] of [["all", "total"], ["service", "service"], ["trial", "trial"], ["expiring_7", "expiring7"], ["expired", "expired"]]) {
  assert.equal(getPlatformAccountPage(metricRecords, { ...base, pageSize: 20, quickFilter }).matches.length, counts[countKey], "metric " + quickFilter + " must equal its clicked list count");
}

const operationsUi = read("src/components/platform-account-operations.tsx");
for (const token of ["ListReportShell", "aria-expanded", "window.confirm", "sendInvitationAction", "handleSubmit", "suspended", "cancelled", "serviceEndAt", "expectedUpdatedAt", "customerKind", "operationsNote", "name=\"returnTo\"", "PAGE_SIZE = 20", "buildSafeReturnTo", "moreFilters", "detailSections", "Intl.DateTimeFormat", "Asia/Tokyo", "noServicePeriod", "seatAvailable", "sameAsCustomerKind", "historyActionLabels"]) {
  assert.ok(operationsUi.includes(token), "account UI must retain " + token);
}
const lifecycleHandler = operationsUi.match(/function handleSubmit\([\s\S]*?\n  \}/)?.[0];
assert.ok(lifecycleHandler, "live account form must define its submit guard");
assert.match(lifecycleHandler, /const dangerous = draft\.status !== account\.status && \(draft\.status === "suspended" \|\| draft\.status === "cancelled"\)/, "freeze and cancellation must be treated as dangerous state changes");
assert.match(lifecycleHandler, /const reducingSeats = Number\.isFinite\(nextSeats\) && nextSeats < account\.purchasedSeatCount/, "seat reductions must be detected before submit");
const confirmationGate = lifecycleHandler.match(/if \(\(dangerous \|\| reducingSeats\)[\s\S]*?\n    \}/)?.[0];
assert.ok(confirmationGate, "dangerous lifecycle and seat reductions must share one confirmation gate");
assert.match(confirmationGate, /!window\.confirm\(/, "the submit guard must branch on user cancellation");
assert.match(confirmationGate, /event\.preventDefault\(\)/, "cancelling the confirmation must prevent the form action from submitting");
assert.match(operationsUi, /const \[state, formAction, pending\] = useActionState[\s\S]*?updateAction/, "live account form must use the supplied update action");
assert.match(operationsUi, /<form action=\{formAction\} onSubmit=\{handleSubmit\}/, "the live form must bind both the action and its submit guard");
for (const field of ["customerKind", "status", "purchasedSeatCount", "serviceStartAt", "serviceEndAt", "operationsNote"]) {
  assert.match(operationsUi, new RegExp(`name=\\"${field}\\"[\\s\\S]*?value=\\{draft\\.${field}\\}`), `live form must bind ${field} to the editable draft`);
}
assert.match(operationsUi, /const \[draft, setDraft\] = useState\(\(\) => lifecycleDraftFor\(account\)\)/, "live form must initialize a local draft from the selected account");
assert.match(operationsUi, /state\.status === "error" \? text\.mutationErrors\[state\.flash\]/, "action errors must be rendered from the returned mutation state");
assert.match(operationsUi, /role=\"alert\" aria-live=\"assertive\"/, "mutation errors must remain visible and announced");
assert.match(operationsUi, /tenant_update_conflict:[\s\S]*?当前草稿仍保留/, "conflict feedback must explicitly preserve the current draft");
assert.match(operationsUi, /function reloadLatest\(\) \{\s*if \(window\.confirm\(text\.reloadConfirm\)\) window\.location\.reload\(\);\s*\}/, "latest-data reload must be an explicit confirmed escape hatch");
assert.match(operationsUi, /<form action=\{sendInvitationAction\}>[\s\S]*?name=\"tenantId\"[\s\S]*?name=\"membershipId\"[\s\S]*?name=\"returnTo\"[\s\S]*?InvitationSubmitButton/, "resend invitation must retain its action and identity fields");
assert.match(operationsUi, /member\.status !== "removed" && !member\.isBoundToExternalAuth[\s\S]*?member\.invitationStatus !== "accepted"/, "resend invitation must remain blocked for removed, bound, in-flight, unknown, or accepted members");
assert.match(operationsUi, /const visible = useMemo\(\(\) => getPlatformAccountPage\(accounts, filters\)/, "the live table must use the filtered account page");
assert.match(operationsUi, /value=\{query\} onChange=\{\(event\) => \{ setQuery\(event\.target\.value\); goToPage\(1\); \}\}/, "search input must be controlled and reset pagination");
assert.match(operationsUi, /const counts = useMemo\(\(\) => getPlatformAccountQuickCounts\(accounts, today\)/, "stat cards must use the account quick-count contract");
assert.match(operationsUi, /data-quick-filter=\{card\.key\}[\s\S]*?selectQuickFilter\(card\.key\)/, "stat cards must remain clickable filters");
assert.match(operationsUi, /pagination=\{[\s\S]*?visible\.pageCount[\s\S]*?goToPage\(visible\.page - 1\)[\s\S]*?goToPage\(visible\.page \+ 1\)/, "pagination must retain both bounded previous and next actions");
assert.doesNotMatch(operationsUi, /\{entry\.action\}/, "history must render localized action labels rather than raw action keys");
assert.doesNotMatch(operationsUi, /accepted:\s*["'](?:已登录|ログイン済み|로그인 완료)["']/, "accepted invitations must not be presented as logged in");
assert.match(operationsUi, /hidden=\{detailSection !== "service"\}/, "live detail must expose a service-and-seat tab without removing the form from the component");
assert.match(operationsUi, /\["sort", filters\.sort\][\s\S]*\["page", String\(filters\.page\)\]/, "safe return must retain sorting and page");
assert.doesNotMatch(operationsUi, /\["query"|filters\.query/, "safe return must not put private search text in the URL");
const directory = read("src/app/platform/accounts/page.tsx");
const legacy = read("src/app/platform/closed-beta/page.tsx");
assert.doesNotMatch(directory + operationsUi, /PlatformAccountNavigation|closed-beta|closedBeta/);
assert.match(directory, /import \{ PlatformAccountOperations \} from "@\/components\/platform-account-operations";/, "canonical directory must import the live operations component");
assert.match(directory, /<PlatformAccountOperations[\s\S]*updateAction=\{updateTenantAccountLifecycleAction\}[\s\S]*sendInvitationAction=\{sendPlatformTenantMemberInvitationAction\}/, "canonical directory must pass both live account actions");
assert.doesNotMatch(directory, /PlatformAccountManagement/, "canonical directory must not mount the retired account component");
assert.match(directory, /session = await requirePlatformOwnerSession\(\);[\s\S]*listPlatformDirectory\(session\.user\.id\)/);
assert.doesNotMatch(directory + operationsUi, /localStorage|sessionStorage/);
assert.doesNotMatch(operationsUi, /\[["']query["']\]/, "safe return URL must not encode the private search query");
for (const action of ["createTenantAccountAction", "sendPlatformTenantMemberInvitationAction", "updateTenantAccountLifecycleAction"]) {
  assert.ok(directory.includes("{" + action + "}"), "account directory must retain " + action);
}
const redirectModule = ts.transpileModule(legacy, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const route = {};
const destinations = [];
new Function("exports", "require", redirectModule)(route, (name) => {
  assert.equal(name, "next/navigation", "retired endpoint must not read or mutate account data");
  return { redirect: (to) => destinations.push(to) };
});
await route.default({ searchParams: Promise.resolve({ flash: "ignored", tenantId: "legacy" }) });
assert.deepEqual(destinations, ["/platform/accounts"], "old bookmarks must open only the canonical directory");

console.log("Platform account UI multi-organization simulation: PASS");
