import type {
  CalendarAppointment,
  CalendarCommandPayload,
  CalendarCommandResult,
  CalendarHistoryEntry,
  CalendarKind,
  CalendarListResponse,
  CalendarOption,
  CalendarPendingResult,
  CalendarStatus,
} from "@/lib/calendar/contract";

export const CALENDAR_TIME_ZONE = "Asia/Tokyo";

export type CalendarView = "day" | "week" | "month" | "list";
export type { CalendarAppointment, CalendarCommandPayload, CalendarKind, CalendarOption, CalendarPendingResult, CalendarStatus };
export type CalendarHistoryItem = CalendarHistoryEntry;
export type CalendarResponse = CalendarListResponse;
export type CalendarCommandResponse = CalendarCommandResult;

export type CalendarScope = {
  clientId?: string;
  propertyId?: string;
  caseId?: string;
};

export type CalendarModuleUiState = "enabled" | "disabled" | "unavailable" | "unknown";

export type CalendarDisabledErrorResponse = {
  ok: false;
  error: string;
  code: "calendar_disabled";
};

export function isCalendarDisabledError(value: unknown): value is CalendarDisabledErrorResponse {
  return Boolean(value && typeof value === "object" && (value as { code?: unknown }).code === "calendar_disabled");
}
export const CALENDAR_KIND_LABELS: Record<CalendarKind, { ja: string; zh: string; ko: string }> = {
  viewing: { ja: "内見", zh: "内见", ko: "매물 방문" },
  visit: { ja: "来店", zh: "来店", ko: "방문" },
  online: { ja: "オンライン", zh: "线上", ko: "온라인" },
  call: { ja: "電話", zh: "电话", ko: "전화" },
  disclosure: { ja: "重要事項説明", zh: "重要事项说明", ko: "중요사항 설명" },
  signing: { ja: "契約", zh: "签约", ko: "계약" },
  keys: { ja: "引渡し", zh: "交钥匙", ko: "열쇠 인도" },
  inspection: { ja: "現場", zh: "现场", ko: "현장" },
  internal: { ja: "社内", zh: "内部", ko: "내부" },
  other: { ja: "その他", zh: "其他", ko: "기타" },
};
export const CALENDAR_STATUS_LABELS: Record<CalendarStatus, { ja: string; zh: string; ko: string }> = {
  tentative: { ja: "仮予定", zh: "暂定", ko: "임시" },
  confirmed: { ja: "確定", zh: "已确认", ko: "확정" },
  ongoing: { ja: "進行中", zh: "进行中", ko: "진행 중" },
  completed: { ja: "完了", zh: "已完成", ko: "완료" },
  cancelled: { ja: "キャンセル", zh: "已取消", ko: "취소" },
  no_show: { ja: "不参加", zh: "未到场", ko: "불참" },
};
