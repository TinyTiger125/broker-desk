"use client";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Locale } from "@/lib/locale";
import type { PropertyFormActionState, PropertyFormValues } from "@/app/actions";
import { endSubmission, handleFormSubmit, type SubmissionLock } from "@/components/form-submission-lock";
import { Button } from "@/components/ui-foundation";
import { EntryFilePicker, replaceEntryFiles } from "@/components/entry-file-picker";
import { createEntryIntentId, EntryPreview } from "@/components/entry-preview";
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

type PropertyFormAction = (
  previousState: PropertyFormActionState,
  formData: FormData,
) => Promise<PropertyFormActionState>;

type PropertyResponsiveFormProps = {
  action: PropertyFormAction;
  locale: Locale;
  initialValues: PropertyFormValues;
  initialBusinessFields?: Record<string, string>;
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
  /** Local-only sample review source. Never pass this for a normal or production entry. */
  localSample?: {
    sourceExcerpt: string;
    roomNumber: string;
  };
};

type LocalSampleRoomReview = {
  sourceExcerpt: string;
  roomNumber: string;
  decision: "pending" | "filled" | "deferred";
  applyRoomNumber: () => void;
  deferRoomNumber: () => void;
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
    localSampleSource: "原件摘録（ローカル合成）",
    localSampleApply: (room: string) => `部屋番号 ${room} を反映`,
    localSampleDefer: "部屋番号は空欄のまま確認",
    localSamplePending: "原件摘録を確認してください。部屋番号は補填または未確認のまま進められます。",
    localSampleFilled: "原件摘録を確認し、部屋番号を反映しました。入力欄は引き続き編集できます。",
    localSampleDeferred: "部屋番号は未確認のまま、他の基本情報を確認しました。入力欄は引き続き編集できます。",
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
    localSampleSource: "原件摘录（本地合成）",
    localSampleApply: (room: string) => `填入房号 ${room}`,
    localSampleDefer: "房号留空，确认其他信息",
    localSamplePending: "请确认原件摘录。房号可以补填，也可以保持未确认并继续。",
    localSampleFilled: "已确认原件摘录并填入房号。输入框仍可继续编辑。",
    localSampleDeferred: "房号保持未确认，其他基本信息已确认。输入框仍可继续编辑。",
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
    localSampleSource: "원문 발췌（로컬 합성）",
    localSampleApply: (room: string) => `호수 ${room} 반영`,
    localSampleDefer: "호수를 비워 둔 채 확인",
    localSamplePending: "원문 발췌를 확인해 주세요. 호수를 입력하거나 미확인으로 진행할 수 있습니다.",
    localSampleFilled: "원문 발췌를 확인하고 호수를 반영했습니다. 입력란은 계속 수정할 수 있습니다.",
    localSampleDeferred: "호수는 미확인으로 두고 다른 기본 정보를 확인했습니다. 입력란은 계속 수정할 수 있습니다.",
  },
} as const;

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 outline-none transition focus:border-[#0046ad] focus:ring-2 focus:ring-blue-100 sm:text-sm";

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

const propertyEntryFieldKeys = new Set<keyof PropertyFormValues>([
  "name", "area", "address", "furigana", "roomNumber", "postalCode", "usage",
  "listingPrice", "listingRent", "listingCommonFee", "managementFee", "repairFee", "sizeSqm", "notes",
]);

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
  localSampleRoomReview,
  legacyErrors,
}: {
  group: PropertyBusinessGroup;
  fields: readonly PropertyBusinessField[];
  values: Record<string, string>;
  legacy: { name: string; roomNumber: string; address: string; sizeSqm: string };
  locale: Locale;
  initialExpanded: boolean;
  onBusinessChange: (key: string, value: string) => void;
  onLegacyChange: (key: "name" | "roomNumber" | "address" | "sizeSqm", value: string) => void;
  beforeFields?: ReactNode;
  localSampleRoomReview?: LocalSampleRoomReview;
  legacyErrors?: Partial<Record<"name" | "roomNumber" | "address" | "sizeSqm", string>>;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const headingId = `property-business-${group.id}-heading`;
  const contentId = `property-business-${group.id}-content`;
  const yes = locale === "zh" ? "是" : locale === "ko" ? "예" : "有";
  const no = locale === "zh" ? "否" : locale === "ko" ? "아니오" : "無";
  const empty = locale === "zh" ? "未填写" : locale === "ko" ? "미입력" : "未入力";
  const filledCount = fields.filter((field) => isFilledValue(propertyBusinessFieldValue(field, values, legacy)) || isFilledValue(propertyBusinessFieldDetailValue(field, values))).length;
  const renderField = (field: PropertyBusinessField) => {
    const id = field.legacyKey ? `property-${field.legacyKey}` : `property-business-${field.key}-${field.sourceRow}`;
    const value = propertyBusinessFieldValue(field, values, legacy);
    const onChange = (next: string) => field.legacyKey ? onLegacyChange(field.legacyKey, next) : onBusinessChange(field.key, next);
    const semantics = getPropertyFieldSemantics(field.sourceRow);
    const label = semantics.displayLabel ?? (semantics.context ? `${semantics.context}｜${field.label}` : field.label);
    const isMultiple = semantics.multiple === true;
    const hasOptions = Boolean(semantics.options?.length);
    const effectiveKind = isMultiple ? "multi" : hasOptions ? "select" : field.kind === "boolean" ? "text" : field.kind;
    const fieldName = field.legacyKey ?? `businessFields.${field.key}`;
    const detailValue = propertyBusinessFieldDetailValue(field, values);
    const updateDetail = (next: string) => onBusinessChange(propertyBusinessFieldDetailKey(field), next);
    const controlWidth = semantics.unit === "%" ? "w-full max-w-xs" : semantics.unit ? "w-full max-w-sm" : effectiveKind === "textarea" ? "w-full max-w-2xl" : "w-full max-w-lg";
    const detail = semantics.detailLabel ? <div className="mt-4 w-full max-w-lg space-y-2"><label htmlFor={`${id}-detail`} className="block text-xs font-medium text-slate-600">{semantics.detailLabel}</label><input id={`${id}-detail`} name={`businessFields.${propertyBusinessFieldDetailKey(field)}`} value={detailValue} onChange={(event) => updateDetail(event.target.value)} className={inputClass} /></div> : null;
    const roomReview = field.legacyKey === "roomNumber" && localSampleRoomReview ? (
      <div className="mt-3 w-full max-w-lg rounded-lg border border-amber-200 bg-amber-50 px-3 py-3" data-testid="local-sample-room-review">
        <p className="text-xs font-bold uppercase tracking-wide text-amber-900">{copy[locale].localSampleSource}</p>
        <p className="mt-1 text-sm font-semibold text-slate-900">{localSampleRoomReview.sourceExcerpt}</p>
        <p className="mt-2 text-xs text-slate-700">
          {localSampleRoomReview.decision === "filled" ? copy[locale].localSampleFilled : localSampleRoomReview.decision === "deferred" ? copy[locale].localSampleDeferred : copy[locale].localSamplePending}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={localSampleRoomReview.applyRoomNumber} className="min-h-10 rounded-md bg-slate-950 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800" data-testid="local-sample-apply-room">{copy[locale].localSampleApply(localSampleRoomReview.roomNumber)}</button>
          <button type="button" onClick={localSampleRoomReview.deferRoomNumber} className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50" data-testid="local-sample-defer-room">{copy[locale].localSampleDefer}</button>
        </div>
      </div>
    ) : null;
    const detailOptionIndex = effectiveKind === "multi" && semantics.detailLabel ? (semantics.options ?? []).findIndex((option) => option.includes("その他")) : -1;
    const fieldClassName = effectiveKind === "textarea" || effectiveKind === "multi" ? "min-w-0 space-y-0 md:col-span-2" : "min-w-0 space-y-0";
    return (
        <div key={`${field.sourceRow}-${field.key}`} className={fieldClassName}>
          <label id={`${id}-label`} htmlFor={id} className="block text-sm font-semibold text-slate-700">{label}</label>
          {effectiveKind === "multi" ? (
            <fieldset id={id} aria-labelledby={`${id}-label`} className="mt-2 grid w-full max-w-4xl items-start gap-x-4 gap-y-1 overflow-x-hidden rounded-lg border border-slate-300 bg-white p-2 sm:grid-cols-2">
              <legend id={`${id}-legend`} className="sr-only" style={{ display: "block", width: "1px", height: "1px", overflow: "hidden", position: "absolute" }}>{label}</legend>
              {(semantics.options ?? []).map((option, optionIndex) => {
                const checked = parseMultiValue(value).includes(option);
                const optionControl = <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800"><input type="checkbox" name={`${fieldName}[]`} value={option} checked={checked} onChange={(event) => { const current = new Set(parseMultiValue(value)); if (event.target.checked) current.add(option); else current.delete(option); onChange(JSON.stringify([...current])); }} className="h-4 w-4 accent-[#0046ad]" />{option}</label>;
                if (optionIndex === detailOptionIndex) return <div key={option} className={`self-start space-y-0 ${optionIndex % 2 === 0 ? "sm:col-start-1" : "sm:col-start-2"}`}>{optionControl}{detail}</div>;
                return <div key={option} className="self-start">{optionControl}</div>;
              })}
            </fieldset>
          ) : effectiveKind === "select" ? (
            <div className={`mt-2 ${controlWidth}`}>
              <select id={id} name={fieldName} value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} block w-full`}>
                <option value="">{empty}</option>
                {(semantics.options ?? []).map((option) => <option key={option} value={option}>{option === "有" ? yes : option === "無" ? no : option}</option>)}
              </select>
            </div>
          ) : effectiveKind === "textarea" ? (
            <div className={`mt-2 ${controlWidth}`}>
              <textarea id={id} name={fieldName} value={value} onChange={(event) => onChange(event.target.value)} rows={2} className={`${inputClass} block w-full resize-y`} />
            </div>
          ) : (
            <div className={`mt-2 flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#0046ad] focus-within:ring-2 focus-within:ring-blue-100 ${controlWidth}`}>
              <input id={id} name={fieldName} type={effectiveKind === "number" ? "number" : "text"} inputMode={effectiveKind === "number" ? "decimal" : undefined} step={effectiveKind === "number" ? "any" : undefined} value={value} onChange={(event) => onChange(event.target.value)} required={field.legacyKey === "name"} aria-required={field.legacyKey === "name" || undefined} className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" />
              {semantics.unit ? <span className="pr-3 text-xs font-semibold text-slate-500">{semantics.unit}</span> : null}
            </div>
          )}
          {effectiveKind !== "multi" || detailOptionIndex < 0 ? detail : null}
          {field.legacyKey && legacyErrors?.[field.legacyKey] ? <p id={`${id}-error`} className="text-xs font-semibold text-rose-700">{legacyErrors[field.legacyKey]}</p> : null}
          {roomReview}
        </div>
    );
  };
  return (
    <section aria-labelledby={headingId} className={`rounded-md ${expanded ? "border border-slate-300 bg-white p-3" : "bg-slate-100 px-3 py-2"}`}>
      <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded((current) => !current)} className="group inline-flex min-h-7 min-w-0 cursor-pointer items-center justify-start gap-2 rounded-md text-left text-sm font-bold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]">
        <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[20px] text-slate-500">{expanded ? "expand_more" : "chevron_right"}</span>
        <span id={headingId} role="heading" aria-level={2}>{group.label}<span className="ml-2 text-xs font-semibold text-slate-500">{copy[locale].filledCount(filledCount, fields.length)}</span></span>
      </button>
      <div id={contentId} aria-labelledby={headingId} className={expanded ? "mt-3" : "hidden"}>
        {beforeFields}
        <div className="grid max-w-5xl gap-x-6 gap-y-6 md:grid-cols-2">{fields.map(renderField)}</div>
      </div>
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

export function PropertyResponsiveForm({ action, locale, initialValues, initialBusinessFields = {}, returnTo, propertyId, onCreated, onSaved, onCancel, formId, hideActions = false, onPendingChange, onSubmitStart, entryUpload = false, entryDraftKey, entryAppliedFields = [], localSample }: PropertyResponsiveFormProps) {
  const text = copy[locale];
  const { values, setValues, hydrated } = useEntryDraft({ storageKey: entryDraftKey, serverValues: initialValues, appliedFields: entryAppliedFields });
  const embeddedBusinessFields = (initialValues as PropertyFormValues & { businessFields?: Record<string, string> }).businessFields ?? {};
  const [businessFields, setBusinessFields] = useState<Record<string, string>>({ ...embeddedBusinessFields, ...initialBusinessFields });
  const [entryFiles, setEntryFiles] = useState<File[]>([]);
  const [entryIntentId] = useState(() => createEntryIntentId());
  const [entryReadFileKeys, setEntryReadFileKeys] = useState<string[]>([]);
  const [localSampleRoomDecision, setLocalSampleRoomDecision] = useState<LocalSampleRoomReview["decision"]>(localSample ? "pending" : "deferred");
  const formRef = useRef<HTMLFormElement>(null);
  const entryFilesRef = useRef<File[]>([]);
  const entryReadFileKeysRef = useRef<string[]>([]);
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
  const applyPropertyReviewValue = useCallback((key: string, value: string) => {
    const legacyAliases: Record<string, keyof PropertyFormValues> = {
      "property.name": "name", "property.roomNumber": "roomNumber", "property.address": "address", "property.sizeSqm": "sizeSqm",
    };
    const legacyKey = legacyAliases[key] ?? (propertyEntryFieldKeys.has(key as keyof PropertyFormValues) ? key as keyof PropertyFormValues : undefined);
    if (legacyKey) {
      if (!validatePropertyReviewValue(legacyKey, value)) return false;
      setValues((current) => ({ ...current, [legacyKey]: legacyKey === "postalCode" ? formatJapanesePostalCode(value) : value }));
      const mappedField = PROPERTY_BUSINESS_FIELDS.find((field) => field.legacyKey === legacyKey);
      if (mappedField) setBusinessFields((current) => ({ ...current, [mappedField.key]: value }));
      return true;
    }
    const businessField = PROPERTY_BUSINESS_FIELDS.find((field) => field.key === key);
    if (!businessField || !value.trim() || (businessField.kind === "number" && !/^\d+(?:\.\d+)?$/.test(value.trim()))) return false;
    if (businessField.legacyKey) {
      setValues((current) => ({ ...current, [businessField.legacyKey!]: value }));
    } else {
      setBusinessFields((current) => ({ ...current, [businessField.key]: value }));
    }
    return true;
  }, [setBusinessFields, setValues]);
  const openSectionForField = useCallback((_field: keyof PropertyFormValues) => { void _field; }, []);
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
  const updateValue = (field: keyof PropertyFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: field === "postalCode" ? formatJapanesePostalCode(value) : value }));
  };
  const updateLegacyValue = (field: "name" | "roomNumber" | "address" | "sizeSqm", value: string) => {
    if (field === "roomNumber" && localSample) setLocalSampleRoomDecision("pending");
    updateValue(field, value);
    const mappedField = PROPERTY_BUSINESS_FIELDS.find((candidate) => candidate.legacyKey === field);
    if (mappedField) setBusinessFields((current) => ({ ...current, [mappedField.key]: value }));
  };
  const [postalLookupStatus, setPostalLookupStatus] = useState<"idle" | "loading" | "found" | "not_found" | "unavailable" | "invalid" | "error">("idle");
  const lookupPostalCode = useCallback(async (postalInput: string) => {
    const postalCode = normalizeJapanesePostalCode(postalInput);
    if (!isValidJapanesePostalCode(postalCode)) {
      setPostalLookupStatus("invalid");
      return;
    }
    setPostalLookupStatus("loading");
    try {
      const response = await fetch(`/api/postal-codes/lookup?postalCode=${encodeURIComponent(postalCode)}`, { method: "GET", cache: "no-store" });
      const payload = await response.json() as { ok?: boolean; error?: string; addressPrefix?: string; prefecture?: string; municipality?: string };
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
      setPostalLookupStatus("error");
    }
  }, [setValues]);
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
  const fieldProps = (field: keyof PropertyFormValues, id: string) => ({
    id,
    name: field,
    value: field === "postalCode" ? formatJapanesePostalCode(values[field]) : values[field],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => updateValue(field, event.target.value),
    onKeyDown,
    onCompositionStart: () => { composingRef.current = true; },
    onCompositionEnd: () => { composingRef.current = false; },
    "aria-invalid": Boolean(fieldError(field)) || undefined,
    "aria-describedby": fieldError(field) ? `${id}-error` : undefined,
  });
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    handleFormSubmit(event, submissionLockRef.current, onSubmitStart);
  };
  const handleInvalid = (event: FormEvent<HTMLFormElement>) => {
    const field = String((event.target as HTMLInputElement).name) as keyof PropertyFormValues;
    if (propertyEntryFieldKeys.has(field)) openSectionForField(field);
  };
  const localSampleRoomReview: LocalSampleRoomReview | undefined = localSample ? {
    sourceExcerpt: localSample.sourceExcerpt,
    roomNumber: localSample.roomNumber,
    decision: localSampleRoomDecision,
    applyRoomNumber: () => {
      updateLegacyValue("roomNumber", localSample.roomNumber);
      setLocalSampleRoomDecision("filled");
    },
    deferRoomNumber: () => {
      updateLegacyValue("roomNumber", "");
      setLocalSampleRoomDecision("deferred");
    },
  } : undefined;

  return (
    <form ref={formRef} id={formId} action={formAction} onSubmit={handleSubmit} onInvalidCapture={handleInvalid} noValidate className="space-y-3">
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="businessFields" value={JSON.stringify(businessFields)} />
      {onCreated ? <input type="hidden" name="caseDraftReturn" value="1" /> : null}
      {propertyId ? <input type="hidden" name="propertyId" value={propertyId} /> : null}
      {entryUpload ? <>
        <input type="hidden" name="entryIntentId" value={entryIntentId} />
        <div className="grid items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 md:grid-cols-2">
          <EntryFilePicker locale={locale} files={entryFiles} onFilesChange={updateEntryFiles} disabled={pending} compact />
          <EntryPreview files={entryFiles} kind="property" locale={locale} onConfirm={() => {}} onApplyPropertyCandidate={applyPropertyReviewValue} onReadFileKeys={handleEntryReadFileKeys} compact />
        </div>
        <input type="hidden" name="entryReadFileKeys" value={JSON.stringify(entryReadFileKeys)} />
      </> : null}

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
          <h2 id="property-business-fields-heading" className="text-base font-black text-slate-950">重要事項説明書の物件項目</h2>
        </div>
        {PROPERTY_BUSINESS_GROUPS.map((group, index) => {
          const fields = PROPERTY_BUSINESS_FIELDS.filter((field) => field.groupId === group.id && !field.duplicateOf);
          const hasValue = fields.some((field) => propertyBusinessFieldValue(field, businessFields, { name: values.name, roomNumber: values.roomNumber, address: values.address, sizeSqm: values.sizeSqm }).trim());
          const basicCompatibility = index === 0 ? (
            <div className="mb-6 grid max-w-5xl gap-x-6 gap-y-6 rounded-lg border border-blue-100 bg-blue-50/50 px-0 py-3 md:grid-cols-2">
              <div className="min-w-0 md:col-span-2"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{locale === "zh" ? "物件基本信息" : locale === "ko" ? "매물 기본 정보" : "物件の基本情報"}</p></div>
              <div className="min-w-0 space-y-0">
                <label htmlFor="property-postalCode" className="block text-sm font-semibold text-slate-700">{text.postalCode}</label>
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                  <input {...fieldProps("postalCode", "property-postalCode")} onChange={(event) => { updateValue("postalCode", event.target.value); setPostalLookupStatus("idle"); }} onBlur={() => { if (values.postalCode && !isValidJapanesePostalCode(values.postalCode)) setPostalLookupStatus("invalid"); }} inputMode="numeric" autoComplete="postal-code" className={inputClass} />
                  <button type="button" onClick={() => void lookupPostalCode(values.postalCode)} disabled={postalLookupStatus === "loading"} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{text.postalSearch}</button>
                </div>
                {postalLookupStatus === "loading" ? <p role="status" className="text-xs font-semibold text-slate-600">{text.postalLookupLoading}</p> : postalLookupStatus === "found" ? <p role="status" className="text-xs font-semibold text-emerald-700">{text.postalLookup}</p> : postalLookupStatus === "not_found" ? <p role="status" className="text-xs font-semibold text-amber-700">{text.postalLookupNotFound}</p> : (postalLookupStatus === "unavailable" || postalLookupStatus === "error") ? <p role="alert" className="text-xs font-semibold text-amber-700">{text.postalLookupUnavailable}</p> : postalLookupStatus === "invalid" ? <p role="alert" className="text-xs font-semibold text-rose-700">{text.postalLookupInvalid}</p> : null}
              </div>
              <div className="min-w-0 space-y-0"><label htmlFor="property-area" className="block text-sm font-semibold text-slate-700">{text.area}</label><div className="mt-2"><input {...fieldProps("area", "property-area")} className={inputClass} /></div></div>
              <div className="min-w-0 space-y-0"><label htmlFor="property-furigana" className="block text-sm font-semibold text-slate-700">{text.furigana}</label><div className="mt-2"><input {...fieldProps("furigana", "property-furigana")} className={inputClass} /></div></div>
              <div className="min-w-0 space-y-0"><label htmlFor="property-usage" className="block text-sm font-semibold text-slate-700">{text.usage}</label><div className="mt-2"><input {...fieldProps("usage", "property-usage")} className={inputClass} /></div></div>
            </div>
          ) : null;
          return <PropertyBusinessSection key={group.id} group={group} fields={fields} values={businessFields} legacy={{ name: values.name, roomNumber: values.roomNumber, address: values.address, sizeSqm: values.sizeSqm }} locale={locale} initialExpanded={index === 0 || hasValue} beforeFields={basicCompatibility} localSampleRoomReview={localSampleRoomReview} legacyErrors={{ name: fieldError("name"), roomNumber: fieldError("roomNumber"), address: fieldError("address"), sizeSqm: fieldError("sizeSqm") }} onBusinessChange={(key, value) => setBusinessFields((current) => ({ ...current, [key]: value }))} onLegacyChange={updateLegacyValue} />;
        })}
      </section>

      <details aria-labelledby="property-compatibility-heading" className="rounded-md border border-slate-200 bg-slate-50 p-3">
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
      </details>

      {hideActions ? null : <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">
        {onCancel ? <button type="button" onClick={onCancel} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{text.cancel}</button> : <Link href={returnTo} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]">{text.cancel}</Link>}
        <Button type="submit" loading={pending} className="min-h-11 rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60">
          {pending ? text.saving : entryUpload && entryFiles.length > entryReadFileKeys.length ? text.saveAndRead : text.save}
        </Button>
      </div>}
      <div className="sr-only" aria-live="polite">{pending ? text.saving : ""}</div>
    </form>
  );
}
