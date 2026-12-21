"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  CALENDAR_KIND_LABELS,
  type CalendarAppointment,
  type CalendarCommandPayload,
  type CalendarOption,
  type CalendarResponse,
} from "@/components/calendar-contract";
import {
  addWallDays,
  composeWallDateTime,
  formatDateTime,
  formatDayLabel,
  parseWallDate,
  wallDateTime,
} from "@/components/calendar-utils";
import {
  CalendarAppointmentQuickCreate,
  type CalendarAppointmentDraft,
  type CalendarAppointmentLocale,
  type CalendarAppointmentSource,
} from "@/components/calendar-appointment-quick-create";
import { CalendarAppointmentSummary, type CalendarAppointmentCommand } from "@/components/calendar-appointment-summary";
import styles from "./calendar-dual-editor.module.css";

type CalendarDualEditorProps = {
  locale: CalendarAppointmentLocale;
  draft: CalendarAppointmentDraft;
  appointment?: CalendarAppointment;
  data: CalendarResponse;
  source?: CalendarAppointmentSource;
  busy?: boolean;
  message?: { tone: "error" | "warning" | "success"; text: string } | null;
  onClose: () => void;
  onDiscard: () => void;
  onChange: (draft: CalendarAppointmentDraft) => void;
  onSave: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onProposeTime?: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onCommand?: (command: CalendarAppointmentCommand, payload?: CalendarCommandPayload) => void | Promise<void>;
};

type PreviewResponse = Pick<CalendarResponse, "appointments" | "clients" | "properties" | "cases">;

const ACTIVE_STATUSES = new Set(["tentative", "confirmed", "ongoing"]);
const ROW_HEIGHT_PX = 44;
const SLOT_MINUTES = 15;
const MINUTES_PER_DAY = 24 * 60;
const MIN_DRAG_DISTANCE_PX = 6;
const RESIZE_EDGE_HIT_PX = 10;
const DAY_SWITCH_EDGE_PX = 56;
const DAY_SWITCH_DWELL_MS = 450;
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_STEP_PX = 18;

type DaySwitchDirection = "previous" | "next";

function localizeCalendarEditorError(cause: unknown, locale: CalendarAppointmentLocale, fallback: string): string {
  const raw = cause instanceof Error ? cause.message.trim() : "";
  if (!/failed to fetch|networkerror|load failed|fetch failed/iu.test(raw)) return raw || fallback;
  if (locale === "ja") return "通信に失敗しました。接続を確認して、もう一度お試しください。";
  if (locale === "ko") return "통신에 실패했습니다. 연결을 확인한 후 다시 시도해 주세요.";
  return "通信失败。请检查本地服务或网络后重试。";
}

type TimeChange = {
  mode: "move" | "resize";
  originalStart: string;
  originalEnd: string;
  nextStart: string;
  nextEnd: string;
  originPreviewDate: string;
  originScrollTop: number;
};

type TimeDragState = {
  pointerId: number;
  sourceElement: HTMLButtonElement;
  mode: "move" | "resize";
  edge?: "start" | "end";
  originalStart: string;
  originalEnd: string;
  pressOffsetMinutes: number;
  pointerStartX: number;
  pointerStartY: number;
  lastClientX: number;
  lastClientY: number;
  originPreviewDate: string;
  originScrollTop: number;
  moved: boolean;
  invalidated: boolean;
};

const copy = {
  ja: {
    title: "予定を編集",
    createTitle: "予定を作成",
    close: "閉じる",
    cancel: "キャンセル",
    saving: "保存中…",
    discard: "変更を破棄して閉じる",
    keepEditing: "編集を続ける",
    unsaved: "未保存の変更があります。閉じると破棄されます。",
    preview: "当日の空き時間",
    previous: "前日",
    today: "今日",
    next: "翌日",
    loading: "予定を読み込み中…",
    unavailable: "空き時間を確認できません。再読み込みしてください。",
    noAppointments: "この日の予定はありません。",
    selectHint: "空き時間をクリックすると、現在の所要時間を保ったまま開始時刻を変更します。",
    conflict: "この時間帯には既存の予定があります。",
    hardConflict: "担当者の予定と重なるため保存できません。",
    relatedConflict: "顧客または物件に重複があります。保存前に確認してください。",
    duration: "所要時間",
    draft: "下書き",
    proposal: "改期提案",
    save: "保存",
    saveProposal: "改期提案を送る",
    propose: "改期を提案",
    confirmedTime: "確定済みの時間は直接変更できません。改期提案に切り替えてください。",
    occupied: "予定あり",
    readOnly: "閲覧のみ",
    timeChangeTitle: "時間変更を確認",
    timeChangeOriginal: "元の時間",
    timeChangeNew: "新しい時間",
    timeChangeConfirm: "この時間に変更",
    timeChangeCancel: "変更を取り消す",
    timeChangeConflict: "重複があるため確定できません。",
    timeChangeUnavailable: "対象日の予定を確認できないため確定できません。",
  },
  zh: {
    title: "编辑预约",
    createTitle: "新建预约",
    close: "关闭",
    cancel: "取消",
    saving: "保存中…",
    discard: "放弃修改并关闭",
    keepEditing: "继续编辑",
    unsaved: "有未保存的修改。关闭后将放弃这些修改。",
    preview: "当天空档",
    previous: "前一天",
    today: "今天",
    next: "后一天",
    loading: "正在加载预约…",
    unavailable: "无法确认空档，请重新加载。",
    noAppointments: "当天没有预约。",
    selectHint: "点击空档会保留当前时长，只移动开始时间。",
    conflict: "此时间段已有预约。",
    hardConflict: "与负责人的预约重叠，无法保存。",
    relatedConflict: "客户或物件存在重叠，请在保存前确认。",
    duration: "时长",
    draft: "草稿",
    proposal: "改期提议",
    save: "保存",
    saveProposal: "发送改期提议",
    propose: "提出改期",
    confirmedTime: "已确认时间不能直接修改，请切换为改期提议。",
    occupied: "已有预约",
    readOnly: "仅可查看",
    timeChangeTitle: "确认修改时间",
    timeChangeOriginal: "原时间",
    timeChangeNew: "新时间",
    timeChangeConfirm: "改为此时间",
    timeChangeCancel: "取消修改",
    timeChangeConflict: "存在重叠，无法确认。",
    timeChangeUnavailable: "无法确认目标日期的预约，因此不能确认修改。",
  },
  ko: {
    title: "일정 편집",
    createTitle: "일정 만들기",
    close: "닫기",
    cancel: "취소",
    saving: "저장 중…",
    discard: "변경을 버리고 닫기",
    keepEditing: "계속 편집",
    unsaved: "저장하지 않은 변경이 있습니다. 닫으면 변경이 사라집니다.",
    preview: "당일 빈 시간",
    previous: "전날",
    today: "오늘",
    next: "다음 날",
    loading: "일정을 불러오는 중…",
    unavailable: "빈 시간을 확인할 수 없습니다. 다시 불러오세요.",
    noAppointments: "이 날에는 일정이 없습니다.",
    selectHint: "빈 시간을 클릭하면 현재 소요 시간을 유지하고 시작 시간만 바꿉니다.",
    conflict: "이 시간에는 기존 일정이 있습니다.",
    hardConflict: "담당자 일정과 겹쳐 저장할 수 없습니다.",
    relatedConflict: "고객 또는 매물 일정이 겹칩니다. 저장 전에 확인하세요.",
    duration: "소요 시간",
    draft: "초안",
    proposal: "변경 제안",
    save: "저장",
    saveProposal: "변경 제안 보내기",
    propose: "일정 변경 제안",
    confirmedTime: "확정된 시간은 직접 변경할 수 없습니다. 변경 제안으로 전환하세요.",
    occupied: "일정 있음",
    readOnly: "보기만 가능",
    timeChangeTitle: "시간 변경 확인",
    timeChangeOriginal: "기존 시간",
    timeChangeNew: "새 시간",
    timeChangeConfirm: "이 시간으로 변경",
    timeChangeCancel: "변경 취소",
    timeChangeConflict: "시간이 겹쳐 확정할 수 없습니다.",
    timeChangeUnavailable: "대상 날짜의 일정을 확인할 수 없어 확정할 수 없습니다.",
  },
} as const;

function sameDraft(left: CalendarAppointmentDraft, right: CalendarAppointmentDraft): boolean {
  return left.kind === right.kind
    && left.start === right.start
    && left.end === right.end
    && left.clientId === right.clientId
    && left.caseId === right.caseId
    && left.location === right.location
    && left.note === right.note
    && left.reminderMinutes === right.reminderMinutes
    && left.propertyIds.length === right.propertyIds.length
    && left.propertyIds.every((propertyId, index) => propertyId === right.propertyIds[index]);
}

function draftFromAppointment(appointment: CalendarAppointment): CalendarAppointmentDraft {
  return {
    kind: appointment.kind,
    start: appointment.start,
    end: appointment.end,
    clientId: appointment.clientId ?? "",
    caseId: appointment.caseId ?? "",
    propertyIds: [...appointment.propertyIds],
    location: appointment.location,
    note: appointment.note,
    reminderMinutes: appointment.reminderMinutes,
  };
}

function minutesOfDay(value: string): number {
  const time = value.slice(11, 16).split(":").map(Number);
  return (time[0] || 0) * 60 + (time[1] || 0);
}

function rangesOverlap(leftStart: string, leftEnd: string, rightStart: string, rightEnd: string): boolean {
  return leftStart < rightEnd && rightStart < leftEnd;
}

function appointmentRanges(appointment: CalendarAppointment): Array<{ start: string; end: string }> {
  return appointment.proposal ? [{ start: appointment.start, end: appointment.end }, appointment.proposal] : [{ start: appointment.start, end: appointment.end }];
}

function formatDuration(minutes: number, locale: CalendarAppointmentLocale): string {
  if (locale === "ja") return `${minutes}分`;
  if (locale === "ko") return `${minutes}분`;
  return `${minutes}分钟`;
}

function addMinutes(value: string, minutes: number): string {
  const date = parseWallDate(value);
  date.setMinutes(date.getMinutes() + minutes);
  return wallDateTime(date);
}

function durationMinutes(start: string, end: string): number {
  return Math.max(SLOT_MINUTES, Math.round((parseWallDate(end).getTime() - parseWallDate(start).getTime()) / 60_000));
}

function snapMinutes(value: number): number {
  const snapped = Math.round(value / SLOT_MINUTES) * SLOT_MINUTES;
  return Math.max(0, Math.min(MINUTES_PER_DAY - SLOT_MINUTES, snapped));
}

function wallDateTimeAt(date: string, minutes: number): string {
  const safeMinutes = Math.max(0, Math.min(MINUTES_PER_DAY - SLOT_MINUTES, minutes));
  const hours = Math.floor(safeMinutes / 60);
  const minute = safeMinutes % 60;
  return composeWallDateTime(date, `${String(hours).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
}

function labelFor(options: CalendarOption[], id?: string): string | undefined {
  return id ? options.find((option) => option.id === id)?.label : undefined;
}

function eventBounds(appointment: CalendarAppointment, date: string): { top: number; height: number } | null {
  const dayStart = `${date}T00:00`;
  const dayEnd = `${addWallDays(date, 1)}T00:00`;
  if (appointment.end <= dayStart || appointment.start >= dayEnd) return null;
  const start = appointment.start <= dayStart ? 0 : minutesOfDay(appointment.start);
  const end = appointment.end >= dayEnd ? MINUTES_PER_DAY : minutesOfDay(appointment.end);
  return { top: (start / SLOT_MINUTES) * ROW_HEIGHT_PX, height: Math.max(32, ((end - start) / SLOT_MINUTES) * ROW_HEIGHT_PX - 4) };
}

export function CalendarDualEditor({
  locale,
  draft,
  appointment,
  data,
  source,
  busy = false,
  message,
  onClose,
  onDiscard,
  onChange,
  onSave,
  onProposeTime,
  onCommand,
}: CalendarDualEditorProps) {
  const text = copy[locale];
  const canWrite = !appointment || appointment.can?.write !== false;
  const isConfirmed = appointment?.status === "confirmed";
  const canAdjustTime = canWrite
    && (!appointment || (["tentative", "confirmed"].includes(appointment.status) && !appointment.proposal));
  const [initialDraft, setInitialDraft] = useState(draft);
  const [proposalMode, setProposalMode] = useState(false);
  const [previewDate, setPreviewDate] = useState(draft.start.slice(0, 10));
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewForDate, setPreviewForDate] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [closeGuardOpen, setCloseGuardOpen] = useState(false);
  const [dragPreview, setDragPreview] = useState<TimeChange | null>(null);
  const [pendingTimeChange, setPendingTimeChange] = useState<TimeChange | null>(null);
  const [isTimeDragging, setIsTimeDragging] = useState(false);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const previewPaneRef = useRef<HTMLElement | null>(null);
  const timeDragRef = useRef<TimeDragState | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const autoScrollTickRef = useRef<() => void>(() => undefined);
  const autoScrollDirectionRef = useRef<-1 | 0 | 1>(0);
  const autoScrollPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const daySwitchRef = useRef<{ direction: DaySwitchDirection | null; timer: number | null; triggered: boolean }>({ direction: null, timer: null, triggered: false });
  const restoreViewRef = useRef<{ date: string; scrollTop: number } | null>(null);
  const [daySwitchDirection, setDaySwitchDirection] = useState<DaySwitchDirection | null>(null);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const formId = useId();
  const editorId = `${appointment?.id ?? "new"}:${appointment?.version ?? "0"}`;
  const editorDraftRef = useRef({ editorId, draft });
  const draftDate = draft.start.slice(0, 10);
  const dirty = !sameDraft(draft, initialDraft);
  const stopAutoScroll = useCallback(() => {
    autoScrollDirectionRef.current = 0;
    autoScrollPointerRef.current = null;
    if (autoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
  }, []);
  const clearDaySwitchTarget = useCallback(() => {
    const daySwitch = daySwitchRef.current;
    if (daySwitch.timer !== null) window.clearTimeout(daySwitch.timer);
    daySwitchRef.current = { direction: null, timer: null, triggered: false };
    setDaySwitchDirection(null);
  }, []);
  const restoreTimeView = useCallback((date: string, scrollTop: number) => {
    restoreViewRef.current = { date, scrollTop };
    setPreviewDate(date);
  }, []);
  const clearTimeDrag = useCallback(() => {
    const drag = timeDragRef.current;
    if (drag) restoreTimeView(drag.originPreviewDate, drag.originScrollTop);
    stopAutoScroll();
    clearDaySwitchTarget();
    timeDragRef.current = null;
    setDragPreview(null);
    setIsTimeDragging(false);
  }, [clearDaySwitchTarget, restoreTimeView, stopAutoScroll]);
  const clearTimeInteraction = useCallback(() => {
    const drag = timeDragRef.current;
    const change = pendingTimeChange;
    if (drag) restoreTimeView(drag.originPreviewDate, drag.originScrollTop);
    else if (change) restoreTimeView(change.originPreviewDate, change.originScrollTop);
    stopAutoScroll();
    clearDaySwitchTarget();
    timeDragRef.current = null;
    setDragPreview(null);
    setIsTimeDragging(false);
    setPendingTimeChange(null);
  }, [clearDaySwitchTarget, pendingTimeChange, restoreTimeView, stopAutoScroll]);
  const requestClose = useCallback(() => {
    if (timeDragRef.current || dragPreview || pendingTimeChange) {
      clearTimeInteraction();
      return;
    }
    if (dirty) setCloseGuardOpen(true);
    else onClose();
  }, [clearTimeInteraction, dirty, dragPreview, onClose, pendingTimeChange]);

  useEffect(() => {
    if (editorDraftRef.current.editorId === editorId) return;
    editorDraftRef.current = { editorId, draft };
    setInitialDraft(draft);
    setProposalMode(false);
  }, [draft, editorId]);

  useEffect(() => {
    setPreviewDate(draftDate);
  }, [draftDate]);

  useEffect(() => {
    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);
    setPreview(null);
    setPreviewForDate(null);
    const params = new URLSearchParams({ view: "day", from: previewDate, to: addWallDays(previewDate, 1), timezone: "Asia/Tokyo" });
    void fetch(`/api/calendar?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as PreviewResponse | { error?: string } | null;
        if (!response.ok) throw new Error(body && "error" in body && body.error ? body.error : text.unavailable);
        if (controller.signal.aborted) return;
        setPreview(body as PreviewResponse);
        setPreviewForDate(previewDate);
      })
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        if (controller.signal.aborted) return;
        setPreview(null);
        setPreviewForDate(null);
        setPreviewError(localizeCalendarEditorError(cause, locale, text.unavailable));
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });
    return () => controller.abort();
  }, [locale, previewDate, text.unavailable]);

  useEffect(() => {
    const node = timelineRef.current;
    if (!node || previewDate !== draftDate) return;
    const target = (minutesOfDay(draft.start) / SLOT_MINUTES) * ROW_HEIGHT_PX;
    node.scrollTop = Math.max(0, target - ROW_HEIGHT_PX * 3);
  }, [draft.start, draftDate, previewDate, previewLoading]);

  useEffect(() => {
    const restore = restoreViewRef.current;
    const node = timelineRef.current;
    if (!restore || !node || restore.date !== previewDate) return;
    node.scrollTop = restore.scrollTop;
    restoreViewRef.current = null;
  }, [previewDate, previewForDate, previewLoading, previewError]);

  useEffect(() => {
    if (!closeGuardOpen) return;
    keepEditingRef.current?.focus();
  }, [closeGuardOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (timeDragRef.current || dragPreview || pendingTimeChange) {
        clearTimeInteraction();
        return;
      }
      if (closeGuardOpen) {
        setCloseGuardOpen(false);
        return;
      }
      requestClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [clearTimeInteraction, closeGuardOpen, dragPreview, pendingTimeChange, requestClose]);

  useEffect(() => {
    const handleWindowBlur = () => clearTimeDrag();
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [clearTimeDrag]);

  useEffect(() => () => {
    stopAutoScroll();
    clearDaySwitchTarget();
  }, [clearDaySwitchTarget, stopAutoScroll]);

  const previewReady = previewForDate === previewDate && Boolean(preview) && !previewLoading && !previewError;
  const appointments = useMemo(() => (previewReady ? preview?.appointments ?? [] : []).filter((item) => item.id !== appointment?.id && item.status !== "cancelled"), [appointment?.id, preview, previewReady]);
  const currentDuration = durationMinutes(draft.start, draft.end);
  const activeTimeChange = dragPreview ?? pendingTimeChange;
  const dragDisplayStart = dragPreview?.nextStart ?? draft.start;
  const crossDayDragTransition = Boolean(
    isTimeDragging
    && previewDate !== dragDisplayStart.slice(0, 10),
  );
  const activeDuration = activeTimeChange
    ? durationMinutes(activeTimeChange.nextStart, activeTimeChange.nextEnd)
    : currentDuration;
  const activeStart = crossDayDragTransition
    ? composeWallDateTime(previewDate, dragDisplayStart.slice(11, 16))
    : activeTimeChange?.nextStart ?? draft.start;
  const activeEnd = crossDayDragTransition
    ? addMinutes(activeStart, activeDuration)
    : activeTimeChange?.nextEnd ?? draft.end;
  const sameAssigneeConflict = appointments.some((item) => ACTIVE_STATUSES.has(item.status) && item.assigneeId === data.actorId && appointmentRanges(item).some((range) => rangesOverlap(activeStart, activeEnd, range.start, range.end)));
  const relatedConflict = appointments.some((item) => ACTIVE_STATUSES.has(item.status)
    && ((draft.clientId && item.clientId === draft.clientId) || draft.propertyIds.some((id) => item.propertyIds.includes(id)))
    && appointmentRanges(item).some((range) => rangesOverlap(activeStart, activeEnd, range.start, range.end)));
  const timeConflict = appointments.some((item) => ACTIVE_STATUSES.has(item.status) && appointmentRanges(item).some((range) => rangesOverlap(activeStart, activeEnd, range.start, range.end)));
  const previewDataUnavailable = !previewReady;
  const blockingTimeConflict = timeConflict || previewDataUnavailable;

  const resolveTimelineMinutes = useCallback((clientY: number): number | null => {
    const scroller = timelineRef.current;
    const timeline = scroller?.querySelector<HTMLElement>("[data-calendar-timeline]");
    if (!scroller || !timeline) return null;
    const scrollerRect = scroller.getBoundingClientRect();
    if (clientY < scrollerRect.top || clientY > scrollerRect.bottom) return null;
    const timelineRect = timeline.getBoundingClientRect();
    const rawMinutes = ((clientY - timelineRect.top) / ROW_HEIGHT_PX) * SLOT_MINUTES;
    if (rawMinutes < 0 || rawMinutes > MINUTES_PER_DAY) return null;
    return rawMinutes;
  }, []);

  const candidateForTimeDrag = useCallback((targetMinutes: number, drag: TimeDragState): TimeChange | null => {
    const originalDuration = durationMinutes(drag.originalStart, drag.originalEnd);
    if (drag.mode === "move") {
      const startMinutes = snapMinutes(targetMinutes - drag.pressOffsetMinutes);
      if (startMinutes + originalDuration > MINUTES_PER_DAY) return null;
      const nextStart = wallDateTimeAt(previewDate, startMinutes);
      const nextEnd = addMinutes(nextStart, originalDuration);
      if (nextEnd.slice(0, 10) !== previewDate) return null;
      return {
        mode: "move",
        originalStart: drag.originalStart,
        originalEnd: drag.originalEnd,
        nextStart,
        nextEnd,
        originPreviewDate: drag.originPreviewDate,
        originScrollTop: drag.originScrollTop,
      };
    }
    if (draftDate !== previewDate || drag.originalStart.slice(0, 10) !== draftDate || drag.originalEnd.slice(0, 10) !== draftDate) return null;
    const endpoint = wallDateTimeAt(draftDate, snapMinutes(targetMinutes));
    const nextStart = drag.edge === "start" ? endpoint : drag.originalStart;
    const nextEnd = drag.edge === "end" ? endpoint : drag.originalEnd;
    if (durationMinutes(nextStart, nextEnd) < SLOT_MINUTES || nextStart >= nextEnd) return null;
    return {
      mode: "resize",
      originalStart: drag.originalStart,
      originalEnd: drag.originalEnd,
      nextStart,
      nextEnd,
      originPreviewDate: drag.originPreviewDate,
      originScrollTop: drag.originScrollTop,
    };
  }, [draftDate, previewDate]);

  const beginTimeDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || busy || !canAdjustTime || pendingTimeChange || !previewReady) return;
    const targetMinutes = resolveTimelineMinutes(event.clientY);
    if (targetMinutes === null || draftDate !== previewDate) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetTop = event.clientY - rect.top;
    const offsetBottom = rect.bottom - event.clientY;
    const edge = offsetTop <= RESIZE_EDGE_HIT_PX ? "start" : offsetBottom <= RESIZE_EDGE_HIT_PX ? "end" : undefined;
    const originalStart = draft.start;
    const originalEnd = draft.end;
    const originalDuration = durationMinutes(originalStart, originalEnd);
    timeDragRef.current = {
      pointerId: event.pointerId,
      sourceElement: event.currentTarget,
      mode: edge ? "resize" : "move",
      edge,
      originalStart,
      originalEnd,
      pressOffsetMinutes: Math.max(0, Math.min(originalDuration, targetMinutes - minutesOfDay(originalStart))),
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      originPreviewDate: previewDate,
      originScrollTop: timelineRef.current?.scrollTop ?? 0,
      moved: false,
      invalidated: false,
    };
    setIsTimeDragging(true);
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [busy, canAdjustTime, draft, draftDate, pendingTimeChange, previewDate, previewReady, resolveTimelineMinutes]);

  const updateDragPreview = useCallback((drag: TimeDragState, clientY: number): TimeChange | null => {
    const targetMinutes = resolveTimelineMinutes(clientY);
    if (drag.invalidated || targetMinutes === null) {
      setDragPreview(null);
      return null;
    }
    const candidate = candidateForTimeDrag(targetMinutes, drag);
    if (!candidate || (candidate.nextStart === drag.originalStart && candidate.nextEnd === drag.originalEnd)) {
      setDragPreview(null);
      return null;
    }
    setDragPreview(candidate);
    return candidate;
  }, [candidateForTimeDrag, resolveTimelineMinutes]);

  const runAutoScroll = useCallback(() => {
    const drag = timeDragRef.current;
    const pointer = autoScrollPointerRef.current;
    const scroller = timelineRef.current;
    const direction = autoScrollDirectionRef.current;
    if (!drag || !pointer || !scroller || !direction || drag.invalidated) {
      autoScrollFrameRef.current = null;
      return;
    }
    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextScrollTop = Math.max(0, Math.min(maxScrollTop, scroller.scrollTop + direction * AUTO_SCROLL_STEP_PX));
    if (nextScrollTop === scroller.scrollTop) {
      autoScrollFrameRef.current = null;
      return;
    }
    scroller.scrollTop = nextScrollTop;
    updateDragPreview(drag, pointer.clientY);
    autoScrollFrameRef.current = window.requestAnimationFrame(() => autoScrollTickRef.current());
  }, [updateDragPreview]);

  useEffect(() => {
    autoScrollTickRef.current = runAutoScroll;
  }, [runAutoScroll]);

  const updateAutoScroll = useCallback((clientX: number, clientY: number, drag: TimeDragState) => {
    const scroller = timelineRef.current;
    if (!scroller || drag.mode !== "move" || !drag.moved || drag.invalidated) {
      stopAutoScroll();
      return;
    }
    autoScrollPointerRef.current = { clientX, clientY };
    const rect = scroller.getBoundingClientRect();
    const direction: -1 | 0 | 1 = clientY <= rect.top + AUTO_SCROLL_EDGE_PX ? -1 : clientY >= rect.bottom - AUTO_SCROLL_EDGE_PX ? 1 : 0;
    if (!direction) {
      stopAutoScroll();
      return;
    }
    autoScrollDirectionRef.current = direction;
    if (autoScrollFrameRef.current === null) autoScrollFrameRef.current = window.requestAnimationFrame(() => autoScrollTickRef.current());
  }, [stopAutoScroll]);

  const updateDaySwitchTarget = useCallback((clientX: number, clientY: number, drag: TimeDragState) => {
    const scroller = timelineRef.current;
    const pane = previewPaneRef.current;
    if (!scroller || !pane || drag.mode !== "move" || !drag.moved || drag.invalidated) {
      clearDaySwitchTarget();
      return;
    }
    const scrollerRect = scroller.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    if (clientY < scrollerRect.top || clientY > scrollerRect.bottom) {
      clearDaySwitchTarget();
      return;
    }
    const direction: DaySwitchDirection | null = clientX <= paneRect.left + DAY_SWITCH_EDGE_PX
      ? "previous"
      : clientX >= paneRect.right - DAY_SWITCH_EDGE_PX ? "next" : null;
    if (!direction) {
      clearDaySwitchTarget();
      return;
    }
    const current = daySwitchRef.current;
    if (current.direction === direction) return;
    clearDaySwitchTarget();
    setDaySwitchDirection(direction);
    daySwitchRef.current = {
      direction,
      timer: window.setTimeout(() => {
        const activeDrag = timeDragRef.current;
        if (!activeDrag || activeDrag !== drag || activeDrag.invalidated || !activeDrag.moved) return;
        const nextPreviewDate = addWallDays(previewDate, direction === "next" ? 1 : -1);
        setPreviewDate(nextPreviewDate);
        daySwitchRef.current = { direction, timer: null, triggered: true };
      }, DAY_SWITCH_DWELL_MS),
      triggered: false,
    };
  }, [clearDaySwitchTarget, previewDate]);

  useEffect(() => {
    const drag = timeDragRef.current;
    if (!drag || !drag.moved || drag.invalidated) return;
    updateDragPreview(drag, drag.lastClientY);
  }, [previewDate, previewError, previewForDate, previewLoading, updateDragPreview]);

  const moveTimeDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    const moved = drag.moved || Math.hypot(event.clientX - drag.pointerStartX, event.clientY - drag.pointerStartY) >= MIN_DRAG_DISTANCE_PX;
    drag.moved = moved;
    if (!moved) {
      stopAutoScroll();
      clearDaySwitchTarget();
      return;
    }
    if (drag.invalidated) return;
    const targetMinutes = resolveTimelineMinutes(event.clientY);
    if (targetMinutes === null) {
      drag.invalidated = true;
      stopAutoScroll();
      clearDaySwitchTarget();
      setDragPreview(null);
      return;
    }
    updateDaySwitchTarget(event.clientX, event.clientY, drag);
    updateAutoScroll(event.clientX, event.clientY, drag);
    event.preventDefault();
    event.stopPropagation();
    updateDragPreview(drag, event.clientY);
  }, [clearDaySwitchTarget, resolveTimelineMinutes, stopAutoScroll, updateAutoScroll, updateDaySwitchTarget, updateDragPreview]);

  const finishTimeDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    const targetMinutes = resolveTimelineMinutes(event.clientY);
    const candidate = !drag.invalidated && targetMinutes !== null ? candidateForTimeDrag(targetMinutes, drag) : null;
    const moved = drag.moved;
    const changed = Boolean(candidate && (candidate.nextStart !== drag.originalStart || candidate.nextEnd !== drag.originalEnd));
    if (moved) {
      event.preventDefault();
      event.stopPropagation();
    }
    timeDragRef.current = null;
    setDragPreview(null);
    setIsTimeDragging(false);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may release capture automatically after a cancelled pointer.
    }
    stopAutoScroll();
    clearDaySwitchTarget();
    if (moved && candidate && changed) setPendingTimeChange(candidate);
    else restoreTimeView(drag.originPreviewDate, drag.originScrollTop);
  }, [candidateForTimeDrag, clearDaySwitchTarget, resolveTimelineMinutes, restoreTimeView, stopAutoScroll]);

  const cancelTimeDrag = useCallback(() => {
    clearTimeDrag();
  }, [clearTimeDrag]);

  const handleLostTimePointerCapture = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (timeDragRef.current?.pointerId !== event.pointerId) return;
    clearTimeDrag();
  }, [clearTimeDrag]);

  function confirmTimeChange() {
    if (!pendingTimeChange || blockingTimeConflict || busy || !canAdjustTime) return;
    if (isConfirmed) setProposalMode(true);
    onChange({ ...draft, start: pendingTimeChange.nextStart, end: pendingTimeChange.nextEnd });
    setPendingTimeChange(null);
  }

  function cancelPendingTimeChange() {
    if (pendingTimeChange) restoreTimeView(pendingTimeChange.originPreviewDate, pendingTimeChange.originScrollTop);
    setPendingTimeChange(null);
    setDragPreview(null);
  }

  function patchDraft(partial: Partial<CalendarAppointmentDraft>) {
    onChange({ ...draft, ...partial });
  }

  async function saveDraft(next: CalendarAppointmentDraft) {
    const original = appointment ? draftFromAppointment(appointment) : initialDraft;
    if (sameDraft(next, original)) {
      setInitialDraft(next);
      return;
    }
    const changedTime = next.start !== original.start || next.end !== original.end;
    if (isConfirmed && changedTime && !proposalMode) {
      setProposalMode(true);
      return;
    }
    try {
      if ((proposalMode || (isConfirmed && changedTime)) && onProposeTime) {
        await onProposeTime(next);
      } else {
        await onSave(next);
      }
      setInitialDraft(next);
      setProposalMode(false);
    } catch {
      // The workspace keeps the draft and exposes the server error message.
    }
  }

  function selectSlot(slotIndex: number) {
    if (!previewReady || busy || pendingTimeChange || dragPreview) return;
    const start = composeWallDateTime(previewDate, `${String(Math.floor((slotIndex * SLOT_MINUTES) / 60)).padStart(2, "0")}:${String((slotIndex * SLOT_MINUTES) % 60).padStart(2, "0")}`);
    const end = addMinutes(start, currentDuration);
    if (end.slice(0, 10) !== previewDate || end > `${addWallDays(previewDate, 1)}T00:00`) return;
    const occupied = appointments.some((item) => ACTIVE_STATUSES.has(item.status) && appointmentRanges(item).some((range) => rangesOverlap(start, end, range.start, range.end)));
    if (occupied) return;
    if (isConfirmed) setProposalMode(true);
    patchDraft({ start, end });
  }

  function slotIsOccupied(slotIndex: number): boolean {
    if (!previewReady) return true;
    const start = composeWallDateTime(previewDate, `${String(Math.floor((slotIndex * SLOT_MINUTES) / 60)).padStart(2, "0")}:${String((slotIndex * SLOT_MINUTES) % 60).padStart(2, "0")}`);
    const end = addMinutes(start, currentDuration);
    return end.slice(0, 10) !== previewDate || appointments.some((item) => ACTIVE_STATUSES.has(item.status) && appointmentRanges(item).some((range) => rangesOverlap(start, end, range.start, range.end)));
  }

  const displayLabel = appointment ? text.title : text.createTitle;
  const activeStartDate = activeStart.slice(0, 10);
  const showDraftOnPreview = previewDate === activeStartDate
    && (draftDate === previewDate || Boolean(activeTimeChange) || isTimeDragging);
  const previewStyle: CSSProperties | undefined = showDraftOnPreview ? {
    top: `${(minutesOfDay(activeStart) / SLOT_MINUTES) * ROW_HEIGHT_PX}px`,
    height: `${Math.max(36, (activeDuration / SLOT_MINUTES) * ROW_HEIGHT_PX - 4)}px`,
  } : undefined;
  const showTimelineDuringInteraction = Boolean(activeTimeChange || isTimeDragging);

  return <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
    <section className={styles.editor} role="dialog" aria-modal="true" aria-labelledby="calendar-dual-editor-title">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{text.draft}</p>
          <h2 id="calendar-dual-editor-title" className={styles.title}>{displayLabel}</h2>
        </div>
        <button type="button" className={styles.closeButton} onClick={requestClose} disabled={busy} aria-label={text.close}>×</button>
      </header>

      <div className={styles.columns}>
        <div className={`${styles.formPane} ${appointment ? styles.formPaneWithActions : ""}`}>
          <div className={appointment ? styles.formContent : undefined}>
          {message ? <div className={`${styles.message} ${message.tone === "error" ? styles.errorMessage : ""}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</div> : null}
          {isConfirmed && !proposalMode ? <div className={styles.confirmedNotice} role="note">{text.confirmedTime}<button type="button" className={styles.linkButton} onClick={() => setProposalMode(true)} disabled={busy || !canWrite}>{text.propose}</button></div> : null}
          {sameAssigneeConflict ? <div className={styles.conflictError} role="alert">{text.hardConflict}</div> : relatedConflict ? <div className={styles.conflictWarning} role="status">{text.relatedConflict}</div> : null}
          <CalendarAppointmentQuickCreate locale={locale} draft={draft} clients={data.clients} cases={data.cases} properties={data.properties} source={source} title={appointment ? text.title : text.createTitle} disabled={!canWrite} saving={busy} lockTime={Boolean(isConfirmed && !proposalMode)} stickyFooter={!appointment} formId={formId} showFooter={!appointment} showHeaderCancel={false} submitLabel={proposalMode ? text.saveProposal : text.save} onChange={patchDraft} onSave={saveDraft} onCancel={requestClose} />
          {appointment ? <div className={styles.summaryPanel}><CalendarAppointmentSummary locale={locale} appointment={appointment} clients={data.clients} cases={data.cases} properties={data.properties} source={source} busy={busy} canEdit={canWrite} message={message} onCommand={canWrite ? onCommand : undefined} /></div> : null}
          </div>
          {appointment ? <div className={styles.formActions}>
            <button type="button" className={styles.secondaryButton} onClick={requestClose} disabled={busy}>{text.cancel}</button>
            <button type="submit" className={styles.primaryButton} form={formId} disabled={!canWrite || busy}>{busy ? text.saving : proposalMode ? text.saveProposal : text.save}</button>
          </div> : null}
        </div>

        <aside ref={previewPaneRef} className={styles.previewPane} aria-label={text.preview}>
          <div className={styles.previewHeader}>
            <div><p className={styles.eyebrow}>{text.preview}</p><strong>{formatDayLabel(previewDate, locale)}</strong></div>
            <div className={styles.dateActions}>
              <button type="button" className={styles.dateButton} onClick={() => setPreviewDate(addWallDays(previewDate, -1))} aria-label={text.previous}>‹</button>
              <button type="button" className={styles.dateButton} onClick={() => setPreviewDate(draftDate)}>{text.today}</button>
              <button type="button" className={styles.dateButton} onClick={() => setPreviewDate(addWallDays(previewDate, 1))} aria-label={text.next}>›</button>
            </div>
          </div>
          <p className={styles.selectHint}>{text.selectHint} · {text.duration}: {formatDuration(currentDuration, locale)}</p>
          {dragPreview?.mode === "move" ? <div className={styles.daySwitchTargets} aria-hidden="true">
            <span className={`${styles.daySwitchTarget} ${daySwitchDirection === "previous" ? styles.daySwitchTargetActive : ""}`}>‹ 前日</span>
            <span className={`${styles.daySwitchTarget} ${daySwitchDirection === "next" ? styles.daySwitchTargetActive : ""}`}>翌日 ›</span>
          </div> : null}
          {previewLoading && !showTimelineDuringInteraction ? <div className={styles.unavailable} role="status">{text.loading}</div> : previewError && !showTimelineDuringInteraction ? <div className={styles.unavailable} role="alert">{previewError || text.unavailable}</div> : !previewReady && !showTimelineDuringInteraction ? <div className={styles.unavailable} role="status">{text.unavailable}</div> : <div ref={timelineRef} className={styles.timelineScroll} tabIndex={0} aria-busy={!previewReady}>
            <div className={styles.timeline} data-calendar-timeline="true">
              {Array.from({ length: MINUTES_PER_DAY / SLOT_MINUTES }, (_, slotIndex) => {
                const occupied = slotIsOccupied(slotIndex);
                const label = `${String(Math.floor((slotIndex * SLOT_MINUTES) / 60)).padStart(2, "0")}:${String((slotIndex * SLOT_MINUTES) % 60).padStart(2, "0")}`;
                return <button key={label} type="button" className={`${styles.slot} ${occupied ? styles.slotOccupied : ""}`} disabled={occupied || busy} onClick={() => selectSlot(slotIndex)} aria-label={`${label} ${occupied ? text.occupied : text.preview}`}><span>{slotIndex % 4 === 0 ? label : ""}</span></button>;
              })}
              {appointments.map((item) => {
                const bounds = eventBounds(item, previewDate);
                if (!bounds) return null;
                const client = labelFor(data.clients, item.clientId);
                const kind = CALENDAR_KIND_LABELS[item.kind][locale];
                return <div key={item.id} className={styles.eventBlock} style={{ top: `${bounds.top}px`, height: `${bounds.height}px` }} aria-label={`${formatDateTime(item.start, locale)} ${client ?? kind}`}>
                  <strong>{client ?? kind}</strong><span>{item.start.slice(11, 16)}–{item.end.slice(11, 16)}</span>
                </div>;
              })}
              {previewStyle ? <button type="button" className={`${styles.draftPreview} ${dragPreview ? styles.draftPreviewDragging : ""} ${pendingTimeChange ? styles.draftPreviewPending : ""}`} style={previewStyle} aria-label={`${text.draft} ${activeStart.slice(11, 16)}–${activeEnd.slice(11, 16)}`} disabled={!canAdjustTime || busy || Boolean(pendingTimeChange)} onPointerDown={beginTimeDrag} onPointerMove={moveTimeDrag} onPointerUp={finishTimeDrag} onPointerCancel={cancelTimeDrag} onLostPointerCapture={handleLostTimePointerCapture} onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}>
                {canAdjustTime ? <><span className={`${styles.draftResizeHandle} ${styles.draftResizeHandleStart}`} aria-hidden="true" /><span className={`${styles.draftResizeHandle} ${styles.draftResizeHandleEnd}`} aria-hidden="true" /></> : null}
                <strong>{text.draft}</strong><span>{activeStart.slice(11, 16)}–{activeEnd.slice(11, 16)} · {formatDuration(activeDuration, locale)}</span>
              </button> : null}
            </div>
            {!previewReady ? <div className={styles.timelineStatus} role={previewError ? "alert" : "status"}>{previewLoading ? text.loading : text.timeChangeUnavailable}</div> : null}
          </div>}
          {previewReady && appointments.length === 0 ? <p className={styles.emptyHint}>{text.noAppointments}</p> : null}
          {pendingTimeChange ? <div className={styles.timeChangeConfirm} role="dialog" aria-label={text.timeChangeTitle}>
            <strong>{text.timeChangeTitle}</strong>
            <dl className={styles.timeChangeSummary}>
              <div><dt>{text.timeChangeOriginal}</dt><dd>{formatDateTime(pendingTimeChange.originalStart, locale)}–{pendingTimeChange.originalEnd.slice(11, 16)} · {formatDuration(durationMinutes(pendingTimeChange.originalStart, pendingTimeChange.originalEnd), locale)}</dd></div>
              <div><dt>{text.timeChangeNew}</dt><dd>{formatDateTime(pendingTimeChange.nextStart, locale)}–{pendingTimeChange.nextEnd.slice(11, 16)} · {formatDuration(durationMinutes(pendingTimeChange.nextStart, pendingTimeChange.nextEnd), locale)}</dd></div>
            </dl>
            {blockingTimeConflict ? <p className={styles.timeChangeConflict} role="alert">{previewDataUnavailable ? text.timeChangeUnavailable : timeConflict ? text.timeChangeConflict : text.conflict}</p> : null}
            <div className={styles.timeChangeActions}><button type="button" className={styles.secondaryButton} onClick={cancelPendingTimeChange} disabled={busy}>{text.timeChangeCancel}</button><button type="button" className={styles.primaryButton} onClick={confirmTimeChange} disabled={busy || blockingTimeConflict || !canAdjustTime}>{text.timeChangeConfirm}</button></div>
          </div> : null}
          {closeGuardOpen ? <div className={styles.closeGuard} role="alertdialog" aria-label={text.unsaved}><p>{text.unsaved}</p><div className={styles.guardActions}><button ref={keepEditingRef} type="button" className={styles.secondaryButton} onClick={() => setCloseGuardOpen(false)}>{text.keepEditing}</button><button type="button" className={styles.dangerButton} onClick={onDiscard}>{text.discard}</button></div></div> : null}
        </aside>
      </div>
    </section>
  </div>;
}
