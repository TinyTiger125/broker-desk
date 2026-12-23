import { CALENDAR_TIME_ZONE, type CalendarAppointment, type CalendarView } from "@/components/calendar-contract";

export function todayInTokyo(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CALENDAR_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
export function parseWallDate(value: string): Date {
  const [datePart, timePart = "00:00"] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  return new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0);
}
export function wallDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function wallDateTime(value: Date): string {
  return `${wallDate(value)}T${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
}

export function addWallDays(value: string, days: number): string {
  const date = parseWallDate(value);
  date.setDate(date.getDate() + days);
  return wallDate(date);
}

export function startOfWeek(value: string): string {
  const date = parseWallDate(value);
  const day = date.getDay();
  date.setDate(date.getDate() - (day === 0 ? 6 : day - 1));
  return wallDate(date);
}

export function rangeForView(cursor: string, view: CalendarView): { from: string; to: string } {
  if (view === "day") return { from: cursor, to: addWallDays(cursor, 1) };
  if (view === "week" || view === "list") {
    const from = view === "week" ? startOfWeek(cursor) : cursor;
    return { from, to: addWallDays(from, 7) };
  }
  const date = parseWallDate(cursor);
  const from = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
  date.setMonth(date.getMonth() + 1, 1);
  return { from, to: wallDate(date) };
}

/**
 * Fetch enough surrounding days for a calendar view without changing the
 * visible cursor. The navigation target must never turn this into an
 * appointment-id-only query: the selected appointment is a focus target, not
 * a replacement for the user's date range.
 */
export function calendarFetchRangeFor(cursor: string, view: CalendarView): { from: string; to: string } {
  const range = rangeForView(cursor, view);
  if (view === "day") return { from: addWallDays(range.from, -1), to: addWallDays(range.to, 1) };
  if (view === "week") return { from: addWallDays(range.from, -7), to: addWallDays(range.to, 7) };
  if (view === "month") {
    const grid = monthGridDates(cursor);
    return { from: grid[0], to: addWallDays(grid[grid.length - 1], 1) };
  }
  return range;
}

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  const cursor = parseWallDate(from);
  const end = parseWallDate(to);
  while (cursor < end) {
    dates.push(wallDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function monthGridDates(cursor: string): string[] {
  const date = parseWallDate(cursor);
  date.setDate(1);
  const day = date.getDay();
  date.setDate(date.getDate() - (day === 0 ? 6 : day - 1));
  const start = wallDate(date);
  return datesBetween(start, addWallDays(start, 42));
}

export function formatDayLabel(value: string, locale: "ja" | "zh" | "ko", withWeekday = true): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: CALENDAR_TIME_ZONE,
    month: "short",
    day: "numeric",
    weekday: withWeekday ? "short" : undefined,
  }).format(parseWallDate(`${value}T12:00`));
}

export function formatDateTime(value: string, locale: "ja" | "zh" | "ko"): string {
  const date = parseWallDate(value);
  return `${new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: CALENDAR_TIME_ZONE,
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).format(date)} ${value.slice(11, 16)}`;
}

export function formatMonthLabel(value: string, locale: "ja" | "zh" | "ko"): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: CALENDAR_TIME_ZONE,
    year: "numeric",
    month: "long",
  }).format(parseWallDate(`${value}T12:00`));
}

export function appointmentOverlapsDate(appointment: CalendarAppointment, date: string): boolean {
  const start = appointment.start.slice(0, 10);
  const end = appointment.end.slice(0, 10);
  return start <= date && end >= date;
}

export function appointmentTitle(appointment: CalendarAppointment, labels: Record<string, string>): string {
  return labels[appointment.kind] ?? appointment.kind;
}

export function localTimeInput(value: string): string {
  return value.slice(11, 16) || "09:00";
}

export function localDateInput(value: string): string {
  return value.slice(0, 10) || todayInTokyo();
}

export function composeWallDateTime(date: string, time: string): string {
  return `${date}T${time}`;
}

export function makeIdempotencyKey(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

export function safeDateCursor(value: string | undefined): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value as string : todayInTokyo();
}
