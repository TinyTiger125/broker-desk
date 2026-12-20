import type { TenantAccountType, TenantInvitationStatus, TenantMembershipStatus, TenantStatus } from "@/lib/data.memory";
import type { TenantInvitationDeliveryState } from "@/lib/invitation-delivery-state";
import type { CustomerKind } from "@/lib/platform-operations";
import type { TenantServiceStatus } from "@/lib/tenant-service";

export type PlatformAccountMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: TenantMembershipStatus;
  invitationStatus: TenantInvitationStatus;
  invitationDeliveryState: TenantInvitationDeliveryState;
  isBoundToExternalAuth: boolean;
  invitationExpiresAt?: string | null;
  lastLoginAt?: string | null;
};

export type PlatformAccountHistoryEntry = {
  at: string;
  action: string;
  status?: TenantStatus;
  seats?: string;
  end?: string;
};

export type PlatformAccountCalendarModule = {
  tenantId: string;
  module: "calendar";
  enabled: boolean;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
  disableSummary: {
    activeAppointmentCount: number;
    pendingResultCount: number;
    scheduledReminderCount: number;
  } | null;
  readStatus: "ready" | "unavailable";
};

export type PlatformAccountRecord = {
  id: string;
  name: string;
  slug: string;
  accountType: TenantAccountType;
  status: TenantStatus;
  customerKind: CustomerKind;
  operationsNote: string;
  purchasedSeatCount: number;
  activeSeatCount: number;
  invitedSeatCount: number;
  suspendedSeatCount: number;
  usedSeatCount: number;
  availableSeatCount: number;
  serviceStartAt?: string;
  serviceEndAt?: string;
  updatedAt: string;
  serviceStatus: TenantServiceStatus;
  serviceStatusLabel: string;
  remainingDays: number | null;
  members: PlatformAccountMember[];
  ownerMembers: PlatformAccountMember[];
  history: PlatformAccountHistoryEntry[];
  recentLoginAt?: string | null;
  calendarModule: PlatformAccountCalendarModule;
};

export type PlatformAccountSort = "name_asc" | "service_end_asc" | "service_end_desc" | "seat_usage_desc" | "updated_desc";
export type PlatformAccountSeatFilter = "all" | "available" | "full";
export type PlatformAccountQuickFilter = "all" | "service" | "trial" | "expiring_7" | "expired" | "today" | "pending_owner";

export type PlatformAccountFilters = {
  query: string;
  customerKind: "all" | CustomerKind;
  accountStatus: "all" | TenantStatus;
  serviceStatus: "all" | TenantServiceStatus;
  memberStatus: "all" | TenantMembershipStatus;
  seatStatus: PlatformAccountSeatFilter;
  quickFilter: PlatformAccountQuickFilter;
  sort: PlatformAccountSort;
  page: number;
  pageSize: number;
  today: string;
};

export type PlatformAccountPage = {
  matches: PlatformAccountRecord[];
  items: PlatformAccountRecord[];
  page: number;
  pageCount: number;
};

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function isCommercial(account: PlatformAccountRecord): boolean {
  return account.customerKind === "standard" || account.customerKind === "trial";
}

function dayDifference(left: string, right: string): number {
  const leftDay = Date.parse(`${left}T00:00:00Z`);
  const rightDay = Date.parse(`${right}T00:00:00Z`);
  return Math.round((leftDay - rightDay) / 86_400_000);
}

function isServiceActive(account: PlatformAccountRecord): boolean {
  return isCommercial(account) && (account.serviceStatus === "active" || account.serviceStatus === "expiring");
}

function isExpiringWithinSevenDays(account: PlatformAccountRecord, today: string): boolean {
  if (!isCommercial(account) || !account.serviceEndAt) return false;
  const remaining = dayDifference(account.serviceEndAt, today);
  return remaining >= 0 && remaining <= 7;
}

function isExpired(account: PlatformAccountRecord, today: string): boolean {
  if (!isCommercial(account)) return false;
  return account.serviceStatus === "expired" || Boolean(account.serviceEndAt && dayDifference(account.serviceEndAt, today) < 0);
}

function isDueToday(account: PlatformAccountRecord, today: string): boolean {
  return isCommercial(account) && account.serviceEndAt === today;
}

function membersOf(account: PlatformAccountRecord): PlatformAccountMember[] {
  return account.members ?? account.ownerMembers;
}

function hasPendingOwner(account: PlatformAccountRecord): boolean {
  return membersOf(account).some((member) =>
    member.role === "tenant_owner"
    && (member.status === "invited" || member.invitationStatus === "pending" || member.invitationStatus === "not_sent")
  );
}

function searchText(account: PlatformAccountRecord): string {
  return [
    account.name,
    account.slug,
    account.id,
    ...membersOf(account).flatMap((member) => [member.name, member.email, member.id, member.role]),
  ].join(" ").toLocaleLowerCase();
}

function compareDates(left?: string, right?: string): number {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right);
}

function compareAccounts(left: PlatformAccountRecord, right: PlatformAccountRecord, sort: PlatformAccountSort): number {
  if (sort === "name_asc") return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  if (sort === "service_end_asc") return compareDates(left.serviceEndAt, right.serviceEndAt) || left.name.localeCompare(right.name);
  if (sort === "service_end_desc") {
    if (!left.serviceEndAt || !right.serviceEndAt) return compareDates(left.serviceEndAt, right.serviceEndAt) || left.name.localeCompare(right.name);
    return compareDates(right.serviceEndAt, left.serviceEndAt) || left.name.localeCompare(right.name);
  }
  if (sort === "seat_usage_desc") {
    const leftUsage = left.purchasedSeatCount === 0 ? 0 : left.usedSeatCount / left.purchasedSeatCount;
    const rightUsage = right.purchasedSeatCount === 0 ? 0 : right.usedSeatCount / right.purchasedSeatCount;
    return rightUsage - leftUsage || left.name.localeCompare(right.name);
  }
  return right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name);
}

function matchesQuickFilter(account: PlatformAccountRecord, filter: PlatformAccountQuickFilter, today: string): boolean {
  if (filter === "all") return true;
  if (filter === "service") return isServiceActive(account);
  if (filter === "trial") return account.customerKind === "trial" && isServiceActive(account);
  if (filter === "expiring_7") return isExpiringWithinSevenDays(account, today);
  if (filter === "expired") return isExpired(account, today);
  if (filter === "today") return isDueToday(account, today);
  return isCommercial(account) && hasPendingOwner(account);
}

export function getPlatformAccountPage(records: PlatformAccountRecord[], filters: PlatformAccountFilters): PlatformAccountPage {
  const query = normalize(filters.query);
  const matches = records
    .filter((account) => {
      if (!matchesQuickFilter(account, filters.quickFilter, filters.today)) return false;
      if (query && !searchText(account).includes(query)) return false;
      if (filters.customerKind !== "all" && account.customerKind !== filters.customerKind) return false;
      if (filters.accountStatus !== "all" && account.status !== filters.accountStatus) return false;
      if (filters.serviceStatus !== "all" && account.serviceStatus !== filters.serviceStatus) return false;
      if (filters.memberStatus !== "all" && !membersOf(account).some((member) => member.status === filters.memberStatus)) return false;
      if (filters.seatStatus === "available" && account.availableSeatCount <= 0) return false;
      if (filters.seatStatus === "full" && account.availableSeatCount > 0) return false;
      return true;
    })
    .sort((left, right) => compareAccounts(left, right, filters.sort));
  const pageCount = Math.max(1, Math.ceil(matches.length / filters.pageSize));
  const page = Math.min(Math.max(1, filters.page), pageCount);
  const start = (page - 1) * filters.pageSize;
  return { matches, items: matches.slice(start, start + filters.pageSize), page, pageCount };
}

export function getPlatformAccountQuickCounts(records: PlatformAccountRecord[], today: string) {
  return {
    total: records.length,
    service: records.filter((record) => matchesQuickFilter(record, "service", today)).length,
    trial: records.filter((record) => matchesQuickFilter(record, "trial", today)).length,
    expiring7: records.filter((record) => matchesQuickFilter(record, "expiring_7", today)).length,
    expired: records.filter((record) => matchesQuickFilter(record, "expired", today)).length,
    dueToday: records.filter((record) => matchesQuickFilter(record, "today", today)).length,
    pendingOwner: records.filter((record) => matchesQuickFilter(record, "pending_owner", today)).length,
  };
}
