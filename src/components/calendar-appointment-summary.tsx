"use client";

import { useMemo, useState } from "react";
import {
  CALENDAR_KIND_LABELS,
  CALENDAR_STATUS_LABELS,
  type CalendarAppointment,
  type CalendarCommandPayload,
  type CalendarOption,
} from "@/components/calendar-contract";
import { addWallDays, formatDateTime, todayInTokyo } from "@/components/calendar-utils";
import {
  CalendarAppointmentQuickCreate,
  type CalendarAppointmentDraft,
  type CalendarAppointmentLocale,
  type CalendarAppointmentSource,
} from "./calendar-appointment-quick-create";
import styles from "./calendar-appointment-summary.module.css";

export type CalendarAppointmentCommand = "confirm" | "start" | "complete" | "no_show" | "cancel" | "accept" | "reject" | "followup";

export type CalendarAppointmentSummaryProps = {
  locale: CalendarAppointmentLocale;
  appointment: CalendarAppointment;
  clients: CalendarOption[];
  cases: CalendarOption[];
  properties: CalendarOption[];
  source?: CalendarAppointmentSource;
  busy?: boolean;
  canEdit?: boolean;
  onClose?: () => void;
  onSave?: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onProposeTime?: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onCommand?: (command: CalendarAppointmentCommand, payload?: CalendarCommandPayload) => void | Promise<void>;
  message?: { tone: "error" | "warning" | "success"; text: string } | null;
  compact?: boolean;
  onOpenFull?: () => void;
};

const copy = {
  ja: {
    detail: "予定の概要",
    edit: "編集",
    cancelEdit: "編集をやめる",
    kind: "種別",
    time: "日時",
    client: "顧客・人物",
    case: "案件",
    properties: "内見先の順番",
    location: "集合場所",
    reminder: "事前通知",
    noValue: "未設定",
    history: "操作履歴",
    feedback: "内見先のフィードバック",
    open: "開く",
    close: "閉じる",
    noHistory: "操作履歴はありません。",
    noFeedback: "フィードバックはまだありません。",
    confirmedTime: "確定済みの予定です。時間を変える場合は、保存ではなく改期提案を送ります。",
    propose: "改期を提案",
    saveProposal: "改期提案を送る",
    confirm: "確認済みにする",
    start: "開始する",
    complete: "完了にする",
    noShow: "不参加にする",
    cancel: "予定をキャンセル",
    accept: "提案を承認",
    reject: "提案を破棄",
    followup: "明日のフォローを作成",
    readOnly: "閲覧のみ",
    save: "保存",
    cancelConfirm: "この予定をキャンセルしますか？履歴は保持されます。",
    saveError: "保存できませんでした。入力内容を確認してください。",
    full: "完全な詳細を開く",
    closePopover: "予定の概要を閉じる",
    moreProperties: "件",
  },
  zh: {
    detail: "预约摘要",
    edit: "编辑",
    cancelEdit: "取消编辑",
    kind: "类型",
    time: "时间",
    client: "客户/人物",
    case: "案件",
    properties: "内见顺序",
    location: "集合地点",
    reminder: "提前提醒",
    noValue: "未设置",
    history: "操作历史",
    feedback: "内见反馈",
    open: "展开",
    close: "收起",
    noHistory: "暂无操作历史。",
    noFeedback: "暂无反馈。",
    confirmedTime: "这是已确认的预约。更改时间必须发送改期提议，不能直接保存。",
    propose: "提出改期",
    saveProposal: "发送改期提议",
    confirm: "标记已确认",
    start: "开始",
    complete: "标记完成",
    noShow: "标记未到场",
    cancel: "取消预约",
    accept: "接受改期",
    reject: "放弃提议",
    followup: "创建明天的跟进",
    readOnly: "仅可查看",
    save: "保存",
    cancelConfirm: "确定取消此预约吗？历史会保留。",
    saveError: "无法保存，请检查输入内容。",
    full: "打开完整详情",
    closePopover: "关闭预约摘要",
    moreProperties: "项",
  },
  ko: {
    detail: "일정 요약",
    edit: "편집",
    cancelEdit: "편집 취소",
    kind: "종류",
    time: "시간",
    client: "고객/관계자",
    case: "안건",
    properties: "방문 순서",
    location: "집합 장소",
    reminder: "사전 알림",
    noValue: "설정되지 않음",
    history: "작업 이력",
    feedback: "방문지 피드백",
    open: "열기",
    close: "닫기",
    noHistory: "작업 이력이 없습니다.",
    noFeedback: "피드백이 없습니다.",
    confirmedTime: "확정된 일정입니다. 시간을 바꾸려면 저장하지 말고 일정 변경 제안을 보내야 합니다.",
    propose: "일정 변경 제안",
    saveProposal: "변경 제안 보내기",
    confirm: "확정으로 표시",
    start: "시작",
    complete: "완료로 표시",
    noShow: "불참으로 표시",
    cancel: "일정 취소",
    accept: "제안 수락",
    reject: "제안 포기",
    followup: "내일 후속 연락 만들기",
    readOnly: "보기만 가능",
    save: "저장",
    cancelConfirm: "이 일정을 취소할까요? 이력은 보존됩니다.",
    saveError: "저장하지 못했습니다. 입력 내용을 확인하세요.",
    full: "전체 상세 열기",
    closePopover: "일정 요약 닫기",
    moreProperties: "건",
  },
} as const;

function optionFor(options: CalendarOption[], id?: string): CalendarOption | undefined {
  return id ? options.find((option) => option.id === id) : undefined;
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
function sameTime(left: CalendarAppointmentDraft, right: CalendarAppointmentDraft): boolean {
  return left.start === right.start && left.end === right.end;
}

function sameDraft(left: CalendarAppointmentDraft, right: CalendarAppointmentDraft): boolean {
  return sameTime(left, right)
    && left.kind === right.kind
    && left.clientId === right.clientId
    && left.caseId === right.caseId
    && left.location === right.location
    && left.note === right.note
    && left.reminderMinutes === right.reminderMinutes
    && left.propertyIds.length === right.propertyIds.length
    && left.propertyIds.every((propertyId, index) => propertyId === right.propertyIds[index]);
}

function compactLabel(label?: string): string | undefined {
  const value = label?.trim();
  if (!value) return undefined;
  return value.length > 22 ? `${value.slice(0, 22)}…` : value;
}

function CloseIcon() {
  return <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 4 8 8M12 4l-8 8" /></svg>;
}

function OpenIcon() {
  return <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 3h7v7M13 3 7 9M13 9v4H3V3h4" /></svg>;
}

export function CalendarAppointmentSummary({
  locale,
  appointment,
  clients,
  cases,
  properties,
  source,
  busy = false,
  canEdit = appointment.can?.write !== false,
  onClose,
  onSave,
  onProposeTime,
  onCommand,
  message,
  compact = false,
  onOpenFull,
}: CalendarAppointmentSummaryProps) {
  const text = copy[locale];
  const [editing, setEditing] = useState(false);
  const [proposalMode, setProposalMode] = useState(false);
  const [draft, setDraft] = useState<CalendarAppointmentDraft>(() => draftFromAppointment(appointment));
  const [historyOpen, setHistoryOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const client = optionFor(clients, appointment.clientId);
  const caseOption = optionFor(cases, appointment.caseId);
  const propertyOptions = useMemo(() => appointment.propertyIds.map((id) => optionFor(properties, id)).filter(Boolean) as CalendarOption[], [appointment.propertyIds, properties]);
  const feedbackEntries = Object.entries(appointment.feedback ?? {});
  const isConfirmed = appointment.status === "confirmed";
  const isActive = appointment.status === "tentative" || appointment.status === "confirmed" || appointment.status === "ongoing";
  const canStart = appointment.status === "tentative" || appointment.status === "confirmed";
  const canCancel = appointment.status !== "cancelled" && appointment.status !== "completed" && appointment.status !== "no_show";
  const statusLabel = CALENDAR_STATUS_LABELS[appointment.status][locale];
  const kindLabel = CALENDAR_KIND_LABELS[appointment.kind][locale];
  const endLabel = appointment.start.slice(0, 10) === appointment.end.slice(0, 10) ? appointment.end.slice(11, 16) : formatDateTime(appointment.end, locale);
  const sourceIsCase = Boolean(source && caseOption && source.label === caseOption.label && source.href === caseOption.href);
  const followupPayload: CalendarCommandPayload = { nextFollowUpAt: `${addWallDays(todayInTokyo(), 1)}T09:00`, content: locale === "ja" ? "予約後の明日フォロー" : locale === "ko" ? "예약 후 내일 후속 연락" : "预约后的明日跟进", nextAction: locale === "ja" ? "明日フォロー" : locale === "ko" ? "내일 후속 연락" : "明日跟进" };
  const compactClientLabel = compactLabel(client?.label);
  const compactTitle = [compactClientLabel ?? kindLabel, compactClientLabel ? kindLabel : null].filter(Boolean).join(" · ");
  const compactProperties = propertyOptions.slice(0, 1);
  const extraPropertyCount = Math.max(0, propertyOptions.length - compactProperties.length);

  function startEdit(nextProposalMode = false) {
    setDraft(draftFromAppointment(appointment));
    setProposalMode(nextProposalMode);
    setEditing(true);
    setError(null);
  }

  function cancelEdit() {
    setDraft(draftFromAppointment(appointment));
    setProposalMode(false);
    setEditing(false);
    setError(null);
  }

  async function saveDraft(next: CalendarAppointmentDraft) {
    const original = draftFromAppointment(appointment);
    const changedTime = !sameTime(next, original);
    if (sameDraft(next, original)) {
      cancelEdit();
      return;
    }
    if (isConfirmed && changedTime && !proposalMode) {
      setError(text.confirmedTime);
      return;
    }
    if ((proposalMode || (isConfirmed && changedTime)) && !onProposeTime) {
      setError(text.saveError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (proposalMode || (isConfirmed && changedTime)) await onProposeTime?.(next);
      else await onSave?.(next);
      cancelEdit();
    } catch {
      setError(text.saveError);
    } finally {
      setSaving(false);
    }
  }

  function runCommand(command: CalendarAppointmentCommand, payload?: CalendarCommandPayload) {
    if (!onCommand) return;
    if (command === "cancel" && !window.confirm(text.cancelConfirm)) return;
    void onCommand(command, payload);
  }

  if (editing) {
    return <section className={styles.editorShell} aria-label={text.detail}>
      <div className={styles.editorHeader}><div><p className={styles.eyebrow}>{proposalMode ? text.propose : text.edit}</p><h2 className={styles.title}>{kindLabel}</h2></div><button type="button" className={styles.secondaryButton} onClick={cancelEdit} disabled={busy || saving}>{text.cancelEdit}</button></div>
      {isConfirmed && !proposalMode ? <div className={styles.confirmedNotice} role="note">{text.confirmedTime}<button type="button" className={styles.linkButton} onClick={() => setProposalMode(true)} disabled={busy || saving}>{text.propose}</button></div> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : message ? <p className={`${styles.message} ${message.tone === "error" ? styles.error : ""}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p> : null}
      <CalendarAppointmentQuickCreate locale={locale} draft={draft} clients={clients} cases={cases} properties={properties} source={source} saving={busy || saving} lockTime={isConfirmed && !proposalMode} submitLabel={proposalMode ? text.saveProposal : text.save} onChange={setDraft} onSave={saveDraft} onCancel={cancelEdit} />
    </section>;
  }

  if (compact) {
    const openFullOrEdit = onOpenFull ?? (() => startEdit());
    const openFullOrPropose = onOpenFull ?? (() => startEdit(true));
    return <article className={styles.compactCard} aria-label={text.detail}>
      <header className={styles.compactHeader}>
        <div className={styles.compactHeading}>
          <p className={styles.eyebrow}>{text.detail}</p>
          <h2 className={styles.compactTitle}>{compactTitle}</h2>
        </div>
        <div className={styles.compactHeaderActions}>
          {onOpenFull ? <button type="button" className={styles.iconButton} onClick={onOpenFull} disabled={busy} aria-label={text.full} title={text.full}><OpenIcon /></button> : null}
          {onClose ? <button type="button" className={styles.iconButton} onClick={onClose} disabled={busy} aria-label={text.closePopover} title={text.closePopover}><CloseIcon /></button> : null}
        </div>
      </header>

      <div className={styles.compactContent}>
        <div className={styles.compactMeta}>
          <span className={styles.status}>{statusLabel}</span>
          {!canEdit ? <span className={styles.readOnlyBadge}>{text.readOnly}</span> : null}
          {appointment.proposal ? <span className={styles.proposalBadge}>{text.propose}</span> : null}
          <time className={styles.compactTime} dateTime={appointment.start}>{formatDateTime(appointment.start, locale)} — {endLabel}</time>
        </div>
        {message ? <p className={`${styles.message} ${message.tone === "error" ? styles.error : ""}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p> : null}
        <dl className={styles.compactDetails}>
          <div><dt>{text.client}</dt><dd>{client?.href ? <a href={client.href}>{compactClientLabel}</a> : compactClientLabel ?? text.noValue}</dd></div>
          <div><dt>{text.case}</dt><dd>{caseOption?.href ? <a href={caseOption.href}>{caseOption.label}</a> : caseOption?.label ?? text.noValue}</dd></div>
          <div><dt>{text.properties}</dt><dd>{compactProperties.length > 0 ? <>{compactProperties[0].href ? <a href={compactProperties[0].href}>{compactProperties[0].label}</a> : compactProperties[0].label}{extraPropertyCount > 0 ? <span className={styles.compactMore}>… +{extraPropertyCount}{text.moreProperties}</span> : null}</> : text.noValue}</dd></div>
          <div><dt>{text.location}</dt><dd>{appointment.location || text.noValue}</dd></div>
        </dl>
      </div>

      <footer className={styles.compactActions}>
        {canEdit && onSave ? <button type="button" className={styles.primaryButton} onClick={openFullOrEdit} disabled={busy}>{text.edit}</button> : null}
        {isConfirmed && onProposeTime ? <button type="button" className={styles.secondaryButton} onClick={openFullOrPropose} disabled={busy}>{text.propose}</button> : null}
        {onOpenFull ? <button type="button" className={styles.linkButton} onClick={onOpenFull} disabled={busy}>{text.full}</button> : null}
      </footer>
    </article>;
  }

  return <article className={styles.card}>
    <header className={styles.header}>
      <div>
        <p className={styles.eyebrow}>{text.detail}</p>
        <h2 className={styles.title}>{client?.label ?? kindLabel}</h2>
        <p className={styles.subline}>{kindLabel} · {formatDateTime(appointment.start, locale)} — {endLabel}</p>
      </div>
      <div className={styles.headerActions}>{canEdit && onSave ? <button type="button" className={styles.primaryButton} onClick={() => startEdit()} disabled={busy}>{text.edit}</button> : null}{isConfirmed && onProposeTime ? <button type="button" className={styles.secondaryButton} onClick={() => startEdit(true)} disabled={busy}>{text.propose}</button> : null}{onClose ? <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={busy}>{text.close}</button> : null}</div>
    </header>

    <div className={styles.badges}><span className={styles.status}>{statusLabel}</span>{!canEdit ? <span className={styles.readOnlyBadge}>{text.readOnly}</span> : null}{appointment.proposal ? <span className={styles.proposalBadge}>{text.propose}: {formatDateTime(appointment.proposal.start, locale)}</span> : null}</div>
    {source && !sourceIsCase ? <p className={styles.source}>{source.href ? <a href={source.href}>{source.label}</a> : source.label}</p> : null}
    {message ? <p className={`${styles.message} ${message.tone === "error" ? styles.error : ""}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p> : null}

    <dl className={styles.detailGrid}>
      <div><dt>{text.time}</dt><dd>{formatDateTime(appointment.start, locale)} — {endLabel}</dd></div>
      <div><dt>{text.client}</dt><dd>{client?.href ? <a href={client.href}>{client.label}</a> : client?.label ?? text.noValue}</dd></div>
      <div><dt>{text.case}</dt><dd>{caseOption?.href ? <a href={caseOption.href}>{caseOption.label}</a> : caseOption?.label ?? text.noValue}</dd></div>
      <div><dt>{text.location}</dt><dd>{appointment.location || text.noValue}</dd></div>
      <div><dt>{text.reminder}</dt><dd>{appointment.reminderMinutes > 0 ? `${appointment.reminderMinutes}分前` : text.noValue}</dd></div>
    </dl>

    <section className={styles.propertySection}>
      <h3>{text.properties}</h3>
      {propertyOptions.length > 0 ? <ol className={styles.propertyList}>{propertyOptions.map((property, index) => <li key={property.id}><span>{index + 1}</span>{property.href ? <a href={property.href}>{property.label}</a> : property.label}</li>)}</ol> : <p className={styles.muted}>{text.noValue}</p>}
    </section>

    {onCommand ? <div className={styles.commandRow} aria-label={text.detail}>{appointment.status === "tentative" ? <button type="button" className={styles.secondaryButton} onClick={() => runCommand("confirm")} disabled={busy}>{text.confirm}</button> : null}{canStart ? <button type="button" className={styles.secondaryButton} onClick={() => runCommand("start")} disabled={busy}>{text.start}</button> : null}{isActive ? <><button type="button" className={styles.secondaryButton} onClick={() => runCommand("complete")} disabled={busy}>{text.complete}</button><button type="button" className={styles.secondaryButton} onClick={() => runCommand("no_show")} disabled={busy}>{text.noShow}</button></> : null}<button type="button" className={styles.secondaryButton} onClick={() => runCommand("followup", followupPayload)} disabled={busy || !appointment.clientId}>{text.followup}</button>{appointment.proposal ? <><button type="button" className={styles.secondaryButton} onClick={() => runCommand("accept")} disabled={busy}>{text.accept}</button><button type="button" className={styles.secondaryButton} onClick={() => runCommand("reject")} disabled={busy}>{text.reject}</button></> : null}{canCancel ? <button type="button" className={styles.dangerButton} onClick={() => runCommand("cancel")} disabled={busy}>{text.cancel}</button> : null}</div> : null}

    <div className={styles.reachableRow}><button type="button" className={styles.linkButton} aria-expanded={historyOpen} onClick={() => setHistoryOpen((value) => !value)}>{historyOpen ? text.close : text.open} · {text.history} ({appointment.history.length})</button><button type="button" className={styles.linkButton} aria-expanded={feedbackOpen} onClick={() => setFeedbackOpen((value) => !value)}>{feedbackOpen ? text.close : text.open} · {text.feedback} ({feedbackEntries.length})</button></div>
    {historyOpen ? <section className={styles.reachablePanel}><h3>{text.history}</h3>{appointment.history.length > 0 ? <ol className={styles.historyList}>{appointment.history.map((item, index) => <li key={`${item.at}-${index}`}><strong>{item.action}</strong><span>{formatDateTime(item.at, locale)} · {item.actor}</span><p>{item.summary}</p></li>)}</ol> : <p className={styles.muted}>{text.noHistory}</p>}</section> : null}
    {feedbackOpen ? <section className={styles.reachablePanel}><h3>{text.feedback}</h3>{feedbackEntries.length > 0 ? <ul className={styles.feedbackList}>{feedbackEntries.map(([propertyId, value]) => <li key={propertyId}><strong>{optionFor(properties, propertyId)?.label ?? propertyId}</strong><p>{value}</p></li>)}</ul> : <p className={styles.muted}>{text.noFeedback}</p>}</section> : null}
  </article>;
}
