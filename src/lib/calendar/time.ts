const WALL_CLOCK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u;

export function isTokyoWallClock(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = WALL_CLOCK_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute] = match.map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return false;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    && date.getUTCHours() === hour && date.getUTCMinutes() === minute;
}

export function wallClockMinutes(value: string): number {
  const match = WALL_CLOCK_PATTERN.exec(value);
  if (!match) throw new Error("invalid_tokyo_wall_clock");
  const [, year, month, day, hour, minute] = match.map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) / 60_000;
}

export function wallClockDurationMinutes(start: string, end: string): number {
  return wallClockMinutes(end) - wallClockMinutes(start);
}

export function addTokyoWallClockDays(value: string, days: number): string {
  if (!isTokyoWallClock(value)) throw new Error("invalid_tokyo_wall_clock");
  const match = WALL_CLOCK_PATTERN.exec(value)!;
  const [, year, month, day, hour, minute] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, hour, minute));
  return `${date.getUTCFullYear().toString().padStart(4, "0")}-${(date.getUTCMonth() + 1).toString().padStart(2, "0")}-${date.getUTCDate().toString().padStart(2, "0")}T${date.getUTCHours().toString().padStart(2, "0")}:${date.getUTCMinutes().toString().padStart(2, "0")}`;
}

export function nowTokyoWallClock(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date());
  const value = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour === "24" ? "00" : value.hour}:${value.minute}`;
}

export function todayTokyoWallClock(): string { return nowTokyoWallClock().slice(0, 10); }
