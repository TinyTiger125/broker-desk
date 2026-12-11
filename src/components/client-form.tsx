"use client";

import { SubjectNative, SubjectPanel, SubjectTools, SubjectInput, SubjectArea, SubjectButton, useSubjectDesktop } from "./subject-native-controls";
import { Select as AntSelect, Button as AntButton } from "antd";
import { CheckOutlined } from "@ant-design/icons";
import Link from "next/link";
import { useActionState, useCallback, useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent, type InputHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { ClientFormActionState, ClientFormValues } from "@/app/actions";
import { endSubmission, handleFormSubmit, type SubmissionLock } from "@/components/form-submission-lock";
import { HelpHint } from "@/components/help-hint";
import { EntryFilePicker, replaceEntryFiles } from "@/components/entry-file-picker";
import { applyEntryPreviewCandidate, createEntryIntentId, EntryPreview, type EntryPreviewCandidate } from "@/components/entry-preview";
import { useEntryDraft } from "@/components/use-entry-draft";
import { fillAutoSavedEntryForm, fillEmptyEntryDraftSuggestions, fillSelectedEntryCandidateForm, hasClientNameEntryPreviewConflict, safeEntryPreviewCandidates, type EntryPreviewState } from "@/lib/entry-preview";
import { CLIENT_IDENTITY_DRAFT_APPLY_EVENT, filterClientIdentityDraftSuggestionsForPartyType, type ClientIdentityDraftSuggestion } from "@/lib/customer-identity-draft";
import { CLIENT_INDIVIDUAL_FORM_FIELDS, isClientFormFieldCounted, preserveClientIndividualFieldsOnCorporateValidation } from "@/lib/client-form-state";
import { visibleClientNameFieldFromEvidence } from "@/lib/client-name-representation";
import type { Locale } from "@/lib/locale";
import { getBudgetTypeOptions, getPurposeOptions, getStageOptions, getTemperatureOptions } from "@/lib/options";
import { getPartyProfileTypeOptions } from "@/lib/party-profile";
import { formatJapanesePhone, formatJapanesePhoneForDisplay } from "@/lib/japanese-mobile-phone";
import { formatJapanesePostalCode, isValidJapanesePostalCode, normalizeJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { formatLegacyYenAsManYen, isLegacyNonIntegerManYen } from "@/lib/client-money";
import { isCustomerNameRepresentationValue, normalizeCustomerIdentityValue } from "@/lib/customer-identity-field-catalog";
import type { EntryUploadStagedFileRef } from "@/lib/entry-upload-staging";
import { applyEntryStagedFilesToFormData } from "@/lib/entry-upload-staging-client";
import { LocalSampleReviewControl } from "@/components/property-responsive-form";

export type ClientFormDefaults = {
  clientId?: string;
  name?: string;
  nameLatin?: string;
  nameKanji?: string;
  nameKatakana?: string;
  phone?: string;
  lineId?: string;
  email?: string;
  furigana?: string;
  birthDate?: Date | string;
  gender?: string;
  currentPostalCode?: string;
  currentAddress?: string;
  employerName?: string;
  employerAddress?: string;
  employerPhone?: string;
  employerFax?: string;
  annualIncome?: number;
  annualIncomeAsOf?: Date | string;
  annualIncomeSource?: string;
  partyType?: string;
  budgetMin?: number;
  budgetMax?: number;
  budgetType?: string;
  preferredArea?: string;
  firstChoiceArea?: string;
  secondChoiceArea?: string;
  purpose?: string;
  loanPreApprovalStatus?: string;
  desiredMoveInPeriod?: string;
  stage?: string;
  temperature?: string;
  brokerageContractType?: string;
  brokerageContractSignedAt?: Date | string;
  brokerageContractExpiresAt?: Date | string;
  importantMattersExplainedAt?: Date | string;
  contractDocumentDeliveredAt?: Date | string;
  personalInfoConsentAt?: Date | string;
  nextFollowUpAt?: Date | string;
  amlCheckStatus?: string;
  notes?: string;
};

type ClientFormProps = {
  action: (previousState: ClientFormActionState, formData: FormData) => Promise<ClientFormActionState>;
  defaults?: ClientFormDefaults;
  mode: "create" | "edit";
  locale?: Locale;
  returnTo: string;
  submitReturnTo?: string;
  onCreated?: (record: { id: string; name: string }) => void;
  onSaved?: (record: { id: string; name: string; values: ClientFormValues }) => void;
  onCancel?: () => void;
  partyMeta?: { type?: string };
  readOnly?: boolean;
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
  /** Local-only deterministic read sample. Never pass this for a normal entry. */
  localSample?: {
    storageKey: string;
    candidates: Partial<Record<keyof ClientFormValues, string>>;
  };
};

type ExistingClientNameMatch = {
  id: string;
  name: string;
  nameLatin?: string;
  nameKanji?: string;
  nameKatakana?: string;
};

type ExistingClientAutoLookupField = "nameLatin" | "nameKanji" | "nameKatakana";
type ExistingClientLookupState = {
  query: string;
  matches: ExistingClientNameMatch[];
  status: "idle" | "searching" | "empty" | "ready" | "error";
};

const existingClientAutoLookupFields: readonly ExistingClientAutoLookupField[] = ["nameLatin", "nameKanji", "nameKatakana"];
const emptyExistingClientLookupState = (): ExistingClientLookupState => ({ query: "", matches: [], status: "idle" });

function parseExistingClientNameMatches(payload: unknown): ExistingClientNameMatch[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((item): ExistingClientNameMatch[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    return [{
      id: row.id,
      name: row.name,
      ...(typeof row.nameLatin === "string" ? { nameLatin: row.nameLatin } : {}),
      ...(typeof row.nameKanji === "string" ? { nameKanji: row.nameKanji } : {}),
      ...(typeof row.nameKatakana === "string" ? { nameKatakana: row.nameKatakana } : {}),
    }];
  });
}

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 outline-none transition focus:border-[#0046ad] focus:ring-2 focus:ring-blue-100 sm:text-sm";

/** Client-side formatter for server-rendered quick-entry forms. */
export function JapanesePhoneInput({ onInput, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} onInput={(event) => {
    const input = event.currentTarget;
    const formatted = formatJapanesePhone(input.value);
    if (formatted !== input.value) input.value = formatted;
    onInput?.(event);
  }} />;
}

const copy = {
  ja: {
    basic: "基本情報", profile: "本人情報", needs: "希望条件", management: "顧客管理", legal: "契約・法定情報", notes: "備考", basicHint: "顧客名を入力してください。個人の場合は、氏名の英字・漢字・カタカナ表記をそれぞれ登録できます。", profileHint: "本人情報。法人には個人名の項目を表示しません。", needsHint: "希望条件は未入力のまま保存できます。", managementHint: "未設定の管理項目は後から入力できます。", legalHint: "契約・法定情報は確認できた項目だけ入力します。", notesHint: "補足事項を残します。",
    name: "顧客名", nameLatin: "氏名（英字）", nameKanji: "氏名（漢字）", nameKatakana: "氏名（カタカナ）", companyName: "会社名", furigana: "氏名かな", companyFurigana: "会社名かな", phone: "電話番号", phoneMissing: "未入力：本人確認資料には電話番号がない場合があります", lineId: "LINE ID", email: "メールアドレス", partyType: "種別", partyTypeUnset: "未設定", birthDate: "生年月日", gender: "性別", currentPostalCode: "現住所郵便番号", currentAddress: "現住所", companyPostalCode: "会社郵便番号", companyAddress: "会社住所", employerName: "勤務先", employerAddress: "勤務先住所", employerPhone: "勤務先電話", employerFax: "勤務先FAX", annualIncome: "年収（参考）", annualIncomeAsOf: "年収基準日", annualIncomeSource: "年収情報の出典", yen: "円", man: "万円", legacyMoneyHint: "以前に円単位で登録された金額を万円単位で表示しています。そのまま保存するか、変更する場合は万円単位の整数を入力してください。", genderUnset: "未設定", genderMale: "男性", genderFemale: "女性", genderOther: "その他", budgetMin: "予算下限", budgetMax: "予算上限", budgetType: "予算タイプ", postalLookup: "郵便番号から住所を補完", postalLookupLoading: "住所を確認中…", postalLookupNotFound: "該当する郵便番号が見つかりません。詳細住所はそのまま入力してください。", postalLookupUnavailable: "郵便番号データを利用できません。詳細住所を確認してください。", postalLookupInvalid: "郵便番号は7桁で入力してください。", filledCount: (filled: number, total: number) => `入力済み ${filled}/${total} 項目`, localSampleConfirm: "この値を確認済みにする", localSampleConfirmGroup: (remaining: number) => `残り${remaining}件を確認`, localSampleLock: "基本情報をロック", localSampleUnlock: "基本情報をロック解除", localSampleLockGroup: (group: string) => `${group}をロック`, localSampleUnlockGroup: (group: string) => `${group}をロック解除`, localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `入力済み ${filled}/${filledTotal}・確認済み ${reviewed}/${reviewTotal}（残り${remaining}）`, collapseAll: "すべて折りたたむ", localSampleRead: "合成資料を読み取る", localSampleReadDone: (count: number) => `他の値と矛盾しない候補${count}件を空欄に入力しました。手入力の値は上書きしていません。`,
    preferredArea: "希望エリア", firstChoiceArea: "第1希望エリア", secondChoiceArea: "第2希望エリア", purpose: "用途", period: "入居/運用希望時期",
    loan: "ローン事前審査", stage: "ステージ", temperature: "温度感", nextFollowUpAt: "次回フォロー日", brokerage: "媒介契約", signedAt: "媒介契約締結日", expiresAt: "媒介契約満了日", matters35: "重要事項説明日（35条）", matters37: "契約書面交付日（37条）", consent: "個人情報利用目的同意確認日", aml: "本人確認/AML", notesPlaceholder: "顧客の要望や確認事項", save: "保存", saveAndRead: "保存して読み取る", saving: "保存中…", cancel: "キャンセル", back: "戻る", choose: "選択してください", optional: "任意", error: "入力内容を確認してください。", initialState: "新規登録時は未確認の状態です。必要な確認項目を入力して保存してください。", existingClientLookupTitle: "既存顧客を確認", existingClientLookupDescription: "ファイルを選ぶ前に姓名表記を入力すると、同じ表記の既存記録だけを確認できます。別人の可能性があるため、アップロード先は自動変更・統合されません。", existingClientLookupPlaceholder: "姓名表記を入力", existingClientLookupSearch: "同名記録を確認", existingClientLookupSearching: "手動検索中…", existingClientLookupNone: "完全一致する既存記録はありません。", existingClientLookupManualFound: "手動検索の一致候補", existingClientAutoLookupSearching: "入力済みの姓名表記を確認中…", existingClientAutoLookupFound: "入力した姓名表記と一致する可能性のある既存記録", existingClientAutoLookupNone: "入力済みの姓名表記に完全一致する既存記録はありません。", existingClientAutoLookupError: "入力済みの姓名表記を確認できませんでした。", existingClientLookupOpen: "記録を開く",
  },
    zh: {
    basic: "基本信息", profile: "个人资料", needs: "需求条件", management: "客户管理", legal: "合同与法定信息", notes: "备注", basicHint: "客户姓名保留为兼容字段。个人可分别保存拉丁字母、汉字和片假名姓名。", profileHint: "个人资料；法人不显示个人姓名字段。", needsHint: "需求条件可以留空并在之后补充。", managementHint: "未设置的管理项目可以之后补全。", legalHint: "只填写已确认的合同与法定信息。", notesHint: "记录补充说明。",
    name: "客户姓名", nameLatin: "姓名（拉丁字母）", nameKanji: "姓名（汉字）", nameKatakana: "姓名（片假名）", companyName: "公司名称", furigana: "姓名假名", companyFurigana: "公司名称假名", phone: "电话号码", phoneMissing: "待补全：证件通常不含电话号码", lineId: "LINE ID", email: "邮箱地址", partyType: "主体类型", partyTypeUnset: "未设置", birthDate: "出生日期", gender: "性别", currentPostalCode: "现住址邮编", currentAddress: "现住址", companyPostalCode: "公司邮编", companyAddress: "公司地址", employerName: "工作单位", employerAddress: "工作单位地址", employerPhone: "工作单位电话", employerFax: "工作单位传真", annualIncome: "年收入（参考）", annualIncomeAsOf: "收入基准日期", annualIncomeSource: "收入信息来源", yen: "日元", man: "万日元", legacyMoneyHint: "当前以万日元显示旧日元金额；不修改即可原样保存。若要修改，请输入整数万日元。", genderUnset: "未设置", genderMale: "男性", genderFemale: "女性", genderOther: "其他", budgetMin: "预算下限", budgetMax: "预算上限", budgetType: "预算类型", postalLookup: "从邮编补全地址", postalLookupLoading: "正在确认地址…", postalLookupNotFound: "未找到该邮编。请保留并补充详细地址。", postalLookupUnavailable: "邮编数据暂不可用，请确认详细地址。", postalLookupInvalid: "请输入7位邮编。", filledCount: (filled: number, total: number) => `已填 ${filled}/${total} 项`, localSampleConfirm: "确认此值", localSampleConfirmGroup: (remaining: number) => `确认剩余${remaining}项`, localSampleLock: "锁定基本信息", localSampleUnlock: "解除基本信息锁定", localSampleLockGroup: (group: string) => `锁定${group}`, localSampleUnlockGroup: (group: string) => `解除${group}锁定`, localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `已填 ${filled}/${filledTotal}・已核对 ${reviewed}/${reviewTotal}（剩余${remaining}）`, collapseAll: "全部收起", localSampleRead: "读取合成唯一候选", localSampleReadDone: (count: number) => `已将 ${count} 个无冲突候选写入空白字段；手动值未覆盖。`,
    preferredArea: "意向区域", firstChoiceArea: "第一意向区域", secondChoiceArea: "第二意向区域", purpose: "用途", period: "入住/运营期望时间",
    loan: "贷款预审", stage: "阶段", temperature: "温度", nextFollowUpAt: "下次跟进日期", brokerage: "媒介合同", signedAt: "媒介合同签订日", expiresAt: "媒介合同到期日", matters35: "重要事项说明日（35条）", matters37: "合同书面交付日（37条）", consent: "个人信息使用同意确认日", aml: "实名/AML", notesPlaceholder: "客户需求和确认事项", save: "保存", saveAndRead: "保存后读取", saving: "保存中…", cancel: "取消", back: "返回", choose: "请选择", optional: "选填", error: "请检查以下输入内容。", initialState: "新建记录时默认为未核验状态。请填写需要确认的项目后保存。", existingClientLookupTitle: "查找已有客户", existingClientLookupDescription: "选择文件前输入姓名表示，只显示完全相同的规范化姓名记录。可能是不同的人，不会自动切换或合并上传目标。", existingClientLookupPlaceholder: "输入姓名表示", existingClientLookupSearch: "查找同名记录", existingClientLookupSearching: "手动查找中…", existingClientLookupNone: "没有完全相同的已有客户记录。", existingClientLookupManualFound: "手动查找的匹配候选", existingClientAutoLookupSearching: "正在检查已填写的姓名表示…", existingClientAutoLookupFound: "与已填写姓名表示一致的可能已有客户", existingClientAutoLookupNone: "已填写的姓名表示没有完全一致的已有客户。", existingClientAutoLookupError: "无法检查已填写的姓名表示。", existingClientLookupOpen: "打开记录",
  },
  ko: {
    basic: "기본 정보", profile: "개인 자료", needs: "희망 조건", management: "고객 관리", legal: "계약 및 법정 정보", notes: "메모", basicHint: "고객명은 호환 필드로 유지됩니다. 개인은 라틴 문자·한자·가타카나 이름을 별도로 저장할 수 있습니다.", profileHint: "개인 자료이며 법인에는 개인 이름 항목을 표시하지 않습니다.", needsHint: "희망 조건은 비워 두고 나중에 보완할 수 있습니다.", managementHint: "설정하지 않은 관리 항목은 나중에 보완할 수 있습니다.", legalHint: "확인된 계약·법정 정보만 입력합니다.", notesHint: "추가 확인 사항을 기록합니다.",
    name: "고객명", nameLatin: "이름（라틴 문자）", nameKanji: "이름（한자）", nameKatakana: "이름（가타카나）", companyName: "회사명", furigana: "후리가나", companyFurigana: "회사명 후리가나", phone: "전화번호", phoneMissing: "추가 필요: 신분증에는 전화번호가 없는 경우가 많습니다", lineId: "LINE ID", email: "이메일", partyType: "주체 유형", partyTypeUnset: "미설정", birthDate: "생년월일", gender: "성별", currentPostalCode: "현재 우편번호", currentAddress: "현재 주소", companyPostalCode: "회사 우편번호", companyAddress: "회사 주소", employerName: "근무처", employerAddress: "근무처 주소", employerPhone: "근무처 전화", employerFax: "근무처 팩스", annualIncome: "연소득(참고)", annualIncomeAsOf: "소득 기준일", annualIncomeSource: "소득 정보 출처", yen: "엔", man: "만 엔", legacyMoneyHint: "기존 엔화 금액을 만 엔으로 표시하고 있습니다. 변경하지 않으면 원래 값으로 저장됩니다. 변경하려면 정수 만 엔을 입력해 주세요.", genderUnset: "미설정", genderMale: "남성", genderFemale: "여성", genderOther: "기타", budgetMin: "예산 하한", budgetMax: "예산 상한", budgetType: "예산 유형", postalLookup: "우편번호로 주소 보완", postalLookupLoading: "주소 확인 중…", postalLookupNotFound: "해당 우편번호를 찾지 못했습니다. 상세 주소를 그대로 입력해 주세요.", postalLookupUnavailable: "우편번호 데이터를 사용할 수 없습니다. 상세 주소를 확인해 주세요.", postalLookupInvalid: "우편번호 7자리를 입력해 주세요.",
    filledCount: (filled: number, total: number) => `입력 ${filled}/${total}개`, localSampleConfirm: "이 값 확인", localSampleConfirmGroup: (remaining: number) => `남은 ${remaining}개 확인`, localSampleLock: "기본 정보 잠금", localSampleUnlock: "기본 정보 잠금 해제", localSampleLockGroup: (group: string) => `${group} 잠금`, localSampleUnlockGroup: (group: string) => `${group} 잠금 해제`, localSampleSummary: (filled: number, filledTotal: number, reviewed: number, reviewTotal: number, remaining: number) => `입력 ${filled}/${filledTotal}·확인 ${reviewed}/${reviewTotal}（남은 항목 ${remaining}）`, collapseAll: "모두 접기", localSampleRead: "합성 단일 후보 읽기", localSampleReadDone: (count: number) => `${count}개의 충돌 없는 후보를 빈 필드에 반영했습니다. 수동 입력은 덮어쓰지 않았습니다.`,
    preferredArea: "희망 지역", firstChoiceArea: "1순위 희망 지역", secondChoiceArea: "2순위 희망 지역", purpose: "용도", period: "입주/운용 희망 시기",
    loan: "대출 사전심사", stage: "단계", temperature: "온도", nextFollowUpAt: "다음 후속 날짜", brokerage: "중개 계약", signedAt: "중개 계약 체결일", expiresAt: "중개 계약 만료일", matters35: "중요사항 설명일(35조)", matters37: "계약서 교부일(37조)", consent: "개인정보 이용 동의 확인일", aml: "본인확인/AML", notesPlaceholder: "고객 요청과 확인 사항", save: "저장", saveAndRead: "저장 후 읽기", saving: "저장 중…", cancel: "취소", back: "돌아가기", choose: "선택해 주세요", optional: "선택", error: "다음 입력 내용을 확인해 주세요.", initialState: "새로 등록한 기록은 미확인 초기 상태입니다. 필요한 확인 항목을 입력한 후 저장해 주세요.", existingClientLookupTitle: "기존 고객 찾기", existingClientLookupDescription: "파일을 선택하기 전에 이름 표기를 입력하면 완전히 일치하는 정규화 이름 기록만 표시합니다. 다른 사람일 수 있으므로 업로드 대상은 자동 변경하거나 병합하지 않습니다.", existingClientLookupPlaceholder: "이름 표기 입력", existingClientLookupSearch: "동일 이름 기록 찾기", existingClientLookupSearching: "수동 검색 중…", existingClientLookupNone: "완전히 일치하는 기존 고객 기록이 없습니다.", existingClientLookupManualFound: "수동 검색 일치 후보", existingClientAutoLookupSearching: "입력한 이름 표기를 확인하는 중…", existingClientAutoLookupFound: "입력한 이름 표기와 일치할 가능성이 있는 기존 고객", existingClientAutoLookupNone: "입력한 이름 표기와 완전히 일치하는 기존 고객이 없습니다.", existingClientAutoLookupError: "입력한 이름 표기를 확인하지 못했습니다.", existingClientLookupOpen: "기록 열기",
  },
} as const;

type ClientFormSectionKey = "basic" | "profile" | "needs" | "management" | "notes";

const clientFormSectionForField: Record<keyof ClientFormValues, ClientFormSectionKey> = {
  clientId: "basic",
  partyType: "profile",
  name: "basic",
  nameLatin: "profile",
  nameKanji: "profile",
  nameKatakana: "profile",
  phone: "basic",
  lineId: "basic",
  email: "basic",
  furigana: "profile",
  birthDate: "profile",
  gender: "profile",
  currentPostalCode: "profile",
  currentAddress: "profile",
  employerName: "profile",
  employerAddress: "profile",
  employerPhone: "profile",
  employerFax: "profile",
  annualIncome: "profile",
  annualIncomeAsOf: "profile",
  annualIncomeSource: "profile",
  budgetMin: "needs",
  budgetMax: "needs",
  budgetType: "needs",
  preferredArea: "needs",
  firstChoiceArea: "needs",
  secondChoiceArea: "needs",
  purpose: "needs",
  loanPreApprovalStatus: "needs",
  desiredMoveInPeriod: "needs",
  stage: "management",
  temperature: "management",
  nextFollowUpAt: "management",
  brokerageContractType: "management",
  brokerageContractSignedAt: "management",
  brokerageContractExpiresAt: "management",
  importantMattersExplainedAt: "management",
  contractDocumentDeliveredAt: "management",
  personalInfoConsentAt: "management",
  amlCheckStatus: "management",
  notes: "notes",
};

const clientReviewableFields = new Set<keyof ClientFormValues>([
  "name", "nameLatin", "nameKanji", "nameKatakana", "furigana", "phone", "lineId", "email", "birthDate",
  "currentPostalCode", "currentAddress", "employerName", "employerAddress", "employerPhone", "employerFax",
  "annualIncome", "annualIncomeAsOf", "annualIncomeSource", "budgetMin", "budgetMax", "preferredArea",
  "firstChoiceArea", "secondChoiceArea", "desiredMoveInPeriod", "nextFollowUpAt", "brokerageContractSignedAt",
  "brokerageContractExpiresAt", "importantMattersExplainedAt", "contractDocumentDeliveredAt", "personalInfoConsentAt", "notes",
]);

function isFilledClientReviewValue(value: string): boolean {
  return Boolean(value.trim());
}

function ClientFormSection({
  native=false, locale="ja",section,
  title,
  hint,
  expanded,
  onToggle,
  filled,
  total,
  reviewSummary,
  onConfirmReviewGroup,
  locked = false,
  onToggleLock,
  lockLabel,
  unlockLabel,
  children,
}: {
  native?:boolean;locale?:Locale;section: ClientFormSectionKey;
  title: string;
  hint?: string;
  expanded: boolean;
  onToggle: () => void;
  filled: number;
  total: number;
  reviewSummary?: { filled: number; filledTotal: number; reviewed: number; reviewTotal: number; remaining: number };
  onConfirmReviewGroup?: () => void;
  locked?: boolean;
  onToggleLock?: () => void;
  lockLabel?: string;
  unlockLabel?: string;
  children: ReactNode;
}) {
  const headingId = `client-${section}-heading`;
  const contentId = `client-${section}-content`;
  if(native) return <SubjectPanel locale={locale} section={section} title={title} hint={hint} expanded={expanded} toggle={onToggle} summary={reviewSummary?`${reviewSummary.filled}/${reviewSummary.filledTotal} · ${locale==="zh"?"已核对":locale==="ko"?"확인":"確認済み"} ${reviewSummary.reviewed}/${reviewSummary.reviewTotal}`:`${filled}/${total}`} locked={locked} lockLabel={locked?unlockLabel:lockLabel} toggleLock={onToggleLock} remaining={reviewSummary?.remaining??0} confirm={onConfirmReviewGroup}>{children}</SubjectPanel>;
  return (
    <section aria-labelledby={headingId} className={`rounded-md ${locked ? (expanded ? "border border-slate-300 bg-slate-100 p-3" : "bg-slate-200 px-3 py-2") : (expanded ? "border border-slate-300 bg-white p-3" : "bg-slate-100 px-3 py-2")}`}>
      <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
      <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={onToggle} className="group inline-flex min-h-7 min-w-0 cursor-pointer items-center justify-start gap-2 rounded-md text-left text-sm font-bold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]">
        <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[20px] text-slate-500">{expanded ? "expand_more" : "chevron_right"}</span>
        <span id={headingId} role="heading" aria-level={2}>{title} <span className="text-xs font-semibold text-slate-500">{reviewSummary ? `(${reviewSummary.filled}/${reviewSummary.filledTotal}・${reviewSummary.reviewed}/${reviewSummary.reviewTotal}・残り${reviewSummary.remaining})` : `(${filled}/${total})`}</span></span>
      </button>
      {hint ? <HelpHint id={`${headingId}-hint`} label={title}>{hint}</HelpHint> : null}
      </div>
      </div>
      <div id={contentId} aria-labelledby={headingId} className={expanded ? "mt-3" : "hidden"}>
        <div className="mb-3 flex items-center justify-end gap-1">
          {reviewSummary && reviewSummary.remaining > 0 && onConfirmReviewGroup ? <button type="button" disabled={locked} aria-disabled={locked || undefined} data-testid="client-sample-confirm-group" onClick={onConfirmReviewGroup} className={`inline-flex min-h-8 shrink-0 items-center rounded-md border px-2 py-1 text-xs font-bold ${locked ? "border-slate-300 bg-slate-200 text-slate-500" : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"} disabled:cursor-not-allowed`} aria-label={`残り${reviewSummary.remaining}件を確認`}>{`残り${reviewSummary.remaining}件を確認`}</button> : null}
          {onToggleLock ? <button type="button" data-testid="client-sample-lock-toggle" aria-pressed={locked} aria-label={locked ? unlockLabel : lockLabel} title={locked ? unlockLabel : lockLabel} onClick={onToggleLock} className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad] ${locked ? "border-slate-500 bg-white text-slate-800 hover:bg-slate-50" : "border-slate-400 bg-white text-slate-800 hover:bg-slate-100"}`}><span aria-hidden="true" className="material-symbols-outlined text-[18px]">{locked ? "lock" : "lock_open"}</span></button> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

const emptyValues = (): ClientFormValues => ({
  clientId: "", name: "", nameLatin: "", nameKanji: "", nameKatakana: "", phone: "", lineId: "", email: "", partyType: "", furigana: "", birthDate: "", gender: "", currentPostalCode: "", currentAddress: "", employerName: "", employerAddress: "", employerPhone: "", employerFax: "", annualIncome: "", annualIncomeAsOf: "", annualIncomeSource: "", budgetMin: "", budgetMax: "", budgetType: "total_price", preferredArea: "", firstChoiceArea: "", secondChoiceArea: "", purpose: "unspecified", loanPreApprovalStatus: "not_applied", desiredMoveInPeriod: "", stage: "lead", temperature: "unspecified", brokerageContractType: "none", brokerageContractSignedAt: "", brokerageContractExpiresAt: "", importantMattersExplainedAt: "", contractDocumentDeliveredAt: "", personalInfoConsentAt: "", amlCheckStatus: "not_required", nextFollowUpAt: "", notes: "",
});

function manYenValue(value?: number): string {
  return formatLegacyYenAsManYen(value);
}

function dateValue(value?: Date | string): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function initialValues(defaults?: ClientFormDefaults, partyMeta?: ClientFormProps["partyMeta"]): ClientFormValues {
  const values = emptyValues();
  if (!defaults) return values;
  return {
    ...values,
    ...Object.fromEntries(Object.entries(defaults).filter(([key]) => !key.endsWith("At") && key !== "budgetMin" && key !== "budgetMax" && key !== "clientId")) as Partial<ClientFormValues>,
    clientId: defaults.clientId ?? "",
    partyType: partyMeta?.type ?? defaults.partyType ?? "",
    phone: formatJapanesePhoneForDisplay(defaults.phone ?? ""),
    employerPhone: formatJapanesePhoneForDisplay(defaults.employerPhone ?? ""),
    employerFax: formatJapanesePhoneForDisplay(defaults.employerFax ?? ""),
    gender: defaults.gender ? normalizeCustomerIdentityValue("gender", defaults.gender) : "",
    birthDate: dateValue(defaults.birthDate),
    annualIncomeAsOf: dateValue(defaults.annualIncomeAsOf),
    annualIncome: manYenValue(defaults.annualIncome),
    budgetMin: manYenValue(defaults.budgetMin),
    budgetMax: manYenValue(defaults.budgetMax),
    brokerageContractSignedAt: dateValue(defaults.brokerageContractSignedAt),
    brokerageContractExpiresAt: dateValue(defaults.brokerageContractExpiresAt),
    importantMattersExplainedAt: dateValue(defaults.importantMattersExplainedAt),
    contractDocumentDeliveredAt: dateValue(defaults.contractDocumentDeliveredAt),
    personalInfoConsentAt: dateValue(defaults.personalInfoConsentAt),
    nextFollowUpAt: dateValue(defaults.nextFollowUpAt),
  };
}

export function ClientForm({ action, defaults, mode, locale = "ja", returnTo, submitReturnTo, onCreated, onSaved, onCancel, partyMeta, readOnly = false, formId, hideActions = false, onPendingChange, onSubmitStart, entryUpload = false, entryDraftKey, entryAppliedFields = [], localSample }: ClientFormProps) {
  const text = copy[locale];
  const native = useSubjectDesktop(formId==="client-new-form"||Boolean(formId?.startsWith("client-edit-form-")));
  const baseInitial = initialValues(defaults, partyMeta);
  const initial = baseInitial;
  const { values, setValues, hydrated } = useEntryDraft({ storageKey: entryDraftKey, serverValues: baseInitial, appliedFields: entryAppliedFields });
  const isCorporate = values.partyType === "corporate";
  const legacyAnnualIncomeYen = defaults?.annualIncome;
  const legacyBudgetMinYen = defaults?.budgetMin;
  const legacyBudgetMaxYen = defaults?.budgetMax;
  const annualIncomeIsLegacyDecimal = isLegacyNonIntegerManYen(legacyAnnualIncomeYen) && values.annualIncome === manYenValue(legacyAnnualIncomeYen);
  const budgetMinIsLegacyDecimal = isLegacyNonIntegerManYen(legacyBudgetMinYen) && values.budgetMin === manYenValue(legacyBudgetMinYen);
  const budgetMaxIsLegacyDecimal = isLegacyNonIntegerManYen(legacyBudgetMaxYen) && values.budgetMax === manYenValue(legacyBudgetMaxYen);
  const [entryFiles, setEntryFiles] = useState<File[]>([]);
  const [entryIntentId] = useState(() => createEntryIntentId());
  const [entryReadFileKeys, setEntryReadFileKeys] = useState<string[]>([]);
  const [entryStagedFiles, setEntryStagedFiles] = useState<EntryUploadStagedFileRef[]>([]);
  const [entryStagingPending, setEntryStagingPending] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(() => new Set());
  const clientReviewStorageKey = localSample?.storageKey ? `${localSample.storageKey}:state` : entryDraftKey ? `${entryDraftKey}:client-review` : undefined;
  const clientReviewSeed = localSample ? JSON.stringify(localSample.candidates) : undefined;
  const initialSourceValues = Object.fromEntries(entryAppliedFields
    .map((field) => field.trim())
    .filter((field): field is keyof ClientFormValues => field in baseInitial && clientReviewableFields.has(field as keyof ClientFormValues) && isFilledClientReviewValue(baseInitial[field as keyof ClientFormValues]))
    .map((field) => [field, baseInitial[field]])) as Partial<Record<keyof ClientFormValues, string>>;
  const [clientReviewSources, setClientReviewSources] = useState<Partial<Record<keyof ClientFormValues, string>>>(initialSourceValues);
  const [clientReviewState, setClientReviewState] = useState<Record<string, boolean>>({});
  const [clientGroupLocks, setClientGroupLocks] = useState<Record<ClientFormSectionKey, boolean>>({ basic: false, profile: false, needs: false, management: false, notes: false });
  const [clientReviewHydrated, setClientReviewHydrated] = useState(!clientReviewStorageKey);
  const clientGroupLocksRef = useRef<Record<ClientFormSectionKey, boolean>>({ basic: false, profile: false, needs: false, management: false, notes: false });
  const clientLockVersionRef = useRef(0);
  const [localSampleReadMessage, setLocalSampleReadMessage] = useState("");
  useEffect(() => {
    if (!clientReviewStorageKey || !hydrated) {
      if (!clientReviewStorageKey) setClientReviewHydrated(true);
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(clientReviewStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { seed?: string; sources?: Record<string, string>; reviewed?: Record<string, boolean>; lockedByGroup?: Record<string, boolean> };
        if (!localSample || parsed.seed === clientReviewSeed) {
          // Source provenance is the identity of the candidate, not a copy of
          // the current input text. Keep it when a user edits the value before
          // the first check, and let reviewSourceKeys suppress only blanks.
          const sources = Object.fromEntries(Object.entries(parsed.sources ?? {}).filter(([field, value]) => field in values && clientReviewableFields.has(field as keyof ClientFormValues) && typeof value === "string" && value.trim())) as Partial<Record<keyof ClientFormValues, string>>;
          setClientReviewSources((current) => ({ ...current, ...sources }));
          setClientReviewState(Object.fromEntries(Object.entries(parsed.reviewed ?? {}).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")));
          const locks = Object.fromEntries(Object.entries(parsed.lockedByGroup ?? {}).filter((entry): entry is [ClientFormSectionKey, boolean] => entry[0] in clientFormSectionForField && typeof entry[1] === "boolean")) as Record<ClientFormSectionKey, boolean>;
          clientGroupLocksRef.current = { ...clientGroupLocksRef.current, ...locks };
          setClientGroupLocks((current) => ({ ...current, ...locks }));
        }
      }
    } catch {
      // A local preview must remain usable when sessionStorage is unavailable.
    }
    setClientReviewHydrated(true);
  // The form values are intentionally read after useEntryDraft hydration.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientReviewStorageKey, clientReviewSeed, hydrated]);
  useEffect(() => {
    if (!clientReviewStorageKey || !clientReviewHydrated) return;
    try {
      window.sessionStorage.setItem(clientReviewStorageKey, JSON.stringify({ version: 1, ...(clientReviewSeed ? { seed: clientReviewSeed } : {}), sources: clientReviewSources, reviewed: clientReviewState, lockedByGroup: clientGroupLocks }));
    } catch {
      // Private browsing or a full sessionStorage quota must not block editing.
    }
  }, [clientGroupLocks, clientReviewHydrated, clientReviewSeed, clientReviewSources, clientReviewState, clientReviewStorageKey]);
  const [existingClientLookupQuery, setExistingClientLookupQuery] = useState("");
  const [existingClientLookupMatches, setExistingClientLookupMatches] = useState<ExistingClientNameMatch[]>([]);
  const [existingClientLookupStatus, setExistingClientLookupStatus] = useState<"idle" | "searching" | "empty" | "ready" | "error">("idle");
  const existingClientLookupAbortRef = useRef<AbortController | null>(null);
  const existingClientLookupRequestRef = useRef(0);
  const [existingClientAutoLookupByField, setExistingClientAutoLookupByField] = useState<Record<ExistingClientAutoLookupField, ExistingClientLookupState>>(() => Object.fromEntries(existingClientAutoLookupFields.map((field) => [field, emptyExistingClientLookupState()])) as Record<ExistingClientAutoLookupField, ExistingClientLookupState>);
  const existingClientAutoLookupAbortRef = useRef<Partial<Record<ExistingClientAutoLookupField, AbortController>>>({});
  const existingClientAutoLookupRequestRef = useRef<Record<ExistingClientAutoLookupField, number>>({ nameLatin: 0, nameKanji: 0, nameKatakana: 0 });
  const [autoSaving, startAutoSaving] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const autoSaveStartedRef = useRef(false);
  const entryFilesRef = useRef<File[]>([]);
  const entryReadFileKeysRef = useRef<string[]>([]);
  const entryStagedFilesRef = useRef<EntryUploadStagedFileRef[]>([]);
  const handleEntryReadFileKeys = useCallback((keys: string[]) => {
    entryReadFileKeysRef.current = keys;
    setEntryReadFileKeys(keys);
  }, []);
  const updateEntryFiles = useCallback((files: File[]) => {
    autoSaveStartedRef.current = false;
    const priorStagedFiles = entryStagedFilesRef.current;
    if (priorStagedFiles.length) {
      void Promise.all(priorStagedFiles.map((ref) => fetch(`/api/entry-staging?id=${encodeURIComponent(ref.id)}`, { method: "DELETE" }).catch(() => undefined)));
    }
    entryFilesRef.current = files;
    setEntryFiles(files);
    setEntryStagingPending(false);
    entryReadFileKeysRef.current = [];
    setEntryReadFileKeys([]);
    entryStagedFilesRef.current = [];
    setEntryStagedFiles([]);
  }, []);
  const handleEntryStagedFiles = useCallback((refs: EntryUploadStagedFileRef[]) => {
    entryStagedFilesRef.current = refs;
    setEntryStagedFiles(refs);
  }, []);
  const handleEntryStagingPending = useCallback((pending: boolean) => {
    setEntryStagingPending(pending);
  }, []);
  const lookupExistingClientsByName = useCallback(async (rawQuery: string) => {
    const query = rawQuery.trim();
    const requestId = existingClientLookupRequestRef.current + 1;
    existingClientLookupRequestRef.current = requestId;
    existingClientLookupAbortRef.current?.abort();
    if (!query) {
      setExistingClientLookupMatches([]);
      setExistingClientLookupStatus("idle");
      return;
    }
    const controller = new AbortController();
    existingClientLookupAbortRef.current = controller;
    setExistingClientLookupStatus("searching");
    try {
      const response = await fetch(`/api/clients/exact-name?q=${encodeURIComponent(query)}`, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      const payload = await response.json() as { ok?: boolean; matches?: unknown };
      if (!response.ok || payload.ok !== true || !Array.isArray(payload.matches)) throw new Error("client_name_lookup_failed");
      const matches = parseExistingClientNameMatches(payload.matches);
      if (controller.signal.aborted || requestId !== existingClientLookupRequestRef.current) return;
      setExistingClientLookupMatches(matches);
      setExistingClientLookupStatus(matches.length > 0 ? "ready" : "empty");
    } catch {
      if (controller.signal.aborted || requestId !== existingClientLookupRequestRef.current) return;
      setExistingClientLookupMatches([]);
      setExistingClientLookupStatus("error");
    }
  }, []);
  const searchExistingClientsByName = useCallback(() => {
    void lookupExistingClientsByName(existingClientLookupQuery);
  }, [existingClientLookupQuery, lookupExistingClientsByName]);
  const invalidateExistingClientAutoLookup = useCallback((field: ExistingClientAutoLookupField) => {
    existingClientAutoLookupRequestRef.current[field] += 1;
    existingClientAutoLookupAbortRef.current[field]?.abort();
    delete existingClientAutoLookupAbortRef.current[field];
    setExistingClientAutoLookupByField((current) => ({ ...current, [field]: emptyExistingClientLookupState() }));
  }, []);
  const lookupExistingClientAutoByName = useCallback(async (field: ExistingClientAutoLookupField, rawQuery: string) => {
    if (mode !== "create" || !entryUpload || isCorporate) return;
    const query = rawQuery.trim();
    const requestId = existingClientAutoLookupRequestRef.current[field] + 1;
    existingClientAutoLookupRequestRef.current[field] = requestId;
    existingClientAutoLookupAbortRef.current[field]?.abort();
    if (!query || !isCustomerNameRepresentationValue(field, query)) {
      delete existingClientAutoLookupAbortRef.current[field];
      setExistingClientAutoLookupByField((current) => ({ ...current, [field]: emptyExistingClientLookupState() }));
      return;
    }
    const controller = new AbortController();
    existingClientAutoLookupAbortRef.current[field] = controller;
    setExistingClientAutoLookupByField((current) => ({ ...current, [field]: { query, matches: [], status: "searching" } }));
    try {
      const response = await fetch(`/api/clients/exact-name?q=${encodeURIComponent(query)}`, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      const payload = await response.json() as { ok?: boolean; matches?: unknown };
      if (!response.ok || payload.ok !== true || !Array.isArray(payload.matches)) throw new Error("client_name_lookup_failed");
      const matches = parseExistingClientNameMatches(payload.matches);
      if (controller.signal.aborted || requestId !== existingClientAutoLookupRequestRef.current[field]) return;
      setExistingClientAutoLookupByField((current) => ({ ...current, [field]: { query, matches, status: matches.length > 0 ? "ready" : "empty" } }));
    } catch {
      if (controller.signal.aborted || requestId !== existingClientAutoLookupRequestRef.current[field]) return;
      setExistingClientAutoLookupByField((current) => ({ ...current, [field]: { query, matches: [], status: "error" } }));
    }
  }, [entryUpload, isCorporate, mode]);
  const autoLookupExistingClientByName = useCallback((field: ExistingClientAutoLookupField, rawQuery: string) => {
    if (mode !== "create" || !entryUpload || isCorporate) return;
    // This is an advisory read from an explicitly typed persisted field. It
    // never submits the form, reads an upload, changes its target, or merges records.
    void lookupExistingClientAutoByName(field, rawQuery);
  }, [entryUpload, isCorporate, lookupExistingClientAutoByName, mode]);
  useEffect(() => () => {
    existingClientLookupAbortRef.current?.abort();
    existingClientAutoLookupFields.forEach((field) => existingClientAutoLookupAbortRef.current[field]?.abort());
  }, []);
  useEffect(() => {
    if (!isCorporate) return;
    existingClientAutoLookupFields.forEach(invalidateExistingClientAutoLookup);
  }, [invalidateExistingClientAutoLookup, isCorporate]);
  const markClientSource = useCallback((field: keyof ClientFormValues, value: string) => {
    if (!clientReviewableFields.has(field) || !value.trim()) return;
    setClientReviewSources((current) => ({ ...current, [field]: value }));
  }, []);
  const confirmEntryCandidate = useCallback((candidate: EntryPreviewCandidate) => {
    const visibleField = !isCorporate ? visibleClientNameFieldFromEvidence(candidate.key, candidate.value) : null;
    const sourceField = (visibleField ?? candidate.key) as keyof ClientFormValues;
    const section = clientFormSectionForField[sourceField];
    if (section && clientGroupLocksRef.current[section]) return;
    if (sourceField in baseInitial && !String(values[sourceField] ?? "").trim()) markClientSource(sourceField, candidate.value.trim());
    setValues((current) => {
      if (String(current[candidate.key as keyof ClientFormValues] ?? "").trim()) return current;
      const next = applyEntryPreviewCandidate(current, candidate);
      return visibleField && !String(next[visibleField] ?? "").trim() ? { ...next, [visibleField]: candidate.value } : next;
    });
  }, [baseInitial, isCorporate, markClientSource, setValues, values]);
  const selectSafeClientCandidates = useCallback((candidates: readonly EntryPreviewCandidate[]) => safeEntryPreviewCandidates(candidates).filter((candidate) => {
      const visibleField = !isCorporate ? visibleClientNameFieldFromEvidence(candidate.key, candidate.value) : null;
      const field = (visibleField ?? candidate.key) as keyof ClientFormValues;
      const section = clientFormSectionForField[field];
      return !section || !clientGroupLocksRef.current[section];
    }), [isCorporate]);
  const applySafeClientCandidates = useCallback((candidates: readonly EntryPreviewCandidate[]) => {
    const selected = selectSafeClientCandidates(candidates);
    selected.forEach(confirmEntryCandidate);
    return selected;
  }, [confirmEntryCandidate, selectSafeClientCandidates]);
  const entryAction = useCallback(async (previousState: ClientFormActionState, formData: FormData) => {
    if (entryUpload) {
      replaceEntryFiles(formData, entryFilesRef.current);
      // The preview has already transferred these bytes in 1 MiB requests;
      // never re-embed the original in the final Action body.
      applyEntryStagedFilesToFormData(formData, entryStagedFilesRef.current);
      formData.set("entryReadFileKeys", JSON.stringify(entryReadFileKeysRef.current));
    }
    return action(previousState, formData);
  }, [action, entryUpload]);
  const [state, formAction, pending] = useActionState<ClientFormActionState, FormData>(entryAction, { status: "idle", fieldErrors: {}, values: initial });
  const autoSaveReadResult = useCallback((preview: EntryPreviewState) => {
    if (mode !== "create" || !entryUpload || autoSaveStartedRef.current || !formRef.current) return;
    // Keep the model-read callback on the same safe/lock-aware candidate path
    // as the local deterministic preview. The separate FormData step below
    // only adds proof/auto-save metadata and never widens the selection.
    const selected = applySafeClientCandidates(preview.candidates);
    for (const candidate of selected) {
      const visibleField = !isCorporate ? visibleClientNameFieldFromEvidence(candidate.key, candidate.value) : null;
      const field = (visibleField ?? candidate.key) as keyof ClientFormValues;
      if (field in baseInitial && !String(values[field] ?? "").trim()) markClientSource(field, candidate.value.trim());
    }
    const data = new FormData(formRef.current);
    const applied = fillAutoSavedEntryForm(data, { ...preview, candidates: selected });
    if (applied === 0 || hasClientNameEntryPreviewConflict(preview.candidates) || !String(data.get("name") ?? "").trim()) return;
    if (!String(data.get("purpose") ?? "").trim()) data.set("purpose", "unspecified");
    if (!String(data.get("temperature") ?? "").trim()) data.set("temperature", "unspecified");
    entryReadFileKeysRef.current = preview.readFileKeys;
    setValues((current) => ({ ...current, ...Object.fromEntries([...data.entries()].filter(([key, value]) => key in current && typeof value === "string")) }));
    autoSaveStartedRef.current = true;
    startAutoSaving(() => formAction(data));
  }, [applySafeClientCandidates, baseInitial, entryUpload, formAction, isCorporate, markClientSource, mode, setValues, values]);
  const runLocalSampleRead = useCallback(() => {
    if (!localSample || readOnly) return;
    const candidates = (Object.entries(localSample.candidates) as Array<[keyof ClientFormValues, string | undefined]>).map(([field, value], index) => ({
      id: "local-person-" + index, key: field, sourceKey: field, label: field, value: String(value ?? "").trim(),
      fileName: "local-synthetic-read.pdf", fileKey: "local-synthetic-read.pdf:person-1205", pageNumber: 1,
      sourceText: String(value ?? "").trim(), uncertainty: "clear" as const, pageEvidenceVerified: true,
    }));
    const selected = applySafeClientCandidates(candidates);
    setLocalSampleReadMessage(text.localSampleReadDone(selected.length));
  }, [applySafeClientCandidates, localSample, readOnly, text]);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [expandedSections, setExpandedSections] = useState<Record<ClientFormSectionKey, boolean>>(() => ({
    basic: Boolean(baseInitial.phone || baseInitial.lineId || baseInitial.email),
    profile: Boolean(baseInitial.partyType || baseInitial.nameLatin || baseInitial.nameKanji || baseInitial.nameKatakana || baseInitial.furigana || baseInitial.birthDate || baseInitial.gender || baseInitial.currentPostalCode || baseInitial.currentAddress || baseInitial.employerName || baseInitial.employerAddress || baseInitial.employerPhone || baseInitial.employerFax || baseInitial.annualIncome),
    needs: Boolean(baseInitial.budgetMin || baseInitial.budgetMax || baseInitial.firstChoiceArea || baseInitial.secondChoiceArea || (baseInitial.purpose && baseInitial.purpose !== "unspecified") || baseInitial.desiredMoveInPeriod),
    management: Boolean((baseInitial.stage && baseInitial.stage !== "lead") || (baseInitial.temperature && baseInitial.temperature !== "unspecified") || baseInitial.nextFollowUpAt),
    notes: Boolean(baseInitial.notes),
  }));
  const collapseAllClientSections = useCallback(() => {
    setExpandedSections({ basic: false, profile: false, needs: false, management: false, notes: false });
  }, []);
  const composingRef = useRef(false);
  const notifiedCreatedId = useRef<string | undefined>(undefined);
  const submissionLockRef = useRef<SubmissionLock>({ current: false });
  const budgetTypeOptions = getBudgetTypeOptions(locale);
  const purposeOptions = getPurposeOptions(locale, mode === "edit" ? values.purpose : undefined);
  const stageOptions = getStageOptions(locale);
  const temperatureOptions = getTemperatureOptions(locale);
  // `name` remains the compatibility column, but individual users edit the
  // three explicit name representations below. Keep the legacy value hidden
  // and derive it from the first supplied representation when possible.
  const legacyNameValue = isCorporate
    ? values.name
    : values.nameKanji.trim() || values.nameLatin.trim() || values.nameKatakana.trim() || values.name;
  const profileNameLabel = isCorporate ? text.companyName : text.name;
  const profileFuriganaLabel = isCorporate ? text.companyFurigana : text.furigana;
  const profilePostalCodeLabel = isCorporate ? text.companyPostalCode : text.currentPostalCode;
  const profileAddressLabel = isCorporate ? text.companyAddress : text.currentAddress;
  const hiddenIndividualFields = CLIENT_INDIVIDUAL_FORM_FIELDS;
  const sectionFieldKeys: Record<ClientFormSectionKey, readonly (keyof ClientFormValues)[]> = {
    basic: ["phone", "lineId", "email"],
    profile: isCorporate
      ? ["partyType", "name", "furigana", "currentPostalCode", "currentAddress"]
      : ["partyType", "nameLatin", "nameKanji", "nameKatakana", "furigana", "birthDate", "gender", "currentPostalCode", "currentAddress", "employerName", "employerAddress", "employerPhone", "employerFax", "annualIncome"],
    needs: ["budgetMin", "budgetMax", "budgetType", "firstChoiceArea", "secondChoiceArea", "purpose", "desiredMoveInPeriod"],
    management: ["stage", "temperature", "nextFollowUpAt"],
    notes: ["notes"],
  };
  const sectionCounts = (section: ClientFormSectionKey) => {
    const fields = sectionFieldKeys[section];
    return { filled: fields.filter((field) => isClientFormFieldCounted(field, values[field], mode, touchedFields)).length, total: fields.length };
  };
  const reviewSourceKeys = [...new Set((Object.keys(clientReviewSources) as Array<keyof ClientFormValues>).filter((field) => clientReviewableFields.has(field) && isFilledClientReviewValue(values[field]) && Boolean(clientReviewSources[field]?.trim())))];
  const reviewKeysBySection: Record<ClientFormSectionKey, Array<keyof ClientFormValues>> = {
    basic: reviewSourceKeys.filter((field) => clientFormSectionForField[field] === "basic"),
    profile: reviewSourceKeys.filter((field) => clientFormSectionForField[field] === "profile"),
    needs: reviewSourceKeys.filter((field) => clientFormSectionForField[field] === "needs"),
    management: reviewSourceKeys.filter((field) => clientFormSectionForField[field] === "management"),
    notes: reviewSourceKeys.filter((field) => clientFormSectionForField[field] === "notes"),
  };
  const reviewSummaryBySection = (section: ClientFormSectionKey) => {
    const reviewKeys = reviewKeysBySection[section];
    if (!reviewKeys.length) return undefined;
    const counts = sectionCounts(section);
    const reviewed = reviewKeys.filter((field) => clientReviewState[String(field)] === true).length;
    return { filled: counts.filled, filledTotal: counts.total, reviewed, reviewTotal: reviewKeys.length, remaining: reviewKeys.length - reviewed };
  };
  const confirmClientReviewField = (field: keyof ClientFormValues) => setClientReviewState((current) => ({ ...current, [String(field)]: true }));
  const confirmClientReviewGroup = (section: ClientFormSectionKey) => {
    const keys = reviewKeysBySection[section] ?? [];
    if (!keys.length) return;
    setClientReviewState((current) => {
      const next = { ...current };
      for (const field of keys) if (isFilledClientReviewValue(values[field])) next[String(field)] = true;
      return next;
    });
  };
  const toggleClientGroupLock = (section: ClientFormSectionKey) => {
    setClientGroupLocks((current) => {
      const next = { ...current, [section]: !current[section] };
      clientGroupLocksRef.current = next;
      clientLockVersionRef.current += 1;
      return next;
    });
  };
  const isClientGroupLocked = useCallback((section: ClientFormSectionKey) => clientGroupLocks[section] === true, [clientGroupLocks]);
  const reviewControl = (field: keyof ClientFormValues, children: ReactNode, widthClassName?: string) => {
    if (!reviewSourceKeys.includes(field)) return children;
    if(native) return <div data-testid="local-sample-field-review" style={{display:"flex",alignItems:"center",gap:8}}><div style={{flex:1,minWidth:0}}>{children}</div>{!clientReviewState[String(field)]&&<AntButton icon={<CheckOutlined/>} disabled={isClientGroupLocked(clientFormSectionForField[field])||readOnly} onClick={()=>confirmClientReviewField(field)} aria-label={locale==="zh"?"确认此项":locale==="ko"?"항목 확인":"この項目を確認"}/>}</div>;
    return <LocalSampleReviewControl locale={locale} locked={isClientGroupLocked(clientFormSectionForField[field])} reviewed={clientReviewState[String(field)] === true} onConfirm={() => confirmClientReviewField(field)} widthClassName={widthClassName}>{children}</LocalSampleReviewControl>;
  };

  const openSectionForField = useCallback((field: keyof ClientFormValues) => {
    const resolvedField = !isCorporate && field === "name" ? "nameKanji" : field;
    const section = clientFormSectionForField[resolvedField];
    setExpandedSections((current) => current[section] ? current : { ...current, [section]: true });
  }, [isCorporate]);
  const appliedFieldKey = entryAppliedFields.at(-1) ?? "";
  useEffect(() => {
    if (!hydrated || !appliedFieldKey || !(appliedFieldKey in clientFormSectionForField)) return;
    const field = appliedFieldKey as keyof ClientFormValues;
    const frame = window.requestAnimationFrame(() => {
      openSectionForField(field);
      const target = document.getElementById(`client-${field}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [appliedFieldKey, hydrated, openSectionForField]);
  const locateEntryCandidate = useCallback((candidate: EntryPreviewCandidate) => {
    // The legacy generic name is hidden for individual clients; focus the
    // visible profile field instead of attempting to focus a hidden input.
    const visibleField = !isCorporate ? visibleClientNameFieldFromEvidence(candidate.key, candidate.value) : null;
    if (!visibleField && !isCorporate && candidate.key === "name") {
      const fallback = document.getElementById("entry-preview-heading");
      fallback?.focus();
      fallback?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const field = (visibleField ?? candidate.key) as keyof ClientFormValues;
    if (!(field in clientFormSectionForField)) return;
    openSectionForField(field);
    const focus = () => {
      const target = document.getElementById(`client-${field}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    if (typeof window === "undefined") focus();
    else window.requestAnimationFrame(focus);
  }, [isCorporate, openSectionForField]);
  const applyEntryCandidate = useCallback((candidate: EntryPreviewCandidate, preview: EntryPreviewState) => {
    if (mode !== "create" || !entryUpload || autoSaveStartedRef.current || !formRef.current) return;
    const visibleNameField = !isCorporate ? visibleClientNameFieldFromEvidence(candidate.key, candidate.value) : null;
    const sourceField = (visibleNameField ?? candidate.key) as keyof ClientFormValues;
    const section = clientFormSectionForField[sourceField];
    if (section && clientGroupLocksRef.current[section]) return;
    if (sourceField in baseInitial && !String(values[sourceField] ?? "").trim()) markClientSource(sourceField, candidate.value.trim());
    const data = new FormData(formRef.current);
    if (!fillSelectedEntryCandidateForm(data, preview, candidate)) return;
    const isNameRepresentation = Boolean(visibleNameField);
    if (isNameRepresentation && !String(data.get("name") ?? "").trim()) data.set("name", candidate.value);
    if (visibleNameField) data.set(visibleNameField, candidate.value);
    if (!String(data.get("purpose") ?? "").trim()) data.set("purpose", "unspecified");
    if (!String(data.get("temperature") ?? "").trim()) data.set("temperature", "unspecified");
    entryReadFileKeysRef.current = preview.readFileKeys;
    setValues((current) => {
      const existing = String(current[candidate.key as keyof ClientFormValues] ?? "").trim();
      if (existing && existing !== candidate.value.trim()) return current;
      const next = applyEntryPreviewCandidate(current, candidate);
      if (visibleNameField && !next[visibleNameField].trim()) next[visibleNameField] = candidate.value;
      if (isNameRepresentation && !next.name.trim()) next.name = candidate.value;
      return next;
    });
    autoSaveStartedRef.current = true;
    startAutoSaving(() => formAction(data));
    locateEntryCandidate(candidate);
  }, [baseInitial, entryUpload, formAction, isCorporate, locateEntryCandidate, markClientSource, mode, setValues, values]);
  const toggleSection = (section: ClientFormSectionKey) => {
    setExpandedSections((current) => ({ ...current, [section]: !current[section] }));
  };

  useEffect(() => {
    if (state.status !== "error") return;
    setValues((current) => preserveClientIndividualFieldsOnCorporateValidation(current, state.values));
    for (const field of Object.keys(state.fieldErrors) as Array<keyof ClientFormValues>) openSectionForField(field);
    summaryRef.current?.focus();
  }, [openSectionForField, setValues, state.fieldErrors, state.status, state.values]);
  useEffect(() => {
    if (!formId || readOnly) return;
    const handleDraftApply = (event: Event) => {
      const detail = (event as CustomEvent<{ formId?: string; suggestions?: ClientIdentityDraftSuggestion[] }>).detail;
      if (detail?.formId !== formId || !Array.isArray(detail.suggestions)) return;
      setValues((current) => {
        const partyTypeControl = formRef.current?.elements.namedItem("partyType");
        const livePartyType = partyTypeControl instanceof HTMLSelectElement ? partyTypeControl.value : current.partyType;
        if (livePartyType === "corporate" || current.partyType === "corporate") return current;
        const safeSuggestions = filterClientIdentityDraftSuggestionsForPartyType(livePartyType, detail.suggestions ?? []);
        return fillEmptyEntryDraftSuggestions(current, safeSuggestions);
      });
    };
    window.addEventListener(CLIENT_IDENTITY_DRAFT_APPLY_EVENT, handleDraftApply);
    return () => window.removeEventListener(CLIENT_IDENTITY_DRAFT_APPLY_EVENT, handleDraftApply);
  }, [formId, readOnly, setValues]);
  useEffect(() => {
    const record = state.createdRecord;
    if (!record || notifiedCreatedId.current === record.id) return;
    notifiedCreatedId.current = record.id;
    onCreated?.(record);
  }, [onCreated, state.createdRecord]);
  useEffect(() => {
    const record = state.updatedRecord;
    if (!record) return;
    onSaved?.(record);
  }, [onSaved, state.updatedRecord]);
  useEffect(() => {
    if (!pending) endSubmission(submissionLockRef.current);
    onPendingChange?.(pending);
  }, [onPendingChange, pending]);
  const errorEntries = Object.entries(state.fieldErrors) as Array<[keyof ClientFormValues, string]>;
  const errorFor = (field: keyof ClientFormValues) => state.fieldErrors[field];
  const updateValue = (field: keyof ClientFormValues, value: string) => {
    setTouchedFields((current) => current.has(field) ? current : new Set(current).add(field));
    const nextValue = field === "currentPostalCode"
      ? formatJapanesePostalCode(value)
      : ["phone", "employerPhone", "employerFax"].includes(field)
        ? formatJapanesePhone(value)
        : value;
    setValues((current) => ({ ...current, [field]: nextValue }));
  };
  const update = (field: keyof ClientFormValues,event:ChangeEvent<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>)=>updateValue(field,event.target.value);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
  };
  const focusField = (event: MouseEvent<HTMLAnchorElement>, field: keyof ClientFormValues) => {
    event.preventDefault();
    const resolvedField = !isCorporate && field === "name" ? "nameKanji" : field;
    openSectionForField(resolvedField);
    const focus = () => {
      const target = document.getElementById(`client-${resolvedField}`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    if (typeof window === "undefined") focus();
    else window.requestAnimationFrame(focus);
  };
  const fieldProps = (field: keyof ClientFormValues, locked = isClientGroupLocked(clientFormSectionForField[field])) => ({
    id: `client-${field}`, name: field, value: field === "currentPostalCode" ? formatJapanesePostalCode(values[field]) : values[field], onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { if (!locked) update(field, event); }, onKeyDown: locked ? (event: KeyboardEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => event.preventDefault() : onKeyDown, onMouseDown: locked ? (event: MouseEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => event.preventDefault() : undefined,
    onCompositionStart: () => { composingRef.current = true; }, onCompositionEnd: () => { composingRef.current = false; },
    "aria-invalid": Boolean(errorFor(field)) || undefined, "aria-describedby": errorFor(field) ? `client-${field}-error` : undefined,
    disabled: readOnly || undefined,
    readOnly: locked || readOnly || undefined,
    "aria-readonly": locked || readOnly || undefined,
    "aria-disabled": locked || undefined,
    tabIndex: locked ? -1 : undefined,
  });
  const existingClientAutoLookupStates = existingClientAutoLookupFields.map((field) => existingClientAutoLookupByField[field]);
  const existingClientAutoLookupMatches = [...new Map(existingClientAutoLookupStates.flatMap((state) => state.matches).map((match) => [match.id, match])).values()];
  const existingClientAutoLookupSearching = existingClientAutoLookupStates.some((state) => state.status === "searching");
  const existingClientAutoLookupHasQuery = existingClientAutoLookupStates.some((state) => state.query.length > 0);
  const existingClientAutoLookupHasError = existingClientAutoLookupStates.some((state) => state.status === "error");
  const errorText = (field: keyof ClientFormValues) => errorFor(field) ? <p id={`client-${field}-error`} className="text-xs font-semibold text-rose-700">{errorFor(field)}</p> : null;
  const label = (field: keyof ClientFormValues, content: string, required = false, hint?: string) => <div data-density-label className="flex items-center gap-1"><label htmlFor={`client-${field}`} className="text-sm font-semibold text-slate-700">{content} {required ? <span className="text-rose-700">*</span> : <span className="text-xs font-normal text-slate-500">({text.optional})</span>}</label>{hint ? <HelpHint id={`client-${field}-hint`} label={content}>{hint}</HelpHint> : null}</div>;
  const postalSearchLabel = locale === "zh" ? "查询地址" : locale === "ko" ? "주소 검색" : "住所検索";
  const [postalLookupStatus, setPostalLookupStatus] = useState<"idle" | "loading" | "found" | "not_found" | "unavailable" | "invalid" | "error">("idle");
  const lookupCurrentPostalCode = useCallback(async () => {
    if (isClientGroupLocked("profile")) return;
    const lockVersionAtStart = clientLockVersionRef.current;
    const postalCode = normalizeJapanesePostalCode(values.currentPostalCode);
    if (!isValidJapanesePostalCode(postalCode)) {
      setPostalLookupStatus("invalid");
      return;
    }
    setPostalLookupStatus("loading");
    try {
      const response = await fetch(`/api/postal-codes/lookup?postalCode=${encodeURIComponent(postalCode)}`, { method: "GET", cache: "no-store" });
      const payload = await response.json() as { ok?: boolean; error?: string; addressPrefix?: string; prefecture?: string; municipality?: string };
      if (isClientGroupLocked("profile") || lockVersionAtStart !== clientLockVersionRef.current) {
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
      const prefix = payload.addressPrefix;
      const administrativePrefix = `${payload.prefecture ?? ""}${payload.municipality ?? ""}`;
      setValues((current) => {
        if (normalizeJapanesePostalCode(current.currentPostalCode) !== postalCode) return current;
        const currentAddress = current.currentAddress.trim();
        const nextAddress = !currentAddress
          ? prefix
          : currentAddress.startsWith(prefix) || (administrativePrefix && currentAddress.startsWith(administrativePrefix))
            ? currentAddress
            : /^(東京都|北海道|京都府|大阪府|.{2,3}県)/.test(currentAddress)
              ? currentAddress
              : `${prefix}${currentAddress}`;
        return { ...current, currentPostalCode: formatJapanesePostalCode(postalCode), currentAddress: nextAddress };
      });
      setPostalLookupStatus("found");
    } catch {
      setPostalLookupStatus("error");
    }
  }, [isClientGroupLocked, setValues, values.currentPostalCode]);
  const select = (field: keyof ClientFormValues, options: ReadonlyArray<{ value: string; label: string }>, required = false) => native ? <><input type="hidden" name={field} value={values[field]} disabled={readOnly}/><AntSelect id={`client-${field}`} value={values[field]} aria-required={required || undefined} aria-invalid={Boolean(errorFor(field))||undefined} aria-describedby={errorFor(field)?`client-${field}-error`:undefined} disabled={readOnly||isClientGroupLocked(clientFormSectionForField[field])} options={required?[{value:"",label:text.choose},...options]:[...options]} onChange={value=>updateValue(field,value)} style={{width:"100%"}}/></> : (
    <select {...fieldProps(field)} required={required} aria-required={required || undefined} className={inputClass}>
      {required ? <option value="">{text.choose}</option> : null}
      {options.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  );
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    handleFormSubmit(event, submissionLockRef.current, onSubmitStart);
  };
  const handleInvalid = (event: FormEvent<HTMLFormElement>) => {
    const field = String((event.target as HTMLInputElement).name) as keyof ClientFormValues;
    if (field in clientFormSectionForField) openSectionForField(field);
  };

  return (
    <SubjectNative.Provider value={native}><form ref={formRef} id={formId} action={formAction} onSubmit={readOnly ? (event) => event.preventDefault() : handleSubmit} onInvalidCapture={handleInvalid} noValidate className="space-y-3 pb-10">
      <input type="hidden" name="returnTo" value={returnTo} />
      {submitReturnTo ? <input type="hidden" name="submitReturnTo" value={submitReturnTo} /> : null}
      {onCreated ? <input type="hidden" name="caseDraftReturn" value="1" /> : null}
      {values.clientId ? <input type="hidden" name="clientId" value={values.clientId} /> : null}
      {!isCorporate ? <input type="hidden" id="client-name" name="name" value={legacyNameValue} readOnly aria-hidden="true" /> : null}
      {entryUpload && !readOnly ? <>
        <input type="hidden" name="entryIntentId" value={entryIntentId} />
        {mode === "create" ? <div role="search" aria-labelledby="existing-client-lookup-title" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950">
          <div className="flex items-center gap-1">
            <p id="existing-client-lookup-title" className="font-bold">{text.existingClientLookupTitle}</p>
            <HelpHint id="existing-client-lookup-hint" label={text.existingClientLookupTitle}>{text.existingClientLookupDescription}</HelpHint>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <SubjectInput
              value={existingClientLookupQuery}
              onChange={(event) => {
                existingClientLookupRequestRef.current += 1;
                existingClientLookupAbortRef.current?.abort();
                setExistingClientLookupQuery(event.target.value);
                setExistingClientLookupStatus("idle");
                setExistingClientLookupMatches([]);
              }}
              placeholder={text.existingClientLookupPlaceholder}
              aria-label={text.existingClientLookupPlaceholder}
              className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0046ad] focus:ring-2 focus:ring-blue-100"
            />
            <button type="button" onClick={() => void searchExistingClientsByName()} disabled={existingClientLookupStatus === "searching"} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 disabled:cursor-wait disabled:opacity-60">
              {existingClientLookupStatus === "searching" ? text.existingClientLookupSearching : text.existingClientLookupSearch}
            </button>
          </div>
          {existingClientLookupStatus === "error" ? <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{text.error}</p> : null}
          {existingClientLookupStatus === "empty" ? <p role="status" className="mt-2 text-xs font-semibold text-slate-700">{text.existingClientLookupNone}</p> : null}
          {existingClientLookupMatches.length > 0 ? <div className="mt-2 space-y-1" role="list" aria-label={text.existingClientLookupManualFound}>
            <p className="text-xs font-bold">{text.existingClientLookupManualFound}</p>
            {existingClientLookupMatches.map((match) => <div key={match.id} role="listitem" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-white px-2.5 py-2">
              <span className="min-w-0 break-words font-semibold">{match.name}</span>
              <Link href={`/clients/${encodeURIComponent(match.id)}/edit`} className="shrink-0 font-bold text-[#0046ad] underline">{text.existingClientLookupOpen}</Link>
            </div>)}
          </div> : null}
          {existingClientAutoLookupSearching ? <p role="status" className="mt-2 text-xs font-semibold text-slate-700">{text.existingClientAutoLookupSearching}</p> : null}
          {existingClientAutoLookupHasError ? <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{text.existingClientAutoLookupError}</p> : null}
          {existingClientAutoLookupMatches.length > 0 ? <div className="mt-2 space-y-1" role="list" aria-label={text.existingClientAutoLookupFound}>
            <p className="text-xs font-bold">{text.existingClientAutoLookupFound}</p>
            {existingClientAutoLookupMatches.map((match) => <div key={match.id} role="listitem" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-white px-2.5 py-2">
              <span className="min-w-0 break-words font-semibold">{match.name}</span>
              <Link href={`/clients/${encodeURIComponent(match.id)}/edit`} className="shrink-0 font-bold text-[#0046ad] underline">{text.existingClientLookupOpen}</Link>
            </div>)}
          </div> : existingClientAutoLookupHasQuery && !existingClientAutoLookupSearching && !existingClientAutoLookupHasError ? <p role="status" className="mt-2 text-xs font-semibold text-slate-700">{text.existingClientAutoLookupNone}</p> : null}
        </div> : null}
        <div className="grid items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 md:grid-cols-2">
          <EntryFilePicker locale={locale} files={entryFiles} onFilesChange={updateEntryFiles} disabled={pending} compact />
          <EntryPreview files={entryFiles} kind="customer" locale={locale} onConfirm={confirmEntryCandidate} onApplyCandidate={applyEntryCandidate} onLocateCandidate={locateEntryCandidate} onReadFileKeys={handleEntryReadFileKeys} onStagedFiles={handleEntryStagedFiles} onStagingPending={handleEntryStagingPending} onReadComplete={autoSaveReadResult} compact />
        </div>
        <input type="hidden" name="entryReadFileKeys" value={JSON.stringify(entryReadFileKeys)} />
        <input type="hidden" name="entryStagedFiles" value={JSON.stringify(entryStagedFiles)} />
      </> : null}
      {localSample ? <div data-testid="client-local-sample" className="rounded-xl border border-dashed border-violet-300 bg-violet-50/70 p-3 text-sm text-violet-950">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold">{locale === "ja" ? "ローカル合成読み取りサンプル" : "本地合成读取样例"}</p><p className="text-xs leading-5">{locale === "ja" ? "ローカルで唯一候補の入力、出典の確認、グループ単位のロックを検証します。実際の資料には接続しません。" : "只用于本机验证唯一候选回填、来源复核和分组锁定，不连接真实资料。"}</p></div><SubjectButton type="button" data-testid="client-local-sample-read" onClick={runLocalSampleRead} disabled={readOnly} className="rounded-md border border-violet-300 bg-white px-3 py-2 text-xs font-bold text-violet-900 hover:bg-violet-100 disabled:opacity-50">{text.localSampleRead}</SubjectButton></div>
        {localSampleReadMessage ? <p role="status" data-testid="client-local-sample-status" className="mt-2 text-xs font-semibold">{localSampleReadMessage}</p> : null}
      </div> : null}
      {state.status === "error" ? <div ref={summaryRef} tabIndex={-1} role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 outline-none focus-visible:ring-2 focus-visible:ring-rose-500"><p className="font-bold">{state.message ?? text.error}</p><ul className="mt-2 list-disc space-y-1 pl-5">{errorEntries.map(([field, message]) => <li key={field}><a className="underline" href={`#client-${field}`} onClick={(event) => focusField(event, field)}>{message}</a></li>)}</ul></div> : null}
      <input type="hidden" name="purposeTouched" value={touchedFields.has("purpose") ? "1" : "0"} />

      {native&&formId?<SubjectTools formId={formId} collapse={collapseAllClientSections} label={text.collapseAll} save={text.save} busy={pending||autoSaving} disabled={Boolean(entryUpload&&entryFiles.length>0&&(entryStagingPending||entryStagedFiles.length===0))} readOnly={readOnly||hideActions}/>:<div className="pointer-events-none fixed right-20 top-4 z-50 hidden lg:flex">
        <button type="button" data-testid="client-collapse-all" onClick={collapseAllClientSections} className="pointer-events-auto inline-flex min-h-8 items-center rounded-md border border-slate-300 bg-white/95 px-2.5 py-1 text-xs font-bold text-slate-700 shadow-sm backdrop-blur hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]" aria-label={text.collapseAll} title={text.collapseAll}>{text.collapseAll}</button>
      </div>}

      <ClientFormSection section="basic" native={native} locale={locale} title={text.basic} hint={text.basicHint} expanded={expandedSections.basic} onToggle={() => toggleSection("basic")} {...sectionCounts("basic")} reviewSummary={reviewSummaryBySection("basic")} onConfirmReviewGroup={() => confirmClientReviewGroup("basic")} locked={isClientGroupLocked("basic")} onToggleLock={() => toggleClientGroupLock("basic")} lockLabel={text.localSampleLockGroup(text.basic)} unlockLabel={text.localSampleUnlockGroup(text.basic)}><div data-density-grid className="grid gap-3 md:grid-cols-2">
        {isCorporate ? <div data-density-field className="space-y-1">{label("name", profileNameLabel, true)}{reviewControl("name", <SubjectInput {...fieldProps("name", isClientGroupLocked("basic"))} required aria-required="true" className={inputClass} />)}{errorText("name")}</div> : null}
        <div data-density-field className="space-y-1">{label("phone", text.phone, false, !values.phone.trim() ? text.phoneMissing : undefined)}{reviewControl("phone", <SubjectInput {...fieldProps("phone", isClientGroupLocked("basic"))} inputMode="tel" className={inputClass} />)}{errorText("phone")}</div>
        <div data-density-field className="space-y-1">{label("lineId", text.lineId)}{reviewControl("lineId", <SubjectInput {...fieldProps("lineId", isClientGroupLocked("basic"))} className={inputClass} />)}{errorText("lineId")}</div>
        <div data-density-field className="space-y-1">{label("email", text.email)}{reviewControl("email", <SubjectInput {...fieldProps("email", isClientGroupLocked("basic"))} type="email" className={inputClass} />)}{errorText("email")}</div>
      </div></ClientFormSection>

      <ClientFormSection section="profile" native={native} locale={locale} title={text.profile} hint={text.profileHint} expanded={expandedSections.profile} onToggle={() => toggleSection("profile")} {...sectionCounts("profile")} reviewSummary={reviewSummaryBySection("profile")} onConfirmReviewGroup={() => confirmClientReviewGroup("profile")} locked={isClientGroupLocked("profile")} onToggleLock={() => toggleClientGroupLock("profile")} lockLabel={text.localSampleLockGroup(text.profile)} unlockLabel={text.localSampleUnlockGroup(text.profile)}><div data-density-grid className="grid gap-3 md:grid-cols-2">
        <div data-density-field className="space-y-1"><label htmlFor="client-partyType" className="text-sm font-semibold text-slate-700">{text.partyType} <span className="text-xs font-normal text-slate-500">({text.optional})</span></label>{native?select("partyType",[{value:"",label:text.partyTypeUnset},...getPartyProfileTypeOptions(locale)]):<select {...fieldProps("partyType", isClientGroupLocked("profile"))} id="client-partyType" className={`${inputClass} ${isClientGroupLocked("profile") ? "bg-slate-100" : ""}`}><option value="">{text.partyTypeUnset}</option>{getPartyProfileTypeOptions(locale).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>}{errorText("partyType")}</div>
        {isCorporate ? <div data-density-field className="space-y-1">{label("furigana", profileFuriganaLabel)}{reviewControl("furigana", <SubjectInput {...fieldProps("furigana", isClientGroupLocked("profile"))} className={inputClass} />)}{errorText("furigana")}</div> : <input {...fieldProps("furigana")} type="hidden" aria-hidden="true" />}
        {!isCorporate ? <>
          <div data-density-field className="space-y-1">{label("nameLatin", text.nameLatin)}{reviewControl("nameLatin", <SubjectInput {...fieldProps("nameLatin", isClientGroupLocked("profile"))} onChange={(event) => { update("nameLatin", event); invalidateExistingClientAutoLookup("nameLatin"); }} onBlur={(event) => autoLookupExistingClientByName("nameLatin", event.currentTarget.value)} className={inputClass} />)}{errorText("nameLatin")}</div>
          <div data-density-field className="space-y-1">{label("nameKanji", text.nameKanji)}{reviewControl("nameKanji", <SubjectInput {...fieldProps("nameKanji", isClientGroupLocked("profile"))} onChange={(event) => { update("nameKanji", event); invalidateExistingClientAutoLookup("nameKanji"); }} onBlur={(event) => autoLookupExistingClientByName("nameKanji", event.currentTarget.value)} className={inputClass} />)}{errorText("nameKanji")}</div>
          <div data-density-field className="space-y-1">{label("nameKatakana", text.nameKatakana)}{reviewControl("nameKatakana", <SubjectInput {...fieldProps("nameKatakana", isClientGroupLocked("profile"))} onChange={(event) => { update("nameKatakana", event); invalidateExistingClientAutoLookup("nameKatakana"); }} onBlur={(event) => autoLookupExistingClientByName("nameKatakana", event.currentTarget.value)} className={inputClass} />)}{errorText("nameKatakana")}</div>
          <div className="md:col-span-2">{errorText("name")}</div>
        </> : null}
        <div data-density-field className="space-y-1">{label("currentPostalCode", profilePostalCodeLabel)}<div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><div className="min-w-0">{reviewControl("currentPostalCode", <SubjectInput {...fieldProps("currentPostalCode", isClientGroupLocked("profile"))} onChange={(event) => { update("currentPostalCode", event); setPostalLookupStatus("idle"); }} inputMode="numeric" autoComplete="postal-code" className={inputClass} />)}</div><SubjectButton type="button" onClick={() => void lookupCurrentPostalCode()} disabled={readOnly || isClientGroupLocked("profile") || postalLookupStatus === "loading"} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{postalSearchLabel}</SubjectButton></div>{postalLookupStatus === "loading" ? <p role="status" className="text-xs font-semibold text-slate-600">{text.postalLookupLoading}</p> : postalLookupStatus === "found" ? <p role="status" className="text-xs font-semibold text-emerald-700">{text.postalLookup}</p> : postalLookupStatus === "not_found" ? <p role="status" className="text-xs font-semibold text-amber-700">{text.postalLookupNotFound}</p> : (postalLookupStatus === "unavailable" || postalLookupStatus === "error") ? <p role="alert" className="text-xs font-semibold text-amber-700">{text.postalLookupUnavailable}</p> : postalLookupStatus === "invalid" ? <p role="alert" className="text-xs font-semibold text-rose-700">{text.postalLookupInvalid}</p> : null}{errorText("currentPostalCode")}</div>
        <div data-density-field className="space-y-1 md:col-span-2">{label("currentAddress", profileAddressLabel)}{reviewControl("currentAddress", <SubjectInput {...fieldProps("currentAddress", isClientGroupLocked("profile"))} className={inputClass} />)}{errorText("currentAddress")}</div>
        {isCorporate ? hiddenIndividualFields.map((field) => <input key={field} type="hidden" value={values[field]} disabled aria-hidden="true" />) : <>
          <div data-density-field className="space-y-1">{label("birthDate", text.birthDate)}{reviewControl("birthDate", <SubjectInput {...fieldProps("birthDate")} type="date" className={inputClass} />)}{errorText("birthDate")}</div>
          <div data-density-field className="space-y-1">{label("gender", text.gender)}{native?select("gender",[{value:"",label:text.genderUnset},{value:"male",label:text.genderMale},{value:"female",label:text.genderFemale},{value:"other",label:text.genderOther}]):<select {...fieldProps("gender")} className={inputClass}><option value="">{text.genderUnset}</option><option value="male">{text.genderMale}</option><option value="female">{text.genderFemale}</option><option value="other">{text.genderOther}</option></select>}{errorText("gender")}</div>
          <div data-density-field className="space-y-1">{label("employerName", text.employerName)}{reviewControl("employerName", <SubjectInput {...fieldProps("employerName")} className={inputClass} />)}{errorText("employerName")}</div>
          <div data-density-field className="space-y-1">{label("employerPhone", text.employerPhone)}{reviewControl("employerPhone", <SubjectInput {...fieldProps("employerPhone")} inputMode="tel" className={inputClass} />)}{errorText("employerPhone")}</div>
          <div data-density-field className="space-y-1">{label("employerFax", text.employerFax)}{reviewControl("employerFax", <SubjectInput {...fieldProps("employerFax")} inputMode="tel" className={inputClass} />)}{errorText("employerFax")}</div>
          <div data-density-field className="space-y-1">{label("employerAddress", text.employerAddress)}{reviewControl("employerAddress", <SubjectInput {...fieldProps("employerAddress")} className={inputClass} />)}{errorText("employerAddress")}</div>
          <div data-density-field className="space-y-1">{label("annualIncome", text.annualIncome)}{reviewControl("annualIncome", <div className={native?undefined:`flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#0046ad] focus-within:ring-2 focus-within:ring-blue-100 ${isClientGroupLocked("profile") ? "bg-slate-100" : ""}`}><SubjectInput {...fieldProps("annualIncome")} type="number" min="0" step={annualIncomeIsLegacyDecimal ? "any" : "1"} inputMode={annualIncomeIsLegacyDecimal ? "decimal" : "numeric"} className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" unit={native?text.man:undefined} />{!native&&<span className="pr-3 text-xs font-semibold text-slate-500">{text.man}</span>}</div>, "w-full")}{annualIncomeIsLegacyDecimal ? <p className="text-xs text-amber-700">{text.legacyMoneyHint}</p> : null}{errorText("annualIncome")}</div>
        </>}
      </div></ClientFormSection>

      <ClientFormSection section="needs" native={native} locale={locale} title={text.needs} hint={text.needsHint} expanded={expandedSections.needs} onToggle={() => toggleSection("needs")} {...sectionCounts("needs")} reviewSummary={reviewSummaryBySection("needs")} onConfirmReviewGroup={() => confirmClientReviewGroup("needs")} locked={isClientGroupLocked("needs")} onToggleLock={() => toggleClientGroupLock("needs")} lockLabel={text.localSampleLockGroup(text.needs)} unlockLabel={text.localSampleUnlockGroup(text.needs)}><div data-density-grid className="grid gap-3 md:grid-cols-2">
        <div data-density-field className="space-y-1">{label("budgetMin", text.budgetMin)}{reviewControl("budgetMin", <div className={native?undefined:`flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#0046ad] focus-within:ring-2 focus-within:ring-blue-100 ${isClientGroupLocked("needs") ? "bg-slate-100" : ""}`}><SubjectInput {...fieldProps("budgetMin")} type="number" min="0" step={budgetMinIsLegacyDecimal ? "any" : "1"} inputMode={budgetMinIsLegacyDecimal ? "decimal" : "numeric"} className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" unit={native?text.man:undefined} />{!native&&<span className="pr-3 text-xs font-semibold text-slate-500">{text.man}</span>}</div>, "w-full")}{budgetMinIsLegacyDecimal ? <p className="text-xs text-amber-700">{text.legacyMoneyHint}</p> : null}{errorText("budgetMin")}</div>
        <div data-density-field className="space-y-1">{label("budgetMax", text.budgetMax)}{reviewControl("budgetMax", <div className={native?undefined:`flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#0046ad] focus-within:ring-2 focus-within:ring-blue-100 ${isClientGroupLocked("needs") ? "bg-slate-100" : ""}`}><SubjectInput {...fieldProps("budgetMax")} type="number" min="0" step={budgetMaxIsLegacyDecimal ? "any" : "1"} inputMode={budgetMaxIsLegacyDecimal ? "decimal" : "numeric"} className="min-h-11 min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2.5 text-base text-slate-900 outline-none sm:text-sm" unit={native?text.man:undefined} />{!native&&<span className="pr-3 text-xs font-semibold text-slate-500">{text.man}</span>}</div>, "w-full")}{budgetMaxIsLegacyDecimal ? <p className="text-xs text-amber-700">{text.legacyMoneyHint}</p> : null}{errorText("budgetMax")}</div>
        <div data-density-field className="space-y-1">{label("budgetType", text.budgetType)}{select("budgetType", budgetTypeOptions)}{errorText("budgetType")}</div>
        <div data-density-field className="space-y-1">{label("firstChoiceArea", text.firstChoiceArea)}{reviewControl("firstChoiceArea", <SubjectInput {...fieldProps("firstChoiceArea")} className={inputClass} />)}{errorText("firstChoiceArea")}</div>
        <div data-density-field className="space-y-1">{label("secondChoiceArea", text.secondChoiceArea)}{reviewControl("secondChoiceArea", <SubjectInput {...fieldProps("secondChoiceArea")} className={inputClass} />)}{errorText("secondChoiceArea")}</div>
        <div data-density-field className="space-y-1">{label("purpose", text.purpose)}{select("purpose", purposeOptions)}{errorText("purpose")}</div>
        <div data-density-field className="space-y-1">{label("desiredMoveInPeriod", text.period)}{reviewControl("desiredMoveInPeriod", <SubjectInput {...fieldProps("desiredMoveInPeriod")} className={inputClass} />)}{errorText("desiredMoveInPeriod")}</div>
      </div></ClientFormSection>

      <ClientFormSection section="management" native={native} locale={locale} title={text.management} hint={text.managementHint} expanded={expandedSections.management} onToggle={() => toggleSection("management")} {...sectionCounts("management")} reviewSummary={reviewSummaryBySection("management")} onConfirmReviewGroup={() => confirmClientReviewGroup("management")} locked={isClientGroupLocked("management")} onToggleLock={() => toggleClientGroupLock("management")} lockLabel={text.localSampleLockGroup(text.management)} unlockLabel={text.localSampleUnlockGroup(text.management)}><div data-density-grid className="grid gap-3 md:grid-cols-3">
        <div data-density-field className="space-y-1">{label("stage", text.stage, true, mode === "create" ? text.initialState : undefined)}{select("stage", stageOptions, true)}{errorText("stage")}</div>
        <div data-density-field className="space-y-1">{label("temperature", text.temperature)}{select("temperature", temperatureOptions)}{errorText("temperature")}</div>
        <div data-density-field className="space-y-1">{label("nextFollowUpAt", text.nextFollowUpAt)}{reviewControl("nextFollowUpAt", <SubjectInput {...fieldProps("nextFollowUpAt")} type="date" className={inputClass} />)}{errorText("nextFollowUpAt")}</div>
      </div></ClientFormSection>

      {!isCorporate ? (["preferredArea", "loanPreApprovalStatus", "annualIncomeAsOf", "annualIncomeSource", "brokerageContractType", "brokerageContractSignedAt", "brokerageContractExpiresAt", "importantMattersExplainedAt", "contractDocumentDeliveredAt", "personalInfoConsentAt", "amlCheckStatus"] as const).map((field) => <input key={field} type="hidden" name={field} value={values[field]} />) : null}

      <ClientFormSection section="notes" native={native} locale={locale} title={text.notes} hint={text.notesHint} expanded={expandedSections.notes} onToggle={() => toggleSection("notes")} {...sectionCounts("notes")} reviewSummary={reviewSummaryBySection("notes")} onConfirmReviewGroup={() => confirmClientReviewGroup("notes")} locked={isClientGroupLocked("notes")} onToggleLock={() => toggleClientGroupLock("notes")} lockLabel={text.localSampleLockGroup(text.notes)} unlockLabel={text.localSampleUnlockGroup(text.notes)}><div data-density-field className="space-y-3">{label("notes", text.notes)}{reviewControl("notes", <SubjectArea {...fieldProps("notes", isClientGroupLocked("notes"))} rows={5} placeholder={text.notesPlaceholder} className={`${inputClass} resize-y ${isClientGroupLocked("notes") ? "bg-slate-100" : ""}`} />)}{errorText("notes")}</div></ClientFormSection>

      {hideActions ? null : <div style={{display:"flex", flexWrap:"wrap", justifyContent:"flex-end", gap:8, paddingTop:24}}>{onCancel ? <AntButton htmlType="button" onClick={onCancel}>{text.cancel}</AntButton> : <AntButton href={returnTo}>{text.cancel}</AntButton>}<AntButton type="primary" htmlType="submit" disabled={Boolean(entryUpload && entryFiles.length > 0 && (entryStagingPending || entryStagedFiles.length === 0))} loading={pending || autoSaving}>{pending || autoSaving ? text.saving : entryUpload && entryFiles.length > entryReadFileKeys.length ? text.saveAndRead : text.save}</AntButton></div>}
      <div className="sr-only" aria-live="polite">{pending ? text.saving : ""}</div>
    </form></SubjectNative.Provider>
  );
}
