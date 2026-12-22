export const BROKER_DESK_NOTIFICATION_EVENT = "broker-desk:notification" as const;
export const BROKER_DESK_PENDING_RESULTS_EVENT = "broker-desk:pending-results-replace" as const;
export const BROKER_DESK_NOTIFICATION_NAVIGATE_EVENT = "broker-desk:notification-navigate" as const;
export const BROKER_DESK_NOTIFICATION_CLEAR_EVENT = "broker-desk:notification-clear" as const;

export type BrokerDeskNotificationKind = "success" | "actionable" | "reminder" | "error";
export type BrokerDeskNotificationActionId = "open" | "retry";
export type BrokerDeskNotificationSource = "event" | "pending-result";

export type BrokerDeskNotificationTarget = {
  module: string;
  href?: string;
  label?: string;
  intent?: "pending-result";
  appointmentId?: string;
  date?: string;
  start?: string;
  end?: string;
};

export type BrokerDeskNotificationAction = {
  id: BrokerDeskNotificationActionId;
  label: string;
  href?: string;
};

/**
 * Cross-module contract for the global notification shell.
 *
 * A producer must state that its module is enabled. The shell deliberately
 * rejects disabled or unknown module state so an unavailable feature cannot
 * leak stale messages into another route or tenant.
 */
export type BrokerDeskNotificationEvent = {
  id: string;
  dedupeKey?: string;
  scopeKey: string;
  module: string;
  moduleStatus: "enabled" | "disabled" | "unknown";
  kind: BrokerDeskNotificationKind;
  message: string;
  actorName?: string;
  title?: string;
  createdAt?: number;
  read?: boolean;
  toast?: boolean;
  target?: BrokerDeskNotificationTarget;
  action?: BrokerDeskNotificationAction;
  onRetry?: () => void;
  source?: BrokerDeskNotificationSource;
};

export type BrokerDeskNotificationRecord = Omit<BrokerDeskNotificationEvent, "moduleStatus" | "onRetry"> & {
  moduleStatus: "enabled";
  createdAt: number;
  /** Undefined means the producer did not provide a read receipt. It is not unread and not read. */
  read?: boolean;
};

export type BrokerDeskPendingResult = {
  appointmentId: string;
  date: string;
  message: string;
  title?: string;
  createdAt?: number;
  target?: BrokerDeskNotificationTarget;
};

export type BrokerDeskPendingResultsSnapshot = {
  scopeKey: string;
  module: "calendar";
  moduleStatus: "enabled" | "disabled" | "unknown";
  loadState: "loading" | "ready" | "error";
  /** Only a complete, authorized snapshot may replace the previous set. */
  complete: boolean;
  results?: BrokerDeskPendingResult[];
};

export type BrokerDeskNotificationNavigationRequest = {
  scopeKey: string;
  recordId: string;
  href: string;
  target?: BrokerDeskNotificationTarget;
};

export type BrokerDeskNotificationClearRequest = {
  scopeKey: string;
  module?: string;
  id?: string;
  dedupeKey?: string;
};

export type BrokerDeskNotificationListener = (event: BrokerDeskNotificationEvent) => void;
export type BrokerDeskPendingResultsListener = (event: BrokerDeskPendingResultsSnapshot) => void;

export function calendarAppointmentTarget(input: {
  appointmentId: string;
  date?: string;
  label?: string;
  intent?: "pending-result";
  start?: string;
  end?: string;
}): BrokerDeskNotificationTarget {
  return {
    module: "calendar",
    appointmentId: input.appointmentId,
    date: input.date,
    label: input.label,
    intent: input.intent,
    start: input.start,
    end: input.end,
  };
}

export function resolveBrokerDeskNotificationHref(target?: BrokerDeskNotificationTarget): string | undefined {
  if (!target) return undefined;
  if (target.href && isInternalHref(target.href)) return target.href;
  if (target.module !== "calendar" || !target.appointmentId) return undefined;

  const params = new URLSearchParams();
  params.set("appointmentId", target.appointmentId);
  if (target.date && /^\d{4}-\d{2}-\d{2}$/u.test(target.date)) {
    params.set("date", target.date);
  }
  params.set("view", "day");
  if (target.intent === "pending-result") params.set("pendingResult", "1");
  return `/calendar?${params.toString()}`;
}

export function isInternalHref(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//");
}

export function isBrokerDeskNotificationEvent(value: unknown): value is BrokerDeskNotificationEvent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<BrokerDeskNotificationEvent>;
  return typeof candidate.id === "string"
    && Boolean(candidate.id.trim())
    && typeof candidate.scopeKey === "string"
    && Boolean(candidate.scopeKey.trim())
    && typeof candidate.module === "string"
    && Boolean(candidate.module.trim())
    && (candidate.moduleStatus === "enabled" || candidate.moduleStatus === "disabled" || candidate.moduleStatus === "unknown")
    && (candidate.kind === "success" || candidate.kind === "actionable" || candidate.kind === "reminder" || candidate.kind === "error")
    && typeof candidate.message === "string"
    && Boolean(candidate.message.trim());
}

export function toBrokerDeskNotificationRecord(event: BrokerDeskNotificationEvent): BrokerDeskNotificationRecord | null {
  if (!isBrokerDeskNotificationEvent(event) || event.moduleStatus !== "enabled") return null;
  return {
    id: event.id.trim(),
    dedupeKey: event.dedupeKey?.trim() || undefined,
    scopeKey: event.scopeKey.trim(),
    module: event.module.trim(),
    moduleStatus: "enabled",
    kind: event.kind,
    message: event.message.trim(),
    title: event.title?.trim() || undefined,
    createdAt: Number.isFinite(event.createdAt) ? Math.max(0, event.createdAt as number) : Date.now(),
    // The server owns durable read state. Preserve the producer's raw value:
    // only an explicit false is an unread signal; absence must stay unknown.
    read: event.read,
    toast: event.toast,
    target: event.target,
    action: event.action,
    source: event.source ?? "event",
  };
}

export function emitBrokerDeskNotification(event: BrokerDeskNotificationEvent): void {
  if (typeof window === "undefined" || event.moduleStatus !== "enabled" || !event.scopeKey.trim()) return;
  window.dispatchEvent(new CustomEvent<BrokerDeskNotificationEvent>(BROKER_DESK_NOTIFICATION_EVENT, { detail: event }));
}

export function subscribeToBrokerDeskNotifications(listener: BrokerDeskNotificationListener): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<BrokerDeskNotificationEvent>).detail;
    if (isBrokerDeskNotificationEvent(detail)) listener(detail);
  };
  window.addEventListener(BROKER_DESK_NOTIFICATION_EVENT, handleEvent);
  return () => window.removeEventListener(BROKER_DESK_NOTIFICATION_EVENT, handleEvent);
}

export function replaceBrokerDeskPendingResults(snapshot: BrokerDeskPendingResultsSnapshot): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<BrokerDeskPendingResultsSnapshot>(BROKER_DESK_PENDING_RESULTS_EVENT, { detail: snapshot }));
}

export function subscribeToBrokerDeskPendingResults(listener: BrokerDeskPendingResultsListener): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<BrokerDeskPendingResultsSnapshot>).detail;
    if (!detail || detail.module !== "calendar") return;
    if (typeof detail.scopeKey !== "string" || !detail.scopeKey.trim()) return;
    if (detail.moduleStatus !== "enabled" && detail.moduleStatus !== "disabled" && detail.moduleStatus !== "unknown") return;
    if (detail.loadState !== "loading" && detail.loadState !== "ready" && detail.loadState !== "error") return;
    listener(detail);
  };
  window.addEventListener(BROKER_DESK_PENDING_RESULTS_EVENT, handleEvent);
  return () => window.removeEventListener(BROKER_DESK_PENDING_RESULTS_EVENT, handleEvent);
}

export function subscribeToBrokerDeskNotificationNavigation(
  listener: (event: CustomEvent<BrokerDeskNotificationNavigationRequest>) => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<BrokerDeskNotificationNavigationRequest>).detail;
    if (!detail || typeof detail.scopeKey !== "string" || !detail.scopeKey.trim() || typeof detail.recordId !== "string" || typeof detail.href !== "string" || !isInternalHref(detail.href)) return;
    listener(event as CustomEvent<BrokerDeskNotificationNavigationRequest>);
  };
  window.addEventListener(BROKER_DESK_NOTIFICATION_NAVIGATE_EVENT, handleEvent);
  return () => window.removeEventListener(BROKER_DESK_NOTIFICATION_NAVIGATE_EVENT, handleEvent);
}

export function requestBrokerDeskNotificationNavigation(input: BrokerDeskNotificationNavigationRequest): boolean {
  if (typeof window === "undefined" || !input.scopeKey.trim() || !isInternalHref(input.href)) return false;
  return window.dispatchEvent(new CustomEvent<BrokerDeskNotificationNavigationRequest>(BROKER_DESK_NOTIFICATION_NAVIGATE_EVENT, {
    detail: input,
    cancelable: true,
  }));
}

export function subscribeToBrokerDeskNotificationClears(listener: (event: BrokerDeskNotificationClearRequest) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<BrokerDeskNotificationClearRequest>).detail;
    if (!detail || typeof detail.scopeKey !== "string" || !detail.scopeKey.trim()) return;
    if (detail.module !== undefined && typeof detail.module !== "string") return;
    if (detail.id !== undefined && typeof detail.id !== "string") return;
    if (detail.dedupeKey !== undefined && typeof detail.dedupeKey !== "string") return;
    listener(detail);
  };
  window.addEventListener(BROKER_DESK_NOTIFICATION_CLEAR_EVENT, handleEvent);
  return () => window.removeEventListener(BROKER_DESK_NOTIFICATION_CLEAR_EVENT, handleEvent);
}

export function clearBrokerDeskNotification(input: BrokerDeskNotificationClearRequest): void {
  if (typeof window === "undefined" || !input.scopeKey.trim()) return;
  window.dispatchEvent(new CustomEvent<BrokerDeskNotificationClearRequest>(BROKER_DESK_NOTIFICATION_CLEAR_EVENT, { detail: input }));
}
