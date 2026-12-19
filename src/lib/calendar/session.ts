import { getActiveTenantIdFromCookie, requireTenantSession, type TenantSession, TenantSessionError } from "@/lib/tenant-session";

export function assertCalendarTenantSelection(session: TenantSession, requestedTenantId?: string): TenantSession {
  if (requestedTenantId && requestedTenantId !== session.tenant.id) {
    throw new TenantSessionError("User does not belong to the requested tenant.", "tenant_forbidden");
  }
  return session;
}

export async function requireCalendarTenantSession(options: Parameters<typeof requireTenantSession>[0] = {}): Promise<TenantSession> {
  const session = await requireTenantSession(options);
  return assertCalendarTenantSelection(session, await getActiveTenantIdFromCookie());
}
