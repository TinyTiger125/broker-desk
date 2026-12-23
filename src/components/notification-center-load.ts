import type { CalendarNotificationSnapshot } from "@/lib/calendar/contract";

export const SNAPSHOT_REQUEST_TIMEOUT_MS = 5000;

export class NotificationSnapshotTimeoutError extends Error {
  constructor() {
    super("calendar_notifications_timeout");
    this.name = "NotificationSnapshotTimeoutError";
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export async function requestCalendarNotificationSnapshot(input: {
  signal?: AbortSignal;
  fetcher?: FetchLike;
  timeoutMs?: number;
} = {}): Promise<CalendarNotificationSnapshot> {
  const fetcher = input.fetcher ?? fetch;
  const controller = new AbortController();
  let timedOut = false;
  const forwardAbort = () => controller.abort();
  if (input.signal) {
    if (input.signal.aborted) controller.abort();
    else input.signal.addEventListener("abort", forwardAbort, { once: true });
  }
  const request = (async () => {
    const response = await fetcher("/api/calendar/notifications", { cache: "no-store", signal: controller.signal });
    const body = await response.json().catch(() => null) as CalendarNotificationSnapshot | null;
    if (!response.ok || !body || !Array.isArray(body.records) || !Array.isArray(body.pendingResults)) throw new Error("calendar_notifications_unavailable");
    return body;
  })();
  let timeoutReject: ((reason?: unknown) => void) | null = null;
  const timeout = new Promise<CalendarNotificationSnapshot>((_resolve, reject) => {
    timeoutReject = reject;
  });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
    timeoutReject?.(new NotificationSnapshotTimeoutError());
  }, input.timeoutMs ?? SNAPSHOT_REQUEST_TIMEOUT_MS);
  try {
    return await Promise.race([request, timeout]);
  } catch (error) {
    if (timedOut) throw new NotificationSnapshotTimeoutError();
    throw error;
  } finally {
    clearTimeout(timeoutId);
    input.signal?.removeEventListener("abort", forwardAbort);
  }
}
