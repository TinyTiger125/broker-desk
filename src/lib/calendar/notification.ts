import type { CalendarHistoryEntry } from "@/lib/calendar/contract";

const EXTERNAL_CALENDAR_NOTIFICATION_ACTIONS = new Set(["update", "reschedule", "resize"]);

function snapshotTime(snapshot: Record<string, unknown> | null | undefined, key: "start" | "end"): string | undefined {
  const value = snapshot?.[key];
  return typeof value === "string" ? value : undefined;
}

/** A notification is about a real schedule change only when the event snapshots differ. */
export function calendarNotificationTimeChanged(event: Pick<CalendarHistoryEntry, "before" | "after">): boolean {
  const beforeStart = snapshotTime(event.before, "start");
  const afterStart = snapshotTime(event.after, "start");
  const beforeEnd = snapshotTime(event.before, "end");
  const afterEnd = snapshotTime(event.after, "end");
  return Boolean(afterStart && afterEnd && (beforeStart !== afterStart || beforeEnd !== afterEnd));
}

/**
 * External calendar messages are deliberately narrower than appointment history:
 * they are only another active member's real time change to an appointment the
 * current user owns. Visibility is enforced separately by the RLS-backed query
 * and the service visibility resolver.
 */
export function isExternalCalendarNotificationEvent(event: CalendarHistoryEntry, currentUserId: string): boolean {
  return event.actorId !== currentUserId
    && EXTERNAL_CALENDAR_NOTIFICATION_ACTIONS.has(event.action)
    && calendarNotificationTimeChanged(event);
}
