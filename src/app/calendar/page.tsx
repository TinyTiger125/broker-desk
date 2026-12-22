import { CalendarWorkspace } from "@/components/calendar-workspace";
import { getLocale } from "@/lib/locale";
import type { CalendarModuleUiState, CalendarView } from "@/components/calendar-contract";
import { getCalendarModuleState } from "@/lib/calendar/module-state";
import { requireCalendarTenantSession } from "@/lib/calendar/session";

export const dynamic = "force-dynamic";

type CalendarPageProps = {
  searchParams?: Promise<CalendarQuery>;
};

type CalendarQuery = {
  view?: string;
  date?: string;
  appointmentId?: string;
  pendingResult?: string;
  create?: string;
  clientId?: string;
  propertyId?: string;
  caseId?: string;
};

function parseView(value: string | undefined): CalendarView | undefined {
  return value === "day" || value === "week" || value === "month" || value === "list" ? value : undefined;
}
export default async function CalendarPage({ searchParams }: CalendarPageProps) {
  const [locale, params] = await Promise.all([getLocale(), searchParams ?? Promise.resolve({} as CalendarQuery)]);
  let moduleState: CalendarModuleUiState = "unavailable";
  let notificationScopeKey: string | undefined;
  try {
    const session = await requireCalendarTenantSession({ permission: "record.read" });
    notificationScopeKey = [session.tenant.id, session.user.id].join(":");
    moduleState = (await getCalendarModuleState(session.tenant.id)).enabled ? "enabled" : "disabled";
  } catch {
    moduleState = "unavailable";
  }
  return <CalendarWorkspace
    locale={locale}
    initialView={parseView(params.view)}
    initialDate={params.date}
    initialAppointmentId={params.appointmentId}
    initialPendingResult={params.pendingResult === "1"}
    initialCreate={params.create === "1"}
    initialScope={{ clientId: params.clientId, propertyId: params.propertyId, caseId: params.caseId }}
    moduleState={moduleState}
    notificationScopeKey={notificationScopeKey}
  />;
}
