"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  CALENDAR_KIND_LABELS,
  type CalendarAppointment,
  type CalendarCommandPayload,
  type CalendarKind,
  type CalendarOption,
} from "@/components/calendar-contract";
import {
  CalendarAppointmentSummary,
  type CalendarAppointmentCommand,
} from "@/components/calendar-appointment-summary";
import type {
  CalendarAppointmentDraft,
  CalendarAppointmentLocale,
  CalendarAppointmentSource,
} from "@/components/calendar-appointment-quick-create";
import styles from "./calendar-appointment-popover.module.css";

type CalendarPopoverView = "day" | "week" | "month" | "list";

function CloseIcon() {
  return <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 4 8 8M12 4l-8 8" /></svg>;
}
type CalendarAppointmentPopoverProps = {
  locale: CalendarAppointmentLocale;
  view: CalendarPopoverView;
  draft: CalendarAppointmentDraft;
  appointment?: CalendarAppointment;
  clients: CalendarOption[];
  cases: CalendarOption[];
  properties: CalendarOption[];
  source?: CalendarAppointmentSource;
  anchorElement: HTMLElement | null;
  anchorOffset?: { x: number; y: number };
  busy?: boolean;
  message?: { tone: "error" | "warning" | "success"; text: string } | null;
  onClose: () => void;
  onMoreOptions?: () => void;
  onChange: (draft: CalendarAppointmentDraft) => void;
  onSave: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onProposeTime?: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onCommand?: (command: CalendarAppointmentCommand, payload?: CalendarCommandPayload) => void | Promise<void>;
  onOpenFull?: () => void;
};

const copy = {
  ja: {
    create: "予定を作成",
    detail: "予定の概要",
    close: "閉じる",
    type: "種別",
    date: "日付",
    start: "開始",
    end: "終了",
    client: "顧客・人物",
    case: "案件",
    noClient: "選択してください",
    noCase: "案件を選択",
    properties: "物件・内見先",
    noProperties: "関連付けない",
    propertyHint: "複数選択できます。順番も保存します。",
    more: "詳細設定を開く",
    full: "完全な詳細を開く",
    save: "保存",
    saving: "保存中…",
    cancel: "キャンセル",
    unsaved: "入力した内容がまだ保存されていません。閉じると破棄されます。",
    keepEditing: "編集を続ける",
    discard: "破棄して閉じる",
    invalidRange: "終了は開始より後の時刻を指定してください。",
  },
  zh: {
    create: "快速创建预约",
    detail: "预约摘要",
    close: "关闭",
    type: "类型",
    date: "日期",
    start: "开始",
    end: "结束",
    client: "客户/人物",
    case: "案件",
    noClient: "请选择",
    noCase: "选择案件",
    properties: "物件/内见先",
    noProperties: "不关联",
    propertyHint: "可多选，顺序会一并保存。",
    more: "更多选项",
    full: "打开完整详情",
    save: "保存",
    saving: "保存中…",
    cancel: "取消",
    unsaved: "已填写的内容尚未保存，关闭会丢失这些内容。",
    keepEditing: "继续编辑",
    discard: "放弃内容并关闭",
    invalidRange: "结束时间必须晚于开始时间。",
  },
  ko: {
    create: "일정 만들기",
    detail: "일정 요약",
    close: "닫기",
    type: "종류",
    date: "날짜",
    start: "시작",
    end: "종료",
    client: "고객/관계자",
    case: "안건",
    noClient: "선택하세요",
    noCase: "안건 선택",
    properties: "매물/방문지",
    noProperties: "연결하지 않음",
    propertyHint: "여러 개를 선택하면 순서도 저장합니다.",
    more: "상세 설정 열기",
    full: "전체 상세 열기",
    save: "저장",
    saving: "저장 중…",
    cancel: "취소",
    unsaved: "입력한 내용이 아직 저장되지 않았습니다. 닫으면 내용이 삭제됩니다.",
    keepEditing: "계속 편집",
    discard: "삭제하고 닫기",
    invalidRange: "종료 시간은 시작 시간보다 늦어야 합니다.",
  },
} as const;

function splitWallDateTime(value: string): { date: string; time: string } {
  const [date = "", time = "09:00"] = value.split("T");
  return { date, time: time.slice(0, 5) || "09:00" };
}
function wallMinutes(value: string): number {
  const [date = "", time = ""] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return Date.UTC(year, (month || 1) - 1, day || 1, hour || 0, minute || 0);
}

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function minutesFromWallDateTime(value: string): number | null {
  const [, time = ""] = value.split("T");
  const [hour, minute] = time.split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return clamp(hour * 60 + minute, 0, 24 * 60);
}

function positionFor(anchor: DOMRect, anchorElement: HTMLElement | null, anchorOffset: { x: number; y: number } | undefined, draftStart: string, view: CalendarPopoverView, isCreate: boolean, size: { width: number; height: number } | null): CSSProperties {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = size?.width ?? (isCreate ? 466 : 352);
  const height = size?.height ?? (isCreate ? 620 : 380);
  const gap = 4;
  const horizontalMin = 8;
  const horizontalMax = Math.max(horizontalMin, viewportWidth - width - horizontalMin);
  const leftOfAnchor = anchor.left - width - gap;
  const rightOfAnchor = anchor.right + gap;
  const preferLeft = isCreate && view === "day";
  const left = preferLeft
    ? leftOfAnchor >= horizontalMin ? leftOfAnchor : rightOfAnchor <= horizontalMax ? rightOfAnchor : clamp(anchor.left, horizontalMin, horizontalMax)
    : rightOfAnchor <= horizontalMax ? rightOfAnchor : leftOfAnchor >= horizontalMin ? leftOfAnchor : clamp(anchor.left, horizontalMin, horizontalMax);
  const topLimit = Math.max(8, viewportHeight - height - 8);
  const isTimeTrack = isCreate && anchorElement?.matches("[data-calendar-day-track]");
  const selectedMinutes = minutesFromWallDateTime(draftStart);
  const selectedOffsetY = anchorOffset?.y ?? (selectedMinutes === null ? 0 : (selectedMinutes / (24 * 60)) * anchor.height);
  const targetTop = isTimeTrack ? anchor.top + clamp(selectedOffsetY, 0, Math.max(0, anchor.height)) : anchor.top;
  const top = isCreate && view === "day"
    ? clamp(Math.min(targetTop, topLimit), 8, topLimit)
    : isCreate && isTimeTrack
      ? clamp(targetTop, 8, topLimit)
      : clamp(anchor.top, 8, topLimit);
  return { left, top };
}

export function CalendarAppointmentPopover({
  locale,
  view,
  draft,
  appointment,
  clients,
  cases,
  properties,
  source,
  anchorElement,
  anchorOffset,
  busy = false,
  message,
  onClose,
  onMoreOptions,
  onChange,
  onSave,
  onProposeTime,
  onCommand,
  onOpenFull,
}: CalendarAppointmentPopoverProps) {
  const text = copy[locale];
  const isCreate = !appointment;
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLElement | null>(null);
  const [initialDraft] = useState(() => draft);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [popoverSize, setPopoverSize] = useState<{ width: number; height: number } | null>(null);
  const [closeGuardOpen, setCloseGuardOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const keepEditingButtonRef = useRef<HTMLButtonElement | null>(null);
  const guardReturnFocusRef = useRef<HTMLElement | null>(null);
  const start = splitWallDateTime(draft.start);
  const end = splitWallDateTime(draft.end);
  const kindEntries = useMemo(() => Object.entries(CALENDAR_KIND_LABELS) as Array<[CalendarKind, Record<CalendarAppointmentLocale, string>]>, []);
  const dirty = isCreate && !sameDraft(draft, initialDraft);

  const requestClose = useCallback(() => {
    if (dirty) {
      const activeElement = document.activeElement;
      guardReturnFocusRef.current = activeElement instanceof HTMLElement && popoverRef.current?.contains(activeElement) ? activeElement : closeButtonRef.current;
      setCloseGuardOpen(true);
    }
    else onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (closeGuardOpen) keepEditingButtonRef.current?.focus();
  }, [closeGuardOpen]);

  useEffect(() => {
    const updatePosition = () => {
      if (!anchorElement || !anchorElement.isConnected) {
        setAnchorRect(null);
        return;
      }
      setAnchorRect(anchorElement.getBoundingClientRect());
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorElement]);

  useLayoutEffect(() => {
    const node = popoverRef.current;
    if (!node) return undefined;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const next = { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
      setPopoverSize((current) => current && current.width === next.width && current.height === next.height ? current : next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (closeGuardOpen) {
        setCloseGuardOpen(false);
        const returnFocus = guardReturnFocusRef.current;
        guardReturnFocusRef.current = null;
        requestAnimationFrame(() => {
          if (returnFocus?.isConnected) returnFocus.focus();
          else closeButtonRef.current?.focus();
        });
        return;
      }
      requestClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeGuardOpen, requestClose]);

  function keepEditing() {
    setCloseGuardOpen(false);
    const returnFocus = guardReturnFocusRef.current;
    guardReturnFocusRef.current = null;
    requestAnimationFrame(() => {
      if (returnFocus?.isConnected) returnFocus.focus();
      else closeButtonRef.current?.focus();
    });
  }

  function patch(partial: Partial<CalendarAppointmentDraft>) {
    setValidationError(null);
    onChange({ ...draft, ...partial });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (wallMinutes(draft.end) <= wallMinutes(draft.start)) {
      setValidationError(text.invalidRange);
      return;
    }
    void onSave(draft);
  }

  const positionStyle = anchorRect ? positionFor(anchorRect, anchorElement, anchorOffset, draft.start, view, isCreate, popoverSize) : { left: 8, top: 8 };
  const popoverClassName = `${styles.popover} ${isCreate ? styles.createPopover : styles.detailPopover}`;

  return <>
    <button type="button" className={styles.dismissLayer} aria-label={text.close} onPointerDown={(event) => { event.preventDefault(); requestClose(); }} />
    <section ref={popoverRef} className={popoverClassName} style={positionStyle} role="dialog" aria-modal="false" aria-label={isCreate ? text.create : text.detail} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      {isCreate ? <>
        <header className={styles.header}>
          <div><h2 className={styles.title}>{text.create}</h2></div>
          <div className={styles.headerActions}><button ref={closeButtonRef} type="button" className={styles.iconButton} onClick={requestClose} aria-label={text.close} title={text.close}><CloseIcon /></button></div>
        </header>
        <div className={styles.body}>
          <form className={styles.form} onSubmit={submit}>
            {message ? <div className={`${styles.message} ${message.tone === "error" ? styles.errorMessage : ""}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</div> : null}
            {validationError ? <div className={`${styles.message} ${styles.errorMessage}`} role="alert">{validationError}</div> : null}
            <div className={styles.fieldGrid}>
              <label className={styles.field}><span className={styles.label}>{text.type}</span><select value={draft.kind} onChange={(event) => patch({ kind: event.target.value as CalendarKind })}>{kindEntries.map(([key, labels]) => <option key={key} value={key}>{labels[locale]}</option>)}</select></label>
              <label className={styles.field}><span className={styles.label}>{text.client}</span><select value={draft.clientId} onChange={(event) => patch({ clientId: event.target.value })}><option value="">{text.noClient}</option>{clients.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
              <label className={styles.field}><span className={styles.label}>{text.date} · {text.start}</span><input type="date" value={start.date} onChange={(event) => patch({ start: `${event.target.value}T${start.time}` })} /></label>
              <label className={styles.field}><span className={styles.label}>{text.start}</span><input type="time" value={start.time} onChange={(event) => patch({ start: `${start.date}T${event.target.value}` })} /></label>
              <label className={styles.field}><span className={styles.label}>{text.date} · {text.end}</span><input type="date" value={end.date} onChange={(event) => patch({ end: `${event.target.value}T${end.time}` })} /></label>
              <label className={styles.field}><span className={styles.label}>{text.end}</span><input type="time" value={end.time} onChange={(event) => patch({ end: `${end.date}T${event.target.value}` })} /></label>
              <label className={`${styles.field} ${styles.fieldFull}`}><span className={styles.label}>{text.case}</span><select value={draft.caseId} onChange={(event) => patch({ caseId: event.target.value })}><option value="">{text.noCase}</option>{cases.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
              <label className={`${styles.field} ${styles.fieldFull}`}><span className={styles.label}>{text.properties}</span><select multiple value={draft.propertyIds} onChange={(event) => patch({ propertyIds: Array.from(event.currentTarget.selectedOptions, (option) => option.value) })}>{properties.length > 0 ? properties.map((option) => <option key={option.id} value={option.id}>{option.label}</option>) : <option disabled value="">{text.noProperties}</option>}</select></label>
            </div>
            <p className={styles.hint}>{text.propertyHint}</p>
            {closeGuardOpen ? <div className={styles.closeGuard} role="alertdialog" aria-label={text.unsaved}><p>{text.unsaved}</p><div className={styles.closeGuardActions}><button ref={keepEditingButtonRef} type="button" className={styles.secondaryButton} onClick={keepEditing}>{text.keepEditing}</button><button type="button" className={styles.dangerButton} onClick={onClose}>{text.discard}</button></div></div> : null}
            <footer className={styles.footer}><span className={styles.footerHint}>{source ? source.label : ""}</span><div className={styles.footerActions}><button type="button" className={styles.secondaryButton} onClick={onMoreOptions}>{text.more}</button><button type="submit" className={styles.primaryButton} disabled={busy}>{busy ? text.saving : text.save}</button></div></footer>
          </form>
        </div>
      </> : appointment ? <>
        <div className={`${styles.body} ${styles.summary}`}><CalendarAppointmentSummary locale={locale} appointment={appointment} clients={clients} cases={cases} properties={properties} source={source} busy={busy} canEdit={appointment.can?.write !== false} message={message} onClose={onClose} onOpenFull={onOpenFull} compact onSave={onSave} onProposeTime={onProposeTime} onCommand={onCommand} /></div>
      </> : null}
    </section>
  </>;
}
