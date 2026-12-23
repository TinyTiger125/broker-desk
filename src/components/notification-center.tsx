"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "@/lib/locale";
import {
  isInternalHref,
  resolveBrokerDeskNotificationHref,
  requestBrokerDeskNotificationNavigation,
  subscribeToBrokerDeskNotificationClears,
  subscribeToBrokerDeskPendingResults,
  subscribeToBrokerDeskNotifications,
  toBrokerDeskNotificationRecord,
  type BrokerDeskNotificationEvent,
  type BrokerDeskNotificationRecord,
  type BrokerDeskPendingResultsSnapshot,
} from "@/components/notification-events";
import {
  requestCalendarNotificationSnapshot,
  SNAPSHOT_REQUEST_TIMEOUT_MS,
} from "./notification-center-load";
import styles from "./notification-center.module.css";

const MAX_RECORDS = 50;
const TOAST_DURATION_MS = 3000;
const BELL_MOTION_DURATION_MS = 420;
const ATTENTION_COLLAPSE_DURATION_MS = 160;

type RuntimeAction = { onRetry?: () => void };
type ToastState = { record: BrokerDeskNotificationRecord; remainingMs: number; scopeKey: string };
type NotificationModuleStatus = "enabled" | "disabled" | "unknown";
type SnapshotLoadState = "loading" | "ready" | "error";

function copyFor(locale: Locale) {
  if (locale === "zh") {
    return {
      label: "通知中心",
      attention: "需处理",
      recent: "消息",
      emptyRecent: "暂无消息记录",
      loading: "正在加载通知…",
      markAll: "全部标为已读",
      unread: "未读",
      open: "查看",
      retry: "重试",
      close: "关闭",
      saved: "保存成功",
      unavailable: "通知暂时不可用，请稍后重试。",
      viewAppointment: "查看预约",
      error: "错误",
      reminder: "提醒",
      actionable: "需要确认",
      success: "消息",
      calendar: "预约",
      resultAction: "录入结果",
    };
  }
  if (locale === "ko") {
    return {
      label: "알림 센터",
      attention: "처리 필요",
      recent: "메시지",
      emptyRecent: "메시지 기록이 없습니다",
      loading: "알림을 불러오는 중…",
      markAll: "모두 읽음으로 표시",
      unread: "읽지 않음",
      open: "열기",
      retry: "다시 시도",
      close: "닫기",
      saved: "저장했습니다.",
      unavailable: "알림을 일시적으로 불러올 수 없습니다. 잠시 후 다시 시도하세요.",
      viewAppointment: "일정 보기",
      error: "오류",
      reminder: "알림",
      actionable: "확인 필요",
      success: "메시지",
      calendar: "일정",
      resultAction: "결과 입력",
    };
  }
  return {
    label: "通知センター",
    attention: "要対応",
    recent: "お知らせ",
    emptyRecent: "お知らせの履歴はありません",
    loading: "通知を読み込んでいます…",
    markAll: "お知らせをすべて既読にする",
    unread: "未読",
    open: "開く",
    retry: "再試行",
    close: "閉じる",
    saved: "保存しました。",
    unavailable: "通知を一時的に読み込めません。しばらくしてから再試行してください。",
    viewAppointment: "予定を見る",
    error: "エラー",
    reminder: "リマインダー",
    actionable: "要確認",
    success: "お知らせ",
    calendar: "予定",
    resultAction: "結果を入力",
  };
}

function persistedMessage(locale: Locale, record: BrokerDeskNotificationRecord): string {
  const copy = copyFor(locale);
  if (record.source === "pending-result") return locale === "ja" ? "終了した予定の結果を入力してください。" : locale === "ko" ? "종료된 일정의 결과를 입력하세요." : "请录入已结束预约的结果。";
  if (record.actorName?.trim()) {
    const actor = record.actorName.trim();
    return locale === "ja" ? `${actor}さんが予定の日時を変更しました。` : locale === "ko" ? `${actor}님이 일정 시간을 변경했습니다.` : `${actor} 修改了预约时间。`;
  }
  if (record.kind === "error") return locale === "ja" ? "操作に失敗しました。予定を開いて再試行してください。" : locale === "ko" ? "작업에 실패했습니다. 일정을 열어 다시 시도하세요." : "操作失败。请打开预约后重试。";
  if (record.kind === "reminder") return locale === "ja" ? "予定の時間が近づいています。" : locale === "ko" ? "일정 시간이 가까워졌습니다." : "预约时间快到了。";
  if (record.kind === "actionable") return locale === "ja" ? "対応が必要な予定があります。" : locale === "ko" ? "처리가 필요한 일정이 있습니다." : "有需要处理的预约。";
  return record.message.trim() || copy.saved;
}

function toPersistedRecord(locale: Locale, record: BrokerDeskNotificationRecord): BrokerDeskNotificationRecord {
  const copy = copyFor(locale);
  const target = record.target?.module === "calendar" && record.target.appointmentId
    ? {
        module: "calendar",
        appointmentId: record.target.appointmentId,
        date: record.target.date,
        intent: record.target.intent,
        start: record.target.start,
        end: record.target.end,
      }
    : undefined;
  return {
    ...record,
    scopeKey: record.scopeKey,
    message: persistedMessage(locale, record),
    toast: false,
    target,
    action: target ? { id: "open", label: copy.viewAppointment } : undefined,
  };
}

function notificationLabel(locale: Locale, kind: BrokerDeskNotificationRecord["kind"]) {
  const copy = copyFor(locale);
  return copy[kind];
}

function formatNotificationTime(locale: Locale, createdAt: number) {
  const language = locale === "ja" ? "ja-JP" : locale === "ko" ? "ko-KR" : "zh-CN";
  return new Intl.DateTimeFormat(language, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(createdAt);
}

function formatAppointmentSchedule(locale: Locale, target?: BrokerDeskNotificationRecord["target"]): string | null {
  if (!target || target.module !== "calendar") return null;
  const start = target.start?.trim();
  const date = (start?.slice(0, 10) || target.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const month = date.slice(5, 7);
  const day = date.slice(8, 10);
  const startTime = start && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(start) ? start.slice(11, 16) : "";
  const end = target.end?.trim();
  const endTime = end && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(end) ? end.slice(11, 16) : "";
  const range = startTime ? `${startTime}${endTime ? `–${endTime}` : ""}` : "";
  return locale === "ja"
    ? `${Number(month)}月${Number(day)}日${range ? ` ${range}` : ""}`
    : `${month}/${day}${range ? ` ${range}` : ""}`;
}

function notificationDateTime(record: BrokerDeskNotificationRecord): string {
  return record.module === "calendar" && record.target?.start
    ? record.target.start
    : new Date(record.createdAt).toISOString();
}

function upsertRecord(current: BrokerDeskNotificationRecord[], next: BrokerDeskNotificationRecord) {
  const matching = (item: BrokerDeskNotificationRecord) => item.id === next.id || Boolean(next.dedupeKey && item.dedupeKey === next.dedupeKey);
  const existing = current.find(matching);
  return [{ ...next, read: existing?.read ?? next.read }, ...current.filter((item) => !matching(item))].slice(0, MAX_RECORDS);
}

function pendingRecordsForSnapshot(locale: Locale, scopeKey: string, results: Array<{ appointmentId: string; start: string; end: string }>): BrokerDeskNotificationRecord[] {
  return results
    .filter((item) => Boolean(item.appointmentId.trim()) && /^\d{4}-\d{2}-\d{2}$/u.test(item.start.slice(0, 10)))
    .map((item): BrokerDeskNotificationRecord => {
      const target = { module: "calendar", appointmentId: item.appointmentId, date: item.start.slice(0, 10), intent: "pending-result" as const, start: item.start, end: item.end };
      return {
        id: `calendar:pending-result:${item.appointmentId}`,
        dedupeKey: `calendar:pending-result:${item.appointmentId}`,
        scopeKey,
        module: "calendar",
        moduleStatus: "enabled",
        source: "pending-result",
        kind: "actionable",
        title: locale === "ja" ? "結果入力" : locale === "ko" ? "결과 입력" : "结果录入",
        message: locale === "ja" ? "終了した予定の結果を入力してください。" : locale === "ko" ? "종료된 일정의 결과를 입력하세요." : "请录入已结束预约的结果。",
        createdAt: Date.now(),
        read: false,
        toast: false,
        target,
        action: { id: "open", label: copyFor(locale).resultAction },
      };
    });
}

function notificationIdentity(record: BrokerDeskNotificationRecord): string {
  return record.dedupeKey || record.id;
}

function NotificationIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 10a6 6 0 0 1 12 0c0 4.4 1.5 5.2 1.5 6.2h-15C4.5 15.2 6 14.4 6 10Z" />
      <path d="M10 19a2.3 2.3 0 0 0 4 0" />
    </svg>
  );
}

function StatusIcon({ kind }: { kind: BrokerDeskNotificationRecord["kind"] }) {
  if (kind === "error") {
    return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" /><path d="M12 8v5M12 16.5h.01" /></svg>;
  }
  if (kind === "reminder") {
    return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
  }
  if (kind === "actionable") {
    return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4.5v10M8.5 11l3.5 3.5 3.5-3.5M6 19.5h12" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12.2 2.3 2.3 4.7-5" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m7 7 10 10M17 7 7 17" /></svg>;
}

type NotificationCenterProps = {
  locale: Locale;
  scopeKey: string;
  moduleStatus?: NotificationModuleStatus;
  compact?: boolean;
};

function NotificationCenterRuntime({ locale, scopeKey, moduleStatus = "unknown", compact = false }: NotificationCenterProps) {
  const pathname = usePathname() ?? "/";
  const copy = copyFor(locale);
  const instanceId = useId().replace(/:/gu, "");
  const titleId = `broker-desk-notification-title-${instanceId}`;
  const attentionId = `broker-desk-notification-attention-${instanceId}`;
  const recentId = `broker-desk-notification-recent-${instanceId}`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const runtimeActionsRef = useRef(new Map<string, RuntimeAction>());
  const toastTimerRef = useRef<number | null>(null);
  const toastDeadlineRef = useRef<number | null>(null);
  const toastRemainingRef = useRef(TOAST_DURATION_MS);
  const bellMotionTimerRef = useRef<number | null>(null);
  const attentionCollapseTimersRef = useRef(new Map<string, number>());
  const restoredScopeKeyRef = useRef<string | null>(null);
  const loadStatusRef = useRef<HTMLDivElement | null>(null);
  const retryButtonRef = useRef<HTMLButtonElement | null>(null);
  const retryFocusPendingRef = useRef(false);
  const seenKeysRef = useRef(new Set<string>());
  const readMutationIdsRef = useRef(new Set<string>());
  const snapshotRequestStartedAtRef = useRef<number | null>(null);
  const snapshotLoadStateRef = useRef<SnapshotLoadState>("loading");
  const resumeRetryQueuedRef = useRef(false);
  // Server-backed records are loaded after mount. Keep the server and first client
  // render identical and do not flash a previous tenant's records.
  const [records, setRecords] = useState<BrokerDeskNotificationRecord[]>([]);
  const [restoredScopeKey, setRestoredScopeKey] = useState<string | null>(null);
  const [snapshotLoadState, setSnapshotLoadState] = useState<SnapshotLoadState>("loading");
  const [snapshotRetryToken, setSnapshotRetryToken] = useState(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const [bellMotionActive, setBellMotionActive] = useState(false);
  const [bellMotionVersion, setBellMotionVersion] = useState(0);
  const [collapsingAttention, setCollapsingAttention] = useState<BrokerDeskNotificationRecord[]>([]);

  const persist = useCallback((next: BrokerDeskNotificationRecord[]) => next, []);

  const triggerBellMotion = useCallback(() => {
    setBellMotionActive(true);
    setBellMotionVersion((value) => value + 1);
    if (bellMotionTimerRef.current !== null) window.clearTimeout(bellMotionTimerRef.current);
    bellMotionTimerRef.current = window.setTimeout(() => {
      bellMotionTimerRef.current = null;
      setBellMotionActive(false);
    }, BELL_MOTION_DURATION_MS);
  }, []);

  const beginAttentionCollapse = useCallback((removed: BrokerDeskNotificationRecord[]) => {
    const pending = removed.filter((record) => record.source === "pending-result");
    if (pending.length === 0) return;
    setCollapsingAttention((current) => {
      const currentKeys = new Set(current.map(notificationIdentity));
      return [...current, ...pending.filter((record) => !currentKeys.has(notificationIdentity(record)))];
    });
    pending.forEach((record) => {
      const identity = notificationIdentity(record);
      const previousTimer = attentionCollapseTimersRef.current.get(identity);
      if (previousTimer !== undefined) window.clearTimeout(previousTimer);
      const timer = window.setTimeout(() => {
        attentionCollapseTimersRef.current.delete(identity);
        setCollapsingAttention((current) => current.filter((item) => notificationIdentity(item) !== identity));
      }, ATTENTION_COLLAPSE_DURATION_MS);
      attentionCollapseTimersRef.current.set(identity, timer);
    });
  }, []);

  const cancelAttentionCollapse = useCallback((active: BrokerDeskNotificationRecord[]) => {
    const activeKeys = new Set(active.map(notificationIdentity));
    if (activeKeys.size === 0) return;
    activeKeys.forEach((identity) => {
      const timer = attentionCollapseTimersRef.current.get(identity);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        attentionCollapseTimersRef.current.delete(identity);
      }
    });
    setCollapsingAttention((current) => current.filter((record) => !activeKeys.has(notificationIdentity(record))));
  }, []);

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    const preserveCurrentScope = restoredScopeKeyRef.current === scopeKey;
    snapshotRequestStartedAtRef.current = Date.now();
    snapshotLoadStateRef.current = "loading";
    resumeRetryQueuedRef.current = false;
    restoredScopeKeyRef.current = null;
    attentionCollapseTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    attentionCollapseTimersRef.current.clear();
    const resetFrame = window.requestAnimationFrame(() => {
      if (disposed) return;
      setSnapshotLoadState("loading");
      if (!preserveCurrentScope) {
        setRecords([]);
        setCollapsingAttention([]);
        setRestoredScopeKey(null);
      }
    });
    runtimeActionsRef.current.clear();
    if (scopeKey === "anonymous" || moduleStatus !== "enabled") {
      const readyFrame = window.requestAnimationFrame(() => {
        if (!disposed) {
          restoredScopeKeyRef.current = scopeKey;
          setSnapshotLoadState("ready");
          setRestoredScopeKey(scopeKey);
        }
      });
      return () => {
        disposed = true;
        controller.abort();
        window.cancelAnimationFrame(resetFrame);
        window.cancelAnimationFrame(readyFrame);
      };
    }
    void requestCalendarNotificationSnapshot({ signal: controller.signal })
      .then((snapshot) => {
        if (disposed) return;
        const durableRecords = snapshot.records.map((record): BrokerDeskNotificationRecord => {
          const persisted = toPersistedRecord(locale, {
            ...record,
            scopeKey,
            module: "calendar",
            moduleStatus: "enabled",
            toast: false,
          });
          return persisted;
        });
        const pendingRecords = pendingRecordsForSnapshot(locale, scopeKey, snapshot.pendingResults);
        setRecords((current) => {
          const currentEvents = current.filter((record) => record.source !== "pending-result");
          const merged = [...durableRecords, ...currentEvents.filter((record) => !durableRecords.some((item) => item.id === record.id || item.dedupeKey === record.dedupeKey))];
          const nextRecords = [...pendingRecords, ...merged].slice(0, MAX_RECORDS);
          seenKeysRef.current = new Set(nextRecords.map(notificationIdentity));
          return nextRecords;
        });
        restoredScopeKeyRef.current = scopeKey;
        snapshotLoadStateRef.current = "ready";
        snapshotRequestStartedAtRef.current = null;
        setSnapshotLoadState("ready");
        setRestoredScopeKey(scopeKey);
      })
      .catch((error) => {
        if (disposed || (error instanceof DOMException && error.name === "AbortError")) return;
        snapshotLoadStateRef.current = "error";
        snapshotRequestStartedAtRef.current = null;
        setSnapshotLoadState("error");
        restoredScopeKeyRef.current = scopeKey;
        setRestoredScopeKey(scopeKey);
      });
    return () => {
      disposed = true;
      controller.abort();
      window.cancelAnimationFrame(resetFrame);
    };
  }, [locale, moduleStatus, scopeKey, snapshotRetryToken]);

  useEffect(() => {
    if (scopeKey === "anonymous" || moduleStatus !== "enabled") return;
    const recoverSuspendedSnapshot = () => {
      if (document.visibilityState !== "visible" || snapshotLoadStateRef.current !== "loading") return;
      const startedAt = snapshotRequestStartedAtRef.current;
      if (startedAt === null || Date.now() - startedAt < SNAPSHOT_REQUEST_TIMEOUT_MS || resumeRetryQueuedRef.current) return;
      resumeRetryQueuedRef.current = true;
      setSnapshotRetryToken((value) => value + 1);
    };
    document.addEventListener("visibilitychange", recoverSuspendedSnapshot);
    window.addEventListener("pageshow", recoverSuspendedSnapshot);
    return () => {
      document.removeEventListener("visibilitychange", recoverSuspendedSnapshot);
      window.removeEventListener("pageshow", recoverSuspendedSnapshot);
    };
  }, [moduleStatus, scopeKey]);

  useEffect(() => {
    return subscribeToBrokerDeskNotifications((event: BrokerDeskNotificationEvent) => {
      if (event.scopeKey !== scopeKey || moduleStatus !== "enabled") return;
      const parsed = toBrokerDeskNotificationRecord(event);
      if (!parsed) return;
      // Failure feedback remains actionable, but must not become a normal unread signal.
      const next = parsed.kind === "error" ? { ...parsed, read: true } : parsed;
      if (event.onRetry) runtimeActionsRef.current.set(next.id, { onRetry: event.onRetry });
      const identity = notificationIdentity(next);
      const isDuplicate = seenKeysRef.current.has(identity);
      seenKeysRef.current.add(identity);
      setRecords((current) => persist(upsertRecord(current, next)));
      if (!isDuplicate && restoredScopeKeyRef.current === scopeKey && next.source !== "pending-result" && next.read === false) {
        triggerBellMotion();
      }
      if (!isDuplicate && (next.toast || next.kind === "success")) {
        setToastPaused(false);
        toastRemainingRef.current = TOAST_DURATION_MS;
        toastDeadlineRef.current = Date.now() + TOAST_DURATION_MS;
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => {
          toastTimerRef.current = null;
          toastDeadlineRef.current = null;
          setToast(null);
        }, TOAST_DURATION_MS);
        setToast({ record: next, remainingMs: TOAST_DURATION_MS, scopeKey });
      }
    });
  }, [moduleStatus, persist, scopeKey, triggerBellMotion]);

  useEffect(() => {
    return subscribeToBrokerDeskPendingResults((snapshot: BrokerDeskPendingResultsSnapshot) => {
      if (snapshot.scopeKey !== scopeKey || moduleStatus !== "enabled" || snapshot.loadState !== "ready" || !snapshot.complete) return;
      setRecords((current) => {
        const withoutPending = current.filter((record) => !(record.module === snapshot.module && record.source === "pending-result"));
        if (snapshot.moduleStatus !== "enabled") {
          seenKeysRef.current = new Set(withoutPending.map(notificationIdentity));
          return persist(withoutPending);
        }
        const nextPending = pendingRecordsForSnapshot(locale, scopeKey, (snapshot.results ?? []).map((item) => ({
          appointmentId: item.appointmentId,
          start: item.target?.start ?? `${item.date}T00:00`,
          end: item.target?.end ?? `${item.date}T00:00`,
          kind: "other" as const,
          status: "tentative" as const,
          clientId: undefined,
        })));
        cancelAttentionCollapse(nextPending);
        const nextRecords = [...nextPending, ...withoutPending].slice(0, MAX_RECORDS);
        beginAttentionCollapse(current.filter((record) => record.module === snapshot.module
          && record.source === "pending-result"
          && !nextPending.some((item) => notificationIdentity(item) === notificationIdentity(record))));
        seenKeysRef.current = new Set(nextRecords.map(notificationIdentity));
        return persist(nextRecords);
      });
    });
  }, [beginAttentionCollapse, cancelAttentionCollapse, locale, moduleStatus, persist, scopeKey]);

  useEffect(() => subscribeToBrokerDeskNotificationClears((request) => {
    if (request.scopeKey !== scopeKey) return;
    const matches = (record: BrokerDeskNotificationRecord) => (request.module === undefined || record.module === request.module)
      && (request.id === undefined || record.id === request.id)
      && (request.dedupeKey === undefined || record.dedupeKey === request.dedupeKey);
    setRecords((current) => {
      const next = current.filter((record) => !matches(record));
      if (next.length === current.length) return current;
      const removed = current.filter(matches);
      beginAttentionCollapse(removed);
      removed.forEach((record) => {
        seenKeysRef.current.delete(notificationIdentity(record));
        runtimeActionsRef.current.delete(record.id);
      });
      if (toast && current.some((record) => record.id === toast.record.id && matches(record))) setToast(null);
      return persist(next);
    });
  }), [beginAttentionCollapse, persist, scopeKey, toast]);

  useEffect(() => {
    if (snapshotLoadState !== "loading" || !retryFocusPendingRef.current) return;
    retryFocusPendingRef.current = false;
    loadStatusRef.current?.focus();
  }, [snapshotLoadState]);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>("[data-notification-focus='true']")?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      requestAnimationFrame(() => triggerRef.current?.focus());
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(false));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    if (bellMotionTimerRef.current !== null) window.clearTimeout(bellMotionTimerRef.current);
    attentionCollapseTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    attentionCollapseTimersRef.current.clear();
  }, []);

  const scopeIsReady = restoredScopeKey === scopeKey;
  const scopedRecords = scopeIsReady
    ? moduleStatus === "enabled" ? records : records.filter((record) => record.module !== "calendar")
    : [];
  const scopedToast = scopeIsReady && moduleStatus === "enabled" && toast?.scopeKey === scopeKey ? toast : null;
  const attention = scopedRecords.filter((record) => record.source === "pending-result");
  const activeAttentionKeys = new Set(attention.map(notificationIdentity));
  const attentionRows = [
    ...attention,
    ...(scopeIsReady ? collapsingAttention.filter((record) => !activeAttentionKeys.has(notificationIdentity(record))) : []),
  ];
  const recent = scopedRecords.filter((record) => record.source !== "pending-result");
  const unreadMessages = recent.filter((record) => record.read === false);
  const unreadMessageSignals = unreadMessages.filter((record) => record.kind !== "error");

  const markRead = (record: BrokerDeskNotificationRecord) => {
    if (record.source === "pending-result" || record.read !== false) return;
    const previousRead = record.read;
    setRecords((current) => persist(current.map((item) => item.id === record.id ? { ...item, read: true } : item)));
    if (record.kind === "error" || readMutationIdsRef.current.has(record.id)) return;
    readMutationIdsRef.current.add(record.id);
    void fetch("/api/calendar/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      keepalive: true,
      body: JSON.stringify({ action: "read", notificationId: record.id }),
    })
      .then((response) => {
        if (!response.ok) throw new Error("notification_read_failed");
      })
      .catch(() => {
        setRecords((current) => persist(current.map((item) => item.id === record.id ? { ...item, read: previousRead } : item)));
      })
      .finally(() => readMutationIdsRef.current.delete(record.id));
  };

  const markAllRead = () => {
    const previousRead = new Map(records.map((record) => [record.id, record.read]));
    setRecords((current) => {
      const next = current.map((record) => {
        if (record.source === "pending-result") return record;
        return { ...record, read: true };
      });
      return persist(next);
    });
    void fetch("/api/calendar/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      keepalive: true,
      body: JSON.stringify({ action: "read_all" }),
    })
      .then((response) => {
        if (!response.ok) throw new Error("notification_read_all_failed");
      })
      .catch(() => {
        setRecords((current) => persist(current.map((record) => previousRead.has(record.id) ? { ...record, read: previousRead.get(record.id)! } : record)));
      });
  };

  const retrySnapshot = () => {
    if (snapshotLoadState === "loading") return;
    retryFocusPendingRef.current = document.activeElement === retryButtonRef.current;
    setSnapshotRetryToken((value) => value + 1);
  };

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const startedAt = snapshotRequestStartedAtRef.current;
    const requestExpired = snapshotLoadState === "loading"
      && startedAt !== null
      && Date.now() - startedAt >= SNAPSHOT_REQUEST_TIMEOUT_MS;
    if (snapshotLoadState === "error" || requestExpired) {
      retryFocusPendingRef.current = false;
      setSnapshotRetryToken((value) => value + 1);
    }
    setOpen(true);
  };

  const navigateTo = (record: BrokerDeskNotificationRecord) => {
    const actionHref = record.action?.id === "open" && record.action.href && isInternalHref(record.action.href)
      ? record.action.href
      : undefined;
    const href = actionHref ?? resolveBrokerDeskNotificationHref(record.target);
    if (!href) return true;
    if (!requestBrokerDeskNotificationNavigation({ scopeKey, recordId: record.id, href, target: record.target })) return false;
    window.location.assign(href);
    return true;
  };

  const openRecord = (record: BrokerDeskNotificationRecord) => {
    markRead(record);
    if (!navigateTo(record)) return;
    setOpen(false);
  };

  const runAction = (record: BrokerDeskNotificationRecord) => {
    if (record.action?.id === "retry") {
      const retry = runtimeActionsRef.current.get(record.id)?.onRetry;
      if (retry) {
        markRead(record);
        setOpen(false);
        retry();
        return;
      }
      markRead(record);
      if (!navigateTo(record)) return;
      setOpen(false);
      return;
    }
    markRead(record);
    if (!navigateTo(record)) return;
    setOpen(false);
  };

  const pauseToast = () => {
    if (!toast || toastPaused) return;
    if (toastDeadlineRef.current !== null) {
      toastRemainingRef.current = Math.max(0, toastDeadlineRef.current - Date.now());
      toastDeadlineRef.current = null;
    }
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastPaused(true);
    setToast((current) => current ? { ...current, remainingMs: toastRemainingRef.current } : current);
  };

  const resumeToast = () => {
    if (!toast || !toastPaused) return;
    const remaining = Math.max(0, toastRemainingRef.current);
    if (remaining === 0) {
      setToast(null);
      setToastPaused(false);
      return;
    }
    toastDeadlineRef.current = Date.now() + remaining;
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      toastDeadlineRef.current = null;
      setToast(null);
    }, remaining);
    setToastPaused(false);
  };

  const hasToast = Boolean(scopedToast);
  const retryDisabled = snapshotLoadState === "loading";
  const triggerLabel = [
    copy.label,
    attention.length > 0 ? `${copy.attention} ${attention.length > 99 ? "99+" : attention.length}` : null,
    unreadMessageSignals.length > 0 ? `${copy.unread} ${unreadMessageSignals.length}` : null,
  ].filter(Boolean).join("、");
  const renderRecord = (record: BrokerDeskNotificationRecord, index: number, group: "attention" | "recent", collapsing = false) => {
    const unread = record.source !== "pending-result" && record.read === false && record.kind !== "error";
    return (
      <div key={record.id} className={styles.recordCollapse} data-collapsing={collapsing ? "true" : undefined}>
        <article className={styles.record} data-kind={record.kind} data-unread={unread ? "true" : undefined} role={record.kind === "error" ? "alert" : undefined}>
        <button
          type="button"
          className={styles.recordMain}
          data-notification-focus={index === 0 && (group === "attention" || attention.length === 0) ? "true" : undefined}
          onClick={() => openRecord(record)}
        >
          <span className={styles.statusIcon}><StatusIcon kind={record.kind} /></span>
          <span className={styles.recordContent}>
            <span className={styles.recordTopline}>
              <span className={styles.recordKindGroup}>
                <span className={styles.recordKind}>{notificationLabel(locale, record.kind)}</span>
                <span className={styles.unreadState} data-visible={unread ? "true" : "false"} aria-hidden={!unread}><span className={styles.unreadDot} data-visible={unread ? "true" : "false"} aria-hidden="true" />{copy.unread}</span>
              </span>
              <time dateTime={notificationDateTime(record)}>{formatAppointmentSchedule(locale, record.target) ?? (record.module === "calendar" ? "—" : formatNotificationTime(locale, record.createdAt))}</time>
            </span>
            {record.title ? <span className={styles.recordTitle}>{record.title}</span> : null}
            <span className={styles.recordMessage}>{record.message}</span>
          </span>
        </button>
        {record.action ? (
          <button type="button" className={styles.recordAction} onClick={() => runAction(record)}>
            {record.action.label || (record.action.id === "retry" ? copy.retry : copy.open)}
          </button>
        ) : null}
        </article>
      </div>
    );
  };

  return (
    <div ref={rootRef} className={`${styles.root} ${compact ? styles.compact : ""} ${hasToast ? styles.hasToast : ""}`}>
        <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        data-bell-motion={bellMotionActive ? "true" : undefined}
        aria-label={triggerLabel}
          title={copy.label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <NotificationIcon key={bellMotionVersion} />
        {attention.length > 0 ? <span className={styles.badge}>{attention.length > 99 ? "99+" : attention.length}</span> : null}
        <span className={styles.unreadDot} data-visible={unreadMessageSignals.length > 0 ? "true" : "false"} aria-hidden="true" />
      </button>

      {scopedToast ? (
        <div
          className={styles.toast}
          data-kind={scopedToast.record.kind}
          role="status"
          aria-live="polite"
          onMouseEnter={pauseToast}
          onMouseLeave={resumeToast}
          onFocus={(event) => { if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget)) pauseToast(); }}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) resumeToast(); }}
        >
          <span className={styles.toastMark}><StatusIcon kind={scopedToast.record.kind} /></span>
          <span className={styles.toastMessage}>{scopedToast.record.message || copy.saved}</span>
          {scopedToast.record.action?.id === "open" || scopedToast.record.target ? (
            <button type="button" className={styles.toastAction} onClick={() => { markRead(scopedToast.record); if (!navigateTo(scopedToast.record)) return; setToast(null); }}>
              {scopedToast.record.action?.label || copy.viewAppointment}
            </button>
          ) : null}
          <button type="button" className={styles.toastClose} aria-label={copy.close} onClick={() => setToast(null)}><CloseIcon /></button>
        </div>
      ) : null}

      {open ? (
        <div className={styles.panel} role="dialog" aria-modal="false" aria-labelledby={titleId} aria-busy={snapshotLoadState === "loading"} data-notification-state={snapshotLoadState}>
          <header className={styles.panelHeader}>
            <div>
              <h2 id={titleId}>{copy.label}</h2>
            </div>
            {attention.length > 0 ? <span className={styles.panelCount}>{attention.length > 99 ? "99+" : attention.length}</span> : null}
          </header>
          {snapshotLoadState === "loading" ? (
            <div ref={loadStatusRef} className={styles.loadStatus} data-state="loading" role="status" aria-live="polite" tabIndex={-1}>
              <span className={styles.loadingSkeleton} aria-hidden="true"><span /><span /></span>
              <span>{copy.loading}</span>
            </div>
          ) : snapshotLoadState === "error" ? (
            <div className={styles.loadStatus} data-state="error" role="alert">
              <span className={styles.loadStatusMessage}>{copy.unavailable}</span>
              <button ref={retryButtonRef} type="button" className={styles.retryAction} onClick={retrySnapshot} disabled={retryDisabled}>{copy.retry}</button>
            </div>
          ) : null}
          {attentionRows.length > 0 ? <section className={styles.group} aria-labelledby={attentionId}>
            <div className={styles.groupHeader}><h3 id={attentionId}>{copy.attention}</h3></div>
            <div className={styles.recordList}>{attentionRows.map((record, index) => renderRecord(record, index, "attention", !activeAttentionKeys.has(notificationIdentity(record))))}</div>
          </section> : null}
          <section className={styles.group} aria-labelledby={recentId}>
            <div className={styles.groupHeader}><h3 id={recentId}>{copy.recent}</h3>{unreadMessageSignals.length > 0 ? <button type="button" className={styles.markAll} onClick={markAllRead}>{copy.markAll}</button> : null}</div>
            {recent.length > 0 ? <div className={styles.recordList}>{recent.map((record, index) => renderRecord(record, index, "recent"))}</div> : snapshotLoadState === "ready" ? <p className={styles.empty}>{copy.emptyRecent}</p> : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}

export function NotificationCenter(props: NotificationCenterProps) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 64rem)");
    const updateSlot = () => {
      const selector = media.matches
        ? '[data-notification-center-slot="desktop"]'
        : '[data-notification-center-slot="mobile"]';
      setSlot(document.querySelector<HTMLElement>(selector));
    };
    updateSlot();
    media.addEventListener("change", updateSlot);
    return () => media.removeEventListener("change", updateSlot);
  }, []);

  return props.moduleStatus === "enabled" && slot ? createPortal(<NotificationCenterRuntime {...props} />, slot) : null;
}
