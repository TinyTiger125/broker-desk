"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  CALENDAR_KIND_LABELS,
  type CalendarKind,
  type CalendarOption,
} from "@/components/calendar-contract";
import { parseWallDate, wallDateTime } from "@/components/calendar-utils";
import styles from "./calendar-appointment-quick-create.module.css";

export type CalendarAppointmentLocale = "ja" | "zh" | "ko";

export type CalendarAppointmentDraft = {
  kind: CalendarKind;
  start: string;
  end: string;
  clientId: string;
  caseId: string;
  propertyIds: string[];
  location: string;
  note: string;
  reminderMinutes: number;
};

export type CalendarAppointmentSource = {
  label: string;
  href?: string;
};

type CalendarAppointmentQuickCreateProps = {
  locale: CalendarAppointmentLocale;
  draft: CalendarAppointmentDraft;
  clients: CalendarOption[];
  cases: CalendarOption[];
  properties: CalendarOption[];
  source?: CalendarAppointmentSource;
  disabled?: boolean;
  saving?: boolean;
  lockTime?: boolean;
  submitLabel?: string;
  title?: string;
  stickyFooter?: boolean;
  formId?: string;
  showFooter?: boolean;
  showHeaderCancel?: boolean;
  onChange: (draft: CalendarAppointmentDraft) => void;
  onSave: (draft: CalendarAppointmentDraft) => void | Promise<void>;
  onCancel?: () => void;
};

const copy = {
  ja: {
    title: "予定を作成",
    source: "関連元",
    type: "種別",
    client: "顧客・人物",
    noClient: "選択してください",
    case: "案件",
    noCase: "案件を選択",
    start: "開始",
    end: "終了",
    date: "日付",
    time: "時刻",
    duration: "時間",
    minutes: "分",
    location: "集合場所",
    properties: "物件・内見先",
    propertySearch: "物件を検索して追加",
    noProperties: "物件を追加すると、見る順番を指定できます。",
    addProperties: "物件を追加",
    hideProperties: "候補を閉じる",
    moveUp: "上へ",
    moveDown: "下へ",
    remove: "外す",
    more: "詳細設定を開く",
    less: "詳細設定を閉じる",
    reminder: "事前通知",
    reminderNone: "通知なし",
    note: "メモ",
    notePlaceholder: "当日の確認事項",
    timeLocked: "確定済みの時間は直接変更できません。改期提案から送信してください。",
    invalidRange: "終了は開始より後の時刻を指定してください。",
    cancel: "キャンセル",
    save: "保存",
    saving: "保存中…",
    add: "追加",
  },
  zh: {
    title: "新建预约",
    source: "关联来源",
    type: "类型",
    client: "客户/人物",
    noClient: "请选择",
    case: "案件",
    noCase: "选择案件",
    start: "开始",
    end: "结束",
    date: "日期",
    time: "时间",
    duration: "时长",
    minutes: "分钟",
    location: "集合地点",
    properties: "物件/内见先",
    propertySearch: "搜索并追加物件",
    noProperties: "添加物件后，可以调整查看顺序。",
    addProperties: "添加物件",
    hideProperties: "收起候选",
    moveUp: "上移",
    moveDown: "下移",
    remove: "移除",
    more: "展开更多设置",
    less: "收起更多设置",
    reminder: "提前提醒",
    reminderNone: "不提醒",
    note: "备注",
    notePlaceholder: "当天需要确认的内容",
    timeLocked: "已确认的时间不能直接修改。请从“提出改期”发送提议。",
    invalidRange: "结束时间必须晚于开始时间。",
    cancel: "取消",
    save: "保存",
    saving: "保存中…",
    add: "追加",
  },
  ko: {
    title: "새 일정",
    source: "연결된 원본",
    type: "종류",
    client: "고객/관계자",
    noClient: "선택하세요",
    case: "안건",
    noCase: "안건 선택",
    start: "시작",
    end: "종료",
    date: "날짜",
    time: "시간",
    duration: "시간",
    minutes: "분",
    location: "집합 장소",
    properties: "매물/방문지",
    propertySearch: "매물 검색 후 추가",
    noProperties: "매물을 추가하면 방문 순서를 바꿀 수 있습니다.",
    addProperties: "매물 추가",
    hideProperties: "후보 닫기",
    moveUp: "위로",
    moveDown: "아래로",
    remove: "제거",
    more: "상세 설정 열기",
    less: "상세 설정 닫기",
    reminder: "사전 알림",
    reminderNone: "알림 없음",
    note: "메모",
    notePlaceholder: "당일 확인할 내용",
    timeLocked: "확정된 시간은 직접 변경할 수 없습니다. 일정 변경 제안으로 보내세요.",
    invalidRange: "종료 시간은 시작 시간보다 늦어야 합니다.",
    cancel: "취소",
    save: "저장",
    saving: "저장 중…",
    add: "추가",
  },
} as const;

const durations = [30, 60, 90, 120] as const;

function splitWallDateTime(value: string): { date: string; time: string } {
  const [date = "", time = "09:00"] = value.split("T");
  return { date, time: time.slice(0, 5) || "09:00" };
}
function durationBetween(start: string, end: string): number | null {
  const difference = parseWallDate(end).getTime() - parseWallDate(start).getTime();
  return difference > 0 ? Math.round(difference / 60000) : null;
}
function endAtDuration(start: string, minutes: number): string {
  const end = parseWallDate(start);
  end.setMinutes(end.getMinutes() + minutes);
  return wallDateTime(end);
}

function labelsFor(locale: CalendarAppointmentLocale, kind: CalendarKind): string {
  return CALENDAR_KIND_LABELS[kind][locale];
}

function moveProperty(propertyIds: string[], index: number, direction: -1 | 1): string[] {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= propertyIds.length) return propertyIds;
  const next = [...propertyIds];
  [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
  return next;
}

export function CalendarAppointmentQuickCreate({
  locale,
  draft,
  clients,
  cases,
  properties,
  source,
  disabled = false,
  saving = false,
  lockTime = false,
  submitLabel,
  title,
  stickyFooter = false,
  formId,
  showFooter = true,
  showHeaderCancel = true,
  onChange,
  onSave,
  onCancel,
}: CalendarAppointmentQuickCreateProps) {
  const text = copy[locale];
  const [moreOpen, setMoreOpen] = useState(false);
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [propertyQuery, setPropertyQuery] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const start = splitWallDateTime(draft.start);
  const end = splitWallDateTime(draft.end);
  const currentDuration = durationBetween(draft.start, draft.end);
  const selectedPropertySet = useMemo(() => new Set(draft.propertyIds), [draft.propertyIds]);
  const propertyResults = useMemo(() => {
    const query = propertyQuery.trim().toLocaleLowerCase();
    return properties.filter((property) => !selectedPropertySet.has(property.id) && (!query || property.label.toLocaleLowerCase().includes(query))).slice(0, 8);
  }, [properties, propertyQuery, selectedPropertySet]);

  function patch(partial: Partial<CalendarAppointmentDraft>) {
    setValidationError(null);
    onChange({ ...draft, ...partial });
  }

  function patchStart(date: string, time: string) {
    patch({ start: `${date}T${time}` });
  }

  function patchEnd(date: string, time: string) {
    patch({ end: `${date}T${time}` });
  }

  function chooseDuration(minutes: number) {
    patch({ end: endAtDuration(draft.start, minutes) });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (parseWallDate(draft.end) <= parseWallDate(draft.start)) {
      setValidationError(text.invalidRange);
      return;
    }
    setValidationError(null);
    void onSave(draft);
  }

  return (
    <form id={formId} className={styles.card} onSubmit={handleSubmit}>
      <div className={styles.header}>
        <div>
          <p className={styles.eyebrow}>{title ?? text.title}</p>
          {source ? <p className={styles.source}>{text.source}: {source.href ? <a href={source.href}>{source.label}</a> : source.label}</p> : null}
        </div>
        {onCancel && showHeaderCancel ? <button type="button" className={styles.buttonSecondary} onClick={onCancel} disabled={disabled || saving}>{text.cancel}</button> : null}
      </div>

      <div className={styles.mainGrid}>
        <label className={styles.field}>
          <span className={styles.label}>{text.type}</span>
          <select className={styles.control} value={draft.kind} onChange={(event) => patch({ kind: event.target.value as CalendarKind })} disabled={disabled || saving}>
            {Object.keys(CALENDAR_KIND_LABELS).map((kind) => <option key={kind} value={kind}>{labelsFor(locale, kind as CalendarKind)}</option>)}
          </select>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>{text.client}</span>
          <select className={styles.control} value={draft.clientId} onChange={(event) => patch({ clientId: event.target.value })} disabled={disabled || saving}>
            <option value="">{text.noClient}</option>
            {clients.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>

        <fieldset className={`${styles.fieldset} ${styles.fullWidth}`} disabled={disabled || saving || lockTime}>
          <legend className={styles.label}>{text.start} / {text.end}</legend>
          <div className={styles.timeGrid}>
            <div className={styles.timeGroup}>
              <span className={styles.timeGroupLabel}>{text.start}</span>
              <div className={styles.timeFields}>
                <label className={styles.timeField}><span>{text.date}</span><input className={styles.control} type="date" value={start.date} onChange={(event) => patchStart(event.target.value, start.time)} /></label>
                <label className={styles.timeField}><span>{text.time}</span><input className={styles.control} type="time" value={start.time} onChange={(event) => patchStart(start.date, event.target.value)} /></label>
              </div>
            </div>
            <span className={styles.timeSeparator} aria-hidden="true">–</span>
            <div className={styles.timeGroup}>
              <span className={styles.timeGroupLabel}>{text.end}</span>
              <div className={styles.timeFields}>
                <label className={styles.timeField}><span>{text.date}</span><input className={styles.control} type="date" value={end.date} onChange={(event) => patchEnd(event.target.value, end.time)} /></label>
                <label className={styles.timeField}><span>{text.time}</span><input className={styles.control} type="time" value={end.time} onChange={(event) => patchEnd(end.date, event.target.value)} /></label>
              </div>
            </div>
          </div>
          {lockTime ? <p className={styles.fieldHint}>{text.timeLocked}</p> : null}
          <div className={styles.durationRow} aria-label={text.duration}>
            <span className={styles.durationLabel}>{text.duration}</span>
            {durations.map((minutes) => <button key={minutes} type="button" className={`${styles.durationButton} ${currentDuration === minutes ? styles.durationButtonActive : ""}`} onClick={() => chooseDuration(minutes)} disabled={disabled || saving || lockTime}>{minutes}{text.minutes}</button>)}
            {currentDuration !== null && !durations.includes(currentDuration as (typeof durations)[number]) ? <span className={styles.durationCustom}>{currentDuration}{text.minutes}</span> : null}
          </div>
        </fieldset>

        <label className={`${styles.field} ${styles.fullWidth}`}>
          <span className={styles.label}>{text.location}</span>
          <input className={styles.control} value={draft.location} onChange={(event) => patch({ location: event.target.value })} disabled={disabled || saving} />
        </label>

        <fieldset className={`${styles.fieldset} ${styles.fullWidth}`} disabled={disabled || saving}>
          <legend className={styles.label}>{text.properties}</legend>
          <div className={styles.propertyPicker}>
            <div className={styles.propertySearchRow}>
              <label className={styles.searchField}>
                <span className={styles.srOnly}>{text.propertySearch}</span>
                <input className={styles.control} type="search" value={propertyQuery} onFocus={() => setPropertyPickerOpen(true)} onChange={(event) => { setPropertyPickerOpen(true); setPropertyQuery(event.target.value); }} placeholder={text.propertySearch} />
              </label>
              <button type="button" className={styles.propertyToggle} aria-expanded={propertyPickerOpen} onClick={() => setPropertyPickerOpen((value) => !value)}>{propertyPickerOpen ? text.hideProperties : text.addProperties}</button>
            </div>
            {propertyPickerOpen && propertyResults.length > 0 ? <div className={styles.propertyResults} aria-label={text.propertySearch}>{propertyResults.map((property) => <button key={property.id} type="button" className={styles.propertyResult} onClick={() => { patch({ propertyIds: [...draft.propertyIds, property.id] }); setPropertyQuery(""); }}>{property.label}<span>{text.add}</span></button>)}</div> : null}
            {draft.propertyIds.length > 0 ? <ol className={styles.selectedProperties}>
              {draft.propertyIds.map((propertyId, index) => {
                const property = properties.find((option) => option.id === propertyId);
                return <li key={propertyId} className={styles.selectedProperty}><span className={styles.order}>{index + 1}</span><span className={styles.propertyName}>{property?.label ?? propertyId}</span><div className={styles.propertyActions}><button type="button" className={styles.textButton} onClick={() => patch({ propertyIds: moveProperty(draft.propertyIds, index, -1) })} disabled={index === 0}>{text.moveUp}</button><button type="button" className={styles.textButton} onClick={() => patch({ propertyIds: moveProperty(draft.propertyIds, index, 1) })} disabled={index === draft.propertyIds.length - 1}>{text.moveDown}</button><button type="button" className={styles.removeButton} onClick={() => patch({ propertyIds: draft.propertyIds.filter((id) => id !== propertyId) })}>{text.remove}</button></div></li>;
              })}
            </ol> : <p className={styles.fieldHint}>{text.noProperties}</p>}
          </div>
        </fieldset>
      </div>

      <div className={styles.moreSettings}>
        <button type="button" className={styles.expandButton} aria-expanded={moreOpen} onClick={() => setMoreOpen((value) => !value)} disabled={disabled || saving}>{moreOpen ? text.less : text.more}</button>
        {moreOpen ? <div className={styles.moreGrid}>
          <label className={styles.field}>
            <span className={styles.label}>{text.case}</span>
            <select className={styles.control} value={draft.caseId} onChange={(event) => patch({ caseId: event.target.value })} disabled={disabled || saving}>
              <option value="">{text.noCase}</option>
              {cases.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>{text.reminder}</span>
            <select className={styles.control} value={draft.reminderMinutes} onChange={(event) => patch({ reminderMinutes: Number(event.target.value) })} disabled={disabled || saving}>
              {[0, 5, 15, 30, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes === 0 ? text.reminderNone : `${minutes}${text.minutes}`}</option>)}
            </select>
          </label>
          <label className={`${styles.field} ${styles.fullWidth}`}>
            <span className={styles.label}>{text.note}</span>
            <textarea className={styles.textarea} value={draft.note} onChange={(event) => patch({ note: event.target.value })} placeholder={text.notePlaceholder} disabled={disabled || saving} />
          </label>
        </div> : null}
      </div>

      {validationError ? <p className={styles.error} role="alert">{validationError}</p> : null}
      {showFooter ? <div className={`${styles.footer} ${stickyFooter ? styles.stickyFooter : ""}`}>
        {onCancel ? <button type="button" className={styles.buttonSecondary} onClick={onCancel} disabled={disabled || saving}>{text.cancel}</button> : null}
        <button type="submit" className={styles.buttonPrimary} disabled={disabled || saving}>{saving ? text.saving : submitLabel ?? text.save}</button>
      </div> : null}
    </form>
  );
}
