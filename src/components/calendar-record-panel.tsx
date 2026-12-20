"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CALENDAR_KIND_LABELS, CALENDAR_STATUS_LABELS, isCalendarDisabledError, type CalendarModuleUiState, type CalendarOption, type CalendarResponse, type CalendarScope } from "@/components/calendar-contract";
import { addWallDays, formatDateTime, todayInTokyo } from "@/components/calendar-utils";
import styles from "@/components/calendar-workspace.module.css";

type CalendarLocale = "ja" | "zh" | "ko";

const copy = {
  ja: { title: "予定・対応履歴", subtitle: "この対象に関連する過去と今後の予定", open: "予定を開く", create: "この対象で予定を作成", empty: "関連する予定はありません。", upcoming: "今後", past: "過去", loading: "読み込み中…", error: "予定を読み込めませんでした。" },
  zh: { title: "预约与处理历史", subtitle: "与当前对象关联的过去和未来预约", open: "打开日历", create: "以此对象新建预约", empty: "没有关联预约。", upcoming: "未来", past: "过去", loading: "加载中…", error: "无法加载预约。" },
  ko: { title: "일정·처리 이력", subtitle: "현재 항목과 연결된 과거 및 예정 일정", open: "일정 열기", create: "이 항목으로 일정 만들기", empty: "연결된 일정이 없습니다.", upcoming: "예정", past: "과거", loading: "불러오는 중…", error: "일정을 불러오지 못했습니다." },
} as const;

function optionLabel(data: CalendarResponse, id: string | undefined, type: "clients" | "properties" | "cases") {
  return id ? data[type].find((option) => option.id === id) : undefined;
}
function optionHref(option: CalendarOption, type: "clients" | "properties" | "cases") {
  if (type === "clients") return `/clients/${encodeURIComponent(option.id)}`;
  if (type === "cases") return `/cases/${encodeURIComponent(option.id)}`;
  if (type === "properties") return `/properties/${encodeURIComponent(option.id)}/edit`;
  return option.href;
}
export function CalendarRecordPanel({ locale, scope, sourceHref, moduleState = "enabled" }: { locale: CalendarLocale; scope: CalendarScope; sourceHref: string; moduleState?: CalendarModuleUiState }) {
  const text = copy[locale];
  const { caseId, clientId, propertyId } = scope;
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [error, setError] = useState(false);
  const [disabled, setDisabled] = useState(moduleState === "disabled");
  useEffect(() => {
    if (moduleState !== "enabled") return;
    const controller = new AbortController();
    const from = addWallDays(todayInTokyo(), -90);
    const to = addWallDays(todayInTokyo(), 180);
    const params = new URLSearchParams({ view: "list", from, to, timezone: "Asia/Tokyo", ...(caseId ? { caseId } : {}), ...(clientId ? { clientId } : {}), ...(propertyId ? { propertyId } : {}) });
    fetch(`/api/calendar?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) { if (isCalendarDisabledError(body)) { setDisabled(true); return; } throw new Error("calendar"); }
        setData(body as CalendarResponse);
      })
      .catch((cause) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(true); });
    return () => controller.abort();
  }, [caseId, clientId, moduleState, propertyId]);

  useEffect(() => {
    const scrollToPanel = () => {
      if (window.location.hash !== "#calendar-record-panel") return;
      document.getElementById("calendar-record-panel")?.scrollIntoView({ block: "start" });
    };
    scrollToPanel();
    window.addEventListener("hashchange", scrollToPanel);
    return () => window.removeEventListener("hashchange", scrollToPanel);
  }, []);

  const appointments = data?.appointments ?? [];
  const today = todayInTokyo();
  const upcoming = appointments.filter((appointment) => appointment.start.slice(0, 10) >= today && appointment.status !== "cancelled").sort((a, b) => a.start.localeCompare(b.start)).slice(0, 6);
  const past = appointments.filter((appointment) => appointment.start.slice(0, 10) < today).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 6);
  const renderItem = (appointment: (typeof appointments)[number]) => {
    const client = optionLabel(data as CalendarResponse, appointment.clientId, "clients");
    const caseOption = optionLabel(data as CalendarResponse, appointment.caseId, "cases");
    const propertyOptions = appointment.propertyIds.map((id) => optionLabel(data as CalendarResponse, id, "properties")).filter(Boolean) as CalendarOption[];
    const dateQuery = `date=${encodeURIComponent(appointment.start.slice(0, 10))}&view=day`;
    return <li key={appointment.id} className={styles.compactItem}><div className={styles.compactItemHeader}><div className="min-w-0 flex-1"><Link href={`/calendar?appointmentId=${encodeURIComponent(appointment.id)}&${dateQuery}`} className="break-words font-bold text-slate-900 underline-offset-4 hover:text-[#173b9f] hover:underline">{formatDateTime(appointment.start, locale)} · {CALENDAR_KIND_LABELS[appointment.kind][locale]}</Link><p className={`${styles.compactAssociation} mt-1 text-xs text-slate-500`}>{client ? <Link href={optionHref(client, "clients")} className="hover:text-[#173b9f] hover:underline">{client.label}</Link> : "—"}{caseOption ? <> · <Link href={optionHref(caseOption, "cases")} className="hover:text-[#173b9f] hover:underline">{caseOption.label}</Link></> : null}{appointment.location ? ` · ${appointment.location}` : ""}</p>{propertyOptions.length ? <p className={`${styles.compactAssociation} mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500`}>{propertyOptions.map((option) => <Link key={option.id} href={optionHref(option, "properties")} className="break-words hover:text-[#173b9f] hover:underline">{option.label}</Link>)}</p> : null}</div><span className={`${styles.status} shrink-0`}>{CALENDAR_STATUS_LABELS[appointment.status][locale]}</span></div></li>;
  };
  if (moduleState === "disabled" || disabled) return null;
  if (moduleState === "unavailable" || error) return <section id="calendar-record-panel" className={`${styles.recordPanel} scroll-mt-24 rounded-lg border border-amber-200 bg-amber-50 p-5`} aria-labelledby="calendar-record-panel-title"><h2 id="calendar-record-panel-title" className="break-words text-lg font-black text-amber-950">{text.title}</h2><p className={`${styles.message} ${styles.errorMessage} mt-4`}>{text.error}</p></section>;
  return <section id="calendar-record-panel" className={`${styles.recordPanel} scroll-mt-24 rounded-lg border border-slate-200 bg-white p-5`} aria-labelledby="calendar-record-panel-title"><div className={styles.panelHeader}><div className="min-w-0"><h2 id="calendar-record-panel-title" className="break-words text-lg font-black text-slate-950">{text.title}</h2><p className="mt-1 break-words text-sm text-slate-500">{text.subtitle}</p></div><div className="flex min-w-0 max-w-full flex-wrap gap-2"><Link href={sourceHref} className={`${styles.button} ${styles.buttonSubtle}`}>{text.create}</Link><Link href="/calendar" className={styles.button}>{text.open}</Link></div></div>{!data ? <p className="mt-4 text-sm text-slate-500">{text.loading}</p> : <div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-2"><div className="min-w-0"><h3 className="text-sm font-black text-slate-800">{text.upcoming}</h3>{upcoming.length ? <ul className={`${styles.compactList} mt-3`}>{upcoming.map(renderItem)}</ul> : <p className="mt-3 text-sm text-slate-500">{text.empty}</p>}</div><div className="min-w-0"><h3 className="text-sm font-black text-slate-800">{text.past}</h3>{past.length ? <ul className={`${styles.compactList} mt-3`}>{past.map(renderItem)}</ul> : <p className="mt-3 text-sm text-slate-500">{text.empty}</p>}</div></div>}</section>;
}
