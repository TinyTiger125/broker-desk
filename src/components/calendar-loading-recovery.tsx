"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SystemStateLocale } from "@/lib/system-state-copy";

export const CALENDAR_LOADING_RECOVERY_TIMEOUT_MS = 8_000;

const copy: Record<SystemStateLocale, {
  title: string;
  description: string;
  retry: string;
  back: string;
  actions: string;
}> = {
  ja: {
    title: "予定画面を開けませんでした",
    description: "予定画面の準備が完了しませんでした。予約の権限とデータは確認できるまで表示していません。",
    retry: "予定をもう一度開く",
    back: "ワークスペースに戻る",
    actions: "予定画面の復旧操作",
  },
  zh: {
    title: "日历页面未能打开",
    description: "日历页面没有完成准备。权限和预约数据在确认前不会显示。",
    retry: "重新打开日历",
    back: "返回工作区",
    actions: "日历页面恢复操作",
  },
  ko: {
    title: "일정 화면을 열지 못했습니다",
    description: "일정 화면 준비가 완료되지 않았습니다. 권한과 일정 데이터는 확인 전까지 표시하지 않습니다.",
    retry: "일정 다시 열기",
    back: "워크스페이스로 돌아가기",
    actions: "일정 화면 복구 작업",
  },
};

function calendarRecoveryHref(): string {
  const url = new URL(window.location.href);
  url.searchParams.set("calendarRecovery", String(Date.now()));
  return `${url.pathname}${url.search}${url.hash}`;
}

function calendarRecoveryKey(href: string): string {
  const url = new URL(href, window.location.origin);
  return `${url.pathname}?${url.searchParams.toString()}`;
}

function calendarWorkspaceMounted(): boolean {
  return Boolean(document.querySelector("[data-calendar-workspace=mounted]"));
}

function calendarLoadingVisible(): boolean {
  return Boolean(document.querySelector(".bd-route-loading[aria-busy=\"true\"]"));
}

function focusedUserInput(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement
    || active instanceof HTMLTextAreaElement
    || active instanceof HTMLSelectElement
    || active?.getAttribute("contenteditable") === "true";
}

export function CalendarLoadingRecovery({ locale }: { locale: SystemStateLocale }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "recovering" | "failed">("idle");
  const [failureKey, setFailureKey] = useState<string | null>(null);
  const recoveryAttemptKeyRef = useRef<string | null>(null);
  const queryString = searchParams.toString();
  const currentKey = `${pathname}?${queryString}`;
  const text = copy[locale];

  useEffect(() => {
    if (pathname !== "/calendar") {
      recoveryAttemptKeyRef.current = null;
      return undefined;
    }

    let disposed = false;
    let timeoutId: number | undefined;
    const alreadyRetried = recoveryAttemptKeyRef.current === currentKey;

    const clearTimer = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      timeoutId = undefined;
    };

    const clearRecoveryMarker = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("calendarRecovery")) return;
      url.searchParams.delete("calendarRecovery");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      recoveryAttemptKeyRef.current = null;
    };

    const markRecoveryAttempt = () => {
      const href = calendarRecoveryHref();
      recoveryAttemptKeyRef.current = calendarRecoveryKey(href);
      return href;
    };

    const handleWorkspaceMounted = () => {
      clearTimer();
      clearRecoveryMarker();
      if (!disposed) setState("idle");
    };

    const scheduleRecovery = () => {
      if (disposed || timeoutId !== undefined || calendarWorkspaceMounted() || !calendarLoadingVisible()) return;
      timeoutId = window.setTimeout(() => {
        timeoutId = undefined;
        if (disposed || pathname !== "/calendar" || calendarWorkspaceMounted() || !calendarLoadingVisible() || focusedUserInput()) return;
        if (alreadyRetried) {
          setFailureKey(currentKey);
          setState("failed");
          return;
        }
        setState("recovering");
        // Preserve the current date, view, appointment target and all other
        // route state. This is a single client-side RSC retry, not a reload.
        router.replace(markRecoveryAttempt(), { scroll: false });
      }, CALENDAR_LOADING_RECOVERY_TIMEOUT_MS);
    };

    const observer = new MutationObserver(() => {
      if (calendarWorkspaceMounted()) {
        handleWorkspaceMounted();
        return;
      }
      scheduleRecovery();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    if (calendarWorkspaceMounted()) handleWorkspaceMounted();
    else scheduleRecovery();

    return () => {
      disposed = true;
      clearTimer();
      observer.disconnect();
    };
  }, [currentKey, pathname, queryString, router, searchParams]);

  if (state !== "failed" || failureKey !== currentKey) return null;

  function retryLoadingRecovery() {
    setFailureKey(null);
    setState("recovering");
    const href = calendarRecoveryHref();
    recoveryAttemptKeyRef.current = calendarRecoveryKey(href);
    router.replace(href, { scroll: false });
  }

  return (
    <section className="bd-route-loading-recovery" role="alert" aria-labelledby="bd-calendar-loading-recovery-title">
      <h2 id="bd-calendar-loading-recovery-title" className="bd-route-loading-recovery-title">{text.title}</h2>
      <p className="bd-route-loading-recovery-description">{text.description}</p>
      <nav className="bd-route-loading-recovery-actions" aria-label={text.actions}>
        <button type="button" className="bd-route-loading-recovery-button bd-route-loading-recovery-button-primary" onClick={retryLoadingRecovery}>
          {text.retry}
        </button>
        <button type="button" className="bd-route-loading-recovery-button" onClick={() => router.replace("/", { scroll: false })}>
          {text.back}
        </button>
      </nav>
    </section>
  );
}
