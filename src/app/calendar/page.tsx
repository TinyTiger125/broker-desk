import { CalendarWorkspace } from "@/components/calendar-workspace";
import { getLocale } from "@/lib/locale";
import type { CalendarView } from "@/components/calendar-contract";

export const dynamic = "force-dynamic";

type CalendarPageProps = {
  searchParams?: Promise<CalendarQuery>;
};

type CalendarQuery = {
  view?: string;
  date?: string;
  appointmentId?: string;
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
  return <CalendarWorkspace
    locale={locale}
    initialView={parseView(params.view)}
    initialDate={params.date}
    initialAppointmentId={params.appointmentId}
    initialCreate={params.create === "1"}
    initialScope={{ clientId: params.clientId, propertyId: params.propertyId, caseId: params.caseId }}
  />;
}
