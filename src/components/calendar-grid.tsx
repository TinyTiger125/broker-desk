"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { CalendarAppointment } from "@/components/calendar-contract";
import { monthGridDates } from "@/components/calendar-utils";
import styles from "./calendar-grid.module.css";

const TOKYO_TIME_ZONE = "Asia/Tokyo";
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const SLOT_MINUTES = 15;
const CLICK_DURATION_MINUTES = 60;
const TRACK_BOUNDARY_TOLERANCE_PX = 2;
const RESIZE_EDGE_HIT_PX = 8;
const MIN_DRAG_DISTANCE_PX = 6;
const DAY_SWITCH_EDGE_PX = 56;
const DAY_SWITCH_DWELL_MS = 450;
const MONTH_SWITCH_EDGE_PX = 72;
const MONTH_SWITCH_DWELL_MS = 450;
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_STEP_PX = 18;
const WORKING_HOURS = { start: 9 * MINUTES_PER_HOUR, end: 18 * MINUTES_PER_HOUR };

export type CalendarGridSelection = {
  start: string;
  end: string;
};

export type CalendarGridProps = {
  view: "day" | "week" | "month";
  cursor: string;
  days: string[];
  appointments: CalendarAppointment[];
  conflictAppointments?: CalendarAppointment[];
  loadedDays?: string[];
  previewAppointments?: CalendarAppointment[];
  previewConflictAppointments?: CalendarAppointment[];
  previewDataStatus?: "idle" | "loading" | "ready" | "error";
  locale: "ja" | "zh" | "ko";
  onSelect: (selection: CalendarGridSelection) => void;
  onOpen: (appointment: CalendarAppointment) => void;
  onMove: (request: CalendarGridMoveRequest) => void;
  onResize: (request: CalendarGridResizeRequest) => void;
  onPreviewCursorChange?: (cursor: string | null) => void;
  getLabel: (appointment: CalendarAppointment) => string;
};

export type CalendarGridMoveRequest = {
  appointment: CalendarAppointment;
  start: string;
  end: string;
  targetDataReady?: boolean;
  targetConflict?: boolean;
};

export type CalendarGridResizeRequest = CalendarGridMoveRequest;

type WallNow = {
  date: string;
  minutes: number;
  wallEpoch: number;
};

type Segment = {
  top: number;
  height: number;
  startMinutes: number;
  endMinutes: number;
};

type DisplayEvent = {
  key: string;
  appointment: CalendarAppointment;
  label: string;
  start: string;
  end: string;
  segment: Segment;
  isProposal: boolean;
  isPast: boolean;
  isOverdue: boolean;
};

type ActiveSelection = {
  day: string;
  startMinutes: number;
  endMinutes: number;
};

type DragState = {
  day: string;
  pointerId: number;
  anchorMinutes: number;
  currentMinutes: number;
  moved: boolean;
};

type MoveDragState = {
  appointment: CalendarAppointment;
  sourceElement: HTMLButtonElement;
  pointerId: number;
  originalStart: string;
  originalEnd: string;
  originDay: string;
  previewDay: string;
  originScrollTop: number;
  pressOffsetMinutes: number;
  pointerStartX: number;
  pointerStartY: number;
  lastClientX: number;
  lastClientY: number;
  previewCandidate: { start: string; end: string } | null;
  previewTargetDay: string | null;
  moved: boolean;
  invalidated: boolean;
  weekSwitchCompleted: boolean;
};

type ResizeEdge = "start" | "end";

type ResizeDragState = {
  appointment: CalendarAppointment;
  sourceElement: HTMLButtonElement;
  pointerId: number;
  edge: ResizeEdge;
  day: string;
  originalStart: string;
  originalEnd: string;
  pointerStartX: number;
  pointerStartY: number;
  originScrollTop: number;
  lastClientX: number;
  lastClientY: number;
  previewCandidate: { start: string; end: string } | null;
  previewTargetDay: string | null;
  moved: boolean;
  invalidated: boolean;
};

type MonthMoveDragState = {
  appointment: CalendarAppointment;
  sourceElement: HTMLButtonElement;
  pointerId: number;
  originalStart: string;
  originalEnd: string;
  pointerStartX: number;
  pointerStartY: number;
  originScrollTop: number;
  lastClientX: number;
  lastClientY: number;
  previewDay: string;
  monthSwitchDirection: "previous" | "next" | null;
  monthSwitchCompleted: boolean;
  moved: boolean;
  invalidated: boolean;
};

type MovePreview = {
  appointmentId: string;
  isResize: boolean;
  start: string;
  end: string;
  targetDataReady: boolean;
  targetConflict: boolean;
};

type HoveredSlot = {
  day: string;
  startMinutes: number;
  view: CalendarGridProps["view"];
  cursor: string;
  daysKey: string;
};

const localeMap = {
  ja: "ja-JP",
  zh: "zh-CN",
  ko: "ko-KR",
} as const;

const copy = {
  ja: {
    proposal: "提案",
    overdue: "未入力",
    count: "件",
    selectTime: "時間を選択",
    createAt: "この時間に予定を作成",
    createOn: "この日に予定を作成",
    resizeStart: "開始時刻を調整",
    resizeEnd: "終了時刻を調整",
    more: "件を表示",
    collapse: "折りたたむ",
    allDay: "終日",
    previousDay: "‹ 前日",
    nextDay: "翌日 ›",
    previousWeek: "‹ 前週",
    nextWeek: "翌週 ›",
    previousMonth: "‹ 前月",
    nextMonth: "翌月 ›",
    targetLoading: "対象日の予定を確認中…",
    targetUnavailable: "対象日の予定を確認できないため、確認できません。",
    targetConflict: "対象日の予定と重複しています。",
    targetAvailable: "対象日の予定を確認済み",
  },
  zh: {
    proposal: "提议",
    overdue: "未登记",
    count: "项",
    selectTime: "选择时间",
    createAt: "在此时间创建预约",
    createOn: "在此日期创建预约",
    resizeStart: "调整开始时间",
    resizeEnd: "调整结束时间",
    more: "项全部展开",
    collapse: "收起",
    allDay: "全天",
    previousDay: "‹ 前一天",
    nextDay: "后一天 ›",
    previousWeek: "‹ 上周",
    nextWeek: "下周 ›",
    previousMonth: "‹ 上月",
    nextMonth: "下月 ›",
    targetLoading: "正在确认目标日期的预约…",
    targetUnavailable: "无法确认目标日期的预约，不能确认改期。",
    targetConflict: "与目标日期的预约重叠。",
    targetAvailable: "已确认目标日期的预约",
  },
  ko: {
    proposal: "제안",
    overdue: "미입력",
    count: "건",
    selectTime: "시간 선택",
    createAt: "이 시간에 일정 만들기",
    createOn: "이 날짜에 일정 만들기",
    resizeStart: "시작 시간 조정",
    resizeEnd: "종료 시간 조정",
    more: "개 모두 보기",
    collapse: "접기",
    allDay: "종일",
    previousDay: "‹ 이전 날",
    nextDay: "다음 날 ›",
    previousWeek: "‹ 이전 주",
    nextWeek: "다음 주 ›",
    previousMonth: "‹ 이전 달",
    nextMonth: "다음 달 ›",
    targetLoading: "대상 날짜 일정을 확인하는 중…",
    targetUnavailable: "대상 날짜 일정을 확인할 수 없어 확정할 수 없습니다.",
    targetConflict: "대상 날짜 일정과 겹칩니다.",
    targetAvailable: "대상 날짜 일정 확인됨",
  },
} as const;

function wallEpoch(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return Number.NaN;
  const [, year, month, day, hour = "00", minute = "00"] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
}

function dayEpoch(day: string): number {
  return wallEpoch(`${day}T00:00`);
}

function addWallDay(day: string, delta: number): string {
  return wallDateTimeAtEpoch(dayEpoch(day) + delta * MINUTES_PER_DAY * 60_000).slice(0, 10);
}

function monthStartDay(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function shiftMonth(value: string, delta: number): string {
  const [year, month] = value.slice(0, 7).split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function endOfMonth(value: string): string {
  return addWallDay(shiftMonth(monthStartDay(value), 1), -1);
}

function wallDateTimeAt(day: string, minutes: number): string {
  const date = new Date(dayEpoch(day) + minutes * 60_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dateNumber = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${dateNumber}T${hour}:${minute}`;
}

function wallDateTimeAtEpoch(epoch: number): string {
  const date = new Date(epoch);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dateNumber = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${dateNumber}T${hour}:${minute}`;
}

function minutesToTime(minutes: number): string {
  const safeMinutes = Math.max(0, Math.min(MINUTES_PER_DAY, Math.round(minutes)));
  if (safeMinutes === MINUTES_PER_DAY) return "24:00";
  return `${String(Math.floor(safeMinutes / MINUTES_PER_HOUR)).padStart(2, "0")}:${String(safeMinutes % MINUTES_PER_HOUR).padStart(2, "0")}`;
}

function snapMinutes(value: number): number {
  const snapped = Math.round(value / SLOT_MINUTES) * SLOT_MINUTES;
  return Math.max(0, Math.min(MINUTES_PER_DAY - SLOT_MINUTES, snapped));
}

function snapWallEpoch(value: number): number {
  return Math.round(value / (SLOT_MINUTES * 60_000)) * SLOT_MINUTES * 60_000;
}

function selectionForDrag(anchorMinutes: number, currentMinutes: number): { startMinutes: number; endMinutes: number } {
  const startMinutes = Math.min(anchorMinutes, currentMinutes);
  const endMinutes = Math.max(anchorMinutes, currentMinutes);
  return {
    startMinutes,
    endMinutes: endMinutes > startMinutes ? endMinutes : Math.min(MINUTES_PER_DAY, startMinutes + SLOT_MINUTES),
  };
}

function segmentForDate(start: string, end: string, day: string): Segment | null {
  const eventStart = wallEpoch(start);
  const eventEnd = wallEpoch(end);
  const startOfDay = dayEpoch(day);
  if (!Number.isFinite(eventStart) || !Number.isFinite(eventEnd) || eventEnd <= eventStart) return null;

  const segmentStart = Math.max(eventStart, startOfDay);
  const segmentEnd = Math.min(eventEnd, startOfDay + MINUTES_PER_DAY * 60_000);
  if (segmentEnd <= segmentStart) return null;

  const startMinutes = (segmentStart - startOfDay) / 60_000;
  const endMinutes = (segmentEnd - startOfDay) / 60_000;
  return {
    top: startMinutes / MINUTES_PER_DAY,
    height: Math.max((endMinutes - startMinutes) / MINUTES_PER_DAY, SLOT_MINUTES / MINUTES_PER_DAY),
    startMinutes,
    endMinutes,
  };
}

function tokyoNow(): WallNow {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TOKYO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  const hour = Number(values.hour) === 24 ? 0 : Number(values.hour);
  const date = `${values.year}-${values.month}-${values.day}`;
  const minutes = hour * MINUTES_PER_HOUR + Number(values.minute);
  return { date, minutes, wallEpoch: wallEpoch(`${date}T${String(hour).padStart(2, "0")}:${values.minute}`) };
}

function formatDay(day: string, locale: CalendarGridProps["locale"]): string {
  return new Intl.DateTimeFormat(localeMap[locale], {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    weekday: "short",
  }).format(new Date(dayEpoch(day)));
}

function formatMonthDay(day: string, locale: CalendarGridProps["locale"]): string {
  return new Intl.DateTimeFormat(localeMap[locale], {
    timeZone: "UTC",
    month: "numeric",
    day: "numeric",
  }).format(new Date(dayEpoch(day)));
}

function isAppointmentTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[data-calendar-appointment]"));
}

function isTerminalStatus(status: CalendarAppointment["status"]): boolean {
  return status === "completed" || status === "cancelled" || status === "no_show";
}

function canMoveAppointment(appointment: CalendarAppointment): boolean {
  return ["tentative", "confirmed"].includes(appointment.status)
    && !appointment.proposal
    && appointment.can?.write !== false
    && !isTerminalStatus(appointment.status);
}

function canResizeAppointment(appointment: CalendarAppointment, day: string, edge: ResizeEdge): boolean {
  if (!canMoveAppointment(appointment)) return false;
  const endpoint = edge === "start" ? appointment.start : appointment.end;
  return endpoint.slice(0, 10) === day;
}

function rangesOverlap(leftStart: string, leftEnd: string, rightStart: string, rightEnd: string): boolean {
  return leftStart < rightEnd && rightStart < leftEnd;
}

function appointmentRanges(appointment: CalendarAppointment): Array<{ start: string; end: string }> {
  return appointment.proposal ? [{ start: appointment.start, end: appointment.end }, appointment.proposal] : [{ start: appointment.start, end: appointment.end }];
}

function hasAppointmentConflict(candidate: { start: string; end: string }, appointmentId: string, appointments: CalendarAppointment[]): boolean {
  return appointments.some((appointment) => appointment.id !== appointmentId
    && ["tentative", "confirmed", "ongoing"].includes(appointment.status)
    && appointmentRanges(appointment).some((range) => rangesOverlap(candidate.start, candidate.end, range.start, range.end)));
}

function resizeEdgeFromPointer(event: ReactPointerEvent<HTMLButtonElement>): ResizeEdge | null {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.height <= 0 || event.clientY < rect.top || event.clientY > rect.bottom) return null;
  const edgeHitPx = Math.min(RESIZE_EDGE_HIT_PX, rect.height / 3);
  const offsetTop = event.clientY - rect.top;
  const offsetBottom = rect.bottom - event.clientY;
  if (offsetTop <= edgeHitPx) return "start";
  if (offsetBottom <= edgeHitPx) return "end";
  return null;
}

function formatPreviewDuration(start: string, end: string, locale: CalendarGridProps["locale"]): string {
  const totalMinutes = Math.max(0, Math.round((wallEpoch(end) - wallEpoch(start)) / 60_000));
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  if (locale === "ja") return hours > 0 ? `${hours}時間${minutes ? `${minutes}分` : ""}` : `${minutes}分`;
  if (locale === "ko") return hours > 0 ? `${hours}시간${minutes ? ` ${minutes}분` : ""}` : `${minutes}분`;
  return hours > 0 ? `${hours}小时${minutes ? `${minutes}分钟` : ""}` : `${minutes}分钟`;
}

function getTimeRange(event: DisplayEvent): string {
  return `${minutesToTime(event.segment.startMinutes)}–${minutesToTime(event.segment.endMinutes)}`;
}

export function CalendarGrid({ view, cursor, days, appointments, conflictAppointments = appointments, loadedDays, previewAppointments, previewConflictAppointments, previewDataStatus = "idle", locale, onSelect, onOpen, onMove, onResize, onPreviewCursorChange, getLabel }: CalendarGridProps) {
  const text = copy[locale];
  const [now, setNow] = useState<WallNow>(() => tokyoNow());
  const [activeSelection, setActiveSelection] = useState<ActiveSelection | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<HoveredSlot | null>(null);
  const [movePreview, setMovePreview] = useState<MovePreview | null>(null);
  const [previewDay, setPreviewDay] = useState(days[0] ?? cursor);
  const [isMoveDragging, setIsMoveDragging] = useState(false);
  const [isWeekSwitchCompleted, setIsWeekSwitchCompleted] = useState(false);
  const [daySwitchDirection, setDaySwitchDirection] = useState<"previous" | "next" | null>(null);
  const [monthSwitchDirection, setMonthSwitchDirection] = useState<"previous" | "next" | null>(null);
  const [expandedMonthDays, setExpandedMonthDays] = useState<Set<string>>(() => new Set());
  const dragRef = useRef<DragState | null>(null);
  const moveDragRef = useRef<MoveDragState | null>(null);
  const monthMoveDragRef = useRef<MonthMoveDragState | null>(null);
  const resizeDragRef = useRef<ResizeDragState | null>(null);
  const suppressMoveClickRef = useRef<HTMLButtonElement | null>(null);
  const keyboardMinutesRef = useRef(new Map<string, number>());
  const timeScrollRef = useRef<HTMLDivElement | null>(null);
  const monthScrollRef = useRef<HTMLDivElement | null>(null);
  const dayStartMarkerRef = useRef<HTMLSpanElement | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const autoScrollTickRef = useRef<() => void>(() => undefined);
  const autoScrollDirectionRef = useRef<-1 | 0 | 1>(0);
  const autoScrollPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const monthAutoScrollFrameRef = useRef<number | null>(null);
  const monthAutoScrollTickRef = useRef<() => void>(() => undefined);
  const monthAutoScrollDirectionRef = useRef<-1 | 0 | 1>(0);
  const monthAutoScrollPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const daySwitchRef = useRef<{ direction: "previous" | "next" | null; timer: number | null; triggered: boolean }>({ direction: null, timer: null, triggered: false });
  const monthSwitchRef = useRef<{ direction: "previous" | "next" | null; timer: number | null; triggered: boolean }>({ direction: null, timer: null, triggered: false });
  const lostPointerCaptureFrameRef = useRef<number | null>(null);
  const daysKey = days.join("|");
  const baseDay = days[0] ?? cursor;
  const activePreviewDay = isMoveDragging ? previewDay : baseDay;
  const monthPreviewing = view === "month" && isMoveDragging && previewDay.slice(0, 7) !== cursor.slice(0, 7);
  const activeMonthCursor = monthPreviewing ? monthStartDay(previewDay) : cursor;
  const monthRenderDays = useMemo(() => view === "month" ? monthGridDates(activeMonthCursor) : [], [activeMonthCursor, view]);
  const renderAdjacentPreview = isMoveDragging && (view === "day"
    ? activePreviewDay !== baseDay
    : view === "week"
      ? isWeekSwitchCompleted
      : false);
  const hideWeekOriginVisuals = view === "week" && renderAdjacentPreview;
  const previewWeekDays = useMemo(() => {
    if (view !== "week" || !renderAdjacentPreview) return [];
    const start = daySwitchDirection === "previous" ? addWallDay(activePreviewDay, -6) : activePreviewDay;
    return Array.from({ length: 7 }, (_, index) => addWallDay(start, index));
  }, [activePreviewDay, daySwitchDirection, renderAdjacentPreview, view]);
  const renderDays = useMemo(() => {
    if (view === "month") return monthRenderDays;
    if (!renderAdjacentPreview) return days;
    return view === "week" ? [...days, ...previewWeekDays] : [...days, activePreviewDay];
  }, [activePreviewDay, days, monthRenderDays, previewWeekDays, renderAdjacentPreview, view]);
  const renderDaysKey = renderDays.join("|");

  useEffect(() => {
    const timer = window.setInterval(() => setNow(tokyoNow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const eventsByDay = useMemo(() => {
    const result = new Map<string, DisplayEvent[]>();
    for (const day of renderDays) {
      const events: DisplayEvent[] = [];
      const sourceAppointments = view === "month"
        ? monthPreviewing ? previewAppointments ?? [] : appointments
        : days.includes(day) ? appointments : conflictAppointments;
      for (const appointment of sourceAppointments) {
        const label = getLabel(appointment);
        const originalSegment = segmentForDate(appointment.start, appointment.end, day);
        if (originalSegment) {
          const isPast = wallEpoch(appointment.end) <= now.wallEpoch;
          events.push({
            key: `${appointment.id}-original-${day}`,
            appointment,
            label,
            start: appointment.start,
            end: appointment.end,
            segment: originalSegment,
            isProposal: false,
            isPast,
            isOverdue: isPast && !isTerminalStatus(appointment.status),
          });
        }

        if (appointment.proposal) {
          const proposalSegment = segmentForDate(appointment.proposal.start, appointment.proposal.end, day);
          if (proposalSegment) {
            events.push({
              key: `${appointment.id}-proposal-${day}`,
              appointment,
              label,
              start: appointment.proposal.start,
              end: appointment.proposal.end,
              segment: proposalSegment,
              isProposal: true,
              isPast: wallEpoch(appointment.proposal.end) <= now.wallEpoch,
              isOverdue: false,
            });
          }
        }
      }
      events.sort((left, right) => left.segment.startMinutes - right.segment.startMinutes || Number(left.isProposal) - Number(right.isProposal));
      result.set(day, events);
    }
    return result;
  }, [appointments, conflictAppointments, days, getLabel, monthPreviewing, now.wallEpoch, previewAppointments, renderDays, view]);

  const emitSelection = useCallback((day: string, startMinutes: number, endMinutes: number) => {
    onSelect({ start: wallDateTimeAt(day, startMinutes), end: wallDateTimeAt(day, endMinutes) });
  }, [onSelect]);

  const minuteFromPoint = useCallback((element: HTMLDivElement, clientY: number): number => {
    const rect = element.getBoundingClientRect();
    const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
    return snapMinutes(Math.max(0, Math.min(1, ratio)) * MINUTES_PER_DAY);
  }, []);

  const preciseMinuteFromPoint = useCallback((element: HTMLElement, clientY: number): number => {
    const rect = element.getBoundingClientRect();
    const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
    return Math.max(0, Math.min(1, ratio)) * MINUTES_PER_DAY;
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    setActiveSelection(null);
    setHoveredSlot(null);
  }, []);

  const stopAutoScroll = useCallback(() => {
    autoScrollDirectionRef.current = 0;
    autoScrollPointerRef.current = null;
    if (autoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
  }, []);

  const stopMonthAutoScroll = useCallback(() => {
    monthAutoScrollDirectionRef.current = 0;
    monthAutoScrollPointerRef.current = null;
    if (monthAutoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(monthAutoScrollFrameRef.current);
      monthAutoScrollFrameRef.current = null;
    }
  }, []);

  const clearDaySwitchTarget = useCallback(() => {
    const daySwitch = daySwitchRef.current;
    if (daySwitch.timer !== null) window.clearTimeout(daySwitch.timer);
    daySwitchRef.current = { direction: null, timer: null, triggered: false };
    setDaySwitchDirection(null);
  }, []);

  const clearMonthSwitchTarget = useCallback(() => {
    const monthSwitch = monthSwitchRef.current;
    if (monthSwitch.timer !== null) window.clearTimeout(monthSwitch.timer);
    monthSwitchRef.current = { direction: null, timer: null, triggered: false };
    setMonthSwitchDirection(null);
  }, []);

  const clearMoveDrag = useCallback(() => {
    const drag = moveDragRef.current;
    const resize = resizeDragRef.current;
    const monthDrag = monthMoveDragRef.current;
    const restoreDay = drag?.originDay ?? resize?.day ?? baseDay;
    const restoreScrollTop = drag?.originScrollTop ?? resize?.originScrollTop;
    if (restoreScrollTop !== undefined && timeScrollRef.current) {
      timeScrollRef.current.scrollTop = restoreScrollTop;
      window.requestAnimationFrame(() => {
        if (!moveDragRef.current && !resizeDragRef.current && timeScrollRef.current) timeScrollRef.current.scrollTop = restoreScrollTop;
      });
    }
    const restoreMonthScrollTop = monthDrag?.originScrollTop;
    if (restoreMonthScrollTop !== undefined && monthScrollRef.current) {
      monthScrollRef.current.scrollTop = restoreMonthScrollTop;
      window.requestAnimationFrame(() => {
        if (!monthMoveDragRef.current && monthScrollRef.current) monthScrollRef.current.scrollTop = restoreMonthScrollTop;
      });
    }
    moveDragRef.current = null;
    monthMoveDragRef.current = null;
    resizeDragRef.current = null;
    setMovePreview(null);
    setIsMoveDragging(false);
    setIsWeekSwitchCompleted(false);
    setPreviewDay(view === "month" ? cursor : restoreDay);
    onPreviewCursorChange?.(null);
    stopAutoScroll();
    stopMonthAutoScroll();
    clearDaySwitchTarget();
    clearMonthSwitchTarget();
  }, [baseDay, clearDaySwitchTarget, clearMonthSwitchTarget, cursor, onPreviewCursorChange, stopAutoScroll, stopMonthAutoScroll, view]);

  const clearMoveClickSuppression = useCallback(() => {
    suppressMoveClickRef.current = null;
  }, []);

  const armMoveClickSuppression = useCallback((sourceElement: HTMLButtonElement) => {
    suppressMoveClickRef.current = sourceElement;
  }, []);

  const consumeMoveClickSuppression = useCallback((sourceElement: HTMLButtonElement) => {
    if (suppressMoveClickRef.current !== sourceElement) return false;
    suppressMoveClickRef.current = null;
    return true;
  }, []);

  const resolveMoveTarget = useCallback((clientX: number, clientY: number): { day: string; track: HTMLElement; minutes: number } | null => {
    const scroller = timeScrollRef.current;
    if (!scroller) return null;
    const scrollerRect = scroller.getBoundingClientRect();
    if (clientX < scrollerRect.left || clientX > scrollerRect.right || clientY < scrollerRect.top || clientY > scrollerRect.bottom) return null;
    const allTracks = [...scroller.querySelectorAll<HTMLElement>("[data-calendar-day-track]")];
    const previewTracks = renderAdjacentPreview
      ? view === "week"
        ? allTracks.filter((track) => track.closest('[data-calendar-week-preview="true"]'))
        : allTracks.filter((track) => track.dataset.calendarDay === activePreviewDay)
      : [];
    const tracks = [...previewTracks, ...allTracks.filter((track) => !previewTracks.includes(track))];
    const activeDrag = moveDragRef.current;
    const direction = daySwitchRef.current.direction;
    const atDefaultWeekEdge = view === "week"
      && renderAdjacentPreview
      && activeDrag?.weekSwitchCompleted
      && ((direction === "next" && clientX >= scrollerRect.right - DAY_SWITCH_EDGE_PX) || (direction === "previous" && clientX <= scrollerRect.left + DAY_SWITCH_EDGE_PX));
    if (atDefaultWeekEdge) {
      const defaultTrack = previewTracks.find((track) => track.dataset.calendarDay === activePreviewDay);
      if (defaultTrack) {
        const rect = defaultTrack.getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) return { day: activePreviewDay, track: defaultTrack, minutes: preciseMinuteFromPoint(defaultTrack, clientY) };
      }
    }
    for (const track of tracks) {
      const rect = track.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        const day = track.dataset.calendarDay;
        if (!day) return null;
        return { day, track, minutes: preciseMinuteFromPoint(track, clientY) };
      }
    }

    const nearest = tracks
      .map((track) => {
        const rect = track.getBoundingClientRect();
        const distance = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
        return { track, rect, distance };
      })
      .sort((left, right) => left.distance - right.distance)[0];
    if (nearest && nearest.distance <= TRACK_BOUNDARY_TOLERANCE_PX && clientY >= nearest.rect.top && clientY <= nearest.rect.bottom) {
      const day = nearest.track.dataset.calendarDay;
      if (!day) return null;
      return { day, track: nearest.track, minutes: preciseMinuteFromPoint(nearest.track, clientY) };
    }
    return null;
  }, [activePreviewDay, preciseMinuteFromPoint, renderAdjacentPreview, view]);

  const isDayReady = useCallback((day: string): boolean => {
    return loadedDays ? loadedDays.includes(day) : true;
  }, [loadedDays]);

  const isMonthTargetReady = useCallback((day: string): boolean => {
    if (!monthPreviewing) return isDayReady(day);
    return previewDataStatus === "ready" && Boolean(previewAppointments);
  }, [isDayReady, monthPreviewing, previewAppointments, previewDataStatus]);

  const resolveMonthMoveTarget = useCallback((clientX: number, clientY: number): { day: string } | null => {
    const elements = document.elementsFromPoint(clientX, clientY);
    for (const element of elements) {
      const cell = element.closest<HTMLElement>("[data-calendar-month-cell]");
      const day = cell?.dataset.calendarDay;
      if (cell && day) return { day };
    }
    return null;
  }, []);

  const candidateForMove = useCallback((target: { day: string; minutes: number }, drag: MoveDragState): { start: string; end: string } | null => {
    const originalStartEpoch = wallEpoch(drag.originalStart);
    const originalEndEpoch = wallEpoch(drag.originalEnd);
    const rawStart = dayEpoch(target.day) + target.minutes * 60_000 - drag.pressOffsetMinutes * 60_000;
    const startEpoch = snapWallEpoch(rawStart);
    const endEpoch = startEpoch + (originalEndEpoch - originalStartEpoch);
    const visibleStart = dayEpoch(days[0]);
    const visibleEnd = dayEpoch(days[days.length - 1]) + MINUTES_PER_DAY * 60_000;
    const isAdjacentWeekPreview = view === "week" && previewWeekDays.includes(target.day) && !days.includes(target.day);
    const previewVisibleEnd = isAdjacentWeekPreview ? dayEpoch(previewWeekDays[previewWeekDays.length - 1]) + MINUTES_PER_DAY * 60_000 : visibleEnd;
    const outsideCurrentView = view === "day" || isAdjacentWeekPreview ? false : startEpoch < visibleStart || endEpoch > visibleEnd;
    const outsideAdjacentWeekPreview = isAdjacentWeekPreview && endEpoch > previewVisibleEnd;
    if (!Number.isFinite(startEpoch) || !Number.isFinite(endEpoch) || endEpoch <= startEpoch || outsideCurrentView || outsideAdjacentWeekPreview) return null;
    return { start: wallDateTimeAtEpoch(startEpoch), end: wallDateTimeAtEpoch(endEpoch) };
  }, [days, previewWeekDays, view]);

  const candidateForResize = useCallback((target: { day: string; minutes: number }, drag: ResizeDragState): { start: string; end: string } | null => {
    if (target.day !== drag.day) return null;
    const endpoint = wallDateTimeAt(drag.day, snapMinutes(target.minutes));
    const start = drag.edge === "start" ? endpoint : drag.originalStart;
    const end = drag.edge === "end" ? endpoint : drag.originalEnd;
    if (start.slice(0, 10) !== drag.day || end.slice(0, 10) !== drag.day) return null;
    if (!Number.isFinite(wallEpoch(start)) || !Number.isFinite(wallEpoch(end)) || wallEpoch(end) <= wallEpoch(start)) return null;
    return { start, end };
  }, []);

  const candidateForMonthMove = useCallback((target: { day: string }, drag: MonthMoveDragState): { start: string; end: string } | null => {
    const originalStartEpoch = wallEpoch(drag.originalStart);
    const originalEndEpoch = wallEpoch(drag.originalEnd);
    const duration = originalEndEpoch - originalStartEpoch;
    const originalStartDay = drag.originalStart.slice(0, 10);
    const originalTimeOffset = originalStartEpoch - dayEpoch(originalStartDay);
    const startEpoch = dayEpoch(target.day) + originalTimeOffset;
    const endEpoch = startEpoch + duration;
    if (!Number.isFinite(startEpoch) || !Number.isFinite(endEpoch) || duration <= 0) return null;
    return { start: wallDateTimeAtEpoch(startEpoch), end: wallDateTimeAtEpoch(endEpoch) };
  }, []);

  const finishMoveDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = resolveMoveTarget(event.clientX, event.clientY);
    const pointerMatchesPreview = event.clientX === drag.lastClientX
      && event.clientY === drag.lastClientY
      && target?.day === drag.previewTargetDay;
    const candidate = !drag.invalidated && target
      ? pointerMatchesPreview ? drag.previewCandidate : candidateForMove(target, drag)
      : null;
    const targetDay = candidate?.start.slice(0, 10) ?? target?.day ?? drag.previewDay;
    const targetDataReady = Boolean(candidate && isDayReady(targetDay));
    const targetConflict = Boolean(candidate && targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, conflictAppointments));
    const moved = drag.moved;
    const changed = Boolean(candidate && (candidate.start !== drag.originalStart || candidate.end !== drag.originalEnd));
    if (moved) {
      event.preventDefault();
      event.stopPropagation();
      armMoveClickSuppression(drag.sourceElement);
    }
    clearMoveDrag();
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may release capture automatically after a cancelled pointer.
    }
    if (moved && candidate && changed) onMove({ appointment: drag.appointment, start: candidate.start, end: candidate.end, targetDataReady, targetConflict });
  }, [armMoveClickSuppression, candidateForMove, clearMoveDrag, conflictAppointments, isDayReady, onMove, resolveMoveTarget]);

  const finishResizeDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = resolveMoveTarget(event.clientX, event.clientY);
    const pointerMatchesPreview = event.clientX === drag.lastClientX
      && event.clientY === drag.lastClientY
      && target?.day === drag.previewTargetDay;
    const candidate = !drag.invalidated && target
      ? pointerMatchesPreview ? drag.previewCandidate : candidateForResize(target, drag)
      : null;
    const targetDay = candidate?.start.slice(0, 10) ?? drag.day;
    const targetDataReady = Boolean(candidate && isDayReady(targetDay));
    const targetConflict = Boolean(candidate && targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, conflictAppointments));
    const moved = drag.moved;
    const changed = Boolean(candidate && (candidate.start !== drag.originalStart || candidate.end !== drag.originalEnd));
    if (moved || drag.edge) {
      event.preventDefault();
      event.stopPropagation();
      armMoveClickSuppression(drag.sourceElement);
    }
    clearMoveDrag();
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may release capture automatically after a cancelled pointer.
    }
    if (moved && candidate && changed) onResize({ appointment: drag.appointment, start: candidate.start, end: candidate.end, targetDataReady, targetConflict });
  }, [armMoveClickSuppression, candidateForResize, clearMoveDrag, conflictAppointments, isDayReady, onResize, resolveMoveTarget]);

  const cancelMoveDrag = useCallback(() => {
    const drag = moveDragRef.current;
    if (!drag) return;
    if (drag.moved) armMoveClickSuppression(drag.sourceElement);
    clearMoveDrag();
  }, [armMoveClickSuppression, clearMoveDrag]);

  const cancelResizeDrag = useCallback(() => {
    const drag = resizeDragRef.current;
    if (!drag) return;
    if (drag.moved) armMoveClickSuppression(drag.sourceElement);
    clearMoveDrag();
  }, [armMoveClickSuppression, clearMoveDrag]);

  const monthSwitchDirectionAtPoint = useCallback((clientX: number, clientY: number): "previous" | "next" | null => {
    const scroller = monthScrollRef.current;
    if (!scroller) return null;
    const rect = scroller.getBoundingClientRect();
    if (clientY < rect.top || clientY > rect.bottom) return null;
    if (clientX <= rect.left + MONTH_SWITCH_EDGE_PX) return "previous";
    if (clientX >= rect.right - MONTH_SWITCH_EDGE_PX) return "next";
    return null;
  }, []);

  const updateMonthSwitchTarget = useCallback((clientX: number, clientY: number, drag: MonthMoveDragState): "previous" | "next" | null => {
    if (view !== "month" || !drag.moved || drag.invalidated) {
      clearMonthSwitchTarget();
      return null;
    }
    const direction = monthSwitchDirectionAtPoint(clientX, clientY);
    if (!direction) {
      drag.monthSwitchDirection = null;
      drag.monthSwitchCompleted = false;
      clearMonthSwitchTarget();
      return null;
    }
    if (drag.monthSwitchCompleted && drag.monthSwitchDirection === direction) return direction;
    const current = monthSwitchRef.current;
    if (current.direction === direction && (current.triggered || current.timer !== null)) return direction;
    clearMonthSwitchTarget();
    setMonthSwitchDirection(direction);
    monthSwitchRef.current = {
      direction,
      timer: window.setTimeout(() => {
        const activeDrag = monthMoveDragRef.current;
        if (!activeDrag || activeDrag !== drag || activeDrag.invalidated || !activeDrag.moved) return;
        const nextMonth = shiftMonth(activeDrag.previewDay, direction === "next" ? 1 : -1);
        activeDrag.previewDay = direction === "previous" ? endOfMonth(nextMonth) : nextMonth;
        activeDrag.monthSwitchDirection = direction;
        activeDrag.monthSwitchCompleted = true;
        setPreviewDay(activeDrag.previewDay);
        onPreviewCursorChange?.(nextMonth);
        window.requestAnimationFrame(() => {
          const scroller = monthScrollRef.current;
          if (!scroller) return;
          scroller.scrollTop = direction === "previous" ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0;
        });
        monthSwitchRef.current = { direction, timer: null, triggered: true };
      }, MONTH_SWITCH_DWELL_MS),
      triggered: false,
    };
    return direction;
  }, [clearMonthSwitchTarget, monthSwitchDirectionAtPoint, onPreviewCursorChange, view]);

  const resolveMonthDragTarget = useCallback((drag: MonthMoveDragState, clientX: number, clientY: number): { day: string } | null => {
    const edgeDirection = monthSwitchDirectionAtPoint(clientX, clientY);
    if (edgeDirection && drag.monthSwitchCompleted && drag.monthSwitchDirection === edgeDirection) return { day: drag.previewDay };
    return resolveMonthMoveTarget(clientX, clientY);
  }, [monthSwitchDirectionAtPoint, resolveMonthMoveTarget]);

  const updateMonthMovePreview = useCallback((drag: MonthMoveDragState, target: { day: string } | null): MovePreview | null => {
    const candidate = !drag.invalidated && target ? candidateForMonthMove(target, drag) : null;
    if (!candidate || (candidate.start === drag.originalStart && candidate.end === drag.originalEnd)) {
      setMovePreview(null);
      return null;
    }
    const targetDay = candidate.start.slice(0, 10);
    const targetDataReady = isMonthTargetReady(targetDay);
    const targetAppointments = monthPreviewing ? previewConflictAppointments ?? [] : conflictAppointments;
    const targetConflict = targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, targetAppointments);
    const preview = { appointmentId: drag.appointment.id, isResize: false, ...candidate, targetDataReady, targetConflict };
    setMovePreview(preview);
    return preview;
  }, [candidateForMonthMove, conflictAppointments, isMonthTargetReady, monthPreviewing, previewConflictAppointments]);

  const runMonthAutoScroll = useCallback(() => {
    const drag = monthMoveDragRef.current;
    const pointer = monthAutoScrollPointerRef.current;
    const scroller = monthScrollRef.current;
    const direction = monthAutoScrollDirectionRef.current;
    if (!drag || !pointer || !scroller || !direction || drag.invalidated) {
      monthAutoScrollFrameRef.current = null;
      return;
    }
    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextScrollTop = Math.max(0, Math.min(maxScrollTop, scroller.scrollTop + direction * AUTO_SCROLL_STEP_PX));
    if (nextScrollTop === scroller.scrollTop) {
      monthAutoScrollFrameRef.current = null;
      return;
    }
    scroller.scrollTop = nextScrollTop;
    updateMonthMovePreview(drag, resolveMonthDragTarget(drag, pointer.clientX, pointer.clientY));
    monthAutoScrollFrameRef.current = window.requestAnimationFrame(() => monthAutoScrollTickRef.current());
  }, [resolveMonthDragTarget, updateMonthMovePreview]);

  useEffect(() => {
    monthAutoScrollTickRef.current = runMonthAutoScroll;
  }, [runMonthAutoScroll]);

  const updateMonthAutoScroll = useCallback((clientX: number, clientY: number, drag: MonthMoveDragState) => {
    const scroller = monthScrollRef.current;
    if (!scroller || !drag.moved || drag.invalidated) {
      stopMonthAutoScroll();
      return;
    }
    const rect = scroller.getBoundingClientRect();
    const direction: -1 | 0 | 1 = clientY <= rect.top + AUTO_SCROLL_EDGE_PX
      ? -1
      : clientY >= rect.bottom - AUTO_SCROLL_EDGE_PX ? 1 : 0;
    if (!direction) {
      stopMonthAutoScroll();
      return;
    }
    monthAutoScrollPointerRef.current = { clientX, clientY };
    monthAutoScrollDirectionRef.current = direction;
    if (monthAutoScrollFrameRef.current === null) monthAutoScrollFrameRef.current = window.requestAnimationFrame(() => monthAutoScrollTickRef.current());
  }, [stopMonthAutoScroll]);

  const finishMonthMoveDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = monthMoveDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = resolveMonthDragTarget(drag, event.clientX, event.clientY);
    const candidate = !drag.invalidated && target ? candidateForMonthMove(target, drag) : null;
    const moved = drag.moved;
    const changed = Boolean(candidate && (candidate.start !== drag.originalStart || candidate.end !== drag.originalEnd));
    const targetDay = candidate?.start.slice(0, 10) ?? target?.day ?? drag.previewDay;
    const targetDataReady = Boolean(candidate && isMonthTargetReady(targetDay));
    const targetAppointments = monthPreviewing ? previewConflictAppointments ?? [] : conflictAppointments;
    const targetConflict = Boolean(candidate && targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, targetAppointments));
    if (moved) {
      event.preventDefault();
      event.stopPropagation();
      armMoveClickSuppression(drag.sourceElement);
    }
    clearMoveDrag();
    try {
      monthScrollRef.current?.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may release capture automatically after a cancelled pointer.
    }
    if (moved && candidate && changed) onMove({ appointment: drag.appointment, start: candidate.start, end: candidate.end, targetDataReady, targetConflict });
  }, [armMoveClickSuppression, candidateForMonthMove, clearMoveDrag, conflictAppointments, isMonthTargetReady, monthPreviewing, onMove, previewConflictAppointments, resolveMonthDragTarget]);

  const cancelMonthMoveDrag = useCallback(() => {
    const drag = monthMoveDragRef.current;
    if (!drag) return;
    clearMoveDrag();
    if (drag.moved) armMoveClickSuppression(drag.sourceElement);
  }, [armMoveClickSuppression, clearMoveDrag]);

  const handleMoveLostPointerCapture = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = resizeDragRef.current ?? moveDragRef.current ?? monthMoveDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const expectedDrag = drag;
    if (lostPointerCaptureFrameRef.current !== null) window.cancelAnimationFrame(lostPointerCaptureFrameRef.current);
    lostPointerCaptureFrameRef.current = window.requestAnimationFrame(() => {
      lostPointerCaptureFrameRef.current = null;
      const currentDrag = resizeDragRef.current ?? moveDragRef.current ?? monthMoveDragRef.current;
      if (currentDrag !== expectedDrag || currentDrag.pointerId !== event.pointerId) return;
      if (currentDrag.moved) armMoveClickSuppression(currentDrag.sourceElement);
      clearMoveDrag();
    });
  }, [armMoveClickSuppression, clearMoveDrag]);

  const beginResizeDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>, displayEvent: DisplayEvent, day: string, edge: ResizeEdge) => {
    clearMoveClickSuppression();
    if (view === "month" || event.pointerType !== "mouse" || event.button !== 0 || displayEvent.isProposal || !canResizeAppointment(displayEvent.appointment, day, edge)) return;
    const track = event.currentTarget.closest<HTMLElement>("[data-calendar-day-track]");
    if (!track?.dataset.calendarDay || track.dataset.calendarDay !== day) return;
    event.preventDefault();
    event.stopPropagation();
    resizeDragRef.current = {
      appointment: displayEvent.appointment,
      sourceElement: event.currentTarget,
      pointerId: event.pointerId,
      edge,
      day,
      originalStart: displayEvent.appointment.start,
      originalEnd: displayEvent.appointment.end,
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      originScrollTop: timeScrollRef.current?.scrollTop ?? 0,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      previewCandidate: null,
      previewTargetDay: day,
      moved: false,
      invalidated: false,
    };
    setHoveredSlot(null);
    setActiveSelection(null);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [clearMoveClickSuppression, view]);

  const moveResizePointer = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    const target = resolveMoveTarget(event.clientX, event.clientY);
    if (!target || target.day !== drag.day) {
      if (drag.moved) {
        drag.invalidated = true;
        setMovePreview(null);
      }
      return;
    }
    if (drag.invalidated) return;
    const moved = drag.moved || Math.hypot(event.clientX - drag.pointerStartX, event.clientY - drag.pointerStartY) >= 6;
    drag.moved = moved;
    if (!moved) return;
    const candidate = candidateForResize(target, drag);
    event.preventDefault();
    event.stopPropagation();
    if (!candidate || (candidate.start === drag.originalStart && candidate.end === drag.originalEnd)) {
      drag.previewCandidate = null;
      drag.previewTargetDay = target.day;
      setMovePreview(null);
      return;
    }
    drag.previewCandidate = candidate;
    drag.previewTargetDay = target.day;
    const targetDataReady = isDayReady(candidate.start.slice(0, 10));
    const targetConflict = targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, conflictAppointments);
    setMovePreview({ appointmentId: drag.appointment.id, isResize: true, ...candidate, targetDataReady, targetConflict });
  }, [candidateForResize, conflictAppointments, isDayReady, resolveMoveTarget]);

  const beginMonthMoveDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>, displayEvent: DisplayEvent) => {
    clearMoveClickSuppression();
    if (view !== "month" || event.pointerType !== "mouse" || event.button !== 0 || displayEvent.isProposal || !canMoveAppointment(displayEvent.appointment)) return;
    const cell = event.currentTarget.closest<HTMLElement>("[data-calendar-month-cell]");
    if (!cell?.dataset.calendarDay) return;
    event.stopPropagation();
    monthMoveDragRef.current = {
      appointment: displayEvent.appointment,
      sourceElement: event.currentTarget,
      pointerId: event.pointerId,
      originalStart: displayEvent.appointment.start,
      originalEnd: displayEvent.appointment.end,
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      originScrollTop: monthScrollRef.current?.scrollTop ?? 0,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      previewDay: cursor,
      monthSwitchDirection: null,
      monthSwitchCompleted: false,
      moved: false,
      invalidated: false,
    };
    setHoveredSlot(null);
    setPreviewDay(cursor);
    setIsMoveDragging(false);
    monthScrollRef.current?.setPointerCapture?.(event.pointerId);
  }, [clearMoveClickSuppression, cursor, view]);

  const moveMonthAppointmentPointer = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = monthMoveDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    const moved = drag.moved || Math.hypot(event.clientX - drag.pointerStartX, event.clientY - drag.pointerStartY) >= MIN_DRAG_DISTANCE_PX;
    drag.moved = moved;
    setIsMoveDragging(moved);
    if (!moved) {
      clearMonthSwitchTarget();
      return;
    }
    const inMonthSwitchEdge = updateMonthSwitchTarget(event.clientX, event.clientY, drag);
    updateMonthAutoScroll(event.clientX, event.clientY, drag);
    const target = resolveMonthDragTarget(drag, event.clientX, event.clientY);
    if (!target) {
      if (inMonthSwitchEdge) {
        event.preventDefault();
        event.stopPropagation();
        setMovePreview(null);
        return;
      }
      if (drag.moved) {
        drag.invalidated = true;
        setMovePreview(null);
      }
      return;
    }
    if (drag.invalidated) return;
    event.preventDefault();
    event.stopPropagation();
    updateMonthMovePreview(drag, target);
  }, [clearMonthSwitchTarget, resolveMonthDragTarget, setIsMoveDragging, updateMonthAutoScroll, updateMonthMovePreview, updateMonthSwitchTarget]);

  useEffect(() => {
    const drag = monthMoveDragRef.current;
    if (!drag || !drag.moved || drag.invalidated) return;
    updateMonthMovePreview(drag, resolveMonthDragTarget(drag, drag.lastClientX, drag.lastClientY));
  }, [activeMonthCursor, previewDataStatus, resolveMonthDragTarget, updateMonthMovePreview]);

  const beginMoveDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>, displayEvent: DisplayEvent) => {
    clearMoveClickSuppression();
    if (view === "month" || event.pointerType !== "mouse" || event.button !== 0 || displayEvent.isProposal || !canMoveAppointment(displayEvent.appointment)) return;
    const track = event.currentTarget.closest<HTMLElement>("[data-calendar-day-track]");
    const day = track?.dataset.calendarDay;
    if (!track || !day) return;
    event.stopPropagation();
    const originalStartEpoch = wallEpoch(displayEvent.appointment.start);
    const originalEndEpoch = wallEpoch(displayEvent.appointment.end);
    const pressMinutes = preciseMinuteFromPoint(track, event.clientY);
    const pressEpoch = dayEpoch(day) + pressMinutes * 60_000;
    const durationMinutes = (originalEndEpoch - originalStartEpoch) / 60_000;
    if (!Number.isFinite(originalStartEpoch) || !Number.isFinite(originalEndEpoch) || durationMinutes <= 0) return;
    moveDragRef.current = {
      appointment: displayEvent.appointment,
      sourceElement: event.currentTarget,
      pointerId: event.pointerId,
      originalStart: displayEvent.appointment.start,
      originalEnd: displayEvent.appointment.end,
      originDay: day,
      previewDay: day,
      originScrollTop: timeScrollRef.current?.scrollTop ?? 0,
      pressOffsetMinutes: Math.max(0, Math.min(durationMinutes, (pressEpoch - originalStartEpoch) / 60_000)),
      pointerStartX: event.clientX,
      pointerStartY: event.clientY,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      previewCandidate: null,
      previewTargetDay: day,
      moved: false,
      invalidated: false,
      weekSwitchCompleted: false,
    };
    setHoveredSlot(null);
    setIsMoveDragging(false);
    setIsWeekSwitchCompleted(false);
    setPreviewDay(day);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [clearMoveClickSuppression, preciseMinuteFromPoint, view]);

  const updateMovePreview = useCallback((drag: MoveDragState, clientX: number, clientY: number): MovePreview | null => {
    const target = resolveMoveTarget(clientX, clientY);
    const candidate = !drag.invalidated && target ? candidateForMove(target, drag) : null;
    if (!candidate || (candidate.start === drag.originalStart && candidate.end === drag.originalEnd)) {
      drag.previewCandidate = null;
      drag.previewTargetDay = target?.day ?? null;
      setMovePreview(null);
      return null;
    }
    drag.previewCandidate = candidate;
    drag.previewTargetDay = target?.day ?? candidate.start.slice(0, 10);
    const targetDay = candidate.start.slice(0, 10);
    const targetDataReady = isDayReady(targetDay);
    const targetConflict = targetDataReady && hasAppointmentConflict(candidate, drag.appointment.id, conflictAppointments);
    const preview = { appointmentId: drag.appointment.id, isResize: false, ...candidate, targetDataReady, targetConflict };
    setMovePreview(preview);
    return preview;
  }, [candidateForMove, conflictAppointments, isDayReady, resolveMoveTarget]);

  const runAutoScroll = useCallback(() => {
    const drag = moveDragRef.current;
    const pointer = autoScrollPointerRef.current;
    const scroller = timeScrollRef.current;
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
    updateMovePreview(drag, pointer.clientX, pointer.clientY);
    autoScrollFrameRef.current = window.requestAnimationFrame(() => autoScrollTickRef.current());
  }, [updateMovePreview]);

  useEffect(() => {
    autoScrollTickRef.current = runAutoScroll;
  }, [runAutoScroll]);

  const updateAutoScroll = useCallback((clientX: number, clientY: number, drag: MoveDragState) => {
    const scroller = timeScrollRef.current;
    if (!scroller || !drag.moved || drag.invalidated) {
      stopAutoScroll();
      return;
    }
    autoScrollPointerRef.current = { clientX, clientY };
    const rect = scroller.getBoundingClientRect();
    const direction: -1 | 0 | 1 = clientY <= rect.top + AUTO_SCROLL_EDGE_PX
      ? -1
      : clientY >= rect.bottom - AUTO_SCROLL_EDGE_PX ? 1 : 0;
    if (!direction) {
      stopAutoScroll();
      return;
    }
    autoScrollDirectionRef.current = direction;
    if (autoScrollFrameRef.current === null) autoScrollFrameRef.current = window.requestAnimationFrame(() => autoScrollTickRef.current());
  }, [stopAutoScroll]);

  const updateDaySwitchTarget = useCallback((clientX: number, clientY: number, drag: MoveDragState) => {
    if ((view !== "day" && view !== "week") || !drag.moved || drag.invalidated) {
      clearDaySwitchTarget();
      return false;
    }
    const scroller = timeScrollRef.current;
    if (!scroller) return false;
    const rect = scroller.getBoundingClientRect();
    if (clientY < rect.top || clientY > rect.bottom) {
      clearDaySwitchTarget();
      return false;
    }
    const direction: "previous" | "next" | null = clientX <= rect.left + DAY_SWITCH_EDGE_PX
      ? "previous"
      : clientX >= rect.right - DAY_SWITCH_EDGE_PX ? "next" : null;
    if (!direction) {
      if (view === "week" && drag.weekSwitchCompleted) return false;
      clearDaySwitchTarget();
      return false;
    }
    if (view === "week" && drag.weekSwitchCompleted) return true;
    const current = daySwitchRef.current;
    if (current.direction === direction && current.triggered) return true;
    if (current.direction === direction && current.timer !== null) return true;
    clearDaySwitchTarget();
    setDaySwitchDirection(direction);
    daySwitchRef.current = {
      direction,
      timer: window.setTimeout(() => {
        const activeDrag = moveDragRef.current;
        if (!activeDrag || activeDrag !== drag || activeDrag.invalidated || !activeDrag.moved) return;
        const nextPreviewDay = view === "week"
          ? addWallDay(direction === "next" ? days[days.length - 1] : days[0], direction === "next" ? 1 : -1)
          : addWallDay(activeDrag.previewDay, direction === "next" ? 1 : -1);
        activeDrag.previewDay = nextPreviewDay;
        if (view === "week") {
          activeDrag.weekSwitchCompleted = true;
          setIsWeekSwitchCompleted(true);
        }
        setPreviewDay(nextPreviewDay);
        onPreviewCursorChange?.(nextPreviewDay);
        daySwitchRef.current = { direction, timer: null, triggered: true };
      }, DAY_SWITCH_DWELL_MS),
      triggered: false,
    };
    return true;
  }, [clearDaySwitchTarget, days, onPreviewCursorChange, view]);

  const moveAppointmentPointer = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    const moved = drag.moved || Math.hypot(event.clientX - drag.pointerStartX, event.clientY - drag.pointerStartY) >= MIN_DRAG_DISTANCE_PX;
    drag.moved = moved;
    setIsMoveDragging(moved);
    if (!moved) {
      stopAutoScroll();
      clearDaySwitchTarget();
      return;
    }
    const inDaySwitchEdge = updateDaySwitchTarget(event.clientX, event.clientY, drag);
    const target = resolveMoveTarget(event.clientX, event.clientY);
    if (!target) {
      if (inDaySwitchEdge) {
        stopAutoScroll();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (drag.moved) {
        drag.invalidated = true;
        setMovePreview(null);
      }
      stopAutoScroll();
      clearDaySwitchTarget();
      return;
    }
    if (drag.invalidated) return;
    updateAutoScroll(event.clientX, event.clientY, drag);
    event.preventDefault();
    event.stopPropagation();
    updateMovePreview(drag, event.clientX, event.clientY);
  }, [clearDaySwitchTarget, resolveMoveTarget, stopAutoScroll, updateAutoScroll, updateDaySwitchTarget, updateMovePreview]);

  useEffect(() => {
    const drag = moveDragRef.current;
    if (!drag || !drag.moved || drag.invalidated) return;
    updateMovePreview(drag, drag.lastClientX, drag.lastClientY);
  }, [previewDay, renderDaysKey, updateMovePreview]);

  const handleAppointmentPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, displayEvent: DisplayEvent, day: string) => {
    const edge = resizeEdgeFromPointer(event);
    if (edge) {
      beginResizeDrag(event, displayEvent, day, edge);
      return;
    }
    beginMoveDrag(event, displayEvent);
  }, [beginMoveDrag, beginResizeDrag]);

  const handleAppointmentPointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeDragRef.current) {
      moveResizePointer(event);
      return;
    }
    moveAppointmentPointer(event);
  }, [moveAppointmentPointer, moveResizePointer]);

  const finishAppointmentDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeDragRef.current) {
      finishResizeDrag(event);
      return;
    }
    finishMoveDrag(event);
  }, [finishMoveDrag, finishResizeDrag]);

  const cancelAppointmentDrag = useCallback(() => {
    if (resizeDragRef.current) {
      cancelResizeDrag();
      return;
    }
    cancelMoveDrag();
  }, [cancelMoveDrag, cancelResizeDrag]);

  const beginDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>, day: string) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (isAppointmentTarget(event.target)) {
      setHoveredSlot(null);
      return;
    }
    event.preventDefault();
    const anchorMinutes = minuteFromPoint(event.currentTarget, event.clientY);
    dragRef.current = { day, pointerId: event.pointerId, anchorMinutes, currentMinutes: anchorMinutes, moved: false };
    setHoveredSlot(null);
    setActiveSelection({ day, startMinutes: anchorMinutes, endMinutes: Math.min(MINUTES_PER_DAY, anchorMinutes + CLICK_DURATION_MINUTES) });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [minuteFromPoint]);

  const movePointer = useCallback((event: ReactPointerEvent<HTMLDivElement>, day: string) => {
    const drag = dragRef.current;
    if (!drag) {
      if (event.pointerType !== "mouse") return;
      if (isAppointmentTarget(event.target)) {
        setHoveredSlot(null);
        return;
      }
      setHoveredSlot({ day, startMinutes: minuteFromPoint(event.currentTarget, event.clientY), view, cursor, daysKey });
      return;
    }
    if (drag.pointerId !== event.pointerId) return;
    const currentMinutes = minuteFromPoint(event.currentTarget, event.clientY);
    const moved = drag.moved || Math.abs(currentMinutes - drag.anchorMinutes) >= SLOT_MINUTES;
    drag.currentMinutes = currentMinutes;
    drag.moved = moved;
    const selection = moved
      ? selectionForDrag(drag.anchorMinutes, currentMinutes)
      : { startMinutes: drag.anchorMinutes, endMinutes: Math.min(MINUTES_PER_DAY, drag.anchorMinutes + CLICK_DURATION_MINUTES) };
    setActiveSelection({ day: drag.day, ...selection });
  }, [cursor, daysKey, minuteFromPoint, view]);

  const clearHover = useCallback(() => {
    setHoveredSlot(null);
  }, []);

  const clearHoverOnAppointment = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && isAppointmentTarget(event.target)) setHoveredSlot(null);
  }, []);

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const currentMinutes = minuteFromPoint(event.currentTarget, event.clientY);
    const selection = drag.moved
      ? selectionForDrag(drag.anchorMinutes, currentMinutes)
      : { startMinutes: drag.anchorMinutes, endMinutes: Math.min(MINUTES_PER_DAY, drag.anchorMinutes + CLICK_DURATION_MINUTES) };
    clearDrag();
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may release capture automatically after a cancelled pointer.
    }
    emitSelection(drag.day, selection.startMinutes, selection.endMinutes);
  }, [clearDrag, emitSelection, minuteFromPoint]);

  const cancelDrag = useCallback(() => {
    if (dragRef.current) clearDrag();
  }, [clearDrag]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (resizeDragRef.current || moveDragRef.current || monthMoveDragRef.current) {
        const drag = resizeDragRef.current ?? moveDragRef.current ?? monthMoveDragRef.current;
        if (drag) armMoveClickSuppression(drag.sourceElement);
        clearMoveDrag();
      }
      else if (dragRef.current) clearDrag();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [armMoveClickSuppression, clearDrag, clearMoveDrag]);

  useEffect(() => {
    const handleWindowBlur = () => {
      clearDrag();
      clearMoveDrag();
      clearMoveClickSuppression();
    };
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [clearDrag, clearMoveClickSuppression, clearMoveDrag]);

  useEffect(() => () => {
    stopAutoScroll();
    stopMonthAutoScroll();
    clearDaySwitchTarget();
    clearMonthSwitchTarget();
  }, [clearDaySwitchTarget, clearMonthSwitchTarget, stopAutoScroll, stopMonthAutoScroll]);

  useEffect(() => {
    if (view === "month") return undefined;
    const frame = window.requestAnimationFrame(() => {
      const scroller = timeScrollRef.current;
      const marker = dayStartMarkerRef.current;
      if (!scroller || !marker) return;
      scroller.scrollTop = Math.max(0, marker.offsetTop - scroller.clientHeight * 0.1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [daysKey, view]);

  const handleTrackKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, day: string) => {
    const current = keyboardMinutesRef.current.get(day) ?? WORKING_HOURS.start;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const direction = event.key === "ArrowUp" ? -SLOT_MINUTES : SLOT_MINUTES;
      keyboardMinutesRef.current.set(day, Math.max(0, Math.min(MINUTES_PER_DAY - SLOT_MINUTES, current + direction)));
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    emitSelection(day, current, Math.min(MINUTES_PER_DAY, current + CLICK_DURATION_MINUTES));
  }, [emitSelection]);

  const handleMonthCellKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, day: string) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    emitSelection(day, 9 * MINUTES_PER_HOUR, 10 * MINUTES_PER_HOUR);
  }, [emitSelection]);

  const renderEvent = (event: DisplayEvent, day: string) => {
    const eventStyle = {
      top: `${event.segment.top * 100}%`,
      height: `${event.segment.height * 100}%`,
    } as CSSProperties;
    const title = event.isProposal ? `${text.proposal} · ${event.label}` : event.label;
    const ariaLabel = `${title} ${getTimeRange(event)}`;
    const isMoveSource = movePreview?.appointmentId === event.appointment.id;
    const isResizeSource = !event.isProposal
      && isMoveSource
      && movePreview?.isResize;
    const isCompact = event.segment.endMinutes - event.segment.startMinutes <= 30;
    const showTooltipAbove = event.segment.top > 0.7;
    const className = [
      styles.appointment,
      isCompact ? styles.appointmentCompact : "",
      showTooltipAbove ? styles.appointmentTooltipAbove : "",
      event.isProposal ? styles.appointmentProposal : "",
      event.isPast ? styles.appointmentPast : "",
      canMoveAppointment(event.appointment) && !event.isProposal ? styles.appointmentMovable : "",
      isMoveSource ? styles.appointmentMoveSource : "",
      isResizeSource ? styles.appointmentResizeSource : "",
    ].filter(Boolean).join(" ");

    return (
      <button
        key={event.key}
        type="button"
        className={className}
        style={eventStyle}
        data-calendar-appointment="true"
        data-calendar-appointment-id={event.appointment.id}
        data-calendar-summary={ariaLabel}
        aria-label={ariaLabel}
        onPointerDown={(pointerEvent) => handleAppointmentPointerDown(pointerEvent, event, day)}
        onPointerMove={handleAppointmentPointerMove}
        onPointerUp={finishAppointmentDrag}
        onPointerCancel={cancelAppointmentDrag}
        onLostPointerCapture={handleMoveLostPointerCapture}
        onKeyDown={clearMoveClickSuppression}
        onClick={(clickEvent) => {
          clickEvent.stopPropagation();
          if (consumeMoveClickSuppression(clickEvent.currentTarget)) return;
          onOpen(event.appointment);
        }}
      >
        {canResizeAppointment(event.appointment, day, "start") ? <span className={`${styles.appointmentResizeHandle} ${styles.appointmentResizeHandleStart}`} data-calendar-resize-edge="start" title={text.resizeStart} aria-hidden="true" /> : null}
        {canResizeAppointment(event.appointment, day, "end") ? <span className={`${styles.appointmentResizeHandle} ${styles.appointmentResizeHandleEnd}`} data-calendar-resize-edge="end" title={text.resizeEnd} aria-hidden="true" /> : null}
        <span className={styles.appointmentTime}>{getTimeRange(event)}</span>
        <span className={styles.appointmentLabel}>{title}</span>
        {event.isOverdue ? <span className={styles.overdueBadge}>{text.overdue}</span> : null}
      </button>
    );
  };

  const renderTimeColumn = (day: string) => {
    const dayReady = isDayReady(day);
    const events = dayReady ? eventsByDay.get(day) ?? [] : [];
    const selection = activeSelection?.day === day ? activeSelection : null;
    const hover = hoveredSlot?.day === day && hoveredSlot.view === view && hoveredSlot.cursor === cursor && hoveredSlot.daysKey === daysKey ? hoveredSlot : null;
    const isToday = day === now.date;
    const isDayPreviewTarget = view !== "day" || day === activePreviewDay;
    const preserveOrigin = view === "day" && isMoveDragging && activePreviewDay !== baseDay && day === baseDay;
    const trackStyle = { "--calendar-working-start": `${(WORKING_HOURS.start / MINUTES_PER_DAY) * 100}%`, "--calendar-working-height": `${((WORKING_HOURS.end - WORKING_HOURS.start) / MINUTES_PER_DAY) * 100}%` } as CSSProperties;

    return (
      <div key={day} className={`${styles.dayColumn} ${isToday ? styles.dayColumnToday : ""} ${preserveOrigin ? styles.dayViewOriginColumn : ""} ${hideWeekOriginVisuals ? styles.weekViewOriginColumn : ""}`}>
        <div
          className={styles.dayTrack}
          style={trackStyle}
          data-bd-button-surface="editor"
          data-calendar-day-track="true"
          data-calendar-day={day}
          data-calendar-active-track={isDayPreviewTarget ? "true" : "false"}
          role="button"
          tabIndex={0}
          aria-label={`${text.selectTime}: ${formatDay(day, locale)}`}
          onPointerDown={(event) => beginDrag(event, day)}
          onPointerMove={(event) => movePointer(event, day)}
          onPointerUp={finishDrag}
          onPointerCancel={cancelDrag}
          onPointerOver={clearHoverOnAppointment}
          onPointerLeave={clearHover}
          onKeyDown={(event) => handleTrackKeyDown(event, day)}
        >
          <span className={styles.dayTrackGrid} aria-hidden="true" />
          {hover && !selection ? (
            <span
              className={styles.hoverPreview}
              style={{ "--calendar-hover-top": `${(hover.startMinutes / MINUTES_PER_DAY) * 100}%` } as CSSProperties}
              aria-hidden="true"
            >
              <span className={styles.hoverTime}>{minutesToTime(hover.startMinutes)}</span>
            </span>
          ) : null}
          {selection ? <span className={styles.selectionPreview} style={{ top: `${(selection.startMinutes / MINUTES_PER_DAY) * 100}%`, height: `${((selection.endMinutes - selection.startMinutes) / MINUTES_PER_DAY) * 100}%` }} aria-hidden="true" /> : null}
          {movePreview ? (() => {
            const previewSegment = segmentForDate(movePreview.start, movePreview.end, day);
            if (!previewSegment) return null;
            return <span className={`${styles.movePreview} ${movePreview.isResize ? styles.movePreviewResize : ""}`} style={{ top: `${previewSegment.top * 100}%`, height: `${previewSegment.height * 100}%` }} title={`${movePreview.start}–${movePreview.end}`} aria-hidden="true"><span className={styles.movePreviewTime}>{minutesToTime(previewSegment.startMinutes)}–{minutesToTime(previewSegment.endMinutes)} · {formatPreviewDuration(movePreview.start, movePreview.end, locale)}</span></span>;
          })() : null}
          {!dayReady ? <div className={styles.dayDataStatus} role="status">{text.targetUnavailable}</div> : null}
          {isToday ? <span className={styles.currentTimeLine} style={{ top: `${(now.minutes / MINUTES_PER_DAY) * 100}%` }} aria-hidden="true"><span className={styles.currentTimeDot} /></span> : null}
          {events.map((event) => renderEvent(event, day))}
        </div>
      </div>
    );
  };

  if (view === "month") {
    return (
      <div ref={monthScrollRef} className={`${styles.calendarScroll} ${styles.monthCalendarScroll}`} data-calendar-month-scroll="true" onPointerMove={moveMonthAppointmentPointer} onPointerUp={finishMonthMoveDrag} onPointerCancel={cancelMonthMoveDrag} onLostPointerCapture={handleMoveLostPointerCapture}>
        {isMoveDragging ? <div className={styles.monthSwitchTargets} aria-hidden="true">
          <span className={`${styles.monthSwitchTarget} ${monthSwitchDirection === "previous" ? styles.monthSwitchTargetActive : ""}`}>{text.previousMonth}</span>
          <span className={`${styles.monthSwitchTarget} ${monthSwitchDirection === "next" ? styles.monthSwitchTargetActive : ""}`}>{text.nextMonth}</span>
        </div> : null}
        {isMoveDragging && monthPreviewing && previewDataStatus === "loading" && !movePreview ? <div className={styles.monthMoveStatus} role="status">{text.targetLoading}</div> : null}
        {isMoveDragging && movePreview ? <div className={styles.monthMoveStatus} role="status">
          <strong>{formatMonthDay(movePreview.start.slice(0, 10), locale)} {movePreview.start.slice(11, 16)}–{movePreview.end.slice(11, 16)} · {formatPreviewDuration(movePreview.start, movePreview.end, locale)}</strong>
          <span>{movePreview.targetDataReady ? movePreview.targetConflict ? text.targetConflict : text.targetAvailable : text.targetUnavailable}</span>
        </div> : null}
        <div className={`${styles.monthGrid} ${monthPreviewing ? styles.monthGridPreview : ""}`} data-calendar-month-grid="true" data-calendar-month-preview={monthPreviewing ? "true" : "false"}>
          {monthRenderDays.map((day) => {
            const inMonth = day.slice(0, 7) === activeMonthCursor.slice(0, 7);
            const dayEvents = eventsByDay.get(day) ?? [];
            const expanded = expandedMonthDays.has(day);
            const visibleEvents = expanded ? dayEvents : dayEvents.slice(0, 3);
            const remaining = Math.max(0, dayEvents.length - visibleEvents.length);
            const canCollapse = expanded && dayEvents.length > 3;
            const monthMoveTarget = movePreview?.start.slice(0, 10) === day ? movePreview : null;
            return (
              <div
                key={day}
                className={`${styles.monthCell} ${inMonth ? "" : styles.monthCellMuted} ${day === now.date ? styles.monthCellToday : ""} ${monthMoveTarget ? styles.monthCellMoveTarget : ""}`}
                data-calendar-month-cell="true"
                data-calendar-day={day}
                role="button"
                tabIndex={0}
                aria-label={`${text.createOn}: ${formatMonthDay(day, locale)}`}
                onPointerDown={() => clearMoveClickSuppression()}
                onClick={(event) => {
                  if (suppressMoveClickRef.current) {
                    clearMoveClickSuppression();
                    return;
                  }
                  if (isAppointmentTarget(event.target)) return;
                  emitSelection(day, 9 * MINUTES_PER_HOUR, 10 * MINUTES_PER_HOUR);
                }}
                onKeyDown={(event) => handleMonthCellKeyDown(event, day)}
              >
                <div className={styles.monthCellHeader}>
                  <span className={styles.monthDayNumber}>{Number(day.slice(8, 10))}</span>
                  <span className={styles.monthDayLabel}>{formatMonthDay(day, locale)}</span>
                </div>
                {monthMoveTarget ? <span className={styles.monthMovePreview} aria-hidden="true"><span className={styles.monthMovePreviewTime}>{monthMoveTarget.start.slice(11, 16)}–{monthMoveTarget.end.slice(11, 16)}</span></span> : null}
                <div className={`${styles.monthItems} ${expanded ? styles.monthItemsExpanded : ""}`}>
                  {visibleEvents.map((event) => (
                    <button
                      key={event.key}
                      type="button"
                      className={`${styles.monthItem} ${canMoveAppointment(event.appointment) && !event.isProposal ? styles.monthItemMovable : ""} ${event.isProposal ? styles.monthItemProposal : ""} ${event.isPast ? styles.monthItemPast : ""} ${movePreview?.appointmentId === event.appointment.id ? styles.monthItemMoveSource : ""}`}
                      data-calendar-appointment="true"
                      data-calendar-appointment-id={event.appointment.id}
                      title={`${event.isProposal ? `${text.proposal} · ` : ""}${event.label} ${getTimeRange(event)}`}
                      onPointerDown={(pointerEvent) => beginMonthMoveDrag(pointerEvent, event)}
                      onKeyDown={clearMoveClickSuppression}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        if (consumeMoveClickSuppression(clickEvent.currentTarget)) return;
                        onOpen(event.appointment);
                      }}
                    >
                      <span>{minutesToTime(event.segment.startMinutes)} {event.isProposal ? `${text.proposal} · ` : ""}{event.label}</span>
                      {event.isOverdue ? <span className={styles.monthOverdueBadge}>{text.overdue}</span> : null}
                    </button>
                  ))}
                  {remaining > 0 || canCollapse ? (
                    <button
                      type="button"
                      className={styles.monthMore}
                      aria-expanded={expanded}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        setExpandedMonthDays((current) => {
                          const next = new Set(current);
                          if (next.has(day)) next.delete(day);
                          else next.add(day);
                          return next;
                        });
                      }}
                    >
                      {expanded ? text.collapse : `+${remaining} ${text.more}`}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={timeScrollRef} className={`${styles.calendarScroll} ${styles.timeCalendarScroll}`} data-calendar-time-scroll="true" onScroll={clearHover}>
      {(view === "day" || view === "week") && isMoveDragging ? <div className={styles.daySwitchTargets} aria-hidden="true">
        <span className={`${styles.daySwitchTarget} ${daySwitchDirection === "previous" ? styles.daySwitchTargetActive : ""}`}>{view === "week" ? text.previousWeek : text.previousDay}</span>
        <span className={`${styles.daySwitchTarget} ${daySwitchDirection === "next" ? styles.daySwitchTargetActive : ""}`}>{view === "week" ? text.nextWeek : text.nextDay}</span>
      </div> : null}
      {(view === "day" || view === "week") && movePreview ? <div className={styles.moveStatus} role="status">
        <strong>{formatDay(movePreview.start.slice(0, 10), locale)} {movePreview.start.slice(11, 16)}–{movePreview.end.slice(11, 16)} · {formatPreviewDuration(movePreview.start, movePreview.end, locale)}</strong>
        <span>{movePreview.targetDataReady ? movePreview.targetConflict ? text.targetConflict : text.targetAvailable : text.targetUnavailable}</span>
      </div> : null}
      <div className={styles.timeGrid} style={{ "--calendar-day-count": days.length } as CSSProperties}>
        <div className={styles.gridCorner} aria-hidden="true" />
        {days.map((day) => (
          <div key={`header-${day}`} className={`${styles.dayHeader} ${day === now.date ? styles.dayHeaderToday : ""} ${hideWeekOriginVisuals ? styles.weekViewOriginHeader : ""}`}>
            <strong>{formatDay(day, locale)}</strong>
            <span>{eventsByDay.get(day)?.length ?? 0}{text.count}</span>
          </div>
        ))}
        <div className={styles.timeRail} aria-hidden="true">
          <span ref={dayStartMarkerRef} className={styles.dayStartMarker} />
          {Array.from({ length: 24 }, (_, hour) => <span key={hour} className={styles.timeLabel}>{String(hour).padStart(2, "0")}:00</span>)}
        </div>
        {days.map(renderTimeColumn)}
        {renderAdjacentPreview && view === "week" ? (
          <div className={styles.weekPreviewOverlay} data-calendar-week-preview="true" aria-hidden="true">
            <div className={styles.weekPreviewHeader}>
              {previewWeekDays.map((day) => <div key={`preview-header-${day}`} className={`${styles.dayHeader} ${day === now.date ? styles.dayHeaderToday : ""}`} data-calendar-day={day}><strong>{formatDay(day, locale)}</strong><span>{eventsByDay.get(day)?.length ?? 0}{text.count}</span></div>)}
            </div>
            <div className={styles.weekPreviewBody}>{previewWeekDays.map(renderTimeColumn)}</div>
          </div>
        ) : renderAdjacentPreview ? <div className={styles.dayPreviewOverlay} aria-hidden="true">{renderTimeColumn(activePreviewDay)}</div> : null}
      </div>
    </div>
  );
}
