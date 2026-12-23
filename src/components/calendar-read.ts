export const CALENDAR_READ_TIMEOUT_MS = 10_000;

export class CalendarReadTimeoutError extends Error {
  constructor() {
    super("calendar_read_timeout");
    this.name = "CalendarReadTimeoutError";
  }
}

type CalendarReadInit = Omit<RequestInit, "signal"> & { signal?: AbortSignal };

export async function fetchCalendarJson<T>(
  input: RequestInfo | URL,
  init: CalendarReadInit = {},
  timeoutMs = CALENDAR_READ_TIMEOUT_MS,
): Promise<{ response: Response; body: T | null }> {
  const controller = new AbortController();
  let timedOut = false;
  const upstreamSignal = init.signal;
  const abortFromUpstream = () => controller.abort();

  if (upstreamSignal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  upstreamSignal?.addEventListener("abort", abortFromUpstream, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = (async () => {
      const response = await fetch(input, { ...init, signal: controller.signal });
      const body = await response.json().catch(() => null) as T | null;
      return { response, body };
    })();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new CalendarReadTimeoutError());
      }, timeoutMs);
    });
    return await Promise.race([request, timeout]);
  } catch (cause) {
    if (timedOut) throw new CalendarReadTimeoutError();
    throw cause;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    upstreamSignal?.removeEventListener("abort", abortFromUpstream);
  }
}
