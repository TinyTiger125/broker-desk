import type { TenantAccountType, TenantInvitationStatus, TenantMembershipStatus, TenantStatus } from "@/lib/data.memory";
import type { TenantInvitationDeliveryState } from "@/lib/invitation-delivery-state";
import type { TenantServiceStatus } from "@/lib/tenant-service";

export type PlatformAccountRecord = {
  id: string;
  name: string;
  slug: string;
  accountType: TenantAccountType;
  status: TenantStatus;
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
  ownerMembers: Array<{
    id: string;
    name: string;
    email: string;
    status: TenantMembershipStatus;
    invitationStatus: TenantInvitationStatus;
    invitationDeliveryState: TenantInvitationDeliveryState;
    isBoundToExternalAuth: boolean;
  }>;
};

export type PlatformAccountSort = "name_asc" | "service_end_asc" | "service_end_desc" | "seat_usage_desc" | "updated_desc";
export type PlatformAccountSeatFilter = "all" | "available" | "full";

export type PlatformAccountFilters = {
  query: string;
  accountStatus: "all" | TenantStatus;
  serviceStatus: "all" | TenantServiceStatus;
  seatStatus: PlatformAccountSeatFilter;
  sort: PlatformAccountSort;
  page: number;
  pageSize: number;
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

function searchText(account: PlatformAccountRecord): string {
  return [
    account.name,
    account.slug,
    account.id,
    ...account.ownerMembers.flatMap((owner) => [owner.name, owner.email, owner.id]),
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

export function getPlatformAccountPage(records: PlatformAccountRecord[], filters: PlatformAccountFilters): PlatformAccountPage {
  const query = normalize(filters.query);
  const matches = records
    .filter((account) => {
      if (query && !searchText(account).includes(query)) return false;
      if (filters.accountStatus !== "all" && account.status !== filters.accountStatus) return false;
      if (filters.serviceStatus !== "all" && account.serviceStatus !== filters.serviceStatus) return false;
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
