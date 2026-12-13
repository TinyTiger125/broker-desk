"use client";

import { sameTextBatch, quickDetailLabel, QUICK_RULE_KEYS, QUICK_LAND_NOTE_KEYS, isLandNote } from "@/lib/property-quick-fields";
import { Input as AntInput, Button as AntButton } from "antd";

import {Button as NativeButton, Collapse, Select, Checkbox, Card, Flex, Space, Typography, Tag, theme} from "antd";
import {CheckOutlined,LockOutlined,UnlockOutlined} from "@ant-design/icons";
import Link from "next/link";
import { ValueStateInput as NativeInput, hasFieldContent } from "./value-state-input";
const NativePropertyPage = createContext(false);
import { createContext, useContext, Fragment, useActionState, useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { PropertyReviewState } from "@/lib/property-review-state";
import type { Locale } from "@/lib/locale";
import type { PropertyFormActionState, PropertyFormValues } from "@/app/actions";
import { endSubmission, handleFormSubmit, type SubmissionLock } from "@/components/form-submission-lock";
import { Button } from "@/components/ui-foundation";
import { EntryFilePicker, replaceEntryFiles } from "@/components/entry-file-picker";
import { createEntryIntentId, EntryPreview, type EntryPreviewCandidate } from "@/components/entry-preview";
import { useEntryDraft } from "@/components/use-entry-draft";
import { formatJapanesePostalCode, isValidJapanesePostalCode, normalizeJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { validatePropertyReviewValue } from "@/lib/property-entry-review";
import {
  PROPERTY_BUSINESS_FIELDS,
  PROPERTY_BUSINESS_GROUPS,
  propertyBusinessFieldDetailKey,
  propertyBusinessFieldDetailValue,
  propertyBusinessFieldValue,
  type PropertyBusinessField,
  type PropertyBusinessGroup,
} from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";
import { PROPERTY_ROAD_FIELD_DEFINITIONS, normalizePropertyRoadRows, parsePropertyRoadReviewKey, serializePropertyRoadRows, type PropertyRoadFieldKey, type PropertyRoadRow } from "@/lib/property-road-rows";

type PropertyFormAction = (
  previousState: PropertyFormActionState,
  formData: FormData,
) => Promise<PropertyFormActionState>;

type PropertyResponsiveFormProps = {
  action: PropertyFormAction;
  locale: Locale;
  initialValues: PropertyFormValues;
  initialBusinessFields?: Record<string, string>;
  quickRead?: boolean;
  initialReviewState?: PropertyReviewState;
  returnTo: string;
  propertyId?: string;
  onCreated?: (record: { id: string; name: string }) => void;
  onSaved?: (record: { id: string; name: string; values: PropertyFormValues }) => void;
  onCancel?: () => void;
  formId?: string;
  hideActions?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onSubmitStart?: () => void;
  /** Enable the unified new-entry file picker. Files use the uploadFile protocol. */
  entryUpload?: boolean;
  /** Stable tenant/user/object sessionStorage key for edit drafts. */
  entryDraftKey?: string;
  /** Fields successfully confirmed by the document review redirect. */
  entryAppliedFields?: readonly string[];
  /** Local-only sample review keys. Never pass this for a normal or production entry. */
  localSample?: {
    storageKey: string;
    reviews: readonly string[];
    /** Local-only journey mode never invokes the supplied server action. */
    localOnly?: boolean;
    /** Reopen the last explicit local save rather than the current draft. */
    resumeSaved?: boolean;
    journey?: {
      fileName: string;
      values: Partial<PropertyFormValues>;
      businessFields: Record<string, string>;
    };
  };
  /** Local-only repeated road rows; absent on normal records and production paths. */
  localRoadRows?: readonly PropertyRoadRow[];
};

type LocalSampleReview = {
  reviewed: boolean;
  onConfirm: () => void;
};

type LocalJourneyStatus = "idle" | "reading" | "ready" | "saved" | "error";

type LocalJourneyState = {
  status: LocalJourneyStatus;
  readAt?: string;
  savedAt?: string;
  nextAction?: "room" | "review" | "resume";
  error?: string;
};

const copy = {
  ja: {
    basic: "基本情報",
    money: "価格・費用・面積",
    detail: "補足情報",
    name: "物件名",
    furigana: "物件名かな",
    area: "エリア",
    address: "所在地",
    roomNumber: "部屋番号",
    postalCode: "郵便番号",
    usage: "用途",
    listingPrice: "価格",
    listingRent: "参考月額賃料",
    listingCommonFee: "参考共益費",
    managementFee: "管理費",
    repairFee: "修繕積立金",
    sizeSqm: "専有面積",
    notes: "備考",
    yen: "円",
    sqm: "㎡",
    optional: "任意",
    save: "保存",
    basicHint: "物件の識別情報です。所在地や部屋番号は分かる範囲で入力します。",
    moneyHint: "価格・費用は未確認なら空欄のまま保存できます。",
    detailHint: "補足事項を残します。",
    read: "読み取る",
    saveAndRead: "保存して読み取る",
    cancel: "キャンセル",
    errorSummary: "入力内容を確認してください。",
    saving: "保存中…",
    postalLookup: "郵便番号から住所を補完",
    postalSearch: "住所検索",
    postalLookupLoading: "住所を確認中…",
    postalLookupNotFound: "該当する郵便番号が見つかりません。詳細住所はそのまま入力してください。",
    postalLookupUnavailable: "郵便番号データを利用できません。詳細住所を確認してください。",
    postalLookupInvalid: "郵便番号は7桁で入力してください。",
    filledCount: (filled: number, total: number) => `入力済み ${filled}/${total} 項目`,
    localSampleConfirm: "この値を確認済みにする",
    localSampleConfirmGroup: (remaining: number) => `残り${remaining}件を確認`,
    localSampleLock: "基本情報をロック",
    localSampleUnlock: "基本情報をロック解除",
    localSampleLockGroup: (group: string) => `${group}をロック`,
    localSampleUnlockGroup: (group: string) => `${group}をロック解除`,
    localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `入力済み ${filled}/${filledTotal}・確認済み ${reviewed}/${reviewTotal}（残り${remaining}）`,
    collapseAll: "すべて折りたたむ",
    localJourneyTitle: "合成の重要事項説明書",
    localJourneyDescription: "これはローカル専用の合成資料です。実際の物件記録や読み取りサービスには接続しません。",
    localJourneyRead: "合成資料を読み取る",
    localJourneyReading: "合成資料を読み取り中…",
    localJourneyReady: "読み取り完了。確認できた項目だけフォームに反映しました。",
    localJourneySaved: "ローカル記録を保存しました。次回もこの画面から続けられます。",
    localJourneyNextRoom: "次の操作：部屋番号を入力して、保存を続けます（空欄のままでも全体の必須項目ではありません）。",
    localJourneyNextReview: "次の操作：未確認の項目を確認するか、保存済みの内容を続けます。",
    localJourneySavedAt: (time: string) => `前回保存：${time}`,
    localJourneyLastReadAt: (time: string) => `読み取り時刻：${time}`,
    localJourneyResume: "保存済みサンプルを再開",
    localJourneyClose: "サンプルを閉じる",
    localJourneyFocusRoom: "部屋番号へ移動",
    localJourneyFocusReview: "次の未確認項目へ",
    localJourneyProperty: "物件",
    localJourneyRoom: "部屋番号",
    localJourneyDocument: "資料",
    localJourneyRoomEmpty: "未入力",
    localJourneyRoomHint: "部屋番号は未入力です。このローカルサンプルでは任意項目です。全体の必須条件は変わりません。",
  },
  zh: {
    basic: "基本信息",
    money: "价格、费用与面积",
    detail: "补充说明",
    name: "物件名",
    furigana: "物件名拼音/假名",
    area: "区域",
    address: "所在地／地址",
    roomNumber: "房号",
    postalCode: "邮编",
    usage: "用途",
    listingPrice: "售价",
    listingRent: "参考月租",
    listingCommonFee: "参考共益费",
    managementFee: "管理费",
    repairFee: "修缮费",
    sizeSqm: "面积",
    notes: "备注",
    yen: "日元",
    sqm: "㎡",
    optional: "选填",
    save: "保存",
    basicHint: "物件识别信息；所在地和房号只填写已确认的内容。",
    moneyHint: "价格、费用未确认时可以留空保存。",
    detailHint: "记录补充说明。",
    read: "读取资料",
    saveAndRead: "保存后读取",
    cancel: "取消",
    errorSummary: "请检查以下输入内容。",
    saving: "保存中…",
    postalLookup: "从邮编补全地址",
    postalSearch: "查询地址",
    postalLookupLoading: "正在确认地址…",
    postalLookupNotFound: "未找到该邮编。请保留并补充详细地址。",
    postalLookupUnavailable: "邮编数据暂不可用，请确认详细地址。",
    postalLookupInvalid: "请输入7位邮编。",
    filledCount: (filled: number, total: number) => `已填 ${filled}/${total} 项`,
    localSampleConfirm: "确认此值",
    localSampleConfirmGroup: (remaining: number) => `确认剩余${remaining}项`,
    localSampleLock: "锁定基本信息",
    localSampleUnlock: "解除基本信息锁定",
    localSampleLockGroup: (group: string) => `锁定${group}`,
    localSampleUnlockGroup: (group: string) => `解除${group}锁定`,
    localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `已填 ${filled}/${filledTotal}・已核对 ${reviewed}/${reviewTotal}（剩余${remaining}）`,
    collapseAll: "全部收起",
    localJourneyTitle: "模拟重要事项说明书",
    localJourneyDescription: "这是仅限本地的合成资料，不连接真实物件记录或读取服务。",
    localJourneyRead: "读取合成资料",
    localJourneyReading: "正在读取合成资料…",
    localJourneyReady: "读取完成；仅将有限且可复核的项目写入表单。",
    localJourneySaved: "本地记录已保存；下次仍可从此页面继续。",
    localJourneyNextRoom: "下一步：补填房号后继续保存（房号不是全局必填项）。",
    localJourneyNextReview: "下一步：确认未复核项目，或继续处理已保存内容。",
    localJourneySavedAt: (time: string) => `上次保存：${time}`,
    localJourneyLastReadAt: (time: string) => `读取时间：${time}`,
    localJourneyResume: "继续本地记录",
    localJourneyClose: "关闭样例",
    localJourneyFocusRoom: "定位并展开房号",
    localJourneyFocusReview: "定位下一个待核对项",
    localJourneyProperty: "物件",
    localJourneyRoom: "房号",
    localJourneyDocument: "资料",
    localJourneyRoomEmpty: "未填写",
    localJourneyRoomHint: "房号当前为空；这是可在原位置补填的本地样例，不改变全局必填规则。",
  },
  ko: {
    basic: "기본 정보",
    money: "가격·비용·면적",
    detail: "보충 설명",
    name: "매물명",
    furigana: "매물명 후리가나",
    area: "에리어",
    address: "소재지／주소",
    roomNumber: "호수",
    postalCode: "우편번호",
    usage: "용도",
    listingPrice: "가격",
    listingRent: "참고 월세",
    listingCommonFee: "참고 공익비",
    managementFee: "관리비",
    repairFee: "수선 적립금",
    sizeSqm: "전용 면적",
    notes: "메모",
    yen: "엔",
    sqm: "㎡",
    optional: "선택",
    save: "저장",
    basicHint: "매물 식별 정보입니다. 확인된 소재지와 호수만 입력합니다.",
    moneyHint: "가격·비용은 확인 전에는 비워 두고 저장할 수 있습니다.",
    detailHint: "추가 확인 사항을 기록합니다.",
    read: "읽기",
    saveAndRead: "저장 후 읽기",
    cancel: "취소",
    errorSummary: "다음 입력 내용을 확인해 주세요.",
    saving: "저장 중…",
    postalLookup: "우편번호로 주소 보완",
    postalSearch: "주소 검색",
    postalLookupLoading: "주소 확인 중…",
    postalLookupNotFound: "해당 우편번호를 찾지 못했습니다. 상세 주소를 그대로 입력해 주세요.",
    postalLookupUnavailable: "우편번호 데이터를 사용할 수 없습니다. 상세 주소를 확인해 주세요.",
    postalLookupInvalid: "우편번호 7자리를 입력해 주세요.",
    filledCount: (filled: number, total: number) => `입력 ${filled}/${total}개`,
    localSampleConfirm: "이 값 확인",
    localSampleConfirmGroup: (remaining: number) => `남은 ${remaining}개 확인`,
    localSampleLock: "기본 정보 잠금",
    localSampleUnlock: "기본 정보 잠금 해제",
    localSampleLockGroup: (group: string) => `${group} 잠금`,
    localSampleUnlockGroup: (group: string) => `${group} 잠금 해제`,
    localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `입력 ${filled}/${filledTotal}·확인 ${reviewed}/${reviewTotal}（남은 항목 ${remaining}）`,
    collapseAll: "모두 접기",
    localJourneyTitle: "합성 중요사항설명서",
    localJourneyDescription: "로컬 전용 합성 자료입니다. 실제 매물 기록이나 읽기 서비스에 연결하지 않습니다.",
    localJourneyRead: "합성 자료 읽기",
    localJourneyReading: "합성 자료를 읽는 중…",
    localJourneyReady: "읽기 완료. 확인 가능한 제한 항목만 양식에 반영했습니다.",
    localJourneySaved: "로컬 기록을 저장했습니다. 다음에도 이 화면에서 계속할 수 있습니다.",
    localJourneyNextRoom: "다음 단계: 호수를 보완한 뒤 계속 저장합니다(호수는 전역 필수 항목이 아닙니다).",
    localJourneyNextReview: "다음 단계: 미확인 항목을 확인하거나 저장된 내용을 계속합니다.",
    localJourneySavedAt: (time: string) => `마지막 저장: ${time}`,
    localJourneyLastReadAt: (time: string) => `읽은 시간: ${time}`,
    localJourneyResume: "로컬 기록 계속",
    localJourneyClose: "샘플 닫기",
    localJourneyFocusRoom: "호수 위치로 이동해 펼치기",
    localJourneyFocusReview: "다음 미확인 항목으로 이동",
    localJourneyProperty: "매물",
    localJourneyRoom: "호수",
    localJourneyDocument: "자료",
    localJourneyRoomEmpty: "미입력",
    localJourneyRoomHint: "호수가 비어 있습니다. 원래 위치에서 보완하는 로컬 샘플이며 전역 필수 규칙을 변경하지 않습니다.",
  },
} as const;

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 outline-none transition focus:border-[#0046ad] focus:ring-2 focus:ring-blue-100 sm:text-sm";

const localSampleLegacyKeys = new Set<keyof PropertyFormValues>(["name", "area", "address", "furigana", "roomNumber", "postalCode", "usage"]);
const localSampleBusinessGroupId = PROPERTY_BUSINESS_GROUPS[0]?.id;
const basicInlineBusinessKeys = new Set(["c3_001", "c3_002", "c3_003", "c3_004", "c3_005"]);
const desktopBasicLayoutQuery = "(min-width: 768px)";

function useDesktopBasicLayout(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      const media = window.matchMedia(desktopBasicLayoutQuery);
      const handleChange = () => onStoreChange();
      media.addEventListener("change", handleChange);
      return () => media.removeEventListener("change", handleChange);
    },
    () => window.matchMedia(desktopBasicLayoutQuery).matches,
    () => true,
  );
}

function normalizePropertyReviewKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.startsWith("businessFields.")) return trimmed.slice("businessFields.".length);
  if (trimmed === "property_name") return "name";
  if (trimmed === "listing_price") return "listingPrice";
  return trimmed;
}

function findPropertyReviewField(key: string): PropertyBusinessField | undefined {
  const normalized = normalizePropertyReviewKey(key);
  const baseKey = normalized.endsWith("__detail") ? normalized.slice(0, -"__detail".length) : normalized;
  return PROPERTY_BUSINESS_FIELDS.find((field) => field.key === baseKey || field.legacyKey === baseKey);
}

function parseMultiValue(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function isFilledValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed.length > 0;
  } catch {
    // Plain text, including "0" and "無", is a filled value.
  }
  return true;
}

export function LocalSampleReviewControl({ locale, reviewed, locked, onConfirm, children, widthClassName }: LocalSampleReview & { locale: Locale; locked: boolean; children: ReactNode; widthClassName?: string }) {
  const text = copy[locale];
  const native = useContext(NativePropertyPage);
  const confirmClass = locked
    ? "border-slate-300 bg-slate-200 text-slate-500"
    : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100";
  const fillsRow = widthClassName?.split(/\s+/).includes("w-full") === true;
  return (
    <div className={`mt-2 ${fillsRow ? "flex w-full" : "inline-flex max-w-full"} min-w-0 items-start gap-2 align-middle text-xs`} data-testid="local-sample-field-review">
      <div className={`min-w-0 ${fillsRow ? "flex-1" : ""} ${widthClassName ?? ""}`}>{children}</div>
      <div className="flex shrink-0 items-start gap-1">
        {reviewed ? <span className="inline-block h-8 w-8" aria-hidden="true" /> : native ? <NativeButton htmlType="button" aria-label={text.localSampleConfirm} title={text.localSampleConfirm} disabled={locked} icon={<CheckOutlined/>} onClick={onConfirm}/> : <button type="button" disabled={locked} aria-disabled={locked || undefined} aria-label={text.localSampleConfirm} title={text.localSampleConfirm} className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border px-1 font-black ${confirmClass} disabled:cursor-not-allowed`} onClick={onConfirm}>✓</button>}
      </div>
    </div>
  );
}

function LocalPropertyJourneyPanel({
  locale,
  fileName,
  propertyName,
  roomNumber,
  state,
  onRead,
  onFocusRoom,
  onFocusReview,
}: {
  locale: Locale;
  fileName: string;
  propertyName: string;
  roomNumber: string;
  state: LocalJourneyState;
  onRead: () => void;
  onFocusRoom: () => void;
  onFocusReview: () => void;
}) {
  const text = copy[locale];
  const formatTime = (value: string | undefined) => value ? new Date(value).toLocaleString(locale === "zh" ? "zh-CN" : locale === "ko" ? "ko-KR" : "ja-JP", { dateStyle: "medium", timeStyle: "short" }) : "";
  const message = state.status === "reading"
    ? text.localJourneyReading
    : state.status === "saved"
      ? text.localJourneySaved
      : state.status === "ready"
        ? text.localJourneyReady
        : state.error ?? text.localJourneyDescription;
  return (
    <section data-testid="local-property-journey" aria-labelledby="local-property-journey-heading" className="space-y-3 rounded-xl border border-slate-300 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="local-property-journey-heading" className="text-base font-black text-slate-950">{text.localJourneyTitle}</h2>
          <p className="mt-1 text-xs text-slate-600">{text.localJourneyDescription}</p>
          <p className="mt-2 truncate text-xs font-semibold text-slate-700" title={fileName}>{text.localJourneyDocument}：{fileName}</p>
          <p className="mt-1 text-xs text-slate-600">{text.localJourneyProperty}：{propertyName || "—"} · {text.localJourneyRoom}：{roomNumber || text.localJourneyRoomEmpty}</p>
        </div>
        <button type="button" data-testid="local-property-read" onClick={onRead} disabled={state.status === "reading"} className={`inline-flex min-h-10 items-center rounded-lg border px-4 py-2 text-sm font-bold disabled:cursor-wait disabled:opacity-60 ${state.status === "idle" || state.status === "reading" ? "border-indigo-700 bg-indigo-700 text-white hover:bg-indigo-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
          {state.status === "reading" ? <span role="status" className="inline-flex items-center gap-2"><span aria-hidden="true" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />{text.localJourneyReading}</span> : text.localJourneyRead}
        </button>
      </div>
      {state.status !== "idle" ? <p data-testid="local-property-journey-status" role={state.status === "error" ? "alert" : "status"} className={`text-sm font-bold ${state.status === "error" ? "text-rose-700" : state.status === "saved" ? "text-emerald-700" : "text-slate-700"}`}>{message}</p> : null}
      {state.readAt ? <p className="text-xs text-slate-500">{text.localJourneyLastReadAt(formatTime(state.readAt))}</p> : null}
      {state.savedAt ? <p className="text-xs text-slate-500">{text.localJourneySavedAt(formatTime(state.savedAt))}</p> : null}
      {state.status === "ready" || state.status === "saved" ? <p data-testid="local-property-next-action" className={`rounded-lg border px-3 py-2 text-sm font-semibold ${state.nextAction === "room" ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-200 bg-slate-50 text-slate-700"}`}>{state.nextAction === "room" ? text.localJourneyNextRoom : text.localJourneyNextReview}</p> : null}
      {state.status === "ready" || state.status === "saved" ? <div className="flex flex-wrap items-center gap-2"><button type="button" data-testid="local-property-focus-next" onClick={state.nextAction === "room" ? onFocusRoom : onFocusReview} className="inline-flex min-h-9 items-center rounded-lg border border-indigo-700 bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800">{state.nextAction === "room" ? text.localJourneyFocusRoom : text.localJourneyFocusReview}</button></div> : null}
      {state.status === "ready" || state.status === "saved" ? <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600"><Link href="/properties/new?sample=c3-local-journey" className="underline underline-offset-2 hover:text-slate-950">{text.localJourneyResume}</Link><Link href="/properties" className="underline underline-offset-2 hover:text-slate-950">{text.localJourneyClose}</Link></div> : null}
    </section>
  );
}

const propertyEntryFieldKeys = new Set<keyof PropertyFormValues>([
  "name", "area", "address", "furigana", "roomNumber", "postalCode", "usage",
  "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee", "sizeSqm", "notes",
]);

function isReviewableReviewKey(key: string): boolean {
  const normalized = normalizePropertyReviewKey(key);
  if (normalized.endsWith("__detail")) {
    const field = findPropertyReviewField(normalized);
    return Boolean(field && getPropertyFieldSemantics(field.sourceRow).detailLabel);
  }
  const field = findPropertyReviewField(normalized);
  if (!field) return propertyEntryFieldKeys.has(normalized as keyof PropertyFormValues);
  const semantics = getPropertyFieldSemantics(field.sourceRow);
  if (semantics.multiple || semantics.options?.length) return false;
  return field.kind === "text" || field.kind === "number" || field.kind === "textarea";
}

function PropertyRoadRows({ rows, locked, reviewState, locale, onChange, onConfirm }: {
  rows: readonly PropertyRoadRow[];
  locked: boolean;
  reviewState: Record<string, boolean>;
  locale: Locale;
  onChange: (rowId: string, fieldKey: PropertyRoadFieldKey, value: string) => void;
  onConfirm: (rowId: string, fieldKey: PropertyRoadFieldKey) => void;
}) {
  const native = useContext(NativePropertyPage);
  const { token } = theme.useToken();
  return <div data-testid="property-road-rows" className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <p className="text-sm font-bold text-slate-900">接道一覧</p>
    {rows.map((row) => <fieldset key={row.id} data-testid="property-road-row" data-road-row-id={row.id} className="rounded-lg border border-slate-300 bg-white p-3">
      <legend className="px-1 text-sm font-black text-slate-950">{row.label}</legend>
      <div data-density-grid className="grid min-w-0 gap-3 md:grid-cols-2">
        {PROPERTY_ROAD_FIELD_DEFINITIONS.map((definition) => {
          const cell = row.fields[definition.key];
          const reviewKey = `${row.id}.${definition.key}`;
          const reviewed = reviewState[reviewKey] === true;
          const id = `property-road-${row.id}-${definition.key}`;
          const control = definition.kind === "textarea"
            ? <textarea id={id} name={`roadRows.${row.id}.${definition.key}`} value={cell?.value ?? ""} readOnly={locked || undefined} aria-readonly={locked || undefined} rows={2} data-value-filled={hasFieldContent(cell?.value)} style={native ? {backgroundColor: hasFieldContent(cell?.value) ? token.colorPrimaryBg : token.colorBgContainer} : undefined} onChange={(event) => onChange(row.id, definition.key, event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0046ad] focus:ring-2 focus:ring-blue-100" />
            : <div data-value-filled={hasFieldContent(cell?.value)} style={native ? {backgroundColor: hasFieldContent(cell?.value) ? token.colorPrimaryBg : token.colorBgContainer} : undefined} className="flex min-w-0 items-center rounded-lg border border-slate-300 bg-white"><input id={id} name={`roadRows.${row.id}.${definition.key}`} type={definition.kind === "number" ? "number" : "text"} inputMode={definition.kind === "number" ? "decimal" : undefined} step={definition.kind === "number" ? "any" : undefined} value={cell?.value ?? ""} readOnly={locked || undefined} aria-readonly={locked || undefined} onChange={(event) => onChange(row.id, definition.key, event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-sm text-slate-900 outline-none" />{(cell?.unit ?? definition.unit) ? <span className="pr-3 text-xs font-semibold text-slate-500">{cell?.unit ?? definition.unit}</span> : null}</div>;
          const reviewedControl = <div className="min-w-0">{control}{cell?.sourceText ? <p data-testid="road-source-evidence" className="mt-1 truncate text-[10px] text-slate-500" title={cell.sourceText}>{cell.approximate ? "約 " : ""}{cell.sourceText}{cell.pageNumber ? ` · p.${cell.pageNumber}` : ""}</p> : null}</div>;
          return <div key={definition.key} data-density-field data-road-field-key={definition.key} className="min-w-0"><label htmlFor={id} className="block text-xs font-semibold text-slate-700">{definition.label}</label>{reviewed || cell?.value ? <LocalSampleReviewControl locale={locale} locked={locked} reviewed={reviewed} onConfirm={() => onConfirm(row.id, definition.key)} widthClassName="w-full">{reviewedControl}</LocalSampleReviewControl> : reviewedControl}</div>;
        })}
      </div>
    </fieldset>)}
  </div>;
}

function PropertyBusinessSection({
  group,
  fields,
  values,
  legacy,
  locale,
  initialExpanded,
  onBusinessChange,
  onLegacyChange,
  beforeFields,
  localSampleReviews,
  localSampleSummary,
  onConfirmLocalSampleGroup,
  localSampleLocked,
  onToggleLocalSampleLock,
  localSampleLockLabel,
  localSampleUnlockLabel,
  legacyErrors,
  roadRows,
  roadReviewState,
  onRoadRowChange,
  onRoadRowConfirm,
  autoExpandOnValue,
  highlightRoomEmpty,
}: {
  group: PropertyBusinessGroup;
  fields: readonly PropertyBusinessField[];
  values: Record<string, string>;
  legacy: { name: string; roomNumber: string; address: string; sizeSqm: string };
  locale: Locale;
  initialExpanded: boolean;
  onBusinessChange: (key: string, value: string) => void;
  onLegacyChange: (key: "name" | "roomNumber" | "address" | "sizeSqm", value: string) => void;
  beforeFields?: ReactNode | ((renderField: (field: PropertyBusinessField, layoutClassName?: string) => ReactNode) => ReactNode);
  localSampleReviews?: Record<string, LocalSampleReview>;
  localSampleSummary?: { filled: number; filledTotal: number; reviewed: number; reviewTotal: number; remaining: number };
  onConfirmLocalSampleGroup?: () => void;
  localSampleLocked?: boolean;
  onToggleLocalSampleLock?: () => void;
  localSampleLockLabel?: string;
  localSampleUnlockLabel?: string;
  legacyErrors?: Partial<Record<"name" | "roomNumber" | "address" | "sizeSqm", string>>;
  roadRows?: readonly PropertyRoadRow[];
  roadReviewState?: Record<string, boolean>;
  onRoadRowChange?: (rowId: string, fieldKey: PropertyRoadFieldKey, value: string) => void;
  onRoadRowConfirm?: (rowId: string, fieldKey: PropertyRoadFieldKey) => void;
  autoExpandOnValue?: boolean;
  highlightRoomEmpty?: boolean;
}) {
  const native=useContext(NativePropertyPage);
  const {token}=theme.useToken();
  const FieldInput=native?NativeInput:AntInput;
  const [manualExpansion, setManualExpansion] = useState<boolean>();
  const [startExpanded] = useState(initialExpanded);
  const expanded = manualExpansion ?? (startExpanded || Boolean(autoExpandOnValue));
  const headingId = `property-business-${group.id}-heading`;
  const contentId = `property-business-${group.id}-content`;
  const yes = locale === "zh" ? "是" : locale === "ko" ? "예" : "有";
  const no = locale === "zh" ? "否" : locale === "ko" ? "아니오" : "無";
  const empty = locale === "zh" ? "未填写" : locale === "ko" ? "미입력" : "未入力";
  const locked = localSampleLocked === true;
  const filledCount = fields.filter((field) => isFilledValue(propertyBusinessFieldValue(field, values, legacy)) || isFilledValue(propertyBusinessFieldDetailValue(field, values))).length;
  const displayedFields = roadRows?.length
    ? fields.filter((field) => field.groupId !== "接道状況")
    : group.id === localSampleBusinessGroupId
      ? fields.filter((field) => !basicInlineBusinessKeys.has(field.key))
      : fields;
  const renderField = (field: PropertyBusinessField, layoutClassName?: string) => {
    const id = field.legacyKey ? `property-${field.legacyKey}` : `property-business-${field.key}-${field.sourceRow}`;
    const value = propertyBusinessFieldValue(field, values, legacy);
    const onChange = (next: string) => {
      if (locked) return;
      if (field.legacyKey) onLegacyChange(field.legacyKey, next);
      else onBusinessChange(field.key, next);
    };
    const original = getPropertyFieldSemantics(field.sourceRow);
    const extra = Object.hasOwn(values,propertyBusinessFieldDetailKey(field)) ? quickDetailLabel(field.key) : undefined;
    const semantics = extra ? {...original,detailLabel:extra} : original;
    const label = semantics.displayLabel ?? (semantics.context ? `${semantics.context}｜${field.label}` : field.label);
    const isMultiple = semantics.multiple === true;
    const hasOptions = Boolean(semantics.options?.length);
    const effectiveKind = isMultiple ? "multi" : hasOptions ? "select" : field.kind === "boolean" ? "text" : field.kind;
    // c3_029 is cataloged as numeric for legacy records, but its source
    // explicitly uses a fraction (for example 25分の3). Keep the
    // original text in a text control so the numerator/denominator cannot be
    // discarded by browser number-input parsing. c3_105 has the same rule.
    const isShareRatio = field.key === "c3_029" || field.key === "c3_105";
    const fieldName = field.legacyKey ?? `businessFields.${field.key}`;
    const detailValue = propertyBusinessFieldDetailValue(field, values);
    const updateDetail = (next: string) => {
      if (!locked) onBusinessChange(propertyBusinessFieldDetailKey(field), next);
    };
    const isBasicLayoutField = field.groupId === localSampleBusinessGroupId && basicInlineBusinessKeys.has(field.key);
    const controlWidth = isBasicLayoutField ? "w-full" : semantics.unit === "%" ? "w-full max-w-xs" : semantics.unit ? "w-full max-w-sm" : effectiveKind === "textarea" ? "w-full max-w-2xl" : "w-full max-w-lg";
    const sampleReviewKey = field.legacyKey ?? field.key;
    const fieldReview = localSampleReviews?.[sampleReviewKey];
    const detailReviewKey = propertyBusinessFieldDetailKey(field);
    const detailReview = localSampleReviews?.[detailReviewKey];
    const detailControl = semantics.detailLabel && native ? <NativeInput id={id+"-detail"} name={"businessFields."+detailReviewKey} value={detailValue} readOnly={locked} onChange={e=>updateDetail(e.target.value)} /> : semantics.detailLabel ? <input id={`${id}-detail`} name={`businessFields.${detailReviewKey}`} value={detailValue} readOnly={locked || undefined} aria-readonly={locked || undefined} onChange={(event) => updateDetail(event.target.value)} className={`${inputClass} ${locked ? "!bg-slate-100" : ""}`} /> : null;
    const reviewControlWidth = isBasicLayoutField ? "w-full" : effectiveKind === "textarea" ? "w-[672px] max-w-full" : "w-[358px] max-w-full";
    const detail = semantics.detailLabel ? <div className="mt-4 w-full max-w-lg space-y-2"><label htmlFor={`${id}-detail`} className="block text-xs font-medium text-slate-600">{semantics.detailLabel}</label>{detailReview && detailControl ? <LocalSampleReviewControl locale={locale} locked={locked} widthClassName="w-[358px] max-w-full" {...detailReview}>{detailControl}</LocalSampleReviewControl> : detailControl}</div> : null;
    const detailOptionIndex = effectiveKind === "multi" && semantics.detailLabel ? (semantics.options ?? []).findIndex((option) => option.includes("その他")) : -1;
    const roomNeedsAttention = highlightRoomEmpty === true && field.legacyKey === "roomNumber" && !value.trim();
    const fieldClassName = `${effectiveKind === "textarea" || effectiveKind === "multi" ? "min-w-0 space-y-0 md:col-span-2" : "min-w-0 space-y-0"}`;
    const controlMargin = fieldReview ? "" : "mt-2";
    const control = effectiveKind === "multi" ? (
      <fieldset id={id} data-value-filled={hasFieldContent(value)} style={native ? {backgroundColor: hasFieldContent(value) ? token.colorPrimaryBg : token.colorBgContainer} : undefined} aria-labelledby={`${id}-label`} aria-disabled={locked || undefined} onClick={(event) => { if (locked) event.preventDefault(); }} onKeyDown={(event) => { if (locked) event.preventDefault(); }} className={`${controlMargin} grid w-full max-w-4xl items-start gap-x-4 gap-y-1 overflow-x-hidden rounded-lg border border-slate-300 bg-white p-2 sm:grid-cols-2 ${locked ? "border-slate-300 bg-slate-200" : ""}`}>
        <legend id={`${id}-legend`} className="sr-only" style={{ display: "block", width: "1px", height: "1px", overflow: "hidden", position: "absolute" }}>{label}</legend>
        {(semantics.options ?? []).map((option, optionIndex) => {
          const checked = parseMultiValue(value).includes(option);
          const optionControl = native ? <Checkbox name={fieldName+"[]"} value={option} checked={checked} disabled={locked} onChange={e=>{const selected=new Set(parseMultiValue(value));if(e.target.checked)selected.add(option);else selected.delete(option);onChange(JSON.stringify([...selected]));}}>{option}</Checkbox> : <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800"><input type="checkbox" name={`${fieldName}[]`} value={option} checked={checked} aria-disabled={locked || undefined} tabIndex={locked ? -1 : undefined} onChange={(event) => { if (locked) return; const current = new Set(parseMultiValue(value)); if (event.target.checked) current.add(option); else current.delete(option); onChange(JSON.stringify([...current])); }} className="h-4 w-4 accent-[#0046ad]" />{option}</label>;
          if (optionIndex === detailOptionIndex) return <div key={option} className={`self-start space-y-0 ${optionIndex % 2 === 0 ? "sm:col-start-1" : "sm:col-start-2"}`}>{optionControl}{detail}</div>;
          return <div key={option} className="self-start">{optionControl}</div>;
        })}
      </fieldset>
    ) : effectiveKind === "select" ? (
      <div className={`${controlMargin} ${controlWidth}`}>
        {native ? <><input type="hidden" name={fieldName} value={value}/><Select id={id} data-value-filled={hasFieldContent(value)} aria-labelledby={id+"-label"} value={value || undefined} allowClear placeholder={empty} disabled={locked} onChange={v=>onChange(v??"")} style={{width:"100%",backgroundColor:locked?undefined:hasFieldContent(value)?token.colorPrimaryBg:token.colorBgContainer}} options={[...new Set([...(semantics.options??[]),...(value?[value]:[])])].map(v=>({value:v,label:v==="有"?yes:v==="無"?no:v}))}/></> : <select id={id} name={fieldName} value={value} aria-disabled={locked || undefined} tabIndex={locked ? -1 : undefined} onMouseDown={(event) => { if (locked) event.preventDefault(); }} onKeyDown={(event) => { if (locked) event.preventDefault(); }} onChange={(event) => { if (!locked) onChange(event.target.value); }} className={`${inputClass} block w-full ${locked ? "!bg-slate-100 text-slate-700" : ""}`}>
          <option value="">{empty}</option>
          {(semantics.options ?? []).map((option) => <option key={option} value={option}>{option === "有" ? yes : option === "無" ? no : option}</option>)}
          {value.trim() && !(semantics.options ?? []).includes(value.trim()) ? <option value={value}>{value}</option> : null}
        </select>}
      </div>
    ) : effectiveKind === "textarea" ? (
      <div className={`${controlMargin} ${controlWidth}`}>
        <FieldInput.TextArea id={id} name={fieldName} value={value} readOnly={locked || undefined} aria-readonly={locked || undefined} onChange={(event) => onChange(event.target.value)} rows={2} style={{resize:"vertical"}} />
      </div>
    ) : (
      <div className={`${controlMargin} ${controlWidth}`}>
        <FieldInput size={native?"middle":"large"} id={id} name={fieldName} type={isShareRatio ? "text" : effectiveKind === "number" ? "number" : "text"} inputMode={isShareRatio ? "text" : effectiveKind === "number" ? "decimal" : undefined} step={isShareRatio ? undefined : effectiveKind === "number" ? "any" : undefined} value={value} readOnly={locked || undefined} aria-readonly={locked || undefined} onChange={(event) => onChange(event.target.value)} required={field.legacyKey === "name"} aria-required={field.legacyKey === "name" || undefined} suffix={semantics.unit || undefined} />
      </div>
    );
    return (
        <div data-density-field key={`${field.sourceRow}-${field.key}`} className={`${fieldClassName}${layoutClassName ? ` ${layoutClassName}` : ""}`}>
          <label id={`${id}-label`} htmlFor={id} className="block text-sm font-semibold text-slate-700">{label}</label>
          {fieldReview ? <LocalSampleReviewControl locale={locale} locked={locked} widthClassName={reviewControlWidth} {...fieldReview}>{control}</LocalSampleReviewControl> : control}
          {roomNeedsAttention ? <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{copy[locale].localJourneyRoomHint}</p> : null}
          {effectiveKind !== "multi" || detailOptionIndex < 0 ? detail : null}
          {field.legacyKey && legacyErrors?.[field.legacyKey] ? <p id={`${id}-error`} className="text-xs font-semibold text-rose-700">{legacyErrors[field.legacyKey]}</p> : null}
        </div>
    );
  };
  const contents = (<div id={contentId} aria-labelledby={headingId} className={native ? "" : expanded ? "mt-3" : "hidden"}>
        <div className="mb-3 flex items-center justify-end gap-1">
          {native && <Space size="small">{localSampleSummary && localSampleSummary.remaining>0 && onConfirmLocalSampleGroup && <NativeButton data-testid="local-sample-confirm-group" disabled={locked} icon={<CheckOutlined/>} onClick={onConfirmLocalSampleGroup}>{copy[locale].localSampleConfirmGroup(localSampleSummary.remaining)}</NativeButton>}{onToggleLocalSampleLock && <NativeButton data-testid="local-sample-lock-toggle" aria-label={locked?localSampleUnlockLabel:localSampleLockLabel} title={locked?localSampleUnlockLabel:localSampleLockLabel} aria-pressed={locked} icon={locked?<LockOutlined/>:<UnlockOutlined/>} onClick={onToggleLocalSampleLock}/>}</Space>}
          {!native && localSampleSummary && localSampleSummary.remaining > 0 && onConfirmLocalSampleGroup ? <button type="button" disabled={locked} aria-disabled={locked || undefined} data-testid="local-sample-confirm-group" onClick={onConfirmLocalSampleGroup} className={`inline-flex min-h-8 shrink-0 items-center rounded-md border px-2 py-1 text-xs font-bold ${locked ? "border-slate-300 bg-slate-200 text-slate-500" : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"} disabled:cursor-not-allowed`} aria-label={copy[locale].localSampleConfirmGroup(localSampleSummary.remaining)}>{copy[locale].localSampleConfirmGroup(localSampleSummary.remaining)}</button> : null}
          {!native && onToggleLocalSampleLock ? <button type="button" data-testid="local-sample-lock-toggle" aria-pressed={locked} aria-label={locked ? (localSampleUnlockLabel ?? copy[locale].localSampleUnlock) : (localSampleLockLabel ?? copy[locale].localSampleLock)} title={locked ? (localSampleUnlockLabel ?? copy[locale].localSampleUnlock) : (localSampleLockLabel ?? copy[locale].localSampleLock)} onClick={onToggleLocalSampleLock} className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad] ${locked ? "border-slate-500 bg-white text-slate-800 hover:bg-slate-50" : "border-slate-400 bg-white text-slate-800 hover:bg-slate-100"}`}><span aria-hidden="true" className="material-symbols-outlined text-[18px]">{locked ? "lock" : "lock_open"}</span></button> : null}
        </div>
        {typeof beforeFields === "function" ? beforeFields(renderField) : beforeFields}
        {roadRows && roadReviewState && onRoadRowChange && onRoadRowConfirm ? <PropertyRoadRows rows={roadRows} locked={locked} reviewState={roadReviewState} locale={locale} onChange={onRoadRowChange} onConfirm={onRoadRowConfirm} /> : null}
        <div data-density-grid className="grid max-w-5xl gap-x-6 gap-y-6 md:grid-cols-2">{displayedFields.map((field) => renderField(field))}</div>
      </div>);
  if(native) return <section aria-labelledby={headingId} data-native-property-group data-locked={locked}>
    <Collapse activeKey={expanded?["fields"]:[]} onChange={keys=>{setManualExpansion(keys.includes("fields"))}} styles={locked?{header:{background:token.colorFillSecondary},body:{background:token.colorFillQuaternary}}:undefined} items={[{key:"fields",forceRender:true,label:<Space wrap><Typography.Text strong id={headingId}>{group.label}</Typography.Text><Typography.Text type="secondary">{localSampleSummary?copy[locale].localSampleSummary(localSampleSummary.filled,localSampleSummary.filledTotal,localSampleSummary.reviewed,localSampleSummary.reviewTotal,localSampleSummary.remaining):copy[locale].filledCount(filledCount,fields.length)}</Typography.Text></Space>,children:contents}]} />
  </section>;
  return (
    <section aria-labelledby={headingId} className={`rounded-md ${locked ? (expanded ? "border border-slate-300 bg-slate-100 p-3" : "bg-slate-200 px-3 py-2") : (expanded ? "border border-slate-300 bg-white p-3" : "bg-slate-100 px-3 py-2")}`}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => { setManualExpansion(!expanded); }} className="group inline-flex min-h-7 min-w-0 cursor-pointer items-center justify-start gap-2 rounded-md text-left text-sm font-bold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]">
          <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[20px] text-slate-500">{expanded ? "expand_more" : "chevron_right"}</span>
          <span id={headingId} role="heading" aria-level={2}>{group.label}<span className="ml-2 text-xs font-semibold text-slate-500">{localSampleSummary ? copy[locale].localSampleSummary(localSampleSummary.filled, localSampleSummary.filledTotal, localSampleSummary.reviewed, localSampleSummary.reviewTotal, localSampleSummary.remaining) : copy[locale].filledCount(filledCount, fields.length)}</span></span>
        </button>
      </div>
      {contents}
    </section>
  );
}

const initialState: PropertyFormActionState = { status: "idle", fieldErrors: {}, values: {
  name: "",
  area: "",
  address: "",
  furigana: "",
  roomNumber: "",
  postalCode: "",
  usage: "",
  sizeSqm: "",
  listingPrice: "",
  listingRent: "",
  listingCommonFee: "",
  managementFee: "",
  repairFee: "",
  notes: "",
} };

const EMPTY_READER_ROAD_ROWS: readonly PropertyRoadRow[] = [];

// Keep the current controls mounted while a read starts. Only the picker and
// review area need a busy state until there are actual values to apply.
function PropertyFormFrame({
  saving, intake, children, onSubmit, ...form
}: React.ComponentPropsWithRef<"form"> & {
  saving: boolean;
  intake: (busy: boolean, setBusy: (active: boolean) => void) => ReactNode;
}) {
  const [reading, setReading] = useState(false);
  return (
    <form
      {...form}
      data-property-form
      data-property-form-pending={saving || reading ? "true" : "false"}
      onSubmit={(event) => {
        if (reading) event.preventDefault();
        else onSubmit?.(event);
      }}
    >
      {intake(reading, setReading)}
      {children}
    </form>
  );
}

export function PropertyResponsiveForm({ action, quickRead = false, locale, initialValues, initialBusinessFields = {}, returnTo, propertyId, onCreated, onSaved, onCancel, formId, hideActions = false, onPendingChange, onSubmitStart, entryUpload = false, entryDraftKey, entryAppliedFields = [], localSample, initialReviewState, localRoadRows: seedRoadRows }: PropertyResponsiveFormProps) {
  const text = copy[locale];
  const { token } = theme.useToken();
  const savedReview = initialReviewState ?? (initialValues as PropertyFormValues & { reviewState?: PropertyReviewState }).reviewState;
  const localRoadRows = savedReview?.roadRows ?? seedRoadRows ?? EMPTY_READER_ROAD_ROWS;
  const desktopBasicLayout = useDesktopBasicLayout();
  const nativePage = Boolean(formId?.startsWith("property-")) && desktopBasicLayout;
  const BasicInput=nativePage?NativeInput:AntInput;const LookupButton=nativePage?NativeButton:AntButton;
  const { values, setValues, hydrated } = useEntryDraft({ storageKey: entryDraftKey, serverValues: initialValues, appliedFields: entryAppliedFields });
  const embeddedBusinessFields = (initialValues as PropertyFormValues & { businessFields?: Record<string, string> }).businessFields ?? {};
  const initialBusinessSeed = localSample
    ? Object.entries({ ...embeddedBusinessFields, ...initialBusinessFields })
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join("\u001e") + (localRoadRows ? `\u001d${serializePropertyRoadRows(localRoadRows)}` : "")
    : propertyId ? JSON.stringify([initialBusinessFields, savedReview ?? null]) : undefined;
  const businessReviewStorageKey = localSample?.storageKey
    ? `${localSample.storageKey}:state`
    : entryDraftKey
      ? `${entryDraftKey}:business-review`
      : undefined;
  const [businessFields, setBusinessFields] = useState<Record<string, string>>({ ...embeddedBusinessFields, ...initialBusinessFields });
  const [roadRows, setRoadRows] = useState<PropertyRoadRow[]>(() => normalizePropertyRoadRows(localRoadRows ?? []));
  const [roadReviewState, setRoadReviewState] = useState<Record<string, boolean>>(savedReview?.roadReviewed ?? {});
  const [entryFiles, setEntryFiles] = useState<File[]>([]);
  const [entryIntentId] = useState(() => createEntryIntentId());
  const [entryReadFileKeys, setEntryReadFileKeys] = useState<string[]>([]);
  const [businessReviewState, setBusinessReviewState] = useState<Record<string, boolean>>(savedReview?.reviewed ?? {});
  const [businessGroupLocks, setBusinessGroupLocks] = useState<Record<string, boolean>>(savedReview?.lockedByGroup ?? {});
  const [businessReviewStateHydrated, setBusinessReviewStateHydrated] = useState(!businessReviewStorageKey);
  const [localJourneyState, setLocalJourneyState] = useState<LocalJourneyState>({ status: "idle" });
  const localJourneyEnabled = localSample?.localOnly === true && Boolean(localSample.journey);
  const localJourneySavedStorageKey = localJourneyEnabled && localSample?.storageKey ? `${localSample.storageKey}:saved` : undefined;
  const [expandRequests, setExpandRequests] = useState<Record<string, number>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const entryFilesRef = useRef<File[]>([]);
  const entryReadFileKeysRef = useRef<string[]>([]);
  const businessGroupLocksRef = useRef<Record<string, boolean>>(savedReview?.lockedByGroup ?? {});
  const businessLockVersionRef = useRef(0);
  const [collapseAllToken, setCollapseAllToken] = useState(0);
  const compatibilityDetailsRef = useRef<HTMLDetailsElement>(null);
  const handleEntryReadFileKeys = useCallback((keys: string[]) => {
    entryReadFileKeysRef.current = keys;
    setEntryReadFileKeys(keys);
  }, []);
  const updateEntryFiles = useCallback((files: File[]) => {
    entryFilesRef.current = files;
    setEntryFiles(files);
    entryReadFileKeysRef.current = [];
    setEntryReadFileKeys([]);
  }, []);
  useEffect(() => {
    if (!businessReviewStorageKey) {
      return;
    }
    let active = true;
    let restoredBusinessFields: Record<string, string> | undefined;
    let restoredValues: Partial<PropertyFormValues> | undefined;
    let restoredRoadRows: PropertyRoadRow[] | undefined;
    let restoredReviewState: Record<string, boolean> | undefined;
    let restoredRoadReviewState: Record<string, boolean> | undefined;
    let restoredLocks: Record<string, boolean> = savedReview?.lockedByGroup ?? {};
    let restoredJourney: LocalJourneyState | undefined;
    try {
      const storage = localJourneyEnabled ? window.localStorage : window.sessionStorage;
      const restoreKey = localJourneyEnabled && localSample?.resumeSaved && localJourneySavedStorageKey ? localJourneySavedStorageKey : businessReviewStorageKey;
      const raw = storage.getItem(restoreKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { seed?: string; values?: Record<string, string>; businessFields?: Record<string, string>; roadRows?: unknown; reviewed?: Record<string, boolean>; roadReviewed?: Record<string, boolean>; locked?: boolean; lockedByGroup?: Record<string, boolean>; journey?: LocalJourneyState };
        const matchesSampleSeed = parsed.seed === initialBusinessSeed;
        if (matchesSampleSeed) {
          if (parsed.values && typeof parsed.values === "object") restoredValues = Object.fromEntries(Object.entries(parsed.values).filter((entry): entry is [keyof PropertyFormValues, string] => entry[0] in initialValues && typeof entry[1] === "string"));
          if (parsed.businessFields && typeof parsed.businessFields === "object") restoredBusinessFields = parsed.businessFields;
          if (!propertyId && parsed.roadRows) restoredRoadRows = normalizePropertyRoadRows(parsed.roadRows);
          if (!propertyId && parsed.reviewed && typeof parsed.reviewed === "object") restoredReviewState = Object.fromEntries(Object.entries(parsed.reviewed).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
          if (!propertyId && parsed.roadReviewed && typeof parsed.roadReviewed === "object") restoredRoadReviewState = Object.fromEntries(Object.entries(parsed.roadReviewed).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
          const nextLocks = parsed.lockedByGroup && typeof parsed.lockedByGroup === "object"
            ? Object.fromEntries(Object.entries(parsed.lockedByGroup).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"))
            : {};
          if (parsed.locked === true) nextLocks[localSampleBusinessGroupId] = true;
          if (!propertyId) restoredLocks = nextLocks;
          if (localJourneyEnabled && parsed.journey && typeof parsed.journey === "object") {
            restoredJourney = parsed.journey.status === "reading"
              ? { ...parsed.journey, status: "idle", error: undefined }
              : parsed.journey;
          }
        }
      }
    } catch {
      // A local preview must remain usable when sessionStorage is unavailable.
    }
    queueMicrotask(() => {
      if (!active) return;
      if (restoredValues) setValues((current) => ({ ...current, ...restoredValues }));
      if (restoredBusinessFields) setBusinessFields((current) => ({ ...current, ...restoredBusinessFields }));
      if (restoredRoadRows) setRoadRows(restoredRoadRows);
      if (restoredReviewState) setBusinessReviewState(restoredReviewState);
      if (restoredRoadReviewState) setRoadReviewState(restoredRoadReviewState);
      businessGroupLocksRef.current = restoredLocks;
      setBusinessGroupLocks(restoredLocks);
      if (restoredJourney) setLocalJourneyState(restoredJourney);
      setBusinessReviewStateHydrated(true);
    });
    return () => { active = false; };
  }, [businessReviewStorageKey, initialBusinessSeed, initialValues, localJourneyEnabled, localJourneySavedStorageKey, localSample, propertyId, savedReview, setValues]);
  useEffect(() => {
    if (!businessReviewStorageKey || !businessReviewStateHydrated) return;
    try {
      const storage = localJourneyEnabled ? window.localStorage : window.sessionStorage;
      storage.setItem(businessReviewStorageKey, JSON.stringify({
        version: 2,
        ...(initialBusinessSeed ? { seed: initialBusinessSeed } : {}),
        ...(localJourneyEnabled ? { values } : {}),
        businessFields,
        ...(localRoadRows ? { roadRows } : {}),
        reviewed: businessReviewState,
        ...(localRoadRows ? { roadReviewed: roadReviewState } : {}),
        lockedByGroup: businessGroupLocks,
        ...(localSample ? { locked: businessGroupLocks[localSampleBusinessGroupId] === true } : {}),
        ...(localJourneyEnabled ? { journey: localJourneyState } : {}),
      }));
    } catch {
      // A local preview must remain usable when sessionStorage is unavailable.
    }
  }, [businessFields, businessGroupLocks, businessReviewState, businessReviewStateHydrated, businessReviewStorageKey, initialBusinessSeed, localJourneyEnabled, localJourneyState, localRoadRows, roadReviewState, roadRows, localSample, values]);
  const applyPropertyReviewValue = useCallback((key: string, value: string, source?: EntryPreviewCandidate, automatic = false) => {
    const road = parsePropertyRoadReviewKey(key);
    if (road) {
      if (!localRoadRows || businessGroupLocksRef.current["接道状況"] === true || !validatePropertyReviewValue(key, value)) return false;
      if (automatic && roadRows.some((row) => row.id === road.rowId && row.fields[road.fieldKey]?.value.trim())) return false;
      const definition = PROPERTY_ROAD_FIELD_DEFINITIONS.find((field) => field.key === road.fieldKey);
      const measurements = quickRead && source?.sourceText
        ? source.sourceText.normalize("NFKC").replace(/\s+/gu, "").match(/約?\d+(?:\.\d+)?m/gu)
        : undefined;
      const approximate = definition?.kind === "number" && (measurements?.length === 2
        ? measurements[road.fieldKey === "c3_080" ? 0 : 1].startsWith("約")
        : source?.sourceText?.includes("約"));
      setRoadRows((current) => {
        const existing = current.find((row) => row.id === road.rowId);
        if (existing) {
          return current.map((row) => row.id === road.rowId ? { ...row, fields: { ...row.fields, [road.fieldKey]: { ...row.fields[road.fieldKey], value, ...(definition?.unit ? { unit: definition.unit } : {}), ...(source?.sourceText ? { sourceText: source.sourceText } : {}), ...(source?.pageNumber ? { pageNumber: source.pageNumber } : {}), ...(approximate ? { approximate: true } : {}) } } } : row);
        }
        const ordinal = road.rowId.match(/road-row-(\d+)$/)?.[1];
        const next = [...current, { id: road.rowId, label: ordinal ? `接道${ordinal}` : `接道${current.length + 1}`, fields: { [road.fieldKey]: { value, ...(definition?.unit ? { unit: definition.unit } : {}), ...(source?.sourceText ? { sourceText: source.sourceText } : {}), ...(source?.pageNumber ? { pageNumber: source.pageNumber } : {}), ...(approximate ? { approximate: true } : {}) } } }];
        return quickRead ? next : next.sort((left, right) => left.id.localeCompare(right.id, undefined, { numeric: true }));
      });
      return true;
    }
    const normalizedReviewKey = normalizePropertyReviewKey(key);
    if (normalizedReviewKey.endsWith("__detail")) {
      const detailBaseKey = normalizedReviewKey.slice(0, -"__detail".length);
      const detailField = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === detailBaseKey);
      const detailLabel = detailField ? getPropertyFieldSemantics(detailField.sourceRow).detailLabel ?? (quickRead ? quickDetailLabel(detailBaseKey) : undefined) : undefined;
      if (!detailField || !detailLabel || !value.trim()) return false;
      if (businessGroupLocksRef.current[detailField.groupId] === true) return false;
      // A source detail must never overwrite text the user already entered;
      // its one-time confirmation remains independent from the main select.
      if (automatic && String(businessFields[normalizedReviewKey] ?? "").trim()) return false;
      setBusinessFields((current) => ({ ...current, [normalizedReviewKey]: value }));
      return true;
    }
    const legacyAliases: Record<string, keyof PropertyFormValues> = {
      "property.name": "name", "property.roomNumber": "roomNumber", "property.address": "address", "property.sizeSqm": "sizeSqm",
    };
    const legacyKey = legacyAliases[key] ?? (propertyEntryFieldKeys.has(key as keyof PropertyFormValues) ? key as keyof PropertyFormValues : undefined);
    if (legacyKey) {
      if (!validatePropertyReviewValue(legacyKey, value)) return false;
      const mappedField = PROPERTY_BUSINESS_FIELDS.find((field) => field.legacyKey === legacyKey);
      const groupId = mappedField?.groupId ?? (localSampleLegacyKeys.has(legacyKey) ? localSampleBusinessGroupId : undefined);
      if (groupId && businessGroupLocksRef.current[groupId] === true) return false;
      if (automatic && (String(values[legacyKey] ?? "").trim() || (mappedField && String(businessFields[mappedField.key] ?? "").trim()))) return false;
      setValues((current) => ({ ...current, [legacyKey]: legacyKey === "postalCode" ? formatJapanesePostalCode(value) : value }));
      if (mappedField) setBusinessFields((current) => ({ ...current, [mappedField.key]: value }));
      return true;
    }
    const businessField = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === key);
    if (!businessField || !value.trim() || (businessField.kind === "number" && !validatePropertyReviewValue(businessField.key, value))) return false;
    if (businessGroupLocksRef.current[businessField.groupId] === true) return false;
    if (automatic && String(businessField.legacyKey ? values[businessField.legacyKey] ?? "" : businessFields[businessField.key] ?? "").trim()) return false;
    if (businessField.legacyKey) {
      setValues((current) => ({ ...current, [businessField.legacyKey!]: value }));
    } else {
      setBusinessFields((current) => ({ ...current, [businessField.key]: value }));
    }
    return true;
  }, [businessFields, localRoadRows, quickRead, roadRows, setBusinessFields, setRoadRows, setValues, values]);
  const openSectionForField = useCallback((field: keyof PropertyFormValues) => {
    const mapped = PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.legacyKey === field);
    const groupId = mapped?.groupId ?? localSampleBusinessGroupId;
    setExpandRequests((current) => ({ ...current, [groupId]: (current[groupId] ?? 0) + 1 }));
  }, []);
  const appliedFieldKey = entryAppliedFields.at(-1) ?? "";
  useEffect(() => {
    if (!hydrated || !appliedFieldKey || !propertyEntryFieldKeys.has(appliedFieldKey as keyof PropertyFormValues)) return;
    const field = appliedFieldKey as keyof PropertyFormValues;
    const frame = window.requestAnimationFrame(() => {
      openSectionForField(field);
      const target = document.getElementById(`property-${field}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [appliedFieldKey, hydrated, openSectionForField]);
  const entryAction = useCallback(async (previousState: PropertyFormActionState, formData: FormData) => {
    if (entryUpload) {
      replaceEntryFiles(formData, entryFilesRef.current);
      formData.set("entryReadFileKeys", JSON.stringify(entryReadFileKeysRef.current));
    }
    return action(previousState, formData);
  }, [action, entryUpload]);
  const [state, formAction, pending] = useActionState(entryAction, { ...initialState, values: initialValues });
  const summaryRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const notifiedCreatedId = useRef<string | undefined>(undefined);
  const submissionLockRef = useRef<SubmissionLock>({ current: false });

  const runLocalJourneyRead = useCallback(() => {
    if (!localJourneyEnabled || !localSample?.journey || localJourneyState.status === "reading") return;
    setLocalJourneyState((current) => ({ ...current, status: "reading", error: undefined }));
    window.setTimeout(() => {
      const journey = localSample.journey;
      if (!journey) return;
      setValues((current) => {
        const next = { ...current };
        for (const [key, value] of Object.entries(journey.values)) {
          if (typeof value === "string" && !String(next[key as keyof PropertyFormValues] ?? "").trim()) next[key as keyof PropertyFormValues] = value as never;
        }
        return next;
      });
      setBusinessFields((current) => {
        const next = { ...current };
        for (const [key, value] of Object.entries(journey.businessFields)) if (!String(next[key] ?? "").trim()) next[key] = value;
        return next;
      });
      setLocalJourneyState((current) => ({ ...current, status: "ready", readAt: new Date().toISOString(), nextAction: "room", error: undefined }));
    }, 650);
  }, [localJourneyEnabled, localJourneyState.status, localSample, setValues]);

  useEffect(() => {
    if (state.status !== "error") return;
    setValues(state.values);
    const frame = window.requestAnimationFrame(() => {
      if (state.businessFields) setBusinessFields(state.businessFields);
      for (const field of Object.keys(state.fieldErrors) as Array<keyof PropertyFormValues>) openSectionForField(field);
      summaryRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [openSectionForField, setValues, state.businessFields, state.fieldErrors, state.status, state.values]);
  useEffect(() => {
    const record = state.createdRecord;
    if (!record || notifiedCreatedId.current === record.id) return;
    notifiedCreatedId.current = record.id;
    onCreated?.(record);
  }, [onCreated, state.createdRecord]);
  useEffect(() => {
    if (state.updatedRecord) onSaved?.(state.updatedRecord);
  }, [onSaved, state.updatedRecord]);
  useEffect(() => {
    if (!pending) endSubmission(submissionLockRef.current);
    onPendingChange?.(pending);
  }, [onPendingChange, pending]);

  const errorEntries = Object.entries(state.fieldErrors) as Array<[keyof PropertyFormValues, string]>;
  const markLocalJourneyDirty = () => {
    if (!localJourneyEnabled) return;
    setLocalJourneyState((current) => current.status === "saved"
      ? { ...current, status: "ready", savedAt: undefined, nextAction: values.roomNumber.trim() ? "review" : "room" }
      : current);
  };
  const updateValue = (field: keyof PropertyFormValues, value: string) => {
    markLocalJourneyDirty();
    setValues((current) => ({ ...current, [field]: field === "postalCode" ? formatJapanesePostalCode(value) : value }));
  };
  const updateLegacyValue = (field: "name" | "roomNumber" | "address" | "sizeSqm", value: string) => {
    updateValue(field, value);
    const mappedField = PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.legacyKey === field);
    if (mappedField) setBusinessFields((current) => ({ ...current, [mappedField.key]: value }));
  };
  const updateBusinessValue = (key: string, value: string) => {
    markLocalJourneyDirty();
    setBusinessFields((current) => ({ ...current, [key]: value }));
  };
  const updateRoadRow = (rowId: string, fieldKey: PropertyRoadFieldKey, value: string) => {
    if (!localRoadRows || businessGroupLocksRef.current["接道状況"] === true) return;
    setRoadReviewState(current => current[rowId+"."+fieldKey] ? {...current,[rowId+"."+fieldKey]:false} : current);
    setRoadRows((current) => current.map((row) => row.id === rowId ? { ...row, fields: { ...row.fields, [fieldKey]: { ...row.fields[fieldKey], value } } } : row));
  };
  const confirmRoadRowField = (rowId: string, fieldKey: PropertyRoadFieldKey) => {
    if (!localRoadRows || businessGroupLocksRef.current["接道状況"] === true) return;
    setRoadReviewState((current) => ({ ...current, [`${rowId}.${fieldKey}`]: true }));
  };
  const [postalLookupStatus, setPostalLookupStatus] = useState<"idle" | "loading" | "found" | "not_found" | "unavailable" | "invalid" | "error">("idle");
  const isBasicGroupLockedRef = () => businessGroupLocksRef.current[localSampleBusinessGroupId] === true;
  const lookupPostalCode = useCallback(async (postalInput: string) => {
    if (isBasicGroupLockedRef()) return;
    const lockVersionAtStart = businessLockVersionRef.current;
    const postalCode = normalizeJapanesePostalCode(postalInput);
    if (!isValidJapanesePostalCode(postalCode)) {
      setPostalLookupStatus("invalid");
      return;
    }
    setPostalLookupStatus("loading");
    try {
      const response = await fetch(`/api/postal-codes/lookup?postalCode=${encodeURIComponent(postalCode)}`, { method: "GET", cache: "no-store" });
      const payload = await response.json() as { ok?: boolean; error?: string; addressPrefix?: string; prefecture?: string; municipality?: string };
      if (isBasicGroupLockedRef() || lockVersionAtStart !== businessLockVersionRef.current) {
        setPostalLookupStatus("idle");
        return;
      }
      if (response.status === 503 || payload.error === "postal_code_index_unavailable") {
        setPostalLookupStatus("unavailable");
        return;
      }
      if (!response.ok || !payload.ok || !payload.addressPrefix) {
        setPostalLookupStatus("not_found");
        return;
      }
      const administrativePrefix = `${payload.prefecture ?? ""}${payload.municipality ?? ""}`;
      setValues((current) => {
        if (normalizeJapanesePostalCode(current.postalCode) !== postalCode) return current;
        const currentAddress = current.address.trim();
        const nextAddress = !currentAddress
          ? payload.addressPrefix!
          : currentAddress.startsWith(payload.addressPrefix!) || (administrativePrefix && currentAddress.startsWith(administrativePrefix))
            ? currentAddress
            : /^(東京都|北海道|京都府|大阪府|.{2,3}県)/.test(currentAddress)
              ? currentAddress
              : `${payload.addressPrefix}${currentAddress}`;
        return { ...current, postalCode: formatJapanesePostalCode(postalCode), address: nextAddress };
      });
      setPostalLookupStatus("found");
    } catch {
      if (isBasicGroupLockedRef() || lockVersionAtStart !== businessLockVersionRef.current) return;
      setPostalLookupStatus("error");
    }
  }, [setValues]);
  const toggleBusinessGroupLock = (groupId: string) => {
    setBusinessGroupLocks((current) => {
      const next = { ...current, [groupId]: !current[groupId] };
      businessGroupLocksRef.current = next;
      businessLockVersionRef.current += 1;
      if (groupId === localSampleBusinessGroupId && next[groupId]) setPostalLookupStatus("idle");
      return next;
    });
  };
  const collapseAllPropertyGroups = useCallback(() => {
    setCollapseAllToken((current) => current + 1);
    compatibilityDetailsRef.current?.removeAttribute("open");
  }, []);
  useEffect(() => {
    const handleGlobalCollapse = () => collapseAllPropertyGroups();
    window.addEventListener("broker-desk:property-collapse-all", handleGlobalCollapse);
    return () => window.removeEventListener("broker-desk:property-collapse-all", handleGlobalCollapse);
  }, [collapseAllPropertyGroups]);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("broker-desk:property-form-state", { detail: { formId, pending } }));
  }, [formId, pending]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) {
      event.preventDefault();
    }
  };
  const fieldError = (field: keyof PropertyFormValues) => state.fieldErrors[field];
  const focusField = (event: React.MouseEvent<HTMLAnchorElement>, field: keyof PropertyFormValues) => {
    event.preventDefault();
    openSectionForField(field);
    const focus = () => {
      const target = document.getElementById(`property-${field}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    if (typeof window === "undefined") focus();
    else window.requestAnimationFrame(focus);
  };
  const fieldProps = (field: keyof PropertyFormValues, id: string, locked = false) => ({
    id,
    name: field,
    value: field === "postalCode" ? formatJapanesePostalCode(values[field]) : values[field],
    readOnly: locked || undefined,
    "aria-readonly": locked || undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (!locked) updateValue(field, event.target.value); },
    onKeyDown,
    onCompositionStart: () => { composingRef.current = true; },
    onCompositionEnd: () => { composingRef.current = false; },
    "aria-invalid": Boolean(fieldError(field)) || undefined,
    "aria-describedby": fieldError(field) ? `${id}-error` : undefined,
  });
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {

    if (quickRead && entryFiles.length > entryReadFileKeys.length) {
      // In this trial, never submit an unread upload to the normal background reader.
      event.preventDefault();
      const readButton = event.currentTarget.querySelector<HTMLButtonElement>("[data-local-quick-read]");
      readButton?.scrollIntoView({ block: "center" });
      readButton?.click();
      return;
    }
    if (localJourneyEnabled) {
      event.preventDefault();
      if (localJourneyState.status === "reading") return;
      const savedAt = new Date().toISOString();
      const savedState: LocalJourneyState = {
        status: "saved",
        readAt: localJourneyState.readAt,
        savedAt,
        nextAction: values.roomNumber.trim() ? "review" : "room",
      };
      try {
        const storage = window.localStorage;
        storage.setItem(businessReviewStorageKey!, JSON.stringify({
          version: 2,
          ...(initialBusinessSeed ? { seed: initialBusinessSeed } : {}),
          values,
          businessFields,
          reviewed: businessReviewState,
          lockedByGroup: businessGroupLocks,
          journey: savedState,
        }));
        if (localJourneySavedStorageKey) storage.setItem(localJourneySavedStorageKey, JSON.stringify({
          version: 2,
          ...(initialBusinessSeed ? { seed: initialBusinessSeed } : {}),
          values,
          businessFields,
          reviewed: businessReviewState,
          lockedByGroup: businessGroupLocks,
          journey: savedState,
        }));
        setLocalJourneyState(savedState);
      } catch {
        setLocalJourneyState((current) => ({ ...current, status: "error", error: locale === "ja" ? "この端末に保存できませんでした。ブラウザーの保存設定を確認してください。" : "本地存储不可用，未报告保存成功。" }));
      }
      return;
    }
    handleFormSubmit(event, submissionLockRef.current, onSubmitStart);
  };
  const handleInvalid = (event: FormEvent<HTMLFormElement>) => {
    const field = String((event.target as HTMLInputElement).name) as keyof PropertyFormValues;
    if (propertyEntryFieldKeys.has(field)) openSectionForField(field);
  };
  const reviewSourceKeys = [...new Set((localSample?.reviews ?? entryAppliedFields).map(normalizePropertyReviewKey).filter((key) => key && isReviewableReviewKey(key)))];
  const reviewValue = (fieldKey: string): string => {
    const normalized = normalizePropertyReviewKey(fieldKey);
    const field = findPropertyReviewField(normalized);
    if (field && normalized.endsWith("__detail")) return propertyBusinessFieldDetailValue(field, businessFields);
    if (field) return propertyBusinessFieldValue(field, businessFields, { name: values.name, roomNumber: values.roomNumber, address: values.address, sizeSqm: values.sizeSqm });
    return propertyEntryFieldKeys.has(normalized as keyof PropertyFormValues) ? values[normalized as keyof PropertyFormValues] : "";
  };
  const reviewKeysByGroup: Record<string, string[]> = Object.fromEntries(PROPERTY_BUSINESS_GROUPS.map((group) => [
    group.id,
    reviewSourceKeys.filter((fieldKey) => {
      const field = findPropertyReviewField(fieldKey);
      return field?.groupId === group.id || (!field && group.id === localSampleBusinessGroupId && propertyEntryFieldKeys.has(fieldKey as keyof PropertyFormValues));
    }),
  ]));
  const displayKeysByGroup: Record<string, string[]> = Object.fromEntries(PROPERTY_BUSINESS_GROUPS.map((group) => {
    const directoryKeys = PROPERTY_BUSINESS_FIELDS
      .filter((field) => field.groupId === group.id && !field.duplicateOf)
      .map((field) => field.legacyKey ?? field.key);
    const compatibilityKeys = group.id === localSampleBusinessGroupId ? ["postalCode", "area", "furigana", "usage"] : [];
    return [group.id, [...new Set([...directoryKeys, ...compatibilityKeys])]];
  }));
  const isGroupLocked = (groupId: string) => businessGroupLocks[groupId] === true;
  const confirmReviewField = (fieldKey: string) => setBusinessReviewState((current) => ({ ...current, [fieldKey]: true }));
  const confirmReviewGroup = (groupId: string) => {
    if (groupId === "接道状況" && localRoadRows) {
      setRoadReviewState((current) => {
        const next = { ...current };
        for (const row of roadRows) for (const definition of PROPERTY_ROAD_FIELD_DEFINITIONS) if (row.fields[definition.key]?.value.trim()) next[`${row.id}.${definition.key}`] = true;
        return next;
      });
    }
    const groupKeys = reviewKeysByGroup[groupId] ?? [];
    if (!groupKeys.length) return;
    setBusinessReviewState((current) => {
      const next = { ...current };
      for (const fieldKey of groupKeys) {
        if (isFilledValue(reviewValue(fieldKey))) next[fieldKey] = true;
      }
      return next;
    });
  };
  const reviewControlsByGroup: Record<string, Record<string, LocalSampleReview>> = Object.fromEntries(PROPERTY_BUSINESS_GROUPS.map((group) => [
    group.id,
    Object.fromEntries((reviewKeysByGroup[group.id] ?? []).filter((fieldKey) => isFilledValue(reviewValue(fieldKey))).map((fieldKey) => [fieldKey, { reviewed: businessReviewState[fieldKey] === true, onConfirm: () => confirmReviewField(fieldKey) }])),
  ]));
  const reviewSummaryByGroup: Record<string, { filled: number; filledTotal: number; reviewed: number; reviewTotal: number; remaining: number } | undefined> = Object.fromEntries(PROPERTY_BUSINESS_GROUPS.map((group) => {
    const groupKeys = reviewKeysByGroup[group.id] ?? [];
    if (group.id === "接道状況" && localRoadRows) {
      const roadCells = roadRows.flatMap((row) => PROPERTY_ROAD_FIELD_DEFINITIONS.map((definition) => ({ key: `${row.id}.${definition.key}`, value: row.fields[definition.key]?.value ?? "" })));
      const filledRoadCells = roadCells.filter((cell) => isFilledValue(cell.value));
      const reviewedRoadCells = filledRoadCells.filter((cell) => roadReviewState[cell.key] === true);
      return [group.id, { filled: filledRoadCells.length, filledTotal: roadRows.length * PROPERTY_ROAD_FIELD_DEFINITIONS.length, reviewed: reviewedRoadCells.length, reviewTotal: filledRoadCells.length, remaining: filledRoadCells.length - reviewedRoadCells.length }];
    }
    const displayKeys = displayKeysByGroup[group.id] ?? [];
    if (!groupKeys.length) return [group.id, undefined];
    const filledKeys = groupKeys.filter((fieldKey) => isFilledValue(reviewValue(fieldKey)));
    const filledDisplayKeys = displayKeys.filter((fieldKey) => isFilledValue(reviewValue(fieldKey)));
    const reviewed = filledKeys.filter((fieldKey) => businessReviewState[fieldKey] === true).length;
    return [group.id, {
      filled: filledDisplayKeys.length,
      filledTotal: displayKeys.length,
      reviewed,
      reviewTotal: filledKeys.length,
      remaining: filledKeys.filter((fieldKey) => businessReviewState[fieldKey] !== true).length,
    }];
  }));
  const basicGroupLocked = isGroupLocked(localSampleBusinessGroupId);
  const roadHasActualContent = localRoadRows !== undefined && roadRows.some((row) => PROPERTY_ROAD_FIELD_DEFINITIONS.some((definition) => row.fields[definition.key]?.value.trim()));
  const renderLocalSampleReview = (fieldKey: string, children: ReactNode) => {
    const review = reviewControlsByGroup[localSampleBusinessGroupId]?.[normalizePropertyReviewKey(fieldKey)];
    return review ? <LocalSampleReviewControl locale={locale} locked={basicGroupLocked} widthClassName="w-full" {...review}>{children}</LocalSampleReviewControl> : <div className="mt-2">{children}</div>;
  };
  const quickForm = quickRead ? {
    roads: roadRows,
    acceptGroup(items: EntryPreviewCandidate[]) {
      // Validate every field before the single state update. Reject split
      // sources, conflicts, stale values and partly occupied pairs.
      const origin=items[0];
      const main=items.filter(c=>!c.key.endsWith("__detail"));
      const textBatch=sameTextBatch(items);
      const landOwner=items.length===2 && items.every(c=>QUICK_LAND_NOTE_KEYS.has(c.key) &&
        !isLandNote(c.value) && c.sourceText===origin.sourceText);
      if (!origin?.pageNumber || !origin.fileKey || main.length===0 ||
          (!landOwner && !textBatch && items.length!==main.length*2) || new Set(items.map(c=>c.key)).size!==items.length ||
          items.some(c=>c.fileKey!==origin.fileKey || (!textBatch && c.pageNumber!==origin.pageNumber) || c.reviewOnly ||
            c.uncertainty==="conflict" || !c.value.trim() || isFilledValue(reviewValue(c.key)))) return false;
      if (!landOwner && !textBatch && main.length>1 && (main.length!==QUICK_RULE_KEYS.size || !main.every(c=>QUICK_RULE_KEYS.has(c.key)))) return false;
      for (const c of main) {
        const field=findPropertyReviewField(c.key);
        if (!field || field.legacyKey || businessGroupLocksRef.current[field.groupId]) return false;
        if (textBatch && field.kind!=="textarea") return false;
        if (landOwner || textBatch) continue;
        if (!items.some(other=>other.key===c.key+"__detail" && other.sourceText===c.sourceText)) return false;
        const meta=getPropertyFieldSemantics(field.sourceRow);
        if (!(meta.detailLabel || quickDetailLabel(c.key))) return false;
        if (meta.options) {
          const values=meta.multiple ? parseMultiValue(c.value) : [c.value];
          if (!values.length || values.some(v=>!meta.options?.includes(v))) return false;
        }
      }
      markLocalJourneyDirty();
      const batch=Object.fromEntries(items.map(c=>[c.key,c.value]));
      setBusinessFields(current=>({...current,...batch}));
      return true;
    },
    value(key: string) {
      const road = parsePropertyRoadReviewKey(key);
      return road ? roadRows.find(row=>row.id===road.rowId)?.fields[road.fieldKey]?.value ?? "" : reviewValue(key);
    },
    locked(key: string) {
      return isGroupLocked(parsePropertyRoadReviewKey(key) ? "接道状況" : findPropertyReviewField(key)?.groupId ?? "");
    },
    edit(key: string, value: string) {
      const road = parsePropertyRoadReviewKey(key);
      if (road) {
        updateRoadRow(road.rowId,road.fieldKey,value);
        return;
      }
      const field = findPropertyReviewField(key);
      if (!field || businessGroupLocksRef.current[field.groupId]) return;
      if (field.legacyKey) updateLegacyValue(field.legacyKey,value);
      else updateBusinessValue(key,value);
    },
    locate(key: string) {
      const road = parsePropertyRoadReviewKey(key);
      const field = findPropertyReviewField(road?.fieldKey ?? key);
      if (!field) return;
      const id = road ? "property-road-"+road.rowId+"-"+road.fieldKey
        : field.legacyKey ? "property-"+field.legacyKey : "property-business-"+field.key+"-"+field.sourceRow;
      setExpandRequests(current=>({...current,[field.groupId]:(current[field.groupId]??0)+1}));
      requestAnimationFrame(()=>{
        const control = document.getElementById(id);
        const target = control?.closest<HTMLElement>("[data-density-field]") ?? control;
        target?.scrollIntoView({block:"center"});
        control?.focus({preventScroll:true});
        target?.animate([{backgroundColor:"#dbeafe"},{backgroundColor:"transparent"}],{duration:1400});
      });
    },
  } : undefined;
  const focusLocalJourneyReview = () => {
    const nextKey = reviewSourceKeys.find((key) => isFilledValue(reviewValue(key)) && businessReviewState[key] !== true);
    if (!nextKey) return;
    const field = findPropertyReviewField(nextKey);
    const groupId = field?.groupId ?? localSampleBusinessGroupId;
    const targetId = field
      ? field.legacyKey ? `property-${field.legacyKey}` : `property-business-${field.key}-${field.sourceRow}`
      : `property-${nextKey}`;
    setExpandRequests((current) => ({ ...current, [groupId]: (current[groupId] ?? 0) + 1 }));
    window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  };
  const focusLocalJourneyRoom = useCallback(() => {
    openSectionForField("roomNumber");
    window.requestAnimationFrame(() => {
      const target = document.getElementById("property-roomNumber");
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }, [openSectionForField]);

  return (
    <NativePropertyPage.Provider value={nativePage}>
    <PropertyFormFrame ref={formRef} id={formId} saving={pending} action={formAction} onSubmit={handleSubmit} onInvalidCapture={handleInvalid} noValidate className="space-y-3"
      intake={(reading, setReading) => entryUpload ? <>
        <input type="hidden" name="entryIntentId" value={entryIntentId} />
        <div className={quickRead ? "grid min-w-0 items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-[minmax(16rem,0.8fr)_minmax(20rem,1fr)]" : "grid items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 md:grid-cols-2"}>
          <EntryFilePicker locale={locale} files={entryFiles} onFilesChange={updateEntryFiles} disabled={pending || reading} compact />
          <EntryPreview quickForm={quickForm} onStagingPending={quickRead ? setReading : undefined} files={entryFiles} kind="property" locale={locale} onConfirm={() => {}} onApplyPropertyCandidate={applyPropertyReviewValue} onReadFileKeys={handleEntryReadFileKeys} compact />
        </div>
        <input type="hidden" name="entryReadFileKeys" value={JSON.stringify(entryReadFileKeys)} />
      </> : null}
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="businessFields" value={JSON.stringify(businessFields)} />
      <input type="hidden" name="propertyReviewState" value={JSON.stringify({ version: 1, lockedByGroup: businessGroupLocks, reviewed: businessReviewState, roadReviewed: roadReviewState })} />
      {localRoadRows ? <input type="hidden" name="roadRows" value={serializePropertyRoadRows(roadRows)} /> : null}
      {onCreated ? <input type="hidden" name="caseDraftReturn" value="1" /> : null}
      {propertyId ? <input type="hidden" name="propertyId" value={propertyId} /> : null}


      {localJourneyEnabled && localSample?.journey ? (
        <LocalPropertyJourneyPanel
          locale={locale}
          fileName={localSample.journey.fileName}
          propertyName={values.name}
          roomNumber={values.roomNumber}
          state={localJourneyState}
          onRead={runLocalJourneyRead}
          onFocusRoom={focusLocalJourneyRoom}
          onFocusReview={focusLocalJourneyReview}
        />
      ) : null}

      {state.status === "error" ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby="property-form-error-summary"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          <p id="property-form-error-summary" className="font-bold">{state.message ?? text.errorSummary}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errorEntries.map(([field, message]) => (
              <li key={field}>
                <a className="underline underline-offset-2" href={`#property-${field}`} onClick={(event) => focusField(event, field)}>{message}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <section aria-labelledby="property-business-fields-heading" className="space-y-3 border-t border-slate-200 pt-3">
        <div>
          <Flex justify="space-between" align="center" wrap gap="small"><h2 id="property-business-fields-heading" className="text-base font-black text-slate-950">重要事項説明書の物件項目</h2>{nativePage && <Space size="small"><Tag color="blue">{locale==="zh"?"已填写":locale==="ko"?"입력됨":"入力済み"}</Tag><Tag>{locale==="zh"?"未填写":locale==="ko"?"미입력":"未入力"}</Tag></Space>}</Flex>
        </div>
        {PROPERTY_BUSINESS_GROUPS.map((group, index) => {
          const fields = PROPERTY_BUSINESS_FIELDS.filter((field) => field.groupId === group.id && !field.duplicateOf);
          const hasValue = fields.some((field) => propertyBusinessFieldValue(field, businessFields, { name: values.name, roomNumber: values.roomNumber, address: values.address, sizeSqm: values.sizeSqm }).trim());
          const basicCompatibility = index === 0 ? (renderField: (field: PropertyBusinessField, layoutClassName?: string) => ReactNode) => {
            const basicItemClass: Record<string, string> = {
              c3_001: "md:col-span-2",
              furigana: "md:col-span-2",
              c3_002: "md:col-span-1",
              c3_003: "md:col-span-1",
              c3_004: "md:col-span-1",
              usage: "md:col-span-1",
              postalCode: "md:col-span-2",
              c3_005: "md:col-span-4",
              area: "md:col-span-2",
            };
            const basicOrder = desktopBasicLayout
              ? ["c3_001", "furigana", "c3_002", "c3_003", "c3_004", "usage", "location-heading", "postalCode", "c3_005", "area"]
              : ["postalCode", "area", "furigana", "usage", "c3_001", "c3_002", "c3_003", "c3_004", "c3_005"];
            const renderBasicItem = (key: string) => {
              const layoutClassName = basicItemClass[key] ?? "";
              if (key === "location-heading") return <p className="md:col-span-4 pt-1 text-xs font-bold text-slate-600">{locale === "zh" ? "所在地" : locale === "ko" ? "소재지" : "所在地"}</p>;
              const field = fields.find((candidate) => candidate.key === key);
              if (field) return renderField(field, layoutClassName);
              if (key === "furigana") return <div data-density-field className={`min-w-0 space-y-0 ${layoutClassName}`}><label htmlFor="property-furigana" className="block text-sm font-semibold text-slate-700">{text.furigana}</label>{renderLocalSampleReview("furigana", <BasicInput size={nativePage?"middle":"large"} {...fieldProps("furigana", "property-furigana", basicGroupLocked)} />)}</div>;
              if (key === "usage") return <div data-density-field className={`min-w-0 space-y-0 ${layoutClassName}`}><label htmlFor="property-usage" className="block text-sm font-semibold text-slate-700">{text.usage}</label>{renderLocalSampleReview("usage", <BasicInput size={nativePage?"middle":"large"} {...fieldProps("usage", "property-usage", basicGroupLocked)} />)}</div>;
              if (key === "postalCode") return <div data-density-field className={`min-w-0 space-y-0 ${layoutClassName}`}><label htmlFor="property-postalCode" className="block text-sm font-semibold text-slate-700">{text.postalCode}</label>{renderLocalSampleReview("postalCode", <>
                <div className="grid w-full max-w-xl grid-cols-[minmax(0,1fr)_auto] gap-2">
                  <BasicInput size={nativePage?"middle":"large"} {...fieldProps("postalCode", "property-postalCode", basicGroupLocked)} onChange={(event) => { if (!basicGroupLocked) { updateValue("postalCode", event.target.value); setPostalLookupStatus("idle"); } }} onBlur={() => { if (!basicGroupLocked && values.postalCode && !isValidJapanesePostalCode(values.postalCode)) setPostalLookupStatus("invalid"); }} inputMode="numeric" autoComplete="postal-code" />
                  <LookupButton size={nativePage?"middle":"large"} htmlType="button" onClick={() => void lookupPostalCode(values.postalCode)} disabled={basicGroupLocked} loading={postalLookupStatus === "loading"}>{text.postalSearch}</LookupButton>
                </div>
                {postalLookupStatus === "loading" ? <p role="status" className="text-xs font-semibold text-slate-600">{text.postalLookupLoading}</p> : postalLookupStatus === "found" ? <p role="status" className="text-xs font-semibold text-emerald-700">{text.postalLookup}</p> : postalLookupStatus === "not_found" ? <p role="status" className="text-xs font-semibold text-amber-700">{text.postalLookupNotFound}</p> : (postalLookupStatus === "unavailable" || postalLookupStatus === "error") ? <p role="alert" className="text-xs font-semibold text-amber-700">{text.postalLookupUnavailable}</p> : postalLookupStatus === "invalid" ? <p role="alert" className="text-xs font-semibold text-rose-700">{text.postalLookupInvalid}</p> : null}
              </>)}</div>;
              if (key === "area") return <div data-density-field className={`min-w-0 space-y-0 ${layoutClassName}`}><label htmlFor="property-area" className="block text-sm font-semibold text-slate-700">{text.area}</label>{renderLocalSampleReview("area", <BasicInput size={nativePage?"middle":"large"} {...fieldProps("area", "property-area", basicGroupLocked)} />)}</div>;
              return null;
            };
            if(nativePage) return <Card type="inner" title={locale==="zh"?"物件基本信息":locale==="ko"?"매물 기본 정보":"物件の基本情報"} style={{background:basicGroupLocked?"transparent":undefined}}><div data-density-grid className="grid min-w-0 gap-x-6 gap-y-5 md:grid-cols-4">{basicOrder.map(key=><Fragment key={key}>{renderBasicItem(key)}</Fragment>)}</div></Card>;
            return (
              <div className={`property-basic-compatibility mb-6 max-w-5xl rounded-lg border px-4 py-4 md:px-5 md:py-5 ${basicGroupLocked ? "border-slate-300 bg-slate-200/80" : "border-blue-100 bg-blue-50/50"}`}>
                <div className="min-w-0 md:border-b md:border-blue-100 md:pb-2"><p style={{ margin: 0 }} className="text-xs font-bold uppercase tracking-wide text-slate-500 md:text-sm md:normal-case md:text-slate-700">{locale === "zh" ? "物件基本信息" : locale === "ko" ? "매물 기본 정보" : "物件の基本情報"}</p></div>
                <div className="mt-3 grid min-w-0 gap-x-6 gap-y-5 md:mt-4 md:grid-cols-4">
                  {basicOrder.map((key) => <Fragment key={key}>{renderBasicItem(key)}</Fragment>)}
                </div>
              </div>
            );
          } : null;
          const groupSummary = reviewSummaryByGroup[group.id];
          const groupLockLabel = group.id === localSampleBusinessGroupId ? copy[locale].localSampleLock : copy[locale].localSampleLockGroup(group.label);
          const groupUnlockLabel = group.id === localSampleBusinessGroupId ? copy[locale].localSampleUnlock : copy[locale].localSampleUnlockGroup(group.label);
          const roadGroupHasContent = group.id === "接道状況" && (localRoadRows !== undefined ? roadHasActualContent : hasValue);
          return <PropertyBusinessSection key={`${group.id}-${collapseAllToken}-${expandRequests[group.id] ?? 0}`} group={group} fields={fields} values={businessFields} legacy={{ name: values.name, roomNumber: values.roomNumber, address: values.address, sizeSqm: values.sizeSqm }} locale={locale} initialExpanded={collapseAllToken === 0 && (index === 0 || (group.id === "接道状況" ? roadGroupHasContent : hasValue)) || (expandRequests[group.id] ?? 0) > 0} beforeFields={basicCompatibility} localSampleReviews={reviewControlsByGroup[group.id]} localSampleSummary={groupSummary} onConfirmLocalSampleGroup={groupSummary?.remaining ? () => confirmReviewGroup(group.id) : undefined} localSampleLocked={isGroupLocked(group.id)} onToggleLocalSampleLock={() => toggleBusinessGroupLock(group.id)} localSampleLockLabel={groupLockLabel} localSampleUnlockLabel={groupUnlockLabel} legacyErrors={{ name: fieldError("name"), roomNumber: fieldError("roomNumber"), address: fieldError("address"), sizeSqm: fieldError("sizeSqm") }} onBusinessChange={updateBusinessValue} onLegacyChange={updateLegacyValue} roadRows={group.id === "接道状況" ? localRoadRows ? roadRows : undefined : undefined} roadReviewState={group.id === "接道状況" ? roadReviewState : undefined} onRoadRowChange={group.id === "接道状況" ? updateRoadRow : undefined} onRoadRowConfirm={group.id === "接道状況" ? confirmRoadRowField : undefined} autoExpandOnValue={group.id === "接道状況" && collapseAllToken === 0 && roadGroupHasContent} highlightRoomEmpty={localJourneyEnabled && (localJourneyState.status === "ready" || localJourneyState.status === "saved") && !values.roomNumber.trim()} />;
        })}
      </section>

      {nativePage ? <Collapse key={collapseAllToken} items={[{key:"other",forceRender:true,label:<strong id="property-compatibility-heading">{locale==="zh"?"其他物件信息":locale==="ko"?"기타 매물 정보":"その他の物件情報"}</strong>,children:<div data-density-grid className="grid gap-4 md:grid-cols-2">{([
        ["sizeSqm",locale==="zh"?"专有面积（测定方法未确认）":locale==="ko"?"전용 면적（측정 방법 미확인）":"専有面積（測定方法未確認）","㎡"],["listingPrice",text.listingPrice,text.yen],["listingRent",text.listingRent,text.yen],["listingCommonFee",text.listingCommonFee,text.yen],["managementFee",text.managementFee,text.yen],["repairFee",text.repairFee,text.yen],
      ] as const).map(([field,label,unit])=><div data-density-field key={field}><label htmlFor={"property-"+field}>{label}</label><NativeInput {...fieldProps(field,"property-"+field)} type="number" inputMode="decimal" step={field==="sizeSqm"?"any":undefined} suffix={unit}/>{fieldError(field)&&<p id={"property-"+field+"-error"}>{fieldError(field)}</p>}</div>)}<div data-density-field className="md:col-span-2"><label htmlFor="property-notes">{text.notes}</label><NativeInput.TextArea {...fieldProps("notes","property-notes")} rows={3}/>{fieldError("notes")&&<p id="property-notes-error">{fieldError("notes")}</p>}</div></div>}]} /> : <details ref={compatibilityDetailsRef} aria-labelledby="property-compatibility-heading" className="rounded-md border border-slate-200 bg-slate-50 p-3">
        <summary id="property-compatibility-heading" className="cursor-pointer text-sm font-black text-slate-900">{locale === "zh" ? "其他物件信息" : locale === "ko" ? "기타 매물 정보" : "その他の物件情報"}</summary>
        <div className="mt-3 grid max-w-5xl gap-x-6 gap-y-6 md:grid-cols-2">
          <div className="min-w-0 space-y-0"><label htmlFor="property-sizeSqm" className="block text-sm font-semibold text-slate-700">{locale === "zh" ? "专有面积（测定方法未确认）" : locale === "ko" ? "전용 면적（측정 방법 미확인）" : "専有面積（測定方法未確認）"}</label><div className="mt-2 flex w-full max-w-sm items-center rounded-lg border border-slate-300 bg-white"><input {...fieldProps("sizeSqm", "property-sizeSqm")} type="number" inputMode="decimal" step="any" className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" /><span className="pr-3 text-xs font-semibold text-slate-500">㎡</span></div>{fieldError("sizeSqm") ? <p id="property-sizeSqm-error" className="text-xs font-semibold text-rose-700">{fieldError("sizeSqm")}</p> : null}</div>
          {([
            ["listingPrice", text.listingPrice, text.yen], ["listingRent", text.listingRent, text.yen], ["listingCommonFee", text.listingCommonFee, text.yen],
            ["managementFee", text.managementFee, text.yen], ["repairFee", text.repairFee, text.yen],
          ] as const).map(([field, label, unit]) => {
            const id = `property-${field}`;
            return <div key={field} className="min-w-0 space-y-0"><label htmlFor={id} className="block text-sm font-semibold text-slate-700">{label}</label><div className="mt-2 flex w-full max-w-sm items-center rounded-lg border border-slate-300 bg-white"><input {...fieldProps(field, id)} type="number" inputMode="decimal" step="any" className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" /><span className="pr-3 text-xs font-semibold text-slate-500">{unit}</span></div>{fieldError(field) ? <p id={`${id}-error`} className="text-xs font-semibold text-rose-700">{fieldError(field)}</p> : null}</div>;
          })}
          <div className="min-w-0 space-y-0 md:col-span-2"><label htmlFor="property-notes" className="block text-sm font-semibold text-slate-700">{text.notes}</label><div className="mt-2 w-full max-w-2xl"><textarea {...fieldProps("notes", "property-notes")} rows={3} className={`${inputClass} block resize-y`} /></div>{fieldError("notes") ? <p id="property-notes-error" className="text-xs font-semibold text-rose-700">{fieldError("notes")}</p> : null}</div>
        </div>
      </details>}

      {hideActions ? null : nativePage ? <Flex data-testid="property-bottom-actions" justify="end" gap="small" style={{paddingBlock:token.paddingLG}}><NativeButton href={returnTo}>{text.cancel}</NativeButton><NativeButton type="primary" htmlType="submit" loading={pending}>{pending?text.saving:entryUpload && entryFiles.length>entryReadFileKeys.length?(quickRead?text.read:text.saveAndRead):text.save}</NativeButton></Flex> : <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">
        {onCancel ? <button type="button" onClick={onCancel} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{text.cancel}</button> : <Link href={returnTo} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]">{text.cancel}</Link>}
        <Button type="submit" loading={pending} className="min-h-11 rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60">
          {pending ? text.saving : entryUpload && entryFiles.length > entryReadFileKeys.length ? (quickRead ? text.read : text.saveAndRead) : text.save}
        </Button>
      </div>}
      <div className="sr-only" aria-live="polite">{pending ? text.saving : ""}</div>
    </PropertyFormFrame>
    </NativePropertyPage.Provider>
  );
}
