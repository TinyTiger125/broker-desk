import {
  getCalendarModuleDisableSummary as readCalendarModuleDisableSummary,
  getCalendarModuleState as readCalendarModuleState,
  setCalendarModuleState as persistCalendarModuleState,
  type CalendarModuleDisableSummary,
  type CalendarModuleState,
  type CalendarModuleStateAction,
  type SetCalendarModuleStateInput,
  type SetCalendarModuleStateResult,
} from "@/lib/data";

export const CALENDAR_MODULE_KEY = "calendar" as const;

export type {
  CalendarModuleDisableSummary,
  CalendarModuleState,
  CalendarModuleStateAction,
  SetCalendarModuleStateInput,
  SetCalendarModuleStateResult,
};

export class CalendarModuleStateError extends Error {
  constructor(
    public readonly code:
      | "calendar_disabled"
      | "calendar_module_forbidden"
      | "calendar_module_not_found"
      | "calendar_module_conflict"
      | "calendar_module_invalid"
      | "calendar_module_unavailable",
    message: string,
    public readonly status = code === "calendar_module_forbidden" || code === "calendar_disabled" ? 403 : code === "calendar_module_not_found" ? 404 : code === "calendar_module_conflict" ? 409 : code === "calendar_module_invalid" ? 422 : 503,
  ) {
    super(message);
    this.name = "CalendarModuleStateError";
  }
}

function normalizeModuleError(error: unknown): CalendarModuleStateError {
  if (error instanceof CalendarModuleStateError) return error;
  const candidate = error as { code?: unknown; message?: unknown } | null;
  const code = typeof candidate?.code === "string" ? candidate.code : "";
  const message = typeof candidate?.message === "string" ? candidate.message : "";
  if (code === "40001" || message.includes("calendar module version conflict") || message.includes("calendar_module_conflict")) {
    return new CalendarModuleStateError("calendar_module_conflict", "业务日历状态已被其他操作更新，请刷新后重试。", 409);
  }
  if (
    code === "42501"
    || message.includes("calendar module platform owner")
    || message.includes("calendar module access denied")
    || message.includes("active platform owner membership required")
    || message.includes("calendar_module_forbidden")
  ) {
    return new CalendarModuleStateError("calendar_module_forbidden", "当前用户无权管理该机构的业务日历。", 403);
  }
  if (message.includes("calendar_module_not_found") || (code === "22023" && message.includes("tenant not found"))) {
    return new CalendarModuleStateError("calendar_module_not_found", "目标机构不存在。", 404);
  }
  if (code === "22023" || message.includes("calendar module invalid") || message.includes("calendar_module_invalid")) {
    return new CalendarModuleStateError("calendar_module_invalid", "业务日历状态参数无效。", 422);
  }
  return new CalendarModuleStateError("calendar_module_unavailable", "业务日历状态暂时不可用。", 503);
}

export async function getCalendarModuleState(tenantId: string): Promise<CalendarModuleState> {
  try {
    const state = await readCalendarModuleState(tenantId.trim());
    if (!state) throw new CalendarModuleStateError("calendar_module_not_found", "目标机构不存在。", 404);
    return state;
  } catch (error) {
    throw normalizeModuleError(error);
  }
}

export async function getCalendarModuleDisableSummary(tenantId: string): Promise<CalendarModuleDisableSummary> {
  try {
    const summary = await readCalendarModuleDisableSummary(tenantId.trim());
    if (!summary) throw new CalendarModuleStateError("calendar_module_not_found", "目标机构不存在。", 404);
    return summary;
  } catch (error) {
    throw normalizeModuleError(error);
  }
}

export async function setCalendarModuleState(input: SetCalendarModuleStateInput): Promise<SetCalendarModuleStateResult> {
  try {
    const tenantId = input.tenantId.trim();
    const actorUserId = input.actorUserId.trim();
    if (!tenantId || !actorUserId || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || !["enable", "disable"].includes(input.action)) {
      throw new CalendarModuleStateError("calendar_module_invalid", "业务日历状态参数无效。", 422);
    }
    const result = await persistCalendarModuleState({ ...input, tenantId, actorUserId });
    if (!result) throw new CalendarModuleStateError("calendar_module_not_found", "目标机构不存在。", 404);
    return result;
  } catch (error) {
    throw normalizeModuleError(error);
  }
}

export async function assertCalendarModuleEnabled(tenantId: string): Promise<CalendarModuleState> {
  const state = await getCalendarModuleState(tenantId);
  if (!state.enabled) {
    throw new CalendarModuleStateError("calendar_disabled", "业务日历已停用。", 403);
  }
  return state;
}
