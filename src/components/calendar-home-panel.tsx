"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CALENDAR_KIND_LABELS, CALENDAR_STATUS_LABELS, isCalendarDisabledError, type CalendarOption, type CalendarResponse, type CalendarAppointment, type CalendarModuleUiState } from "@/components/calendar-contract";
import { addWallDays, appointmentOverlapsDate, formatDateTime, formatDayLabel, todayInTokyo } from "@/components/calendar-utils";
import styles from "@/components/calendar-workspace.module.css";

type CalendarLocale = "ja" | "zh" | "ko";

const copy = {
  ja: { title: "予定", subtitle: "今日から東京時間で7日間の予定", open: "カレンダーを開く", create: "予定を作成", createOnDate: "この日に予定を作成", today: "今日", upcoming: "次の予定", dateRange: "今日から7日間", selectedDate: "選択日の有効な予定", empty: "この日の有効な予定はありません。", loading: "読み込み中…", error: "予定を読み込めませんでした。" },
  zh: { title: "预约", subtitle: "按东京时间显示从今天起7天的预约", open: "打开日历", create: "新建预约", createOnDate: "在这天新建预约", today: "今天", upcoming: "下一场预约", dateRange: "今天起7天", selectedDate: "所选日期的有效预约", empty: "这天没有有效预约。", loading: "加载中…", error: "无法加载预约。" },
  ko: { title: "일정", subtitle: "도쿄 시간 기준 오늘부터 7일 일정", open: "일정 열기", create: "일정 만들기", createOnDate: "이 날짜에 일정 만들기", today: "오늘", upcoming: "다음 일정", dateRange: "오늘부터 7일", selectedDate: "선택 날짜의 유효 일정", empty: "이 날짜에 유효한 일정이 없습니다.", loading: "불러오는 중…", error: "일정을 불러오지 못했습니다." },
} as const;

const ACTIVE_STATUSES = new Set<CalendarAppointment["status"]>(["tentative", "confirmed", "ongoing"]);

function optionHref(option: CalendarOption, type: "clients" | "properties" | "cases") {
  if (type === "clients") return `/clients/${encodeURIComponent(option.id)}`;
  if (type === "cases") return `/cases/${encodeURIComponent(option.id)}`;
  return `/properties/${encodeURIComponent(option.id)}/edit`;
}
function RelatedLinks({ data, appointment }: { data: CalendarResponse; appointment: CalendarAppointment }) {
  const client = appointment.clientId ? data.clients.find((option) => option.id === appointment.clientId) : undefined;
  const caseOption = appointment.caseId ? data.cases.find((option) => option.id === appointment.caseId) : undefined;
  const properties = appointment.propertyIds.map((id) => data.properties.find((option) => option.id === id)).filter(Boolean) as CalendarOption[];
  const links = [
    client ? { option: client, type: "clients" as const } : null,
    caseOption ? { option: caseOption, type: "cases" as const } : null,
    ...properties.map((option) => ({ option, type: "properties" as const })),
  ].filter(Boolean) as Array<{ option: CalendarOption; type: "clients" | "properties" | "cases" }>;
  if (links.length === 0) return null;
  return <div className="mt-2 flex max-w-full flex-wrap gap-x-2 gap-y-1 text-xs text-slate-600">{links.map(({ option, type }) => <Link key={`${type}-${option.id}`} href={optionHref(option, type)} className="break-words underline-offset-4 hover:text-[#173b9f] hover:underline">{option.label}</Link>)}</div>;
}
function appointmentHref(appointment: CalendarAppointment) {
  return `/calendar?appointmentId=${encodeURIComponent(appointment.id)}&date=${encodeURIComponent(appointment.start.slice(0, 10))}&view=day`;
}

function nowInTokyoWallClock(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour === "24" ? "00" : values.hour}:${values.minute}`;
}

export function CalendarHomePanel({ locale, moduleState = "enabled" }: { locale: CalendarLocale; moduleState?: CalendarModuleUiState }) {
  const text = copy[locale];
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [error, setError] = useState(false);
  const [disabled, setDisabled] = useState(moduleState === "disabled");
  const [selectedDate, setSelectedDate] = useState(() => todayInTokyo());

  useEffect(() => {
    if (moduleState !== "enabled") return;
    const controller = new AbortController();
    const from = todayInTokyo();
    const params = new URLSearchParams({ view: "list", from, to: addWallDays(from, 7), timezone: "Asia/Tokyo" });
    fetch(`/api/calendar?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const body = await response.json().catch(() => null); if (!response.ok) { if (isCalendarDisabledError(body)) { setDisabled(true); return; } throw new Error("calendar"); } setData(body as CalendarResponse); })
      .catch((cause) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(true); });
    return () => controller.abort();
  }, [moduleState]);

  if (moduleState !== "enabled" || disabled) return null;
  if (error) return <section className="min-w-0 rounded-lg border border-amber-200 bg-amber-50 p-5" aria-labelledby="calendar-home-panel-title"><h2 id="calendar-home-panel-title" className="text-xl font-black text-amber-950">{text.title}</h2><p className={`${styles.message} ${styles.errorMessage} mt-4`}>{text.error}</p></section>;

  const today = todayInTokyo();
  const dateOptions = Array.from({ length: 7 }, (_, index) => addWallDays(today, index));
  const appointments = (data?.appointments ?? []).filter((appointment) => ACTIVE_STATUSES.has(appointment.status)).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  const next = appointments.find((appointment) => appointment.start >= nowInTokyoWallClock());
  const selectedItems = appointments.filter((appointment) => appointmentOverlapsDate(appointment, selectedDate));
  const countForDate = (date: string) => appointments.filter((appointment) => appointmentOverlapsDate(appointment, date)).length;

  return <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="calendar-home-panel-title">
    <div className={styles.panelHeader}>
      <div><h2 id="calendar-home-panel-title" className="text-xl font-black text-slate-950">{text.title}</h2><p className="mt-1 text-sm font-semibold text-slate-600">{text.subtitle}</p></div>
      <div className="flex max-w-full flex-wrap gap-2"><Link href="/calendar?create=1" className={`${styles.button} ${styles.buttonPrimary}`}>{text.create}</Link><Link href="/calendar" className={styles.button}>{text.open}</Link></div>
    </div>
    {error ? <p className={`${styles.message} ${styles.errorMessage} mt-4`}>{text.error}</p> : !data ? <p className="mt-4 text-sm text-slate-500">{text.loading}</p> : <>
      <div className="mt-5"><p className="text-xs font-black text-slate-600">{text.dateRange}</p><div className={`${styles.dateNav} mt-2`} aria-label={text.dateRange}>{dateOptions.map((date) => { const active = date === selectedDate; return <button key={date} type="button" className={`${styles.dateButton} ${active ? styles.dateButtonActive : ""}`} aria-pressed={active} onClick={() => setSelectedDate(date)}><span className={styles.dateButtonLabel}>{date === today ? text.today : formatDayLabel(date, locale)}</span><span className={styles.dateButtonCount}>{countForDate(date)}件</span></button>; })}</div></div>
      <div className={`${styles.homeCalendarGrid} mt-5`}>
        <div className="min-w-0 border-l-4 border-[#3158d8] bg-[#eef2ff] p-4"><p className="text-xs font-black text-[#173b9f]">{text.upcoming}</p>{next ? <><Link href={appointmentHref(next)} className="mt-2 block break-words font-black text-slate-950 hover:text-[#173b9f] hover:underline">{formatDateTime(next.start, locale)}<span className="mt-1 block text-sm font-bold">{CALENDAR_KIND_LABELS[next.kind][locale]} · {CALENDAR_STATUS_LABELS[next.status][locale]}</span></Link><p className="mt-1 break-words text-xs font-semibold text-slate-600">{next.location || "—"}</p><RelatedLinks data={data} appointment={next} /></> : <p className="mt-2 text-sm font-bold text-slate-700">{text.empty}</p>}</div>
        <div className="min-w-0"><div className={styles.selectedDateHeader}><div className="min-w-0"><p className="text-xs font-black text-slate-600">{text.selectedDate}</p><h3 className="mt-1 break-words text-base font-black text-slate-950">{selectedDate === today ? text.today : formatDayLabel(selectedDate, locale)}<span className="ml-2 text-sm font-bold text-slate-500">{countForDate(selectedDate)}件</span></h3></div><Link href={`/calendar?create=1&date=${encodeURIComponent(selectedDate)}`} className={styles.button}>{text.createOnDate}</Link></div>{selectedItems.length ? <ul className={`${styles.compactList} mt-3`}>{selectedItems.map((appointment) => <li key={appointment.id} className={styles.compactItem}><Link href={appointmentHref(appointment)} className="block break-words font-bold text-slate-900 hover:text-[#173b9f] hover:underline">{formatDateTime(appointment.start, locale)} · {CALENDAR_KIND_LABELS[appointment.kind][locale]} · {CALENDAR_STATUS_LABELS[appointment.status][locale]}</Link><p className="mt-1 break-words text-xs text-slate-500">{appointment.location || "—"}</p><RelatedLinks data={data} appointment={appointment} /></li>)}</ul> : <div className={`${styles.emptyState} mt-3`}><p className="text-sm font-semibold text-slate-500">{text.empty}</p><Link href={`/calendar?create=1&date=${encodeURIComponent(selectedDate)}`} className={`${styles.button} mt-3`}>{text.createOnDate}</Link></div>}</div>
      </div>
    </>}
  </section>;
}
