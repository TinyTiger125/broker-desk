/**
 * Transport contract shared by the calendar page and command API.
 * `source` is an audit label only and never grants authority.
 */

export const CALENDAR_KINDS = [
  "viewing",
  "visit",
  "online",
  "call",
  "disclosure",
  "signing",
  "keys",
  "inspection",
  "internal",
  "other",
] as const;

export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export const CALENDAR_STATUSES = [
  "tentative",
  "confirmed",
  "ongoing",
  "completed",
  "cancelled",
  "no_show",
] as const;

export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];

export const CALENDAR_COMMANDS = [
  "create",
  "update",
  "reschedule",
  "resize",
  "confirm",
  "start",
  "propose",
  "accept",
  "reject",
  "cancel",
  "complete",
  "no_show",
  "feedback",
  "followup",
] as const;

export type CalendarCommandType = (typeof CALENDAR_COMMANDS)[number];
export type CalendarCommandSource = "human" | "ai";
export type CalendarRescheduleConfirmation = "tentative" | "customer_confirmed";

export type CalendarReschedulePayload = {
  start: string;
  end: string;
  confirmation: CalendarRescheduleConfirmation;
};

export type CalendarResizePayload = CalendarReschedulePayload;

export type CalendarOption = {
  id: string;
  label: string;
  href: string;
  clientId?: string;
  propertyId?: string;
};

export type CalendarProposal = { start: string; end: string };

export type CalendarHistoryEntry = {
  id: string;
  operationId: string;
  at: string;
  actor: string;
  actorId: string;
  action: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

export type CalendarAppointment = {
  id: string;
  tenantId: string;
  version: number;
  kind: CalendarKind;
  start: string;
  end: string;
  clientId?: string;
  caseId?: string;
  propertyIds: string[];
  location: string;
  note: string;
  assigneeId: string;
  assigneeName: string;
  status: CalendarStatus;
  reminderMinutes: number;
  proposal?: CalendarProposal;
  feedback?: Record<string, string>;
  followUpId?: string;
  warnings?: string[];
  createdAt: string;
  updatedAt: string;
  history: CalendarHistoryEntry[];
  can?: { read: boolean; write: boolean };
};

export type CalendarAppointmentFields = Pick<
  CalendarAppointment,
  | "kind"
  | "start"
  | "end"
  | "clientId"
  | "caseId"
  | "propertyIds"
  | "location"
  | "note"
  | "reminderMinutes"
  | "assigneeId"
> & { status?: CalendarStatus };

export type CalendarFeedbackPayload = { feedback: Record<string, string> };
export type CalendarFollowUpPayload = { nextFollowUpAt?: string; content?: string; nextAction?: string };
export type CalendarCommandPayload =
  | CalendarAppointmentFields
  | CalendarReschedulePayload
  | CalendarResizePayload
  | CalendarFeedbackPayload
  | CalendarFollowUpPayload
  | Record<string, unknown>;

export type CalendarCommandRequest = {
  type: CalendarCommandType;
  id?: string;
  expectedVersion?: number;
  idempotencyKey: string;
  source?: CalendarCommandSource;
  payload: CalendarCommandPayload;
};

export type CalendarCommandSuccess = {
  ok: true;
  appointment: CalendarAppointment;
  warnings?: string[];
  operationId: string;
  followUp?: { id: string; clientId: string; nextFollowUpAt?: string; content: string; nextAction?: string };
};

export type CalendarCommandFailure = { ok: false; error: string; code?: string; suggestions?: string[] };
export type CalendarCommandResult = CalendarCommandSuccess | CalendarCommandFailure;

export type CalendarPendingResult = {
  appointmentId: string;
  start: string;
  end: string;
  kind: CalendarKind;
  status: Extract<CalendarStatus, "tentative" | "confirmed" | "ongoing">;
  clientId?: string;
  clientLabel?: string;
};

export type CalendarNotificationRecord = {
  id: string;
  dedupeKey: string;
  kind: "success" | "reminder";
  source: "event";
  actorName?: string;
  message: string;
  createdAt: number;
  read: boolean;
  target: {
    module: "calendar";
    appointmentId: string;
    date: string;
    start: string;
    end: string;
  };
};

export type CalendarNotificationSnapshot = {
  records: CalendarNotificationRecord[];
  pendingResults: CalendarPendingResult[];
  calendarEnabled: true;
};

export type CalendarNotificationReadRequest =
  | { action: "read"; notificationId: string }
  | { action: "read_all" };

export type CalendarListResponse = {
  appointments: CalendarAppointment[];
  pendingResults: CalendarPendingResult[];
  clients: CalendarOption[];
  properties: CalendarOption[];
  cases: CalendarOption[];
  actorName: string;
  actorId: string;
  tenantId: string;
  timezone: "Asia/Tokyo";
  dataMode: "postgres";
  storage: "postgres";
  calendarEnabled: true;
  warnings?: string[];
};

export function isCalendarKind(value: unknown): value is CalendarKind {
  return typeof value === "string" && (CALENDAR_KINDS as readonly string[]).includes(value);
}

export function isCalendarStatus(value: unknown): value is CalendarStatus {
  return typeof value === "string" && (CALENDAR_STATUSES as readonly string[]).includes(value);
}

export function isCalendarCommandType(value: unknown): value is CalendarCommandType {
  return typeof value === "string" && (CALENDAR_COMMANDS as readonly string[]).includes(value);
}

export function isCalendarCommandSource(value: unknown): value is CalendarCommandSource {
  return value === "human" || value === "ai";
}
