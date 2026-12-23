"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CALENDAR_KIND_LABELS,
  CALENDAR_STATUS_LABELS,
  isCalendarDisabledError,
  type CalendarAppointment,
  type CalendarCommandPayload,
  type CalendarCommandResponse,
  type CalendarKind,
  type CalendarOption,
  type CalendarPendingResult,
  type CalendarResponse,
  type CalendarScope,
  type CalendarStatus,
  type CalendarView,
  type CalendarModuleUiState,
} from "@/components/calendar-contract";
import { type CalendarAppointmentDraft, type CalendarAppointmentSource } from "@/components/calendar-appointment-quick-create";
import type { CalendarAppointmentCommand } from "@/components/calendar-appointment-summary";
import { CalendarAppointmentPopover } from "@/components/calendar-appointment-popover";
import { CalendarDualEditor } from "@/components/calendar-dual-editor";
import { CalendarGrid, type CalendarGridMoveRequest, type CalendarGridResizeRequest } from "@/components/calendar-grid";
import { CalendarNavigationCoordinator } from "@/components/calendar-navigation";
import { calendarAppointmentTarget, clearBrokerDeskNotification, emitBrokerDeskNotification, replaceBrokerDeskPendingResults, resolveBrokerDeskNotificationHref, subscribeToBrokerDeskNotificationNavigation } from "@/components/notification-events";
import {
  addWallDays,
  calendarFetchRangeFor,
  composeWallDateTime,
  datesBetween,
  formatDateTime,
  formatDayLabel,
  formatMonthLabel,
  localDateInput,
  localTimeInput,
  makeIdempotencyKey,
  monthGridDates,
  parseWallDate,
  rangeForView,
  safeDateCursor,
  todayInTokyo,
  wallDate,
  wallDateTime,
} from "@/components/calendar-utils";
import { CalendarReadTimeoutError, fetchCalendarJson } from "@/components/calendar-read";
import styles from "@/components/calendar-workspace.module.css";

type CalendarLocale = "ja" | "zh" | "ko";

type CalendarWorkspaceProps = {
  locale: CalendarLocale;
  initialView?: CalendarView;
  initialDate?: string;
  initialAppointmentId?: string;
  initialPendingResult?: boolean;
  initialCreate?: boolean;
  initialScope?: CalendarScope;
  moduleState?: CalendarModuleUiState;
  notificationScopeKey?: string;
};

type DraftAppointment = {
  id?: string;
  version?: number;
  kind: CalendarKind;
  date: string;
  startTime: string;
  endDate: string;
  endTime: string;
  clientId: string;
  caseId: string;
  propertyIds: string[];
  location: string;
  note: string;
  reminderMinutes: number;
};

type PendingCalendarChange = CalendarGridMoveRequest & {
  mode: "move" | "resize";
  rescheduleKey: string;
  resizeKey: string;
  proposeKey: string;
};

type CalendarTargetResolution = {
  body: CalendarResponse;
  appointment: CalendarAppointment;
};

type CalendarTargetRetry = {
  mode: "initial" | "pending";
  appointmentId: string;
  hintDate: string;
  view: CalendarView;
  item?: CalendarPendingResult;
  anchor?: HTMLElement;
};

type CalendarPreviewDataStatus = "idle" | "loading" | "ready" | "error";

type CalendarPopoverAnchor = {
  element: HTMLElement;
  offset?: { x: number; y: number };
};

const CALENDAR_SAVE_COMMANDS = new Set(["create", "update", "reschedule", "resize"]);
const CALENDAR_REMINDER_STATUSES = new Set<CalendarAppointment["status"]>(["tentative", "confirmed", "ongoing"]);

function tokyoWallClockEpoch(value: string): number | null {
  const parsed = new Date(`${value.slice(0, 16)}:00+09:00`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function calendarSaveErrorId(type: string, commandId?: string): string {
  return `calendar:save-error:${type}:${commandId ?? "new"}`;
}

function calendarSaveCopy(locale: CalendarLocale, type: string): { title: string; message: string } {
  const labels = locale === "ja"
      ? { create: ["予定を登録", "予定を登録しました。"], update: ["予定を保存", "予定を保存しました。"], reschedule: ["予定の日時変更", "予定の日時を変更しました。"], resize: ["予定時間の変更", "予定時間を変更しました。"] }
    : locale === "ko"
      ? { create: ["일정 등록", "일정을 등록했습니다."], update: ["일정 저장", "일정을 저장했습니다."], reschedule: ["일정 변경", "일정을 변경했습니다."], resize: ["일정 시간 변경", "일정 시간을 변경했습니다."] }
      : { create: ["创建预约", "已创建预约。"], update: ["保存预约", "已保存预约。"], reschedule: ["改期预约", "已改期预约。"], resize: ["调整预约时间", "已调整预约时间。"] };
  const selected = labels[type as keyof typeof labels] ?? labels.update;
  return { title: selected[0], message: selected[1] };
}

function calendarSaveErrorTitle(locale: CalendarLocale, type: string): string {
  if (locale === "ja") return type === "reschedule" || type === "resize" ? "予定の変更エラー" : "予定の保存エラー";
  if (locale === "ko") return type === "reschedule" || type === "resize" ? "일정 변경 오류" : "일정 저장 오류";
  return type === "reschedule" || type === "resize" ? "预约变更错误" : "预约保存错误";
}

function calendarReminderId(appointmentId: string, start: string, end: string, reminderMinutes: number): string {
  return `calendar:reminder:${appointmentId}:${start}:${end}:${reminderMinutes}`;
}

function localizeCalendarError(cause: unknown, locale: CalendarLocale, fallback: string): string {
  const raw = cause instanceof Error ? cause.message.trim() : "";
  if (!/failed to fetch|networkerror|load failed|fetch failed/iu.test(raw)) return raw || fallback;
  if (locale === "ja") return "通信に失敗しました。接続を確認して、もう一度保存してください。入力内容は保持されています。";
  if (locale === "ko") return "통신에 실패했습니다. 연결을 확인한 후 다시 저장해 주세요. 입력 내용은 유지됩니다.";
  return "保存失败。请检查本地服务或网络后再次保存，输入内容已保留。";
}

function localizeCalendarReadError(cause: unknown, locale: CalendarLocale, fallback: string): string {
  if (cause instanceof CalendarReadTimeoutError) {
    if (locale === "ja") return "予定の読み込みが時間切れになりました。表示を保持したまま、もう一度試してください。";
    if (locale === "ko") return "일정 불러오기가 시간 초과되었습니다. 현재 화면을 유지한 채 다시 시도해 주세요.";
    return "预约加载超时。当前显示会保留，请在原位重试。";
  }
  const raw = cause instanceof Error ? cause.message.trim() : "";
  if (/failed to fetch|networkerror|load failed|fetch failed/iu.test(raw)) {
    if (locale === "ja") return "予定の読み込みに失敗しました。接続を確認して、もう一度試してください。";
    if (locale === "ko") return "일정을 불러오지 못했습니다. 연결을 확인한 후 다시 시도해 주세요.";
    return "预约加载失败。请检查连接后在原位重试。";
  }
  return raw || fallback;
}

const copy = {
  ja: {
    title: "予定",
    home: "ホームへ戻る",
    subtitle: "来店・内見・契約対応を、顧客・物件・案件と同じ履歴で管理します。",
    newAppointment: "予定を作成",
    today: "今日",
    previous: "前へ",
    next: "次へ",
    day: "日",
    week: "週",
    month: "月",
    list: "一覧",
    search: "予定を検索",
    filters: "検索・絞り込み",
    hideFilters: "検索・絞り込みを閉じる",
    type: "種別",
    status: "状態",
    all: "すべて",
    loading: "読み込み中…",
    loadError: "予定を読み込めませんでした。ローカルサービスと権限を確認してください。",
    retry: "再試行",
    empty: "この期間に予定はありません。",
    emptyHint: "時間枠をクリックするか、「予定を作成」から登録できます。",
    detail: "予定の詳細",
    createDetail: "新しい予定",
    close: "閉じる",
    save: "保存",
    saving: "保存中…",
    kind: "種別",
    date: "日付",
    start: "開始",
    end: "終了",
    client: "顧客・人物",
    noClient: "関連付けない",
    case: "案件",
    noCase: "案件なし",
    properties: "物件・内見先",
    noProperties: "関連付けない",
    propertiesHint: "内見で複数選択すると、順番に見る内見先として記録します。",
    location: "集合場所",
    note: "メモ",
    reminder: "事前通知",
    minutes: "分前",
    statusLabel: "現在の状態",
    confirm: "確認済みにする",
    startAction: "開始する",
    propose: "日程変更を提案",
    accept: "提案を承認",
    reject: "提案を破棄",
    complete: "完了にする",
    noShow: "不参加にする",
    cancel: "キャンセル",
    cancelConfirm: "この予定をキャンセルしますか？履歴は保持されます。",
    feedback: "内見先のフィードバック",
    feedbackPlaceholder: "この物件で確認した内容",
    saveFeedback: "フィードバックを保存",
    noFeedbackChanges: "変更がないため、履歴は追加されません。",
    followup: "明日のフォローを作成",
    followupCreated: "明日の実際のフォローを作成しました。案件ステージは変更していません。",
    noHistory: "操作履歴はありません。",
    actor: "担当",
    warning: "確認が必要です",
    proposal: "日程変更の提案",
    source: "関連先を開く",
    noSource: "関連先なし",
    allDay: "時間枠外",
    suggestion: "候補",
    error: "操作に失敗しました",
    readOnly: "閲覧のみ",
    notifications: "結果入力",
    noPendingResults: "未入力の結果はありません。",
    pendingResultHint: "終了した予定の結果を入力できます。",
    moveTitle: "日程変更の確認",
    moveOriginal: "元の時間",
    moveNew: "新しい時間",
    moveDuration: "所要時間",
    moveObject: "対象",
    moveNoNotification: "この操作では顧客への連絡や通知を送信しません。",
    moveConflict: "重複がある場合は保存を停止します。",
    moveTargetConflict: "対象日の予定と重複しているため、確認できません。",
    moveTargetUnavailable: "対象日の予定を確認できないため、確認できません。",
    moveCancel: "キャンセル",
    movePropose: "日程変更を提案（元の時間を保持）",
    moveConfirmTentative: "確認して移動（仮予定のまま）",
    moveConfirmConfirmed: "同意済み・変更を確定",
    moveWholeAppointment: "予約全体を移動",
    moveTentativeHint: "仮予定の状態を保ったまま、この予約だけを移動します。",
    moveConfirmedHint: "顧客の同意を得たことを確認して、確定予約を移動します。",
    resizeTitle: "予定時間の調整確認",
    resizeWholeAppointment: "予約の開始または終了を調整",
    resizeTentativeHint: "仮予定のまま、この予約の開始または終了だけを調整します。",
    resizeConfirmedHint: "顧客の同意を確認して、この予約の開始または終了を調整します。",
    resizeConfirmTentative: "確認して時間を調整（仮予定のまま）",
    resizeConfirmConfirmed: "同意済み・時間を確定",
    resizePropose: "時間変更を提案（元の時間を保持）",
    moveDurationChange: "所要時間の変化",
  },
  zh: {
    title: "日历",
    home: "返回首页",
    subtitle: "把来店、内见、合同处理与客户、物件、案件放入同一份历史。",
    newAppointment: "新建预约",
    today: "今天",
    previous: "上一段",
    next: "下一段",
    day: "日",
    week: "周",
    month: "月",
    list: "列表",
    search: "搜索预约",
    filters: "搜索和筛选",
    hideFilters: "收起搜索和筛选",
    type: "类型",
    status: "状态",
    all: "全部",
    loading: "正在加载…",
    loadError: "无法加载预约。请检查本地服务和当前权限。",
    retry: "重试",
    empty: "此期间没有预约。",
    emptyHint: "点击时间格，或使用“新建预约”登记。",
    detail: "预约详情",
    createDetail: "新预约",
    close: "关闭",
    save: "保存",
    saving: "保存中…",
    kind: "类型",
    date: "日期",
    start: "开始",
    end: "结束",
    client: "客户/人物",
    noClient: "不关联",
    case: "案件",
    noCase: "无案件",
    properties: "物件/分站",
    noProperties: "不关联",
    propertiesHint: "内见可多选；系统按顺序记录要看的多个房源。",
    location: "集合地点",
    note: "备注",
    reminder: "提前提醒",
    minutes: "分钟前",
    statusLabel: "当前状态",
    confirm: "标记已确认",
    startAction: "开始",
    propose: "提出改期",
    accept: "接受改期",
    reject: "放弃提议",
    complete: "标记完成",
    noShow: "标记未到场",
    cancel: "取消预约",
    cancelConfirm: "确定取消此预约吗？历史会保留。",
    feedback: "分站反馈",
    feedbackPlaceholder: "记录在此物件看到的内容",
    saveFeedback: "保存反馈",
    noFeedbackChanges: "没有变化，不会重复写入历史。",
    followup: "创建明天的跟进",
    followupCreated: "已创建明天的实际跟进；没有自动改变案件阶段。",
    noHistory: "暂无操作历史。",
    actor: "负责人",
    warning: "需要确认",
    proposal: "改期提议",
    source: "打开关联对象",
    noSource: "未关联对象",
    allDay: "超出时间网格",
    suggestion: "建议",
    error: "操作失败",
    readOnly: "仅可查看",
    notifications: "结果录入",
    noPendingResults: "没有待录入结果。",
    pendingResultHint: "可为已结束的预约录入结果。",
    moveTitle: "确认变更日程",
    moveOriginal: "原时间",
    moveNew: "新时间",
    moveDuration: "时长",
    moveObject: "对象",
    moveNoNotification: "此操作不会联系客户，也不会发送通知。",
    moveConflict: "如有冲突，系统会阻止保存。",
    moveTargetConflict: "与目标日期的预约重叠，不能确认。",
    moveTargetUnavailable: "无法确认目标日期的预约，不能确认。",
    moveCancel: "取消",
    movePropose: "提出改期（保留原时段）",
    moveConfirmTentative: "确认移动（保持暂定）",
    moveConfirmConfirmed: "已征得同意，确认改期",
    moveWholeAppointment: "移动整场预约",
    moveTentativeHint: "保持暂定状态，只移动这一条预约。",
    moveConfirmedHint: "请确认已征得客户同意后，再移动已确认预约。",
    resizeTitle: "确认调整预约时间",
    resizeWholeAppointment: "调整预约的开始或结束",
    resizeTentativeHint: "保持暂定状态，只调整这一条预约的开始或结束时间。",
    resizeConfirmedHint: "请确认已征得客户同意后，再调整已确认预约的开始或结束时间。",
    resizeConfirmTentative: "确认调整（保持暂定）",
    resizeConfirmConfirmed: "已征得同意，确认调整",
    resizePropose: "提出时间调整（保留原时段）",
    moveDurationChange: "时长变化",
  },
  ko: {
    title: "일정",
    home: "홈으로 돌아가기",
    subtitle: "방문, 매물 확인, 계약 처리를 고객·매물·안건의 같은 이력으로 관리합니다.",
    newAppointment: "일정 만들기",
    today: "오늘",
    previous: "이전",
    next: "다음",
    day: "일",
    week: "주",
    month: "월",
    list: "목록",
    search: "일정 검색",
    filters: "검색·필터",
    hideFilters: "검색·필터 닫기",
    type: "종류",
    status: "상태",
    all: "전체",
    loading: "불러오는 중…",
    loadError: "일정을 불러오지 못했습니다. 로컬 서비스와 권한을 확인하세요.",
    retry: "다시 시도",
    empty: "이 기간에는 일정이 없습니다.",
    emptyHint: "시간 칸을 클릭하거나 ‘일정 만들기’로 등록할 수 있습니다.",
    detail: "일정 상세",
    createDetail: "새 일정",
    close: "닫기",
    save: "저장",
    saving: "저장 중…",
    kind: "종류",
    date: "날짜",
    start: "시작",
    end: "종료",
    client: "고객/관계자",
    noClient: "연결하지 않음",
    case: "안건",
    noCase: "안건 없음",
    properties: "매물/방문지",
    noProperties: "연결하지 않음",
    propertiesHint: "여러 매물을 순서대로 보는 경우 모두 선택하세요.",
    location: "집합 장소",
    note: "메모",
    reminder: "사전 알림",
    minutes: "분 전",
    statusLabel: "현재 상태",
    confirm: "확정으로 표시",
    startAction: "시작",
    propose: "일정 변경 제안",
    accept: "제안 수락",
    reject: "제안 포기",
    complete: "완료로 표시",
    noShow: "불참으로 표시",
    cancel: "일정 취소",
    cancelConfirm: "이 일정을 취소할까요? 이력은 보존됩니다.",
    feedback: "방문지 피드백",
    feedbackPlaceholder: "이 매물에서 확인한 내용",
    saveFeedback: "피드백 저장",
    noFeedbackChanges: "변경이 없어 이력을 추가하지 않습니다.",
    followup: "내일 후속 연락 만들기",
    followupCreated: "내일의 실제 후속 연락을 만들었습니다. 안건 단계는 변경하지 않았습니다.",
    noHistory: "작업 이력이 없습니다.",
    actor: "담당자",
    warning: "확인이 필요합니다",
    proposal: "일정 변경 제안",
    source: "연결된 항목 열기",
    noSource: "연결된 항목 없음",
    allDay: "시간 격자 밖",
    suggestion: "제안",
    error: "작업에 실패했습니다",
    readOnly: "보기만 가능",
    notifications: "결과 입력",
    noPendingResults: "입력할 결과가 없습니다.",
    pendingResultHint: "종료된 일정의 결과를 입력할 수 있습니다.",
    moveTitle: "일정 변경 확인",
    moveOriginal: "원래 시간",
    moveNew: "새 시간",
    moveDuration: "소요 시간",
    moveObject: "대상",
    moveNoNotification: "이 작업은 고객에게 연락하거나 알림을 보내지 않습니다.",
    moveConflict: "충돌이 있으면 저장을 차단합니다.",
    moveTargetConflict: "대상 날짜 일정과 겹쳐 확정할 수 없습니다.",
    moveTargetUnavailable: "대상 날짜 일정을 확인할 수 없어 확정할 수 없습니다.",
    moveCancel: "취소",
    movePropose: "일정 변경 제안 (원래 시간 유지)",
    moveConfirmTentative: "확인 후 이동 (임시 상태 유지)",
    moveConfirmConfirmed: "동의를 얻고 변경 확정",
    moveWholeAppointment: "일정 전체 이동",
    moveTentativeHint: "임시 상태를 유지한 채 이 일정만 이동합니다.",
    moveConfirmedHint: "고객 동의를 얻었는지 확인한 뒤 확정 일정을 이동합니다.",
    resizeTitle: "일정 시간 조정 확인",
    resizeWholeAppointment: "일정의 시작 또는 종료 조정",
    resizeTentativeHint: "임시 상태를 유지한 채 이 일정의 시작 또는 종료만 조정합니다.",
    resizeConfirmedHint: "고객 동의를 확인한 뒤 확정 일정의 시작 또는 종료를 조정합니다.",
    resizeConfirmTentative: "확인 후 시간 조정 (임시 상태 유지)",
    resizeConfirmConfirmed: "동의를 얻고 시간 변경 확정",
    resizePropose: "시간 변경 제안 (원래 시간 유지)",
    moveDurationChange: "소요 시간 변화",
  },
} as const;

function labelsFor<T extends Record<CalendarLocale, string>>(locale: CalendarLocale, labels: T): string {
  return labels[locale];
}
const kindEntries = Object.entries(CALENDAR_KIND_LABELS) as Array<[CalendarKind, Record<CalendarLocale, string>]>;
const statusEntries = Object.entries(CALENDAR_STATUS_LABELS) as Array<[CalendarStatus, Record<CalendarLocale, string>]>;

function emptyDraft(date = todayInTokyo(), scope: CalendarScope = {}): DraftAppointment {
  const start = `${date}T09:00`;
  const end = `${date}T10:00`;
  return {
    kind: "other",
    date,
    startTime: localTimeInput(start),
    endDate: date,
    endTime: localTimeInput(end),
    clientId: scope.clientId ?? "",
    caseId: scope.caseId ?? "",
    propertyIds: scope.propertyId ? [scope.propertyId] : [],
    location: "",
    note: "",
    reminderMinutes: 15,
  };
}

function draftFromAppointment(appointment: CalendarAppointment): DraftAppointment {
  return {
    id: appointment.id,
    version: appointment.version,
    kind: appointment.kind,
    date: localDateInput(appointment.start),
    startTime: localTimeInput(appointment.start),
    endDate: localDateInput(appointment.end),
    endTime: localTimeInput(appointment.end),
    clientId: appointment.clientId ?? "",
    caseId: appointment.caseId ?? "",
    propertyIds: appointment.propertyIds ?? [],
    location: appointment.location ?? "",
    note: appointment.note ?? "",
    reminderMinutes: appointment.reminderMinutes ?? 15,
  };
}

function sameDraftAppointment(left: DraftAppointment, right: DraftAppointment): boolean {
  return left.kind === right.kind
    && left.date === right.date
    && left.startTime === right.startTime
    && left.endDate === right.endDate
    && left.endTime === right.endTime
    && left.clientId === right.clientId
    && left.caseId === right.caseId
    && left.location === right.location
    && left.note === right.note
    && left.reminderMinutes === right.reminderMinutes
    && left.propertyIds.length === right.propertyIds.length
    && left.propertyIds.every((propertyId, index) => propertyId === right.propertyIds[index]);
}

function appointmentDraftFromDraft(value: DraftAppointment): CalendarAppointmentDraft {
  return {
    kind: value.kind,
    start: composeWallDateTime(value.date, value.startTime),
    end: composeWallDateTime(value.endDate, value.endTime),
    clientId: value.clientId,
    caseId: value.caseId,
    propertyIds: [...value.propertyIds],
    location: value.location,
    note: value.note,
    reminderMinutes: value.reminderMinutes,
  };
}

function draftFromAppointmentDraft(value: CalendarAppointmentDraft, base?: DraftAppointment): DraftAppointment {
  return {
    id: base?.id,
    version: base?.version,
    kind: value.kind,
    date: localDateInput(value.start),
    startTime: localTimeInput(value.start),
    endDate: localDateInput(value.end),
    endTime: localTimeInput(value.end),
    clientId: value.clientId,
    caseId: value.caseId,
    propertyIds: [...value.propertyIds],
    location: value.location,
    note: value.note,
    reminderMinutes: value.reminderMinutes,
  };
}

function sourceForScope(scope: CalendarScope, data: CalendarResponse): CalendarAppointmentSource | undefined {
  const option = (scope.caseId && data.cases.find((item) => item.id === scope.caseId))
    ?? (scope.clientId && data.clients.find((item) => item.id === scope.clientId))
    ?? (scope.propertyId && data.properties.find((item) => item.id === scope.propertyId));
  return option ? { label: option.label, href: option.href } : undefined;
}

function sourceForAppointment(appointment: CalendarAppointment, data: CalendarResponse): CalendarAppointmentSource | undefined {
  return sourceForScope({ clientId: appointment.clientId, caseId: appointment.caseId, propertyId: appointment.propertyIds[0] }, data);
}

function shiftMonth(value: string, delta: number): string {
  const date = parseWallDate(`${value.slice(0, 7)}-01T12:00`);
  date.setMonth(date.getMonth() + delta, 1);
  return wallDate(date);
}

function optionLabel(options: CalendarOption[], id: string | undefined): string | undefined {
  return id ? options.find((option) => option.id === id)?.label : undefined;
}

function appointmentMatches(appointment: CalendarAppointment, query: string, data: CalendarResponse): boolean {
  if (!query.trim()) return true;
  const value = [
    appointment.location,
    appointment.note,
    optionLabel(data.clients, appointment.clientId),
    optionLabel(data.cases, appointment.caseId),
    ...appointment.propertyIds.map((id) => optionLabel(data.properties, id)),
  ].filter(Boolean).join(" ").toLocaleLowerCase();
  return value.includes(query.trim().toLocaleLowerCase());
}

function statusClass(status: CalendarStatus): string {
  if (status === "confirmed" || status === "completed") return `${styles.status} ${status === "confirmed" ? styles.statusConfirmed : styles.statusCompleted}`;
  if (status === "tentative") return `${styles.status} ${styles.statusTentative}`;
  if (status === "cancelled" || status === "no_show") return `${styles.status} ${styles.statusDanger}`;
  return styles.status;
}

function formatMoveDateTime(value: string, locale: CalendarLocale): string {
  return `${formatDayLabel(value.slice(0, 10), locale)} ${value.slice(11, 16)}`;
}

function formatMoveRange(start: string, end: string, locale: CalendarLocale): string {
  if (start.slice(0, 10) === end.slice(0, 10)) {
    return `${formatMoveDateTime(start, locale)} — ${end.slice(11, 16)}`;
  }
  return `${formatMoveDateTime(start, locale)} — ${formatMoveDateTime(end, locale)}`;
}

function formatDuration(minutes: number, locale: CalendarLocale): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (locale === "ja") return hours > 0 ? `${hours}時間${remainder ? `${remainder}分` : ""}` : `${remainder}分`;
  if (locale === "ko") return hours > 0 ? `${hours}시간${remainder ? ` ${remainder}분` : ""}` : `${remainder}분`;
  return hours > 0 ? `${hours}小时${remainder ? `${remainder}分钟` : ""}` : `${remainder}分钟`;
}

function syncCalendarUrl(date: string, view: CalendarView): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("date", date);
  url.searchParams.set("view", view);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

function clearCalendarNavigationTarget(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("appointmentId");
  url.searchParams.delete("pendingResult");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

function moveAppointmentLabel(appointment: CalendarAppointment, data: CalendarResponse, locale: CalendarLocale): string {
  const kind = labelsFor(locale, CALENDAR_KIND_LABELS[appointment.kind]);
  const client = optionLabel(data.clients, appointment.clientId);
  return [kind, client].filter(Boolean).join(" · ") || kind;
}

function moveObjectLabel(appointment: CalendarAppointment, data: CalendarResponse, locale: CalendarLocale, wholeAppointmentLabel: string): string {
  const caseLabel = optionLabel(data.cases, appointment.caseId);
  const propertyLabels = appointment.propertyIds.map((id) => optionLabel(data.properties, id)).filter((label): label is string => Boolean(label));
  const propertySummary = propertyLabels.length <= 1
    ? propertyLabels[0]
    : locale === "ja"
      ? `${propertyLabels[0]} ほか${propertyLabels.length - 1}件（全${propertyLabels.length}件）`
      : locale === "ko"
        ? `${propertyLabels[0]} 외 ${propertyLabels.length - 1}건 (총 ${propertyLabels.length}건)`
        : `${propertyLabels[0]} 等${propertyLabels.length - 1}项（共${propertyLabels.length}项）`;
  const casePrefix = locale === "ja" ? "案件" : locale === "ko" ? "안건" : "案件";
  const propertyPrefix = locale === "ja" ? "物件" : locale === "ko" ? "매물" : "物件";
  const details = [
    caseLabel ? `${casePrefix}：${caseLabel}` : null,
    propertySummary ? `${propertyPrefix}：${propertySummary}` : null,
  ].filter(Boolean);
  return [...details, `（${wholeAppointmentLabel}）`].join(" · ");
}

export function CalendarWorkspace({ locale, initialView, initialDate, initialAppointmentId, initialPendingResult = false, initialCreate = false, initialScope = {}, moduleState = "enabled", notificationScopeKey }: CalendarWorkspaceProps) {
  const text = copy[locale];
  const [view, setView] = useState<CalendarView>(initialView ?? "week");
  const [cursor, setCursor] = useState(safeDateCursor(initialDate));
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [previewData, setPreviewData] = useState<CalendarResponse | null>(null);
  const [previewDataStatus, setPreviewDataStatus] = useState<CalendarPreviewDataStatus>("idle");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(moduleState === "disabled");
  const [reloadToken, setReloadToken] = useState(0);
  const [resolvedNotificationScopeKey, setResolvedNotificationScopeKey] = useState<string | undefined>();
  const [retryMode, setRetryMode] = useState<"calendar" | "target" | null>(null);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<CalendarKind | "">("");
  const [statusFilter, setStatusFilter] = useState<CalendarStatus | "">("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(initialAppointmentId);
  const [draft, setDraft] = useState<DraftAppointment | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<CalendarPopoverAnchor | null>(null);
  const [fullEditorOpen, setFullEditorOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pendingOpenId, setPendingOpenId] = useState<string | null>(null);
  const [moveRequest, setMoveRequest] = useState<PendingCalendarChange | null>(null);
  const [previewCursor, setPreviewCursor] = useState<string | null>(null);
  const [initialCreateOpened, setInitialCreateOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reminderTick, setReminderTick] = useState(0);
  const [message, setMessage] = useState<{ tone: "error" | "warning" | "success"; text: string } | null>(null);
  const interactionAnchorRef = useRef<CalendarPopoverAnchor | null>(null);
  const notificationButtonRef = useRef<HTMLButtonElement | null>(null);
  const initialOpenHandledRef = useRef(false);
  const initialTargetResolutionRef = useRef<string | null>(null);
  const targetRetryRef = useRef<CalendarTargetRetry | null>(null);
  const focusAppointmentIdRef = useRef<string | null>(null);
  const navigationCoordinatorRef = useRef(new CalendarNavigationCoordinator());
  const loadSequenceRef = useRef(0);
  const successfulReadKeyRef = useRef<string | null>(null);
  const draftRef = useRef<DraftAppointment | null>(null);
  const reminderSeenRef = useRef(new Set<string>());
  const reminderTimerRef = useRef<number | null>(null);
  const saveIdempotencyKeysRef = useRef(new Map<string, string>());

  draftRef.current = draft;

  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-calendar-workspace-root]");
    if (!root) return undefined;
    root.dataset.calendarWorkspace = "mounted";
    return () => {
      if (root.dataset.calendarWorkspace === "mounted") delete root.dataset.calendarWorkspace;
    };
  }, []);

  const activeNotificationScopeKey = notificationScopeKey ?? resolvedNotificationScopeKey;
  const activeNotificationScopeKeyRef = useRef<string | undefined>(activeNotificationScopeKey);
  activeNotificationScopeKeyRef.current = activeNotificationScopeKey;

  useEffect(() => {
    if (!initialView && window.matchMedia("(max-width: 768px)").matches) setView("day");
  }, [initialView]);

  const range = useMemo(() => rangeForView(cursor, view), [cursor, view]);
  const calendarFetchRange = useMemo(() => calendarFetchRangeFor(cursor, view), [cursor, view]);
  const loadedCalendarDays = useMemo(() => datesBetween(calendarFetchRange.from, calendarFetchRange.to), [calendarFetchRange]);
  const startNavigationRequest = useCallback(() => {
    return navigationCoordinatorRef.current.start();
  }, []);
  const requestCalendarResponse = useCallback(async (input: { from: string; to: string; view: CalendarView; appointmentId?: string }, signal: AbortSignal): Promise<CalendarResponse> => {
    const params = new URLSearchParams({ view: input.view, from: input.from, to: input.to, timezone: "Asia/Tokyo" });
    if (input.appointmentId) params.set("appointmentId", input.appointmentId);
    const { response, body } = await fetchCalendarJson<CalendarResponse | { error?: string }>(`/api/calendar?${params.toString()}`, { cache: "no-store", signal });
    if (!response.ok || !body || !("appointments" in body)) {
      if (isCalendarDisabledError(body)) setDisabled(true);
      throw new Error(body && "error" in body && body.error ? body.error : text.loadError);
    }
    return body;
  }, [text.loadError]);
  const resolveCalendarTarget = useCallback(async (input: { appointmentId: string; hintDate: string; view: CalendarView; signal: AbortSignal }): Promise<CalendarTargetResolution | null> => {
    const hintRange = calendarFetchRangeFor(input.hintDate, input.view);
    const exactBody = await requestCalendarResponse({ ...hintRange, view: input.view, appointmentId: input.appointmentId }, input.signal);
    const exactAppointment = exactBody.appointments.find((appointment) => appointment.id === input.appointmentId);
    if (!exactAppointment) return null;
    const targetRange = calendarFetchRangeFor(exactAppointment.start.slice(0, 10), input.view);
    const completeBody = await requestCalendarResponse({ ...targetRange, view: input.view }, input.signal);
    const appointment = completeBody.appointments.find((candidate) => candidate.id === input.appointmentId);
    return appointment ? { body: completeBody, appointment } : null;
  }, [requestCalendarResponse]);
  const loadData = useCallback(async (signal?: AbortSignal) => {
    if (moduleState !== "enabled" || disabled) {
      setLoading(false);
      return;
    }
    const requestKey = `${view}:${calendarFetchRange.from}:${calendarFetchRange.to}`;
    const sequence = loadSequenceRef.current + 1;
    loadSequenceRef.current = sequence;
    if (successfulReadKeyRef.current && successfulReadKeyRef.current !== requestKey) setData(null);
    setLoading(true);
    setError(null);
    try {
      const calendarBody = await requestCalendarResponse({ view, from: calendarFetchRange.from, to: calendarFetchRange.to }, signal ?? new AbortController().signal);
      if (loadSequenceRef.current !== sequence) return;
      setData(calendarBody);
      successfulReadKeyRef.current = requestKey;
      setRetryMode(null);
      const scopeKey = activeNotificationScopeKeyRef.current;
      if (!scopeKey && calendarBody.tenantId && calendarBody.actorId) setResolvedNotificationScopeKey([calendarBody.tenantId, calendarBody.actorId].join(":"));
      if (scopeKey) {
        replaceBrokerDeskPendingResults({
          scopeKey,
          module: "calendar",
          moduleStatus: "enabled",
          loadState: "ready",
          complete: true,
          results: calendarBody.pendingResults.map((item) => {
            const target = calendarAppointmentTarget({ appointmentId: item.appointmentId, date: item.start.slice(0, 10), start: item.start, end: item.end, label: locale === "ja" ? "結果を入力" : locale === "ko" ? "결과 입력" : "录入结果" });
            return {
              appointmentId: item.appointmentId,
              date: item.start.slice(0, 10),
              title: locale === "ja" ? "結果入力" : locale === "ko" ? "결과 입력" : "结果录入",
              message: locale === "ja" ? "終了した予定の結果を入力してください。" : locale === "ko" ? "종료된 일정의 결과를 입력하세요." : "请录入已结束预约的结果。",
              target,
            };
          }),
        });
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      if (loadSequenceRef.current !== sequence) return;
      setError(localizeCalendarReadError(cause, locale, text.loadError));
      setRetryMode("calendar");
      const scopeKey = activeNotificationScopeKeyRef.current;
      if (scopeKey) replaceBrokerDeskPendingResults({ scopeKey, module: "calendar", moduleStatus: "enabled", loadState: "error", complete: false });
    } finally {
      if (loadSequenceRef.current === sequence) setLoading(false);
    }
  }, [calendarFetchRange.from, calendarFetchRange.to, disabled, locale, moduleState, requestCalendarResponse, text.loadError, view]);

  useEffect(() => {
    if (!activeNotificationScopeKey || moduleState === "enabled") return;
    replaceBrokerDeskPendingResults({ scopeKey: activeNotificationScopeKey, module: "calendar", moduleStatus: moduleState === "disabled" ? "disabled" : "unknown", loadState: "ready", complete: true, results: [] });
  }, [activeNotificationScopeKey, moduleState]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData, reloadToken]);

  useEffect(() => () => navigationCoordinatorRef.current.dispose(), []);

  useEffect(() => {
    if (reminderTimerRef.current !== null) {
      window.clearTimeout(reminderTimerRef.current);
      reminderTimerRef.current = null;
    }
    if (moduleState !== "enabled" || disabled || !activeNotificationScopeKey || !data) return undefined;

    const now = Date.now();
    const candidates = data.appointments
      .filter((appointment) => CALENDAR_REMINDER_STATUSES.has(appointment.status) && appointment.reminderMinutes > 0)
      .map((appointment) => {
        const startAt = tokyoWallClockEpoch(appointment.start);
        const endAt = tokyoWallClockEpoch(appointment.end);
        if (startAt === null || endAt === null) return null;
        return {
          appointment,
          startAt,
          endAt,
          reminderAt: startAt - appointment.reminderMinutes * 60_000,
          key: calendarReminderId(appointment.id, appointment.start, appointment.end, appointment.reminderMinutes),
        };
      })
      .filter((value): value is NonNullable<typeof value> => Boolean(value));

    for (const appointment of data.appointments) {
      if (!CALENDAR_REMINDER_STATUSES.has(appointment.status) || appointment.reminderMinutes <= 0) {
        for (const key of reminderSeenRef.current) {
          if (!key.startsWith(`calendar:reminder:${appointment.id}:`)) continue;
          clearBrokerDeskNotification({ scopeKey: activeNotificationScopeKey, module: "calendar", id: key, dedupeKey: key });
          reminderSeenRef.current.delete(key);
        }
      }
    }

    for (const candidate of candidates) {
      if (candidate.reminderAt > now || now >= candidate.endAt || reminderSeenRef.current.has(candidate.key)) continue;
      reminderSeenRef.current.add(candidate.key);
      const target = calendarAppointmentTarget({ appointmentId: candidate.appointment.id, date: candidate.appointment.start.slice(0, 10), start: candidate.appointment.start, end: candidate.appointment.end, label: locale === "ja" ? "予定を見る" : locale === "ko" ? "일정 보기" : "查看预约" });
      emitBrokerDeskNotification({
        id: candidate.key,
        dedupeKey: candidate.key,
        scopeKey: activeNotificationScopeKey,
        module: "calendar",
        moduleStatus: "enabled",
        kind: "reminder",
        title: locale === "ja" ? "予定のリマインダー" : locale === "ko" ? "일정 알림" : "预约提醒",
        message: locale === "ja" ? "予定の時間が近づいています。" : locale === "ko" ? "일정 시간이 가까워졌습니다." : "预约时间快到了。",
        toast: true,
        target,
        action: { id: "open", label: target.label ?? "予定を見る", href: resolveBrokerDeskNotificationHref(target) },
        source: "event",
      });
    }

    const next = candidates
      .filter((candidate) => candidate.reminderAt > now && !reminderSeenRef.current.has(candidate.key))
      .sort((left, right) => left.reminderAt - right.reminderAt)[0];
    if (next) {
      const delay = Math.min(Math.max(next.reminderAt - now, 0), 2_147_483_647);
      reminderTimerRef.current = window.setTimeout(() => {
        reminderTimerRef.current = null;
        setReminderTick((value) => value + 1);
      }, delay);
    }
    return () => {
      if (reminderTimerRef.current !== null) {
        window.clearTimeout(reminderTimerRef.current);
        reminderTimerRef.current = null;
      }
    };
  }, [activeNotificationScopeKey, data, disabled, locale, moduleState, reminderTick]);

  useEffect(() => {
    if (moduleState !== "enabled" || disabled) return;
    const target = view === "month" && previewCursor && previewCursor.slice(0, 7) !== cursor.slice(0, 7) ? previewCursor : null;
    if (!target) {
      setPreviewData(null);
      setPreviewDataStatus("idle");
      return;
    }
    const controller = new AbortController();
    const grid = monthGridDates(target);
    const params = new URLSearchParams({ view: "month", from: grid[0], to: addWallDays(grid[grid.length - 1], 1), timezone: "Asia/Tokyo" });
    setPreviewData(null);
    setPreviewDataStatus("loading");
    void fetchCalendarJson<CalendarResponse | { error?: string }>(`/api/calendar?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(({ response, body }) => {
        if (!response.ok || !body || !("appointments" in body)) { if (isCalendarDisabledError(body)) setDisabled(true); throw new Error(body && "error" in body && body.error ? body.error : text.loadError); }
        setPreviewData(body);
        setPreviewDataStatus("ready");
      })
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setPreviewData(null);
        setPreviewDataStatus("error");
      });
    return () => controller.abort();
  }, [cursor, disabled, moduleState, previewCursor, text.loadError, view]);

  const selected = data?.appointments.find((appointment) => appointment.id === selectedId);
  const filteredAppointments = useMemo(() => {
    if (!data) return [];
    return data.appointments.filter((appointment) => {
      if (kindFilter && appointment.kind !== kindFilter) return false;
      if (statusFilter && appointment.status !== statusFilter) return false;
      return appointmentMatches(appointment, query, data);
    });
  }, [data, kindFilter, query, statusFilter]);

  const currentCalendarAnchor = useCallback((): CalendarPopoverAnchor | null => {
    const activeElement = document.activeElement;
    if (activeElement instanceof Element) {
      const anchor = activeElement.closest<HTMLElement>("[data-calendar-appointment], [data-calendar-day-track], [data-calendar-month-cell]");
      if (anchor && interactionAnchorRef.current?.element !== anchor) return { element: anchor };
    }
    if (interactionAnchorRef.current?.element.isConnected) return interactionAnchorRef.current;
    if (activeElement instanceof Element) {
      const anchor = activeElement.closest<HTMLElement>("[data-calendar-appointment], [data-calendar-day-track], [data-calendar-month-cell]");
      if (anchor) return { element: anchor };
    }
    return null;
  }, []);

  const openAppointment = useCallback((appointment: CalendarAppointment, anchor?: CalendarPopoverAnchor | HTMLElement | null) => {
    setSelectedId(appointment.id);
    setDraft(draftFromAppointment(appointment));
    setMessage(null);
    saveIdempotencyKeysRef.current.clear();
    setFullEditorOpen(false);
    const nextAnchor = anchor instanceof HTMLElement ? { element: anchor } : anchor ?? currentCalendarAnchor();
    interactionAnchorRef.current = nextAnchor;
    setPopoverAnchor(nextAnchor);
  }, [currentCalendarAnchor]);

  useEffect(() => {
    if (initialAppointmentId && !navigationCoordinatorRef.current.initialTargetMayRetry()) return;
    if (initialAppointmentId && !selected && navigationCoordinatorRef.current.initialTargetMayRetry()) {
      if (!loading && data) {
        if (initialTargetResolutionRef.current !== initialAppointmentId) {
          initialTargetResolutionRef.current = initialAppointmentId;
          const requestView = view;
          const request = startNavigationRequest();
            targetRetryRef.current = { mode: "initial", appointmentId: initialAppointmentId, hintDate: safeDateCursor(initialDate ?? cursor), view: requestView };
          void resolveCalendarTarget({ appointmentId: initialAppointmentId, hintDate: safeDateCursor(initialDate ?? cursor), view: requestView, signal: request.controller.signal })
            .then((resolved) => {
              if (!navigationCoordinatorRef.current.isCurrent(request) || view !== requestView) return;
              if (!resolved) {
                navigationCoordinatorRef.current.consumeInitialTarget();
                clearCalendarNavigationTarget();
                setSelectedId(undefined);
                initialOpenHandledRef.current = true;
                return;
              }
              const targetDate = resolved.appointment.start.slice(0, 10);
              setPreviewCursor(null);
              setCursor(targetDate);
              syncCalendarUrl(targetDate, requestView);
              setData(resolved.body);
              if (!activeNotificationScopeKeyRef.current && resolved.body.tenantId && resolved.body.actorId) setResolvedNotificationScopeKey([resolved.body.tenantId, resolved.body.actorId].join(":"));
              setSelectedId(resolved.appointment.id);
              targetRetryRef.current = null;
              setRetryMode(null);
            })
            .catch((cause) => {
              if (cause instanceof DOMException && cause.name === "AbortError") return;
              if (!navigationCoordinatorRef.current.isCurrent(request) || view !== requestView) return;
              initialOpenHandledRef.current = true;
              setRetryMode("target");
              setMessage({ tone: "error", text: localizeCalendarReadError(cause, locale, text.loadError) });
            });
        }
      }
      return;
    }
    if (!selected) return;
    if (initialAppointmentId && !initialOpenHandledRef.current) {
      const appointmentDate = selected.start.slice(0, 10);
      if (cursor !== appointmentDate) {
        setCursor(appointmentDate);
        syncCalendarUrl(appointmentDate, view);
        return;
      }
      const anchor = Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-appointment-id]"))
        .find((element) => element.dataset.calendarAppointmentId === selected.id);
      if (!anchor) return;
      openAppointment(selected, { element: anchor });
      initialOpenHandledRef.current = true;
      navigationCoordinatorRef.current.consumeInitialTarget();
      clearCalendarNavigationTarget();
      if (initialPendingResult) setFullEditorOpen(true);
      return;
    }
    if (!draft) setDraft(draftFromAppointment(selected));
  }, [cursor, data, draft, initialAppointmentId, initialDate, initialPendingResult, loading, locale, openAppointment, resolveCalendarTarget, startNavigationRequest, text.loadError, selected, view]);

  useEffect(() => subscribeToBrokerDeskNotificationNavigation((event) => {
    if (event.detail.scopeKey !== activeNotificationScopeKey || !draft) return;
    const cleanDraft = Boolean(draft.id && selected && sameDraftAppointment(draft, draftFromAppointment(selected)));
    if (cleanDraft) return;
    event.preventDefault();
    setMessage({ tone: "error", text: locale === "ja" ? "未保存の変更があります。先に保存または破棄してください。" : locale === "ko" ? "저장하지 않은 변경이 있습니다. 먼저 저장하거나 버리세요." : "有未保存的修改，请先保存或放弃。" });
  }), [activeNotificationScopeKey, draft, locale, selected]);

  useEffect(() => {
    const appointmentId = focusAppointmentIdRef.current;
    if (!appointmentId || loading || !data) return;
    const appointmentElement = Array.from(document.querySelectorAll<HTMLElement>("[data-calendar-appointment-id]"))
      .find((element) => element.dataset.calendarAppointmentId === appointmentId);
    if (!appointmentElement) return;
    appointmentElement.focus({ preventScroll: true });
    appointmentElement.scrollIntoView({ block: "nearest", inline: "nearest" });
    focusAppointmentIdRef.current = null;
  }, [data, loading, view]);

  useEffect(() => {
    if (initialCreate && !initialCreateOpened && !draft) {
      setInitialCreateOpened(true);
      setDraft(emptyDraft(safeDateCursor(initialDate), initialScope));
    }
  }, [draft, initialCreate, initialCreateOpened, initialDate, initialScope]);

  function captureCalendarAnchor(target: EventTarget | null, clientX?: number, clientY?: number) {
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLElement>("[data-calendar-appointment], [data-calendar-day-track], [data-calendar-month-cell]");
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const hasPointer = Number.isFinite(clientX) && Number.isFinite(clientY);
    interactionAnchorRef.current = {
      element: anchor,
      offset: hasPointer ? { x: (clientX as number) - rect.left, y: (clientY as number) - rect.top } : undefined,
    };
  }

  function openNewAppointment(date = cursor, startTime = "09:00", scope: CalendarScope = initialScope, selectedEnd?: string, anchor?: CalendarPopoverAnchor | HTMLElement | null) {
    const next = emptyDraft(date, scope);
    next.startTime = startTime;
    if (selectedEnd) {
      next.endDate = localDateInput(selectedEnd);
      next.endTime = localTimeInput(selectedEnd);
    }
    const start = parseWallDate(`${date}T${startTime}`);
    if (!selectedEnd) {
      start.setMinutes(start.getMinutes() + 60);
      next.endDate = wallDate(start);
      next.endTime = localTimeInput(wallDateTime(start));
    }
    setSelectedId(undefined);
    setMessage(null);
    saveIdempotencyKeysRef.current.clear();
    setDraft(next);
    setFullEditorOpen(false);
    const nextAnchor = anchor instanceof HTMLElement ? { element: anchor } : anchor ?? currentCalendarAnchor();
    interactionAnchorRef.current = nextAnchor;
    setPopoverAnchor(nextAnchor);
  }

  async function openPendingResult(item: CalendarPendingResult, anchor?: HTMLElement) {
    setNotificationsOpen(false);
    if (draft && draft.id !== item.appointmentId) {
      setMessage({ tone: "error", text: locale === "ja" ? "未保存の変更があります。先に保存または破棄してください。" : locale === "ko" ? "저장하지 않은 변경이 있습니다. 먼저 저장하거나 버리세요." : "有未保存的修改，请先保存或放弃。" });
      return;
    }
    setPendingOpenId(item.appointmentId);
    setMessage(null);
    const requestView = view;
    const request = startNavigationRequest();
    try {
      const targetDate = item.start.slice(0, 10);
      const targetIsLoaded = loadedCalendarDays.includes(targetDate);
      const current = targetIsLoaded ? data?.appointments.find((appointment) => appointment.id === item.appointmentId) : undefined;
      if (current) {
        if (cursor !== targetDate) {
          setPreviewCursor(null);
          setCursor(targetDate);
          syncCalendarUrl(targetDate, requestView);
        }
        setSelectedId(current.id);
        setDraft(draftFromAppointment(current));
        setFullEditorOpen(true);
        const nextAnchor = anchor ? { element: anchor } : currentCalendarAnchor();
        interactionAnchorRef.current = nextAnchor;
        setPopoverAnchor(nextAnchor);
        targetRetryRef.current = null;
        setRetryMode(null);
        return;
      }
      targetRetryRef.current = { mode: "pending", appointmentId: item.appointmentId, hintDate: targetDate, view: requestView, item, anchor };
      const resolved = await resolveCalendarTarget({ appointmentId: item.appointmentId, hintDate: targetDate, view: requestView, signal: request.controller.signal });
      if (!navigationCoordinatorRef.current.isCurrent(request) || view !== requestView) return;
      if (!resolved) throw new Error(text.loadError);
      const resolvedDate = resolved.appointment.start.slice(0, 10);
      setPreviewCursor(null);
      setCursor(resolvedDate);
      syncCalendarUrl(resolvedDate, requestView);
      setData(resolved.body);
      if (!activeNotificationScopeKeyRef.current && resolved.body.tenantId && resolved.body.actorId) setResolvedNotificationScopeKey([resolved.body.tenantId, resolved.body.actorId].join(":"));
      const appointment = resolved.appointment;
      setSelectedId(appointment.id);
      setDraft(draftFromAppointment(appointment));
      setFullEditorOpen(true);
      const nextAnchor = anchor ? { element: anchor } : currentCalendarAnchor();
      interactionAnchorRef.current = nextAnchor;
      setPopoverAnchor(nextAnchor);
      targetRetryRef.current = null;
      setRetryMode(null);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      if (!navigationCoordinatorRef.current.isCurrent(request) || view !== requestView) return;
      setRetryMode("target");
      setMessage({ tone: "error", text: localizeCalendarReadError(cause, locale, text.loadError) });
    } finally {
      if (navigationCoordinatorRef.current.isCurrent(request)) setPendingOpenId(null);
    }
  }

  function retryCalendarRead() {
    const target = targetRetryRef.current;
    if (retryMode === "target" && target?.mode === "pending" && target.item) {
      void openPendingResult(target.item, target.anchor);
      return;
    }
    if (retryMode === "target" && target?.mode === "initial" && navigationCoordinatorRef.current.initialTargetMayRetry()) {
      initialTargetResolutionRef.current = null;
      initialOpenHandledRef.current = false;
    }
    setMessage(null);
    setError(null);
    setRetryMode(null);
    setReloadToken((value) => value + 1);
  }

  function invalidateNavigationRequest() {
    navigationCoordinatorRef.current.abandonUserNavigation();
    targetRetryRef.current = null;
    setPendingOpenId(null);
    setRetryMode(null);
    setMessage(null);
    setError(null);
  }

  function navigateToCursor(nextCursor: string) {
    invalidateNavigationRequest();
    clearCalendarNavigationTarget();
    syncCalendarUrl(nextCursor, view);
    setPreviewCursor(null);
    setCursor(nextCursor);
  }

  function shiftCursor(delta: number) {
    navigateToCursor(view === "month" ? shiftMonth(cursor, delta) : addWallDays(cursor, delta * (view === "week" ? 7 : 1)));
  }

  function changeView(nextView: CalendarView) {
    invalidateNavigationRequest();
    clearCalendarNavigationTarget();
    syncCalendarUrl(cursor, nextView);
    setPreviewCursor(null);
    setView(nextView);
  }

  function closeDrawer() {
    invalidateNavigationRequest();
    clearCalendarNavigationTarget();
    setDraft(null);
    setSelectedId(undefined);
    setPopoverAnchor(null);
    interactionAnchorRef.current = null;
    saveIdempotencyKeysRef.current.clear();
    setFullEditorOpen(false);
    setMessage(null);
  }

  function closeFullEditor() {
    setFullEditorOpen(false);
  }

  function notifyCalendarSave(type: string, result: CalendarCommandResponse, commandId?: string) {
    if (!CALENDAR_SAVE_COMMANDS.has(type) || !result.ok || !result.appointment || !activeNotificationScopeKey) return;
    const appointment = result.appointment;
    const previousAppointment = commandId ? data?.appointments.find((item) => item.id === commandId) : undefined;
    if (previousAppointment
      && (previousAppointment.start !== appointment.start
        || previousAppointment.end !== appointment.end
        || previousAppointment.reminderMinutes !== appointment.reminderMinutes)) {
      const previousReminderKey = calendarReminderId(previousAppointment.id, previousAppointment.start, previousAppointment.end, previousAppointment.reminderMinutes);
      clearBrokerDeskNotification({ scopeKey: activeNotificationScopeKey, module: "calendar", id: previousReminderKey, dedupeKey: previousReminderKey });
      reminderSeenRef.current.delete(previousReminderKey);
    }
    const target = calendarAppointmentTarget({ appointmentId: appointment.id, date: appointment.start.slice(0, 10), start: appointment.start, end: appointment.end, label: locale === "ja" ? "予定を見る" : locale === "ko" ? "일정 보기" : "查看预约" });
    const href = resolveBrokerDeskNotificationHref(target);
    const warnings = result.warnings?.filter(Boolean) ?? [];
    const saveCopy = calendarSaveCopy(locale, type);
    clearBrokerDeskNotification({ scopeKey: activeNotificationScopeKey, module: "calendar", id: calendarSaveErrorId(type, commandId) });
    emitBrokerDeskNotification({
      id: `calendar:event:${result.operationId}`,
      dedupeKey: `calendar:${type}:${appointment.id}:${appointment.version}`,
      scopeKey: activeNotificationScopeKey,
      module: "calendar",
        moduleStatus: moduleState === "enabled" && !disabled ? "enabled" : "unknown",
      kind: "success",
      title: saveCopy.title,
      message: warnings.length > 0 ? `${saveCopy.message} ${warnings.join(" ")}` : saveCopy.message,
      read: true,
      toast: true,
      target,
      action: { id: "open", label: target.label ?? "予定を見る", href },
    });
  }

  function handleCreateSuccess(result: CalendarCommandResponse) {
    if (!result.ok || !result.appointment) return;
    const date = result.appointment.start.slice(0, 10);
    invalidateNavigationRequest();
    focusAppointmentIdRef.current = result.appointment.id;
    setPreviewCursor(null);
    setCursor(date);
    syncCalendarUrl(date, view);
    closeDrawer();
  }

  function emitCalendarSaveError(type: string, expectedVersion: number | undefined, commandId: string | undefined, idempotencyKey: string) {
    if (!activeNotificationScopeKey) return;
    const currentDraft = draftRef.current;
    const target = commandId && currentDraft
      ? calendarAppointmentTarget({ appointmentId: commandId, date: currentDraft.date, start: `${currentDraft.date}T${currentDraft.startTime}`, end: `${currentDraft.endDate}T${currentDraft.endTime}`, label: locale === "ja" ? "予定を開く" : locale === "ko" ? "일정 열기" : "打开预约" })
      : undefined;
    const href = resolveBrokerDeskNotificationHref(target);
    const retryable = (type === "create" || type === "update") && Boolean(currentDraft) && Boolean(data);
    const retryDraft = currentDraft;
    const onRetry = retryable && retryDraft
      ? () => {
          if (!retryDraft || !draftRef.current || !sameDraftAppointment(draftRef.current, retryDraft)) {
            setMessage({ tone: "error", text: locale === "ja" ? "編集内容が変わっています。現在の内容を確認してから保存してください。" : locale === "ko" ? "편집 내용이 변경되었습니다. 현재 내용을 확인한 후 저장하세요." : "编辑内容已变化，请确认当前内容后再保存。" });
            return;
          }
          if (!data) return;
          void postCommand(type, buildAppointmentPayload(appointmentDraftFromDraft(draftRef.current)), expectedVersion, type === "create" ? handleCreateSuccess : () => closeDrawer(), true, commandId, idempotencyKey, false);
        }
      : undefined;
    emitBrokerDeskNotification({
      id: calendarSaveErrorId(type, commandId),
      dedupeKey: calendarSaveErrorId(type, commandId),
      scopeKey: activeNotificationScopeKey,
      module: "calendar",
      moduleStatus: moduleState === "enabled" && !disabled ? "enabled" : "unknown",
      kind: "error",
      title: calendarSaveErrorTitle(locale, type),
      message: locale === "ja" ? "保存できませんでした。編集中の内容は保持されています。" : locale === "ko" ? "저장하지 못했습니다. 편집 중인 내용은 유지됩니다." : "保存失败，正在编辑的内容已保留。",
      toast: !fullEditorOpen,
      target,
      action: onRetry ? { id: "retry", label: locale === "ja" ? "再試行" : locale === "ko" ? "다시 시도" : "重试" } : target ? { id: "open", label: target.label ?? "予定を開く", href } : undefined,
      onRetry,
      source: "event",
    });
  }

  useEffect(() => {
    if (!moveRequest) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMoveRequest(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [moveRequest]);

  function makePureRandomIdempotencyKey(): string {
    return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function getSaveIdempotencyKey(type: string, commandId: string | undefined, payload: CalendarCommandPayload): string {
    const key = `${type}:${commandId ?? "new"}:${JSON.stringify(payload)}`;
    const existing = saveIdempotencyKeysRef.current.get(key);
    if (existing) return existing;
    const next = makePureRandomIdempotencyKey();
    saveIdempotencyKeysRef.current.set(key, next);
    return next;
  }

  function clearSaveIdempotencyKeys(type: string, commandId?: string) {
    const prefix = `${type}:${commandId ?? "new"}:`;
    for (const key of saveIdempotencyKeysRef.current.keys()) if (key.startsWith(prefix)) saveIdempotencyKeysRef.current.delete(key);
  }

  async function postCommand(type: string, payload: CalendarCommandPayload, expectedVersion?: number, afterSuccess?: (result: CalendarCommandResponse) => void, rethrow = false, commandId = selectedId, idempotencyKey?: string, syncAppointment = true) {
    const effectiveIdempotencyKey = idempotencyKey ?? (CALENDAR_SAVE_COMMANDS.has(type) ? getSaveIdempotencyKey(type, commandId, payload) : makeIdempotencyKey(type));
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/calendar/commands", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id: commandId, expectedVersion, idempotencyKey: effectiveIdempotencyKey, payload }),
      });
      const result = await response.json().catch(() => null) as CalendarCommandResponse | null;
      if (!response.ok) {
        if (isCalendarDisabledError(result)) setDisabled(true);
        const failure = result && !result.ok ? result : null;
        const detail = [failure?.error, ...(failure && "suggestions" in failure ? failure.suggestions ?? [] : [])].filter(Boolean).join(" ");
        throw new Error(detail || text.error);
      }
      if (!result || !result.ok) {
        const detail = result && !result.ok ? [result.error, ...(result && "suggestions" in result ? result.suggestions ?? [] : [])].filter(Boolean).join(" ") : text.error;
        throw new Error(detail || text.error);
      }
      setMessage(null);
      notifyCalendarSave(type, result, commandId);
      if (CALENDAR_SAVE_COMMANDS.has(type)) clearSaveIdempotencyKeys(type, commandId);
      afterSuccess?.(result);
      if (syncAppointment && result.appointment) {
        setSelectedId(result.appointment.id);
        setDraft(draftFromAppointment(result.appointment));
      }
      setReloadToken((value) => value + 1);
    } catch (cause) {
      setMessage({ tone: "error", text: localizeCalendarError(cause, locale, text.error) });
      if (CALENDAR_SAVE_COMMANDS.has(type)) emitCalendarSaveError(type, expectedVersion, commandId, effectiveIdempotencyKey);
      if (rethrow) throw cause;
    } finally {
      setBusy(false);
    }
  }

  function buildAppointmentPayload(value: CalendarAppointmentDraft): CalendarCommandPayload {
    return {
      kind: value.kind,
      start: value.start,
      end: value.end,
      clientId: value.clientId || undefined,
      caseId: value.caseId || undefined,
      propertyIds: value.propertyIds,
      location: value.location,
      note: value.note,
      reminderMinutes: value.reminderMinutes,
      assigneeId: data?.actorId ?? "",
    };
  }

  function submitQuickCreate(value: CalendarAppointmentDraft) {
    return postCommand("create", buildAppointmentPayload(value), undefined, handleCreateSuccess, false, undefined, undefined, false);
  }

  function submitQuickCreateForEditor(value: CalendarAppointmentDraft) {
    return postCommand("create", buildAppointmentPayload(value), undefined, handleCreateSuccess, true, undefined, undefined, false);
  }

  function updateFromSummary(value: CalendarAppointmentDraft) {
    if (!selected) return;
    return postCommand("update", buildAppointmentPayload(value), selected.version, () => closeDrawer(), true, selected.id, undefined, false);
  }

  function proposeFromSummary(value: CalendarAppointmentDraft) {
    if (!selected) return;
    return postCommand("propose", { start: value.start, end: value.end }, selected.version, undefined, true);
  }

  function requestMove(request: CalendarGridMoveRequest) {
    if (!data || !["tentative", "confirmed"].includes(request.appointment.status) || request.appointment.proposal || request.appointment.can?.write === false) return;
    setMessage(null);
    setMoveRequest({ ...request, mode: "move", rescheduleKey: makeIdempotencyKey("reschedule"), resizeKey: makeIdempotencyKey("resize"), proposeKey: makeIdempotencyKey("propose") });
  }

  function requestResize(request: CalendarGridResizeRequest) {
    if (!data || !["tentative", "confirmed"].includes(request.appointment.status) || request.appointment.proposal || request.appointment.can?.write === false) return;
    const startChanged = request.start !== request.appointment.start;
    const endChanged = request.end !== request.appointment.end;
    if (startChanged === endChanged) return;
    setMessage(null);
    setMoveRequest({ ...request, mode: "resize", rescheduleKey: makeIdempotencyKey("reschedule"), resizeKey: makeIdempotencyKey("resize"), proposeKey: makeIdempotencyKey("propose") });
  }

  async function submitMove(confirmation: "tentative" | "customer_confirmed") {
    if (!moveRequest || busy) return;
    const request = moveRequest;
    try {
      await postCommand(
        request.mode === "resize" ? "resize" : "reschedule",
        { start: request.start, end: request.end, confirmation },
        request.appointment.version,
        () => {
          setMoveRequest(null);
          const nextDate = request.start.slice(0, 10);
          invalidateNavigationRequest();
          setCursor(nextDate);
          if (view === "day" || view === "week" || view === "month") syncCalendarUrl(nextDate, view);
        },
        true,
        request.appointment.id,
        request.mode === "resize" ? request.resizeKey : request.rescheduleKey,
        false,
      );
    } catch {
      // Keep the confirmation open and leave the original appointment untouched.
    }
  }

  async function submitMoveProposal() {
    if (!moveRequest || busy) return;
    const request = moveRequest;
    try {
      await postCommand(
        "propose",
        { start: request.start, end: request.end },
        request.appointment.version,
        () => setMoveRequest(null),
        true,
        request.appointment.id,
        request.proposeKey,
        false,
      );
    } catch {
      // Keep the confirmation open and leave the original appointment untouched.
    }
  }

  function runSimpleCommand(type: CalendarAppointmentCommand, payload: CalendarCommandPayload = {}) {
    if (!selected) return;
    void postCommand(type, payload, selected.version);
  }

  function renderList() {
    if (filteredAppointments.length === 0) return <EmptyState text={text.empty} hint={text.emptyHint} />;
    return <div className={styles.calendarScroll}><table className={styles.listTable}><thead><tr><th>{text.date}</th><th>{text.kind}</th><th>{text.client}</th><th>{text.status}</th><th>{text.location}</th></tr></thead><tbody>{[...filteredAppointments].sort((a, b) => a.start.localeCompare(b.start)).map((appointment) => <tr key={appointment.id}><td><button type="button" className="font-bold text-[#173b9f] underline-offset-4 hover:underline" onClick={(event) => openAppointment(appointment, event.currentTarget)}>{formatDateTime(appointment.start, locale)}<span className="block text-xs font-normal text-slate-500">{appointment.end.slice(11, 16)}</span></button>{appointment.proposal ? <span className={styles.proposalInline}>{text.suggestion}: {formatDateTime(appointment.proposal.start, locale)}</span> : null}</td><td>{labelsFor(locale, CALENDAR_KIND_LABELS[appointment.kind])}</td><td>{optionLabel(data?.clients ?? [], appointment.clientId) ?? "—"}</td><td><span className={statusClass(appointment.status)}>{labelsFor(locale, CALENDAR_STATUS_LABELS[appointment.status])}</span></td><td>{appointment.location || "—"}</td></tr>)}</tbody></table></div>;
  }

  if (moduleState === "unknown") {
    const gateMessage = error || (loading ? text.loading : text.loadError);
    return <div data-calendar-workspace-root className={`${styles.shell} space-y-4`}><section className="rounded-lg border border-slate-200 bg-slate-50 p-5 sm:p-6" role="status" data-calendar-gate="unknown"><h1 className="text-2xl font-black text-slate-950">{text.title}</h1><p className="mt-3 text-sm font-semibold leading-6 text-slate-700">{gateMessage}</p>{retryMode ? <button type="button" className={`${styles.button} ${styles.buttonPrimary} mt-4`} onClick={retryCalendarRead}>{text.retry}</button> : null}<Link href="/" className="mt-4 ml-2 inline-flex min-h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-black text-slate-800 hover:border-[#002FA7] hover:text-[#002FA7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002FA7]">{text.home}</Link></section></div>;
  }

  if (moduleState === "disabled" || moduleState === "unavailable" || disabled) {
    const message = moduleState === "unavailable"
      ? locale === "zh" ? "业务日历状态暂时不可用，当前不显示日历内容。" : locale === "ko" ? "업무 캘린더 상태를 확인할 수 없어 캘린더 내용을 표시하지 않습니다." : "業務カレンダーの状態を確認できないため、内容を表示していません。"
      : locale === "zh" ? "业务日历已停用。请联系平台运营者重新启用。" : locale === "ko" ? "업무 캘린더가 중지되었습니다. 플랫폼 운영자에게 다시 사용하도록 요청하세요." : "業務カレンダーは停止中です。プラットフォーム運用者に再開を依頼してください。";
    return <div data-calendar-workspace-root className={`${styles.shell} space-y-4`}><section className="rounded-lg border border-slate-200 bg-slate-50 p-5 sm:p-6" role="status"><h1 className="text-2xl font-black text-slate-950">{text.title}</h1><p className="mt-3 text-sm font-semibold leading-6 text-slate-700">{message}</p><Link href="/" className="mt-4 inline-flex min-h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-black text-slate-800 hover:border-[#002FA7] hover:text-[#002FA7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002FA7]">{text.home}</Link></section></div>;
  }

  const days = view === "day" ? [cursor] : view === "month" ? monthGridDates(cursor) : datesBetween(range.from, range.to);
  const displayRange = previewCursor ? rangeForView(previewCursor, view) : range;
  const rangeLabel = view === "month" ? formatMonthLabel(previewCursor ?? cursor, locale) : `${formatDayLabel(displayRange.from, locale)}${view === "day" ? "" : ` — ${formatDayLabel(addWallDays(displayRange.to, -1), locale)}`}`;

  return <div data-calendar-workspace-root className={`${styles.shell} space-y-4`}>
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="mt-1 text-3xl font-black tracking-tight text-slate-950">{text.title}</h1><p className="mt-2 max-w-3xl text-sm font-semibold leading-6 text-slate-600">{text.subtitle}</p></div>
      <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={(event) => openNewAppointment(cursor, "09:00", initialScope, undefined, event.currentTarget)}>{text.newAppointment}</button>
    </header>
    <section className={styles.toolbar} aria-label={text.title}>
      <div className={styles.toolbarTop}><div className={styles.toolbarActions}><button type="button" className={styles.button} onClick={() => navigateToCursor(todayInTokyo())}>{text.today}</button><button type="button" className={styles.button} onClick={() => shiftCursor(-1)} aria-label={text.previous}>{text.previous}</button><button type="button" className={styles.button} onClick={() => shiftCursor(1)} aria-label={text.next}>{text.next}</button><strong className={styles.rangeLabel}>{rangeLabel}</strong></div><div className={styles.toolbarTools}><div className={styles.viewSwitch} role="tablist" aria-label={text.title}>{(["day", "week", "month", "list"] as CalendarView[]).map((item) => <button key={item} type="button" role="tab" aria-selected={view === item} className={`${styles.viewButton} ${view === item ? styles.viewButtonActive : ""}`} onClick={() => changeView(item)}>{text[item]}</button>)}</div><CalendarNotifications locale={locale} text={text} pendingResults={data?.pendingResults ?? []} open={notificationsOpen} pendingOpenId={pendingOpenId} buttonRef={notificationButtonRef} onToggle={() => setNotificationsOpen((value) => !value)} onOpen={openPendingResult} /><button type="button" className={styles.button} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((value) => !value)}>{filtersOpen ? text.hideFilters : text.filters}</button></div></div>
      {filtersOpen || query || kindFilter || statusFilter ? <div className={styles.toolbarFilters}><div className={styles.toolbarGroup}><label className={styles.toolbarLabel} htmlFor="calendar-search">{text.search}</label><input id="calendar-search" className={styles.toolbarInput} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={text.search} /></div><div className={styles.toolbarGroup}><label className={styles.toolbarLabel} htmlFor="calendar-kind">{text.type}</label><select id="calendar-kind" className={styles.toolbarSelect} value={kindFilter} onChange={(event) => setKindFilter(event.target.value as CalendarKind | "")}><option value="">{text.all}</option>{kindEntries.map(([key, value]) => <option key={key} value={key}>{labelsFor(locale, value)}</option>)}</select></div><div className={styles.toolbarGroup}><label className={styles.toolbarLabel} htmlFor="calendar-status">{text.status}</label><select id="calendar-status" className={styles.toolbarSelect} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as CalendarStatus | "")}><option value="">{text.all}</option>{statusEntries.map(([key, value]) => <option key={key} value={key}>{labelsFor(locale, value)}</option>)}</select></div></div> : null}
    </section>
    {message?.tone === "error" ? <div className={`${styles.message} ${styles.errorMessage}`} role="alert"><span>{message.text}</span>{retryMode ? <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={retryCalendarRead}>{text.retry}</button> : null}</div> : null}
    {error ? <div className={`${styles.message} ${styles.errorMessage}`} role="alert"><span>{error}</span>{retryMode === "calendar" ? <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={retryCalendarRead}>{text.retry}</button> : null}</div> : null}
    {loading && !data ? <div className={styles.emptyState}>{text.loading}</div> : data ? <section className={styles.calendarSurface} aria-label={text.title}><div className={styles.calendarInteractionSurface} onPointerMoveCapture={(event) => captureCalendarAnchor(event.target, event.clientX, event.clientY)} onPointerUpCapture={(event) => captureCalendarAnchor(event.target, event.clientX, event.clientY)} onClickCapture={(event) => captureCalendarAnchor(event.target, event.clientX, event.clientY)} onKeyDownCapture={() => { interactionAnchorRef.current = null; }}>{view === "list" ? renderList() : <CalendarGrid view={view} cursor={cursor} days={days} appointments={filteredAppointments} conflictAppointments={data.appointments} loadedDays={loadedCalendarDays} previewAppointments={previewData?.appointments} previewConflictAppointments={previewData?.appointments} previewDataStatus={previewDataStatus} locale={locale} onSelect={(selection) => openNewAppointment(localDateInput(selection.start), localTimeInput(selection.start), initialScope, selection.end, currentCalendarAnchor())} onOpen={(appointment) => openAppointment(appointment, currentCalendarAnchor())} onMove={requestMove} onResize={requestResize} onPreviewCursorChange={setPreviewCursor} getLabel={(appointment) => { const client = optionLabel(data.clients, appointment.clientId); const kind = labelsFor(locale, CALENDAR_KIND_LABELS[appointment.kind]); return client ? `${client} · ${kind}` : kind; }} />}</div></section> : null}
    {moveRequest && data ? <CalendarMoveDialog request={moveRequest} data={data} locale={locale} text={text} busy={busy} error={message?.tone === "error" ? message.text : null} onClose={() => setMoveRequest(null)} onConfirm={submitMove} onPropose={submitMoveProposal} /> : null}
    {draft && data && !fullEditorOpen ? <CalendarAppointmentPopover locale={locale} view={view} draft={appointmentDraftFromDraft(draft)} appointment={selected} clients={data.clients} cases={data.cases} properties={data.properties} source={selected ? sourceForAppointment(selected, data) : sourceForScope({ clientId: draft.clientId, caseId: draft.caseId, propertyId: draft.propertyIds[0] }, data)} anchorElement={popoverAnchor?.element ?? null} anchorOffset={popoverAnchor?.offset} busy={busy} message={message} onClose={closeDrawer} onMoreOptions={() => setFullEditorOpen(true)} onOpenFull={() => setFullEditorOpen(true)} onChange={(value) => setDraft(draftFromAppointmentDraft(value, draft))} onSave={selected ? updateFromSummary : submitQuickCreate} onProposeTime={selected ? proposeFromSummary : undefined} onCommand={selected ? runSimpleCommand : undefined} /> : null}
    {draft && data && fullEditorOpen ? <CalendarDualEditor draft={appointmentDraftFromDraft(draft)} appointment={selected} data={data} locale={locale} source={selected ? sourceForAppointment(selected, data) : sourceForScope({ clientId: draft.clientId, caseId: draft.caseId, propertyId: draft.propertyIds[0] }, data)} busy={busy} message={message} onClose={closeFullEditor} onDiscard={closeDrawer} onChange={(value) => setDraft(draftFromAppointmentDraft(value, draft))} onSave={selected ? updateFromSummary : submitQuickCreateForEditor} onProposeTime={selected ? proposeFromSummary : undefined} onCommand={selected ? runSimpleCommand : undefined} /> : null}
  </div>;
}

function EmptyState({ text, hint }: { text: string; hint: string }) {
  return <div className={styles.emptyState}><p className="font-bold text-slate-700">{text}</p><p className="mt-1 text-sm text-slate-500">{hint}</p></div>;
}

function CalendarResultIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M5 3.5h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z" /><path d="M7 7.2h6M7 10h1.5m1.25 0H13M7 12.8h1.5m1.25 0H13M7 15.6h1.5m1.25 0H13" /></svg>;
}

function CalendarNotifications({ locale, text, pendingResults, open, pendingOpenId, buttonRef, onToggle, onOpen }: {
  locale: CalendarLocale;
  text: (typeof copy)[CalendarLocale];
  pendingResults: CalendarPendingResult[];
  open: boolean;
  pendingOpenId: string | null;
  buttonRef: { current: HTMLButtonElement | null };
  onToggle: () => void;
  onOpen: (item: CalendarPendingResult, anchor?: HTMLElement) => void | Promise<void>;
}) {
  const firstItemRef = useRef<HTMLButtonElement | null>(null);
  const grouped = useMemo(() => {
    const groups = new Map<string, CalendarPendingResult[]>();
    for (const item of pendingResults) groups.set(item.start.slice(0, 10), [...(groups.get(item.start.slice(0, 10)) ?? []), item]);
    return [...groups.entries()];
  }, [pendingResults]);

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onToggle();
      requestAnimationFrame(() => buttonRef.current?.focus());
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [buttonRef, onToggle, open]);

  return <div className={styles.notificationAnchor}>
    <button ref={buttonRef} type="button" className={`${styles.button} ${styles.notificationButton}`} aria-label={`${text.notifications} (${pendingResults.length})`} aria-haspopup="dialog" aria-expanded={open} onClick={onToggle}>
      <CalendarResultIcon />
      <span>{text.notifications}</span>
      {pendingResults.length > 0 ? <span className={styles.notificationBadge}>{pendingResults.length > 99 ? "99+" : pendingResults.length}</span> : null}
    </button>
    {open ? <div className={styles.notificationPopover} role="dialog" aria-label={text.notifications}>
      <div className={styles.notificationHeader}><strong>{text.notifications}</strong><span>{pendingResults.length > 99 ? "99+" : pendingResults.length}</span></div>
      <p className={styles.notificationHint}>{text.pendingResultHint}</p>
      {pendingResults.length === 0 ? <div className={styles.notificationEmpty}>{text.noPendingResults}</div> : <div className={styles.notificationList}>
        {grouped.map(([date, items]) => <section key={date} className={styles.notificationDay}><h3>{formatDayLabel(date, locale)}</h3>{items.map((item, index) => <button key={item.appointmentId} ref={index === 0 && date === grouped[0]?.[0] ? firstItemRef : undefined} type="button" className={styles.notificationItem} disabled={pendingOpenId === item.appointmentId} onClick={(event) => void onOpen(item, event.currentTarget)}><span className={styles.notificationTime}>{item.start.slice(11, 16)}–{item.end.slice(11, 16)}</span><span className={styles.notificationType}>{labelsFor(locale, CALENDAR_KIND_LABELS[item.kind])}</span><span className={styles.notificationClient}>{item.clientLabel ?? text.noClient}</span></button>)}</section>)}
      </div>}
    </div> : null}
  </div>;
}

function CalendarMoveDialog({ request, data, locale, text, busy, error, onClose, onConfirm, onPropose }: {
  request: PendingCalendarChange;
  data: CalendarResponse;
  locale: CalendarLocale;
  text: (typeof copy)[CalendarLocale];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (confirmation: "tentative" | "customer_confirmed") => void;
  onPropose: () => void;
}) {
  const originalDurationMinutes = Math.round((parseWallDate(request.appointment.end).getTime() - parseWallDate(request.appointment.start).getTime()) / 60_000);
  const newDurationMinutes = Math.round((parseWallDate(request.end).getTime() - parseWallDate(request.start).getTime()) / 60_000);
  const durationDeltaMinutes = newDurationMinutes - originalDurationMinutes;
  const confirmation = request.appointment.status === "tentative" ? "tentative" : "customer_confirmed";
  const appointmentLabel = moveAppointmentLabel(request.appointment, data, locale);
  const objectLabel = moveObjectLabel(request.appointment, data, locale, request.mode === "resize" ? text.resizeWholeAppointment : text.moveWholeAppointment);
  const durationChange = `${formatDuration(originalDurationMinutes, locale)} → ${formatDuration(newDurationMinutes, locale)}${durationDeltaMinutes === 0 ? "" : ` (${durationDeltaMinutes > 0 ? "+" : "−"}${formatDuration(Math.abs(durationDeltaMinutes), locale)})`}`;
  const dialogTitle = request.mode === "resize" ? text.resizeTitle : text.moveTitle;
  const proposeLabel = request.mode === "resize" ? text.resizePropose : text.movePropose;
  const confirmLabel = request.mode === "resize"
    ? confirmation === "tentative" ? text.resizeConfirmTentative : text.resizeConfirmConfirmed
    : confirmation === "tentative" ? text.moveConfirmTentative : text.moveConfirmConfirmed;
  const hint = request.mode === "resize"
    ? confirmation === "tentative" ? text.resizeTentativeHint : text.resizeConfirmedHint
    : confirmation === "tentative" ? text.moveTentativeHint : text.moveConfirmedHint;
  const targetBlocked = request.targetDataReady === false || request.targetConflict === true;
  return <div className={styles.moveDialogBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className={styles.moveDialog} role="dialog" aria-modal="true" aria-labelledby="calendar-move-dialog-title">
      <header className={styles.moveDialogHeader}>
        <div>
          <p className={styles.moveDialogEyebrow}>{dialogTitle}</p>
          <h2 id="calendar-move-dialog-title" className={styles.moveDialogTitle}>{appointmentLabel}</h2>
        </div>
        <button type="button" className={styles.moveDialogClose} onClick={onClose} disabled={busy} aria-label={text.moveCancel}>×</button>
      </header>
      <div className={styles.moveDialogBody}>
        <dl className={styles.moveComparison}>
          <div><dt>{text.moveOriginal}</dt><dd>{formatMoveRange(request.appointment.start, request.appointment.end, locale)}</dd></div>
          <div><dt>{text.moveNew}</dt><dd>{formatMoveRange(request.start, request.end, locale)}</dd></div>
          <div><dt>{text.moveDurationChange}</dt><dd>{durationChange}</dd></div>
          <div><dt>{text.moveObject}</dt><dd>{objectLabel}</dd></div>
        </dl>
        <div className={styles.moveDialogNotice} role="note">
          <p>{text.moveNoNotification}</p>
          <p>{request.targetDataReady === false ? text.moveTargetUnavailable : request.targetConflict ? text.moveTargetConflict : text.moveConflict}</p>
        </div>
        <p className={styles.moveDialogHint}>{hint}</p>
        {error ? <div className={`${styles.message} ${styles.errorMessage}`} role="alert">{error}</div> : null}
      </div>
      <footer className={styles.moveDialogFooter}>
        <button type="button" className={`${styles.button} ${styles.buttonSubtle}`} onClick={onClose} disabled={busy}>{text.moveCancel}</button>
        <button type="button" className={styles.button} onClick={onPropose} disabled={busy}>{proposeLabel}</button>
        <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={() => onConfirm(confirmation)} disabled={busy || targetBlocked}>{confirmLabel}</button>
      </footer>
    </section>
  </div>;
}
