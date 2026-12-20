import { DisclosureControls } from "@/components/disclosure-controls";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClientFormAction, createPropertyQuickAction, readExistingCasePersonInfoAction, refreshObjectImportReviewAction, rollbackCaseMergeAction, saveCaseAssociationsAction, saveCaseWorkbenchAction, updateClientProfileInlineAction, updatePropertyProfileInlineAction } from "@/app/actions";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import { CaseAssociationManager } from "@/components/case-association-manager";
import { CaseExistingPersonInfo } from "@/components/case-existing-person-info";
import { CaseFieldState, CaseFieldValue, CaseIdentityHeader, CaseOverview, type CaseOverviewOutputBlocker, type CaseOverviewSection } from "@/components/case-overview";
import { CaseWorkbenchFieldRow } from "@/components/case-workbench-field-row";
import quickStyles from "@/components/case-quick-layout.module.css";
import { CaseDensityWorkspace } from "@/components/case-density";
import { PageFlashBanner } from "@/components/page-flash-banner";
import { getBrokerageCaseByIdForContext, getGuaranteeApplicationDraft, listCaseWorkbenchFieldRules, listClientsForContext, listExtractionReviewItems, listPropertiesForContext, listTenantGuaranteeTemplateInstalls, resolveClientVisibilityForContext, resolvePropertyVisibilityForContext } from "@/lib/data";
import type { ExtractionReviewItem, ExtractionReviewStatus } from "@/lib/data";
import { getCaseFieldAliases, getCaseFieldValue } from "@/lib/case-field-normalization";
import {
  CASE_FIELD_CATALOG_GROUPS,
  CASE_INFORMATION_TREE,
  getCaseFieldDefinition,
  getCaseFieldInformation,
  type CaseFieldDefinition,
  type CaseFieldAppliesWhen,
  type CaseFieldImportance,
  type CaseInformationTreeNode,
} from "@/lib/case-field-catalog";
import { buildCaseWorkbenchRuleMap, resolveCaseWorkbenchFieldRequirement, type CaseFieldRequirement } from "@/lib/case-workbench-field-rules";
import {
  isCaseFieldApplicable,
  resolveCaseApplicabilityConditions,
  type CaseApplicabilityConditionKey,
  type ResolvedCaseApplicabilityCondition,
} from "@/lib/case-field-applicability";
import { getCaseWorkbenchProgressSnapshot } from "@/lib/case-workbench-progress";
import { getCaseMergeHistory, getLatestActiveCaseMerge } from "@/lib/case-merge";
import { findGuaranteeCompanyTemplate } from "@/lib/guarantee-application";
import { evaluateGuaranteeDownloadGate } from "@/lib/guarantee-download-gate";
import { FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID } from "@/lib/friends-guarantee-pdf";
import { localizeCaseOverviewFieldLabel, localizeCaseOverviewTreeLabel } from "@/lib/case-overview-localization";
import { formatDate } from "@/lib/format";
import { getLocale, type Locale } from "@/lib/locale";
import { getTenantCapability, requireTenantSession } from "@/lib/tenant-session";
import { capabilityHasTenantPermission } from "@/lib/tenant-permissions";
import { createRequestContext } from "@/lib/visibility-resolver";
import { readCaseAssociationDraft } from "@/lib/case-associations";
import { ObjectPageShell } from "@/components/layout-system";
import { listLinkedObjectAttachments } from "@/lib/object-attachments";
import { reviewObjectImportAction, uploadObjectImportAction } from "@/app/object-import-actions";
import { getObjectImportFeatureReadiness, listObjectImportCandidates, listObjectImportTargets } from "@/lib/data";
import type { ObjectImportCandidateRecord, ObjectImportTargetRecord } from "@/lib/object-import-repository";
import { getImportRuntimeDiagnostics } from "@/lib/production-readiness";
import { ExcelImportQueueProcessor } from "@/components/excel-import-queue-processor";
import { getObjectImportTargetFeedbackMessage } from "@/lib/import-feedback";
import { buildObjectVersionFingerprint } from "@/lib/object-import-contract";
import { resolveCasePropertyAddressPresentation } from "@/lib/case-property-address-presentation";
import { formatCaseDateForDisplay } from "@/lib/case-date";
import { formatJapanesePostalCode } from "@/lib/japanese-postal-code-validation";
import { CASE_PERSON_PREFILL_FIELDS, type CasePersonPrefillCandidate } from "@/lib/case-person-prefill";
import { extractFreeformPartyNote, extractPartyProfileFromNotes } from "@/lib/party-profile";
import { getCaseWorkflowTypeLabel } from "@/lib/options";
import { CaseSourceNavigation } from "@/components/case-source-navigation";
import { buildPropertyEditHref, buildPropertyRelationshipHref, normalizeRelationshipReturnTo } from "@/lib/relationship-navigation";
import { CalendarRecordPanel } from "@/components/calendar-record-panel";
import type { CalendarModuleUiState } from "@/components/calendar-contract";
import { getCalendarModuleState } from "@/lib/calendar/module-state";

export const dynamic = "force-dynamic";

const WORKBENCH_FIELD_STATUS_KEY = "__workbenchFieldStatuses";

type CasePageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<CasePageQuery>;
};

type CasePageQuery = { flash?: string; node?: string; field?: string; view?: string; scrollTop?: string; returnTo?: string; objectImportJob?: string; edit?: string; fromPropertyId?: string; fromPropertyReturnTo?: string };

type WorkbenchTrustState =
  | "confirmed"
  | "edited"
  | "ai_suggested"
  | "needs_review"
  | "missing"
  | "conflict"
  | "rejected"
  | "unknown"
  | "not_applicable";

type WorkbenchReviewDecision = "confirmed" | "unknown" | "rejected";
type WorkbenchFieldDecision = WorkbenchReviewDecision | "not_applicable";

type WorkbenchFieldEvidence = {
  id: string;
  value: string;
  sourceLabel: string;
  reviewStatus: ExtractionReviewStatus;
  confidencePercent: number;
  method: string;
};

type WorkbenchField = {
  fieldKey: string;
  label: string;
  value: string;
  /** True only when the persisted field-status map confirms this exact value. */
  serverConfirmed: boolean;
  required: boolean;
  state: WorkbenchTrustState;
  treeNodeId: string;
  treePath: readonly string[];
  importance: CaseFieldImportance;
  appliesWhen: CaseFieldAppliesWhen;
  applicable: boolean;
  searchAliases: readonly string[];
  sourceLabel: string;
  decision: WorkbenchFieldDecision;
  evidenceItems: WorkbenchFieldEvidence[];
  requirement: CaseFieldRequirement;
  inputSpec: WorkbenchFieldInputSpec;
};

type WorkbenchFieldInputKind = "text" | "textarea" | "tel" | "email" | "money" | "number" | "date" | "select";

type WorkbenchFieldInputSpec = {
  kind: WorkbenchFieldInputKind;
  inputMode?: "text" | "numeric" | "decimal" | "tel" | "email";
  unit?: string;
  rows?: number;
  placeholder?: Record<Locale, string>;
  options?: string[];
  validation?: "japanese_postal_code";
};

function isWorkbenchCatalogField(field: CaseFieldDefinition) {
  return field.storageScope === "case_fact";
}

const workbenchGroups = CASE_FIELD_CATALOG_GROUPS.map((group) => ({
  id: group.id,
  label: group.label,
  fields: group.fields
    .filter(isWorkbenchCatalogField)
    .map((field) => [field.fieldKey, field.label] as const),
})).filter((group) => group.fields.length > 0);

function tr(locale: Locale, messages: Record<Locale, string>) {
  return messages[locale];
}

function normalizeCaseArchiveReturnTo(value: string | null | undefined): string {
  const fallback = "/organize-center?type=case";
  const path = (value ?? "").trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(path, "http://broker-desk.local");
  } catch {
    return fallback;
  }
  const decodedSegments = parsed.pathname.split("/").map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return "..";
    }
  });
  const keys = [...new Set(parsed.searchParams.keys())];
  const lifecycle = parsed.searchParams.get("lifecycle");
  const page = parsed.searchParams.get("page");
  const organizeType = parsed.searchParams.get("type");
  if (
    parsed.origin !== "http://broker-desk.local"
    || parsed.hash
    || parsed.pathname !== "/organize-center"
    || decodedSegments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))
    || (organizeType !== null && !["all", "case"].includes(organizeType))
    || parsed.searchParams.getAll("type").length > 1
    || keys.some((key) => parsed.searchParams.getAll(key).length !== 1)
    || keys.some((key) => !["type", "q", "lifecycle", "page"].includes(key))
    || (lifecycle !== null && !["active", "archived", "all"].includes(lifecycle))
    || (page !== null && (!/^\d+$/.test(page) || Number(page) < 1))
  ) return fallback;
  return `${parsed.pathname}${parsed.search}`;
}

function getReviewQueueLabel(locale: Locale, count: number) {
  return tr(locale, {
    ja: `要対応 ${count}件`,
    zh: `待处理 ${count} 项`,
    ko: `처리 필요 ${count}건`,
  });
}

function getBusinessFieldLabel(locale: Locale, fieldKey: string) {
  const definition = getCaseFieldDefinition(fieldKey);
  if (definition?.label) return definition.label;
  return tr(locale, { ja: "確認項目", zh: "资料项目", ko: "확인 항목" });
}

function getOutputBlockerLabel(locale: Locale, code: string) {
  const labels: Record<string, Record<Locale, string>> = {
    required_fields_missing: { ja: "必須情報が未入力", zh: "必填信息未填写", ko: "필수 정보가 비어 있음" },
    associations_missing: { ja: "案件の関連付けが未完了", zh: "案件关联未完成", ko: "안건 연결이 완료되지 않음" },
    draft_required_missing: { ja: "申込書の追加情報が未入力", zh: "申请书追加信息未填写", ko: "신청서 추가 정보가 비어 있음" },
    template_not_verified: { ja: "テンプレートの確認が必要", zh: "模板仍需确认", ko: "템플릿 확인 필요" },
    candidate_fields_unconfirmed: { ja: "候補入力の確認が必要", zh: "候选输入仍需处理", ko: "후보 입력 확인 필요" },
    manual_fields_unplaced: { ja: "印字位置の確認が必要", zh: "打印位置仍需确认", ko: "인쇄 위치 확인 필요" },
    print_fit_blocked: { ja: "文字が印字枠に収まらない", zh: "文字超出打印区域", ko: "문자가 인쇄 영역을 넘음" },
  };
  return labels[code]?.[locale] ?? tr(locale, { ja: "出力前に対応が必要", zh: "输出前需要处理", ko: "출력 전에 처리 필요" });
}

function getOutputBlockerMessage(locale: Locale, code: string) {
  const messages: Record<string, Record<Locale, string>> = {
    required_fields_missing: { ja: "案件の必須情報を補ってください。", zh: "请补齐案件必填信息。", ko: "안건의 필수 정보를 보완해 주세요." },
    associations_missing: { ja: "主たる申込人と主たる物件を案件で確認してください。", zh: "请在案件中确认主要申请人和主要物件关联。", ko: "안건에서 주요 신청인과 주요 매물 연결을 확인해 주세요." },
    draft_required_missing: { ja: "申込書の追加情報を補ってください。", zh: "请补齐申请书追加信息。", ko: "신청서 추가 정보를 보완해 주세요." },
    template_not_verified: { ja: "テンプレートを確認してから出力してください。", zh: "请先确认模板，再进行输出。", ko: "템플릿을 확인한 뒤 출력해 주세요." },
    candidate_fields_unconfirmed: { ja: "候補入力を申込書プレビューで確認してください。", zh: "请在申请书预览中处理候选输入。", ko: "신청서 미리보기에서 후보 입력을 확인해 주세요." },
    manual_fields_unplaced: { ja: "申込書上の入力位置を確認してください。", zh: "请确认申请书上的输入位置。", ko: "신청서 입력 위치를 확인해 주세요." },
    print_fit_blocked: { ja: "長い文字列や桁数超過をプレビューで調整してください。", zh: "请在预览中调整过长文字或超出位数。", ko: "미리보기에서 긴 문자열이나 자릿수 초과를 조정해 주세요." },
  };
  return messages[code]?.[locale] ?? tr(locale, { ja: "対応してからダウンロードしてください。", zh: "请处理后再下载。", ko: "처리한 뒤 다운로드해 주세요." });
}

function getWorkbenchFieldInputSpec(fieldKey: string): WorkbenchFieldInputSpec {
  if (fieldKey === "property.usage") {
    return { kind: "select", options: ["住居用", "住居学生用", "住居火災保険", "トランクルーム", "倉庫", "駐車場", "事務所", "店舗", "その他"] };
  }
  if (fieldKey === "lease.contractType") {
    return { kind: "select", options: ["普通借家", "定期借家", "その他"] };
  }
  if (fieldKey === "lease.paymentMethod") {
    return { kind: "select", options: ["口座振替", "振込", "集金代行", "カード", "その他"] };
  }
  if (fieldKey.endsWith(".gender")) {
    return { kind: "select", options: ["男", "女", "その他"] };
  }
  if (fieldKey.endsWith(".spouse")) {
    return { kind: "select", options: ["有", "無"] };
  }
  if (fieldKey.endsWith(".housingType")) {
    return { kind: "select", options: ["自宅", "賃貸", "社宅", "家族所有", "その他"] };
  }
  if (fieldKey.endsWith(".employmentType")) {
    return { kind: "select", options: ["正社員", "契約社員", "派遣", "アルバイト", "パート", "自営業", "会社役員", "学生", "無職", "その他"] };
  }
  if (fieldKey.endsWith(".identityDocumentType")) {
    return { kind: "select", options: ["在留カード", "運転免許証"] };
  }
  if (fieldKey.endsWith(".workRestriction")) {
    return { kind: "select", options: ["無", "有"] };
  }
  if (fieldKey.endsWith(".relationship")) {
    return { kind: "select", options: ["父", "母", "配偶者", "子", "兄弟姉妹", "親族", "友人", "知人", "勤務先", "その他"] };
  }
  const fieldDefinition = getCaseFieldDefinition(fieldKey);
  if (fieldDefinition?.valueKind === "date") {
    return {
      kind: "date",
      inputMode: "numeric",
      placeholder: { ja: "1990年1月1日", zh: "1990年1月1日", ko: "1990년1월1일" },
    };
  }
  if (fieldDefinition?.valueKind === "phone") {
    return { kind: "tel", inputMode: "tel", placeholder: { ja: "090-1234-5678", zh: "090-1234-5678", ko: "090-1234-5678" } };
  }
  if (fieldDefinition?.valueKind === "email") {
    return { kind: "email", inputMode: "email", placeholder: { ja: "name@example.com", zh: "name@example.com", ko: "name@example.com" } };
  }
  if (fieldDefinition?.valueKind === "postal_code") {
    return { kind: "text", inputMode: "numeric", placeholder: { ja: "1540024", zh: "1540024", ko: "1540024" }, validation: "japanese_postal_code" };
  }
  if (fieldDefinition?.valueKind === "money_yen") {
    return { kind: "money", inputMode: "numeric", unit: "円" };
  }
  if (fieldDefinition?.valueKind === "money_man_yen") {
    return { kind: "money", inputMode: "numeric", unit: "万円" };
  }
  if (fieldDefinition?.valueKind === "duration_years") {
    return { kind: "number", inputMode: "numeric", unit: "年" };
  }
  if (fieldDefinition?.valueKind === "number") {
    return { kind: "number", inputMode: "numeric" };
  }
  if (fieldDefinition?.valueKind === "textarea") {
    return { kind: "textarea", rows: 2 };
  }
  if (fieldDefinition?.valueKind === "boolean") {
    return { kind: "select", options: ["確認済み", "未確認"] };
  }
  if (fieldKey.endsWith(".birthDate") || fieldKey.endsWith("Expiry") || fieldKey === "lease.moveInDate") {
    return {
      kind: "date",
      inputMode: "numeric",
      placeholder: { ja: "1990年1月1日", zh: "1990年1月1日", ko: "1990년1월1일" },
    };
  }
  if (fieldKey.endsWith(".phone") || fieldKey.includes("Phone") || fieldKey.includes("phone")) {
    return { kind: "tel", inputMode: "tel", placeholder: { ja: "090-1234-5678", zh: "090-1234-5678", ko: "090-1234-5678" } };
  }
  if (fieldKey.endsWith(".email")) {
    return { kind: "email", inputMode: "email", placeholder: { ja: "name@example.com", zh: "name@example.com", ko: "name@example.com" } };
  }
  if (
    fieldKey.startsWith("lease.") ||
    fieldKey.endsWith(".currentRent") ||
    fieldKey.endsWith(".initialFee") ||
    fieldKey.endsWith(".monthlyFee") ||
    fieldKey.endsWith(".renewalFee")
  ) {
    return { kind: "money", inputMode: "numeric", unit: "円" };
  }
  if (fieldKey.endsWith(".annualIncome")) {
    return { kind: "money", inputMode: "numeric", unit: "万円" };
  }
  if (fieldKey.endsWith(".payday")) {
    return { kind: "number", inputMode: "numeric", unit: "日", placeholder: { ja: "25", zh: "25", ko: "25" } };
  }
  if (fieldKey.endsWith(".residenceYears") || fieldKey.endsWith(".yearsEmployed") || fieldKey.endsWith(".residencePeriod")) {
    return { kind: "number", inputMode: "numeric", unit: "年" };
  }
  if (fieldKey.endsWith(".address") || fieldKey.endsWith(".currentAddress") || fieldKey.endsWith(".employerAddress") || fieldKey === "property.address") {
    return { kind: "textarea", rows: 2 };
  }
  if (fieldKey.endsWith(".moveReason") || fieldKey.endsWith(".driverLicenseConditions")) {
    return { kind: "textarea", rows: 2 };
  }
  return { kind: "text" };
}

function fieldNeedsAttention(field: WorkbenchField) {
  if (!field.applicable) return false;
  if (field.state === "not_applicable") return false;
  if (field.state === "conflict" || field.state === "needs_review" || field.state === "ai_suggested" || field.state === "unknown") {
    return true;
  }
  return field.state === "missing";
}

function fieldShouldShowInEditor(field: WorkbenchField) {
  if (!field.applicable) return false;
  if (field.state === "conflict" || field.state === "needs_review" || field.state === "ai_suggested" || field.state === "unknown") return true;
  if (field.state === "rejected") return field.required;
  if (field.state === "missing") return true;
  return false;
}

function fieldShouldShowInSectionReview(field: WorkbenchField) {
  return field.applicable;
}

function getWorkbenchStateRank(field: WorkbenchField) {
  if (field.state === "conflict") return 0;
  if (field.state === "needs_review" || field.state === "ai_suggested" || field.state === "unknown") return 1;
  if (field.state === "missing") return 2;
  return 9;
}

function getWorkbenchEditRank(field: WorkbenchField) {
  if (!fieldShouldShowInEditor(field)) return 9;
  return field.required ? 0 : 1;
}

function sortWorkbenchEditFields<T extends WorkbenchField>(fields: T[]) {
  return fields.slice().sort((a, b) => {
    const rankDiff = getWorkbenchEditRank(a) - getWorkbenchEditRank(b);
    if (rankDiff !== 0) return rankDiff;
    const stateRankDiff = getWorkbenchStateRank(a) - getWorkbenchStateRank(b);
    if (stateRankDiff !== 0) return stateRankDiff;
    const aConfidence = getPrimaryEvidence(a)?.confidencePercent ?? -1;
    const bConfidence = getPrimaryEvidence(b)?.confidencePercent ?? -1;
    if (aConfidence !== bConfidence) return bConfidence - aConfidence;
    return a.label.localeCompare(b.label);
  });
}

function getSource(item: ExtractionReviewItem) {
  return item.sourceCell ?? item.sourceRange ?? "-";
}

function isPendingWorkbenchReview(reviewStatus?: ExtractionReviewStatus) {
  return reviewStatus === "suggested" || reviewStatus === "unknown";
}

function readText(data: Record<string, unknown>, key: string) {
  return getCaseFieldValue(data, key);
}

function readStatusMap(data: Record<string, unknown>) {
  const value = data[WORKBENCH_FIELD_STATUS_KEY];
  return value && typeof value === "object" ? (value as Record<string, string>) : {};
}

function buildWorkbenchField(input: {
  fieldKey: string;
  label: string;
  confirmedData: Record<string, unknown>;
  statusMap: Record<string, string>;
  reviewByFieldKey: Map<string, ExtractionReviewItem[]>;
  ruleMap: ReadonlyMap<string, CaseFieldRequirement>;
  conditions: Record<CaseApplicabilityConditionKey, ResolvedCaseApplicabilityCondition>;
}): WorkbenchField {
  const value = readText(input.confirmedData, input.fieldKey);
  const catalogDefinition = getCaseFieldDefinition(input.fieldKey);
  const information = getCaseFieldInformation(
    catalogDefinition ?? {
      fieldKey: input.fieldKey,
      label: input.label,
      valueKind: "text",
      storageScope: "case_fact",
    },
  );
  const reviewItems = getCaseFieldAliases(input.fieldKey)
    .flatMap((alias) => input.reviewByFieldKey.get(alias) ?? [])
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const latestReview = reviewItems[reviewItems.length - 1];
  const manualState = input.statusMap[input.fieldKey] as WorkbenchTrustState | undefined;
  const reviewNeedsAttention = isPendingWorkbenchReview(latestReview?.reviewStatus);
  const requirement = resolveCaseWorkbenchFieldRequirement(input.fieldKey, information.importance, input.ruleMap);
  const required = requirement === "required";
  const applicable = isCaseFieldApplicable({
    appliesWhen: information.appliesWhen,
    confirmedData: input.confirmedData,
    conditions: input.conditions,
    manualState,
  });
  let state: WorkbenchTrustState = value ? "confirmed" : "missing";
  if (manualState === "edited" || manualState === "unknown" || manualState === "rejected" || manualState === "needs_review" || manualState === "not_applicable") state = manualState;
  else if (manualState === "confirmed") state = "confirmed";
  else if (latestReview?.reviewStatus === "suggested") state = value ? "ai_suggested" : "needs_review";
  else if (latestReview?.reviewStatus === "rejected") state = "rejected";
  else if (latestReview?.reviewStatus === "unknown") state = "unknown";
  else if (value && latestReview?.reviewStatus === "edited") state = "edited";

  const evidenceItems = reviewItems
    .slice()
    .reverse()
    .map((item) => ({
      id: item.id,
      value: item.finalValue ?? item.editedValue ?? item.normalizedValue ?? item.extractedValue ?? "",
      sourceLabel: `${item.sourceSheet} / ${getSource(item)}`,
      reviewStatus: item.reviewStatus,
      confidencePercent: Math.round(item.confidence * 100),
      method: item.method,
    }));

  return {
    fieldKey: input.fieldKey,
    label: input.label,
    value,
    serverConfirmed: Boolean(value.trim()) && (manualState === "confirmed" || manualState === "edited") && !reviewNeedsAttention,
    required,
    state,
    treeNodeId: information.treeNodeId,
    treePath: information.treePath,
    importance: information.importance,
    appliesWhen: information.appliesWhen,
    applicable,
    searchAliases: information.searchAliases,
    sourceLabel: latestReview ? `${latestReview.sourceSheet} / ${getSource(latestReview)}` : "案件データ",
    decision: state === "unknown" ? "unknown" : state === "rejected" ? "rejected" : state === "not_applicable" ? "not_applicable" : "confirmed",
    evidenceItems,
    requirement,
    inputSpec: getWorkbenchFieldInputSpec(input.fieldKey),
  };
}

function getPrimaryEvidence(field: WorkbenchField) {
  return field.evidenceItems[0];
}

function getShortWorkbenchFieldLabel(field: WorkbenchField) {
  const pieces = field.label.split(" / ");
  return pieces[pieces.length - 1] || field.label;
}

function getCaseAddressDisplayLabel(locale: Locale, field: WorkbenchField) {
  if (field.fieldKey === "property.address") {
    return resolveCasePropertyAddressPresentation({ locale }).caseAddressLabel;
  }
  return undefined;
}

function getCaseOverviewFieldLabel(locale: Locale, field: WorkbenchField) {
  return getCaseAddressDisplayLabel(locale, field) ?? localizeCaseOverviewFieldLabel(locale, getShortWorkbenchFieldLabel(field));
}

function getCaseOverviewFieldPath(locale: Locale, field: WorkbenchField) {
  return field.treePath.map((path) => localizeCaseOverviewTreeLabel(locale, path)).join(" / ");
}

function getCaseWorkbenchSaveAriaLabel(locale: Locale, fieldLabel: string) {
  return locale === "zh"
    ? `确认并保存：${fieldLabel}`
    : locale === "ko"
      ? `${fieldLabel} 확인 후 저장`
      : `${fieldLabel}を確認して保存`;
}

function getWorkbenchFieldDisplayValue(field: WorkbenchField) {
  if (!field.value) return "-";
  if (field.inputSpec.validation === "japanese_postal_code") return formatJapanesePostalCode(field.value);
  return field.inputSpec.kind === "date" ? formatCaseDateForDisplay(field.value) : field.value;
}

function getWorkbenchFieldIssueLabel(locale: Locale, field: WorkbenchField) {
  if (field.state === "conflict") return tr(locale, { ja: "資料が一致しません", zh: "资料不同", ko: "자료 불일치" });
  if (field.state === "missing") return field.required ? tr(locale, { ja: "未入力", zh: "待补充", ko: "미입력" }) : tr(locale, { ja: "未入力", zh: "未填写", ko: "미입력" });
  if (field.state === "ai_suggested" || field.state === "needs_review" || field.state === "unknown") {
    return tr(locale, { ja: "確認してください", zh: "需要核对", ko: "확인 필요" });
  }
  if (field.state === "rejected") return tr(locale, { ja: "使わない", zh: "不采用", ko: "사용 안 함" });
  return tr(locale, { ja: "確認済み", zh: "已确认", ko: "확인됨" });
}

function getWorkbenchFieldActionLabel(locale: Locale, field: WorkbenchField) {
  if (fieldNeedsAttention(field)) {
    return field.value || getPrimaryEvidence(field)?.value
      ? tr(locale, { ja: "確認", zh: "确认", ko: "확인" })
      : tr(locale, { ja: "入力", zh: "填写", ko: "입력" });
  }
  return tr(locale, { ja: "見る", zh: "查看", ko: "보기" });
}

function collectTreeNodeIds(node: CaseInformationTreeNode): string[] {
  return [node.id, ...(node.children ?? []).flatMap((child) => collectTreeNodeIds(child))];
}

function flattenTreeNodes(nodes: readonly CaseInformationTreeNode[]): CaseInformationTreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenTreeNodes(node.children ?? [])]);
}

const caseInformationTreeNodeIds = new Set(flattenTreeNodes(CASE_INFORMATION_TREE).map((node) => node.id));

function isTreeNodeSelected(value: string | undefined): value is string {
  return Boolean(value && caseInformationTreeNodeIds.has(value));
}

function fieldMatchesTreeNode(field: WorkbenchField, node: CaseInformationTreeNode) {
  return collectTreeNodeIds(node).includes(field.treeNodeId);
}

function getTreeNodeStatus(fields: WorkbenchField[]) {
  const applicableFields = fields.filter((field) => field.applicable);
  const progressFields = applicableFields.filter((field) => field.required);
  const openFields = applicableFields.filter(fieldShouldShowInEditor);
  const reviewCompleted = applicableFields.filter((field) => field.state === "confirmed" || field.state === "edited").length;
  const reviewOpen = applicableFields.filter(
    (field) => field.state !== "confirmed" && field.state !== "edited" && field.state !== "not_applicable",
  ).length;
  return {
    total: progressFields.length,
    attention: applicableFields.filter(fieldNeedsAttention).length,
    open: openFields.length,
    requiredOpen: openFields.filter((field) => field.required).length,
    optionalOpen: openFields.filter((field) => !field.required).length,
    missing: applicableFields.filter((field) => field.state === "missing").length,
    candidates: applicableFields.filter((field) => field.state === "ai_suggested" || field.state === "needs_review").length,
    conflicts: applicableFields.filter((field) => field.state === "conflict").length,
    confirmed: applicableFields.filter((field) => field.state === "confirmed" || field.state === "edited").length,
    completed: progressFields.filter((field) => field.state === "confirmed" || field.state === "edited").length,
    reviewTotal: applicableFields.length,
    reviewCompleted,
    reviewOpen,
    notApplicable: fields.filter((field) => !field.applicable || field.state === "not_applicable").length,
  };
}

function getActiveTreeNode(nodeId: string | undefined) {
  if (!isTreeNodeSelected(nodeId)) return undefined;
  return flattenTreeNodes(CASE_INFORMATION_TREE).find((node) => node.id === nodeId);
}

export default async function CasePage({ params, searchParams }: CasePageProps) {
  const locale = await getLocale();
  const session = await requireTenantSession({ permission: "case.read_assigned" });
  const user = session.user;
  const tenantId = session.tenant.id;
  let calendarModuleState: CalendarModuleUiState = "unavailable";
  try {
    calendarModuleState = (await getCalendarModuleState(tenantId)).enabled ? "enabled" : "disabled";
  } catch {
    calendarModuleState = "unavailable";
  }
  const requestContext = createRequestContext(session);

  const [{ id }, query] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as CasePageQuery),
  ]);
  const caseArchiveReturnTo = normalizeCaseArchiveReturnTo(query.returnTo);
  const caseVisibility = await getBrokerageCaseByIdForContext({ context: requestContext, caseId: id });
  let brokerageCase = caseVisibility.brokerageCase;
  if (!brokerageCase) notFound();
  const initiallyVisibleCase = brokerageCase;
  const requestedSourcePropertyId = String(query.fromPropertyId ?? "").trim();
  const requestedSourcePropertyReturnTo = String(query.fromPropertyReturnTo ?? "").trim();
  const sourcePropertyReturnTo = requestedSourcePropertyReturnTo ? normalizeRelationshipReturnTo(requestedSourcePropertyReturnTo) : undefined;
  const casePropertyId = brokerageCase.primaryPropertyId
    || (typeof brokerageCase.confirmedDataJson.__primaryPropertyId === "string" ? brokerageCase.confirmedDataJson.__primaryPropertyId : undefined);
  const sourcePropertyVisibility = requestedSourcePropertyId && sourcePropertyReturnTo && casePropertyId === requestedSourcePropertyId
    ? await resolvePropertyVisibilityForContext({ context: requestContext, propertyId: requestedSourcePropertyId })
    : null;
  const sourcePropertyContext = sourcePropertyVisibility?.record && sourcePropertyReturnTo && sourcePropertyVisibility.resolution.canRead
    ? { propertyId: sourcePropertyVisibility.record.id, returnTo: sourcePropertyReturnTo }
    : undefined;
  const sourceNavigation = sourcePropertyContext && sourcePropertyVisibility?.record ? (
    <CaseSourceNavigation
      relationshipHref={buildPropertyRelationshipHref(sourcePropertyVisibility.record.id, sourcePropertyContext.returnTo)}
      propertyHref={buildPropertyEditHref(sourcePropertyVisibility.record.id, sourcePropertyContext.returnTo)}
      relationshipLabel={tr(locale, { ja: "関係図へ", zh: "返回关系图", ko: "관계도로 돌아가기" })}
      propertyLabel={tr(locale, { ja: `元の物件へ：${sourcePropertyVisibility.record.name}`, zh: `返回来源物件：${sourcePropertyVisibility.record.name}`, ko: `원래 매물로：${sourcePropertyVisibility.record.name}` })}
    />
  ) : null;
  const caseTypeLabel = getCaseWorkflowTypeLabel(locale, brokerageCase.confirmedDataJson.__workflowType);
  const canWriteCase = caseVisibility.resolution.outcome === "owner_write";
  const canArchiveCase = canWriteCase
    && session.membership.status === "active"
    && capabilityHasTenantPermission(getTenantCapability(session.membership), "record.archive");
  const caseVisibilityLabel = caseVisibility.resolution.outcome === "company_read"
    ? tr(locale, { ja: "会社メンバーに公開／読み取り専用", zh: "公司成员可见／只读", ko: "회사 멤버 공개／읽기 전용" })
    : undefined;
  const associationDraft = readCaseAssociationDraft(brokerageCase.confirmedDataJson);
  const installedGuaranteeTemplatesPromise = canWriteCase
    ? listTenantGuaranteeTemplateInstalls({ tenantId })
    : Promise.resolve([]);
  const outputStatePromise = installedGuaranteeTemplatesPromise.then(async (installedGuaranteeTemplates) => {
    const installedTemplateIds = new Set(installedGuaranteeTemplates.map((install) => install.templateId));
    const outputTemplateId = installedTemplateIds.has(FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID)
      ? FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID
      : installedGuaranteeTemplates[0]?.templateId;
    const outputTemplate = canWriteCase ? findGuaranteeCompanyTemplate(outputTemplateId) : undefined;
    const outputDraft = outputTemplate
      ? await getGuaranteeApplicationDraft({ userId: user.id, tenantId, caseId: initiallyVisibleCase.id, templateId: outputTemplate.id })
      : null;
    return {
      outputTemplate,
      downloadGate: outputTemplate
        ? evaluateGuaranteeDownloadGate({ brokerageCase: initiallyVisibleCase, template: outputTemplate, draft: outputDraft })
        : null,
    };
  });
  const [reviewItems, fieldRules, outputState, visibleClients, visibleProperties, associatedPartyResults, associatedPropertyResult] = await Promise.all([
    canWriteCase
      ? listExtractionReviewItems({ userId: user.id, tenantId, caseId: id })
      : Promise.resolve([]),
    canWriteCase
      ? listCaseWorkbenchFieldRules(user.id, tenantId)
      : Promise.resolve([]),
    outputStatePromise,
    canWriteCase
      ? listClientsForContext({ context: requestContext, filter: { lifecycleStatus: "active" } })
      : Promise.resolve([]),
    canWriteCase
      ? listPropertiesForContext({ context: requestContext, lifecycleStatus: "active" })
      : Promise.resolve([]),
    Promise.all(associationDraft.parties.map((party) => resolveClientVisibilityForContext({ context: requestContext, clientId: party.partyId }))),
    associationDraft.primaryPropertyId
      ? resolvePropertyVisibilityForContext({ context: requestContext, propertyId: associationDraft.primaryPropertyId })
      : Promise.resolve(null),
  ]);
  const { downloadGate, outputTemplate } = outputState;
  const associationCandidates = visibleClients
    .filter((item) => item.resolution.canWrite)
    .map(({ client }) => ({ id: client.id, name: client.name, searchText: [client.phone, client.email].filter(Boolean).join(" ") }));
  const personPrefillCandidates: CasePersonPrefillCandidate[] = visibleClients
    .filter((item) => item.resolution.canRead)
    .map(({ client }) => ({ id: client.id, name: client.name, phone: client.phone, email: client.email }));
  associatedPartyResults.forEach((result) => {
    if (result.record && result.resolution.canWrite && !associationCandidates.some((candidate) => candidate.id === result.record?.id)) {
      associationCandidates.push({ id: result.record.id, name: result.record.name, searchText: [result.record.phone, result.record.email].filter(Boolean).join(" ") });
    }
  });
  const associationProperties = visibleProperties
    .filter((item) => item.resolution.canWrite)
    .map(({ property }) => ({ id: property.id, name: property.name, address: property.address }));
  if (associatedPropertyResult?.record && !associationProperties.some((property) => property.id === associatedPropertyResult.record?.id)) {
    associationProperties.push({
      id: associatedPropertyResult.record.id,
      name: associatedPropertyResult.record.name,
      address: associatedPropertyResult.record.address,
    });
  }
  const associationParties = associationDraft.parties.flatMap((party, index) => {
    const record = associatedPartyResults[index]?.record;
    return record ? [{ ...party, name: record.name }] : [];
  });
  const personProfiles = Object.fromEntries(
    associatedPartyResults.flatMap((result) => result.record && result.resolution.canWrite ? [[result.record.id, {
      clientId: result.record.id,
      name: result.record.name,
      phone: result.record.phone,
      lineId: result.record.lineId,
      email: result.record.email,
      partyType: extractPartyProfileFromNotes(result.record.notes).type,
      furigana: result.record.furigana,
      birthDate: result.record.birthDate,
      gender: result.record.gender,
      currentPostalCode: result.record.currentPostalCode,
      currentAddress: result.record.currentAddress,
      employerName: result.record.employerName,
      employerAddress: result.record.employerAddress,
      employerPhone: result.record.employerPhone,
      annualIncome: result.record.annualIncome,
      annualIncomeAsOf: result.record.annualIncomeAsOf,
      annualIncomeSource: result.record.annualIncomeSource,
      budgetMin: result.record.budgetMin,
      budgetMax: result.record.budgetMax,
      budgetType: result.record.budgetType,
      preferredArea: result.record.preferredArea,
      firstChoiceArea: result.record.firstChoiceArea,
      secondChoiceArea: result.record.secondChoiceArea,
      purpose: result.record.purpose,
      loanPreApprovalStatus: result.record.loanPreApprovalStatus,
      desiredMoveInPeriod: result.record.desiredMoveInPeriod,
      stage: result.record.stage,
      temperature: result.record.temperature,
      brokerageContractType: result.record.brokerageContractType,
      brokerageContractSignedAt: result.record.brokerageContractSignedAt,
      brokerageContractExpiresAt: result.record.brokerageContractExpiresAt,
      importantMattersExplainedAt: result.record.importantMattersExplainedAt,
      contractDocumentDeliveredAt: result.record.contractDocumentDeliveredAt,
      personalInfoConsentAt: result.record.personalInfoConsentAt,
      amlCheckStatus: result.record.amlCheckStatus,
      nextFollowUpAt: result.record.nextFollowUpAt,
      notes: extractFreeformPartyNote(result.record.notes),
    }]] : []),
  );
  const propertyProfiles = Object.fromEntries(
    [associatedPropertyResult].flatMap((result) => result?.record && result.resolution.canWrite ? [[result.record.id, {
      name: result.record.name,
      area: result.record.area ?? "",
      address: result.record.address ?? "",
      furigana: result.record.furigana ?? "",
      roomNumber: result.record.roomNumber ?? "",
      postalCode: result.record.postalCode ?? "",
      usage: result.record.usage ?? "",
      sizeSqm: result.record.sizeSqm == null ? "" : String(result.record.sizeSqm),
      listingPrice: result.record.listingPrice > 0 ? String(result.record.listingPrice) : "",
      listingRent: result.record.listingRent == null ? "" : String(result.record.listingRent),
      listingCommonFee: result.record.listingCommonFee == null ? "" : String(result.record.listingCommonFee),
      managementFee: result.record.managementFee == null ? "" : String(result.record.managementFee),
      repairFee: result.record.repairFee == null ? "" : String(result.record.repairFee),
      notes: result.record.notes ?? "",
      businessFields: result.record.businessFields ?? {},
      reviewState: result.record.reviewState,
    }]] : []),
  );
  const stableCaseId = brokerageCase.id;
  const objectImportJobId = String(query?.objectImportJob ?? "").trim();
  const objectImportReadiness = await getObjectImportFeatureReadiness();
  const importRuntimeDiagnostics = getImportRuntimeDiagnostics();
  const objectAttachments = await listLinkedObjectAttachments({ requestContext, userId: session.user.id, tenantId, targetType: "case", targetId: brokerageCase.id });
  const objectImportTargets = objectImportReadiness.ready
    ? await listObjectImportTargets({ tenantId, userId: user.id, caseId: brokerageCase.id })
    : [];
  const objectImportTargetForJob = objectImportTargets.find((target) => target.importJobId === objectImportJobId);
  const objectImportNoSupportedFieldsFailed = objectImportTargetForJob?.status === "failed" &&
    (objectImportTargetForJob.errorCode === "object_import_no_supported_fields" || objectImportTargetForJob.errorCode === "object_reader_no_readable_fields");
  const objectImportTargetsForView = [...objectImportTargets].sort((left, right) =>
    Number(right.importJobId === objectImportJobId) - Number(left.importJobId === objectImportJobId) ||
    right.createdAt.getTime() - left.createdAt.getTime() ||
    right.id.localeCompare(left.id),
  );
  const objectImportViews = await Promise.all(objectImportTargetsForView.map(async (target: ObjectImportTargetRecord) => ({
    target,
    fields: await listObjectImportCandidates({ tenantId, userId: user.id, targetId: target.id }) as ObjectImportCandidateRecord[],
  })));
  const objectImportViewForJob = objectImportViews.find((view) => view.target.importJobId === objectImportJobId);
  const objectImportCandidateCountForJob = objectImportViewForJob?.fields.length ?? 0;
  const objectImportStatusFlash = objectImportJobId &&
    (query?.flash === undefined || query.flash === "input_extraction_queued" || query.flash === "object_import_processed") &&
    objectImportTargetForJob
    ? getObjectImportTargetFeedbackMessage(locale, objectImportTargetForJob.status, objectImportCandidateCountForJob)
    : undefined;
  const objectImportFieldBindings: Record<string, { targetId: string; fieldId: string; importJobId: string; expectedVersion: string; observedVersion?: string; expectedCandidateValue: string; candidateValue: string; status: string; sourceEvidence?: string }> = {};
  const applicantPartyId = associationDraft.parties[0]?.partyId;
  for (const view of objectImportViews) {
    const fieldMap = view.target.targetType === "property"
      ? {
          name: "property.name", address: "property.address",
          "property.name": "property.name", "property.furigana": "property.furigana", "property.address": "property.address",
          "property.roomNumber": "property.roomNumber", "property.postalCode": "property.postalCode", "property.usage": "property.usage",
          "lease.contractType": "lease.contractType", "lease.contractStartDate": "lease.contractStartDate", "lease.contractEndDate": "lease.contractEndDate", "lease.moveInDate": "lease.moveInDate",
          "lease.rent": "lease.rent", "lease.commonFee": "lease.commonFee", "lease.parkingFee": "lease.parkingFee", "lease.waterTownFee": "lease.waterTownFee", "lease.otherMonthlyFee": "lease.otherMonthlyFee", "lease.monthlyRentTotal": "lease.monthlyRentTotal",
          "lease.deposit": "lease.deposit", "lease.keyMoney": "lease.keyMoney", "lease.insuranceFee": "lease.insuranceFee", "lease.keyExchangeFee": "lease.keyExchangeFee", "lease.cancellationDeduction": "lease.cancellationDeduction", "lease.initialCostTotal": "lease.initialCostTotal", "lease.paymentMethod": "lease.paymentMethod", "lease.rentPaymentDay": "lease.rentPaymentDay",
        }
      : view.target.targetId === applicantPartyId
        ? { name: "applicant.name", phone: "applicant.phone", email: "applicant.email" }
        : {};
    for (const field of view.fields) {
      const caseFieldKey = fieldMap[field.fieldKey as keyof typeof fieldMap];
      if (!caseFieldKey || !field.candidateValue || ["confirmed", "rejected", "failed"].includes(field.status)) continue;
      const currentObject = view.target.targetType === "property"
        ? associatedPropertyResult?.record?.id === view.target.targetId ? associatedPropertyResult.record : undefined
        : associatedPartyResults.find((result) => result.record?.id === view.target.targetId)?.record;
      objectImportFieldBindings[caseFieldKey] ??= {
        targetId: view.target.id,
        fieldId: field.id,
        importJobId: view.target.importJobId,
        expectedVersion: view.target.targetVersion,
        observedVersion: currentObject ? buildObjectVersionFingerprint(currentObject as unknown as Record<string, unknown>) : undefined,
        expectedCandidateValue: field.candidateValue,
        candidateValue: field.candidateValue,
        status: field.status,
        sourceEvidence: typeof field.provenance.sourceText === "string" && typeof field.provenance.pageNumber === "number"
          ? `p.${field.provenance.pageNumber}: ${field.provenance.sourceText}`
          : undefined,
      };
    }
  }
  if (!canWriteCase) {
    const primaryPartyId = typeof brokerageCase.confirmedDataJson.__primaryPartyId === "string" ? brokerageCase.confirmedDataJson.__primaryPartyId : undefined;
    const primaryPropertyId = brokerageCase.primaryPropertyId || (typeof brokerageCase.confirmedDataJson.__primaryPropertyId === "string" ? brokerageCase.confirmedDataJson.__primaryPropertyId : undefined);
    const [partyVisibility, propertyVisibility] = await Promise.all([
      primaryPartyId ? resolveClientVisibilityForContext({ context: requestContext, clientId: primaryPartyId }) : Promise.resolve(null),
      primaryPropertyId ? resolvePropertyVisibilityForContext({ context: requestContext, propertyId: primaryPropertyId }) : Promise.resolve(null),
    ]);
    const nextConfirmedData = { ...brokerageCase.confirmedDataJson };
    if (!partyVisibility?.record) {
      Object.keys(nextConfirmedData).filter((key) => key === "tenant.name" || key.startsWith("applicant.") || key.startsWith("emergencyContact.") || key.startsWith("coOccupants.") || key.startsWith("guarantor.")).forEach((key) => delete nextConfirmedData[key]);
    }
    if (!propertyVisibility?.record) {
      Object.keys(nextConfirmedData).filter((key) => key.startsWith("property.")).forEach((key) => delete nextConfirmedData[key]);
    }
    delete nextConfirmedData.__primaryPartyId;
    delete nextConfirmedData.__primaryPropertyId;
    brokerageCase = {
      ...brokerageCase,
      caseTitle: tr(locale, { ja: "案件", zh: "案件", ko: "안건" }),
      confirmedDataJson: nextConfirmedData,
    };
  }

  const mergeHistory = getCaseMergeHistory(brokerageCase.confirmedDataJson);
  const latestActiveMerge = getLatestActiveCaseMerge(brokerageCase.confirmedDataJson);
  const reviewByFieldKey = reviewItems.reduce<Map<string, ExtractionReviewItem[]>>((acc, item) => {
    const list = acc.get(item.fieldKey) ?? [];
    list.push(item);
    acc.set(item.fieldKey, list);
    return acc;
  }, new Map());
  const statusMap = readStatusMap(brokerageCase.confirmedDataJson);
  const fieldRuleMap = buildCaseWorkbenchRuleMap(fieldRules);
  const evidenceFieldKeys = new Set(reviewItems.map((item) => item.fieldKey));
  const caseApplicabilityConditions = resolveCaseApplicabilityConditions({
    confirmedData: brokerageCase.confirmedDataJson,
    evidenceFieldKeys,
  });
  const caseProgressSnapshot = getCaseWorkbenchProgressSnapshot({
    confirmedData: brokerageCase.confirmedDataJson,
    reviewItems,
    ruleMap: fieldRuleMap,
  });
  const workbenchFieldGroups = workbenchGroups.map((group) => ({
    ...group,
    fields: group.fields.map(([fieldKey, label]) =>
      buildWorkbenchField({
        fieldKey,
        label,
        confirmedData: brokerageCase.confirmedDataJson,
        statusMap,
        reviewByFieldKey,
        ruleMap: fieldRuleMap,
        conditions: caseApplicabilityConditions,
      }),
    ),
  }));
  // A required field can itself establish that a conditional section applies.
  // Without this exception, an empty broker section is hidden exactly when an
  // installed guarantee template asks the user to fill broker.companyName.
  const outputRequiredWorkbenchFieldKeys = new Set(
    downloadGate?.blockedReasons
      .filter((reason) => reason.code === "required_fields_missing")
      .flatMap((reason) => reason.fields.map((field) => field.fieldKey)) ?? [],
  );
  const allWorkbenchFields = workbenchFieldGroups.flatMap((group) =>
    group.fields.map((field) => ({
      ...field,
      applicable: field.applicable || outputRequiredWorkbenchFieldKeys.has(field.fieldKey),
      groupId: group.id,
      label: `${group.label} / ${field.label}`,
    })),
  );
  const caseAddressField = allWorkbenchFields.find((field) => field.fieldKey === "property.address");
  const renderAssociationPanel = (compact: boolean) => (
    <>
      <CaseAssociationManager
        locale={locale}
        caseId={brokerageCase.id}
        compact={compact}
        readOnly={!canWriteCase}
        initialParties={associationParties}
        initialPrimaryPropertyId={associationDraft.primaryPropertyId}
        savedPrimaryPropertyId={associationDraft.primaryPropertyId}
        candidates={associationCandidates}
        properties={associationProperties}
        saveAction={canWriteCase ? saveCaseAssociationsAction : undefined}
        createPersonAction={canWriteCase ? createClientFormAction : undefined}
        createPropertyAction={canWriteCase ? createPropertyQuickAction : undefined}
        updatePersonAction={canWriteCase ? updateClientProfileInlineAction : undefined}
        updatePropertyAction={canWriteCase && associatedPropertyResult?.resolution.canWrite ? updatePropertyProfileInlineAction : undefined}
        personProfiles={personProfiles}
        propertyProfiles={propertyProfiles}
        objectImportViews={objectImportViews}
        objectImportUploadAction={canWriteCase && objectImportReadiness.ready ? uploadObjectImportAction : undefined}
        objectImportReviewAction={canWriteCase && objectImportReadiness.ready ? reviewObjectImportAction : undefined}
        objectImportUnavailable={!objectImportReadiness.ready}
        caseAttachments={objectAttachments}
        caseAddress={caseAddressField?.value}
        caseAddressConfirmed={caseAddressField?.state === "confirmed" || caseAddressField?.state === "edited"}
      />
      {canWriteCase && objectImportReadiness.ready
        ? objectImportTargets
            .filter((target) =>
              target.importJobId === objectImportJobId &&
              (target.status === "queued" || target.status === "processing"),
            )
            .map((target) => (
              <ExcelImportQueueProcessor
                key={`object-import-process-${target.importJobId}`}
                jobId={target.importJobId}
                locale={locale}
                targetCaseId={stableCaseId}
                statusOnly={target.status === "processing"}
                objectRecoveryHref={`/cases/${encodeURIComponent(stableCaseId)}?objectImportJob=${encodeURIComponent(target.importJobId)}#case-review-desk`}
                successHref={`/cases/${encodeURIComponent(stableCaseId)}?flash=object_import_processed&objectImportJob=${encodeURIComponent(target.importJobId)}#case-review-desk`}
              />
            ))
        : null}
    </>
  );
  const associationPanel = renderAssociationPanel(true);
  const quickAssociationPanel = renderAssociationPanel(false);
  const applicableWorkbenchFields = allWorkbenchFields.filter((field) => field.applicable);
  const dossierTreeNodes = CASE_INFORMATION_TREE.filter((node) => node.id !== "output_draft" && node.id !== "source_evidence") as readonly CaseInformationTreeNode[];
  const dossierTopNodes = dossierTreeNodes.filter((node) => applicableWorkbenchFields.some((field) => fieldMatchesTreeNode(field, node)));
  const requestedTreeNode = getActiveTreeNode(query?.node);
  const requestedTopTreeNode =
    requestedTreeNode && dossierTopNodes.some((node) => node.id === requestedTreeNode.id)
      ? requestedTreeNode
      : requestedTreeNode
        ? dossierTopNodes.find((node) => collectTreeNodeIds(node).includes(requestedTreeNode.id))
        : undefined;
  const defaultTopTreeNode =
    dossierTopNodes.find((node) => getTreeNodeStatus(applicableWorkbenchFields.filter((field) => fieldMatchesTreeNode(field, node))).open > 0) ??
    dossierTopNodes[0];
  const selectedTopTreeNode = requestedTopTreeNode ?? defaultTopTreeNode;
  const selectedChildTreeNodes =
    selectedTopTreeNode?.children?.filter((node) => applicableWorkbenchFields.some((field) => fieldMatchesTreeNode(field, node))) ?? [];
  const requestedChapterNode =
    requestedTreeNode && selectedChildTreeNodes.some((node) => node.id === requestedTreeNode.id) ? requestedTreeNode : undefined;
  const defaultChapterNode =
    selectedChildTreeNodes.find((node) => getTreeNodeStatus(applicableWorkbenchFields.filter((field) => fieldMatchesTreeNode(field, node))).open > 0) ??
    selectedChildTreeNodes[0] ??
    selectedTopTreeNode;
  const selectedChapterNode = requestedChapterNode ?? defaultChapterNode;
  const selectedChapterFields = sortWorkbenchEditFields(
    selectedChapterNode
      ? applicableWorkbenchFields.filter((field) => fieldMatchesTreeNode(field, selectedChapterNode) && fieldShouldShowInSectionReview(field))
      : [],
  );
  const selectedWorkbenchField =
    selectedChapterFields.find((field) => field.fieldKey === query?.field) ??
    selectedChapterFields.find(fieldNeedsAttention) ??
    selectedChapterFields[0];
  const dossierProgressPercent = caseProgressSnapshot.reviewPercent;
  const outputHref = `/output-center?caseId=${encodeURIComponent(brokerageCase.id)}`;
  const overviewSections: CaseOverviewSection[] = dossierTopNodes.map((node) => {
    const childNodes = (node.children ?? []).filter((child) => applicableWorkbenchFields.some((field) => fieldMatchesTreeNode(field, child)));
    const effectiveChildren = childNodes.length > 0 ? childNodes : [node];
    return {
      id: `case-section-${node.id}`,
      label: localizeCaseOverviewTreeLabel(locale, node.label),
      children: effectiveChildren.map((child) => ({
        id: `${node.id}-${child.id}`,
        label: localizeCaseOverviewTreeLabel(locale, child.label),
        fields: applicableWorkbenchFields
          .filter((field) => fieldMatchesTreeNode(field, child))
          .map((field) => ({
            fieldKey: field.fieldKey,
            label: getCaseOverviewFieldLabel(locale, field),
            value: field.value,
            displayValue: getWorkbenchFieldDisplayValue(field),
            required: field.required,
            state: field.state,
            importance: field.importance,
            applicable: field.applicable,
            issueLabel: fieldNeedsAttention(field) ? getWorkbenchFieldIssueLabel(locale, field) : undefined,
            treePath: field.treePath.map((path) => localizeCaseOverviewTreeLabel(locale, path)),
            sourceLabel: field.sourceLabel,
            evidenceItems: field.evidenceItems,
            inputSpec: field.inputSpec,
          })),
      })),
    };
  }).filter((section) => section.children.some((child) => child.fields.length > 0));
  const overviewIssueCount = applicableWorkbenchFields.filter(fieldNeedsAttention).length;
  const overviewFieldList = overviewSections.flatMap((section) => section.children.flatMap((child) => child.fields));
  const applicantPrefillValues = Object.fromEntries(
    CASE_PERSON_PREFILL_FIELDS.map(({ fieldKey }) => [fieldKey, getCaseFieldValue(brokerageCase.confirmedDataJson, fieldKey)]),
  ) as Record<(typeof CASE_PERSON_PREFILL_FIELDS)[number]["fieldKey"], string>;
  const overviewArchiveGroups = [
    {
      id: "property-and-lease",
      label: tr(locale, { ja: "物件・賃貸条件", zh: "房屋与租赁条件", ko: "물건·임대 조건" }),
      children: [{ id: "property-and-lease", label: tr(locale, { ja: "物件・賃貸条件", zh: "房屋与租赁条件", ko: "물건·임대 조건" }), match: (key: string) => key.startsWith("property.") || key.startsWith("lease.") }],
    },
    {
      id: "people",
      label: tr(locale, { ja: "関係者", zh: "相关人员", ko: "관계자" }),
      children: [
        { id: "applicant", label: tr(locale, { ja: "申込者・賃借人", zh: "申请人／承租人", ko: "신청자·임차인" }), match: (key: string) => key.startsWith("applicant.") },
        { id: "co-occupants", label: tr(locale, { ja: "同居人・入居者", zh: "同住人／入住者", ko: "동거인·입주자" }), match: (key: string) => key.startsWith("coOccupants.") },
        { id: "emergency-contact", label: tr(locale, { ja: "緊急連絡先", zh: "紧急联系人", ko: "긴급 연락처" }), match: (key: string) => key.startsWith("emergencyContact.") },
        { id: "guarantor", label: tr(locale, { ja: "連帯保証人", zh: "连带保证人", ko: "연대 보증인" }), match: (key: string) => key.startsWith("guarantor.") },
      ],
    },
    {
      id: "companies",
      label: tr(locale, { ja: "関係会社", zh: "相关公司", ko: "관계 회사" }),
      children: [
        { id: "broker", label: tr(locale, { ja: "協定会社・取扱店", zh: "合作公司／经办门店", ko: "제휴 회사·취급점" }), match: (key: string) => key.startsWith("broker.") },
        { id: "management", label: tr(locale, { ja: "管理会社", zh: "管理公司", ko: "관리 회사" }), match: (key: string) => key.startsWith("management.") },
        { id: "landlord", label: tr(locale, { ja: "貸主", zh: "出租人", ko: "임대인" }), match: (key: string) => key.startsWith("landlord.") },
        { id: "guarantee", label: tr(locale, { ja: "保証会社", zh: "保证公司", ko: "보증 회사" }), match: (key: string) => key.startsWith("guaranteeCompany.") || key.startsWith("guarantee.") },
      ],
    },
  ];
  const groupedOverviewSections: CaseOverviewSection[] = overviewArchiveGroups
    .map((group) => ({
      id: `archive-${group.id}`,
      label: group.label,
      collapsible: group.id === "property-and-lease" || group.id === "people",
      children: group.children
        .map((child) => ({
          id: child.id,
          label: child.label,
          collapsible: group.id === "people",
          fields: overviewFieldList.filter((field) => child.match(field.fieldKey)),
        }))
        .filter((child) => child.fields.length > 0),
    }))
    .filter((section) => section.children.length > 0);
  const groupedFieldKeys = new Set(groupedOverviewSections.flatMap((section) => section.children.flatMap((child) => child.fields.map((field) => field.fieldKey))));
  const remainingOverviewFields = overviewFieldList.filter((field) => !groupedFieldKeys.has(field.fieldKey));
  if (remainingOverviewFields.length > 0) groupedOverviewSections.push({
    id: "archive-other",
    label: tr(locale, { ja: "その他の案件情報", zh: "其他案件信息", ko: "기타 안건 정보" }),
    children: [{ id: "other", label: tr(locale, { ja: "その他", zh: "其他", ko: "기타" }), fields: remainingOverviewFields }],
  });
  const applicantPersonInfo = canWriteCase ? (
    <CaseExistingPersonInfo
      caseId={brokerageCase.id}
      locale={locale}
      candidates={personPrefillCandidates}
      currentValues={applicantPrefillValues}
      action={readExistingCasePersonInfoAction}
    />
  ) : undefined;
  const outputBlockers: CaseOverviewOutputBlocker[] = downloadGate?.blockedReasons.map((reason) => ({
    code: reason.code,
    count: reason.count,
    label: getOutputBlockerLabel(locale, reason.code),
    message: getOutputBlockerMessage(locale, reason.code),
    fields: reason.fields.map((field) => ({
      fieldKey: field.fieldKey,
      label: getBusinessFieldLabel(locale, field.fieldKey),
      actionUrl: field.actionUrl,
    })),
  })) ?? [];
  const overviewHasOutputTemplate = Boolean(outputTemplate);
  const overviewDownloadHref = outputTemplate
    ? `/api/guarantee-applications/${encodeURIComponent(outputTemplate.id)}/download?caseId=${encodeURIComponent(brokerageCase.id)}`
    : null;
  const caseWorkbenchHref = (options?: { node?: string; field?: string; hash?: string }) => {
    const params = new URLSearchParams();
    params.set("view", "quick");
    if (options?.node) params.set("node", options.node);
    if (options?.field) params.set("field", options.field);
    const queryString = params.toString();
    return `/cases/${brokerageCase.id}${queryString ? `?${queryString}` : ""}${options?.hash ? `#${options.hash}` : ""}`;
  };
  const applicantSummary = readText(brokerageCase.confirmedDataJson, "applicant.name") || readText(brokerageCase.confirmedDataJson, "tenant.name") || "-";
  const propertySummary =
    [readText(brokerageCase.confirmedDataJson, "property.name"), readText(brokerageCase.confirmedDataJson, "property.roomNumber")]
      .filter(Boolean)
      .join(" ") || "-";
  const guaranteeCompanySummary =
    readText(brokerageCase.confirmedDataJson, "guaranteeCompany.name") ||
    readText(brokerageCase.confirmedDataJson, "guarantee.companyName") ||
    tr(locale, { ja: "未選択", zh: "未选择", ko: "미선택" });
  const currentHandlerSummary =
    canWriteCase
      ? readText(brokerageCase.confirmedDataJson, "__assigneeName") || tr(locale, { ja: "現在の担当者", zh: "当前负责人", ko: "현재 담당자" })
      : tr(locale, { ja: "担当者", zh: "当前负责人", ko: "현재 담당자" });
  const invalidFieldKey = String(query?.field ?? "").trim();
  const flashMessage = objectImportNoSupportedFieldsFailed
    ? tr(locale, {
        ja: "入力可能な対応項目を読み取れませんでした。案件資料は更新されていません。対応する資料を選び直してください。",
        zh: "未能读取可填写的受支持内容，案件资料未更新。请重新选择受支持的资料。",
        ko: "입력 가능한 지원 항목을 읽지 못했습니다. 안건 자료는 업데이트되지 않았습니다. 지원되는 자료를 다시 선택해 주세요.",
      })
    : query?.flash === "object_import_review_conflict"
      ? tr(locale, {
          ja: "資料が別の画面で更新されました。案件ページを再読み込みして現在の資料と候補をもう一度確認してください。今回の変更は保存されておらず、確認時も最新バージョンを検証します。",
          zh: "资料已在其他页面更新，请刷新案件页面，重新核对当前资料和候选；本次修改未保存，确认时仍会校验最新版本。",
          ko: "자료가 다른 화면에서 업데이트되었습니다. 안건 페이지를 새로 고쳐 현재 자료와 후보를 다시 확인해 주세요. 이번 변경 사항은 저장되지 않았으며 확인 시에도 최신 버전을 검증합니다.",
        })
    : query?.flash === "object_import_rejected"
      ? tr(locale, {
          ja: "資料候補を棄却しました。案件資料は変更されていません。",
          zh: "已拒绝资料候选，案件资料未更改。",
          ko: "자료 후보를 거부했으며 안건 자료는 변경되지 않았습니다.",
        })
    : query?.flash === "object_import_review_rebased"
      ? tr(locale, {
          ja: "最新の物件資料を読み直しました。現在値と既存の資料候補をもう一度確認してから確定してください。まだ保存していません。",
          zh: "已重新读取最新物件资料。请再次核对当前值和原有资料候选后确认；目前尚未保存。",
          ko: "최신 매물 자료를 다시 읽었습니다. 현재 값과 기존 자료 후보를 다시 확인한 뒤 확정해 주세요. 아직 저장되지 않았습니다.",
        })
      : query?.flash === "object_import_review_already_reviewed"
        ? tr(locale, {
            ja: "この候補は別の画面ですでに確認済みです。案件を再読み込みして確定済みの値を確認してください。今回の変更は保存されていません。",
            zh: "该候选已在其他页面处理完成，请刷新案件查看已确认值。本次修改未保存。",
            ko: "이 후보는 다른 화면에서 이미 처리되었습니다. 안건을 새로 고쳐 확정된 값을 확인해 주세요. 이번 변경 사항은 저장되지 않았습니다.",
          })
        : query?.flash === "object_import_review_invalid_value"
          ? tr(locale, {
              ja: "入力値を確認してください。今回の変更は保存されていません。候補を修正して再確認できます。",
              zh: "请检查输入值。本次修改未保存；修正候选后可以再次确认。",
              ko: "입력값을 확인해 주세요. 이번 변경 사항은 저장되지 않았으며 후보를 수정한 뒤 다시 확인할 수 있습니다.",
            })
        : query?.flash === "case_upload_preview_audit_failed"
          ? tr(locale, {
              ja: "原本資料と確認済みの読み取り結果は保存しましたが、読み取り確認の監査記録を保存できませんでした。原本と案件項目を確認し、管理者へ連絡してください。",
              zh: "原始资料和已确认的读取结果已保存，但读取确认审计记录未能保存。请核对原件和案件字段，并联系管理员。",
              ko: "원본 자료와 확인된 읽기 결과는 저장했지만 읽기 확인 감사 기록을 저장하지 못했습니다. 원본과 안건 항목을 확인하고 관리자에게 문의해 주세요.",
            })
        : query?.flash === "case_upload_archived_preview"
          ? tr(locale, {
              ja: "原本資料を案件に保存し、確認した読み取り結果を案件項目へ反映しました。未確認の候補は反映していません。",
              zh: "原始资料已保存到案件，已确认的读取结果已写入案件字段；未确认的候选没有写入。",
              ko: "원본 자료를 안건에 저장하고 확인한 읽기 결과를 안건 항목에 반영했습니다. 확인하지 않은 후보는 반영하지 않았습니다.",
            })
        : query?.flash === "case_upload_archived_limited"
          ? tr(locale, {
              ja: "原本資料は案件に保存しましたが、読み取りは完了していません。案件項目と原本を確認し、未読の資料は資料追加欄から再送してください。",
              zh: "原始资料已保存到案件，但读取未全部完成。请核对案件字段和原文件，并通过补传入口重新发送未读资料。",
              ko: "원본 자료는 안건에 저장했지만 읽기가 모두 완료되지 않았습니다. 안건 항목과 원본을 확인하고 읽지 못한 자료는 보완 입구에서 다시 보내 주세요.",
            })
        : query?.flash === "case_upload_archive_failed"
          ? tr(locale, {
              ja: "原本資料を案件に保存できませんでした。案件の資料追加欄から、原本を選び直してください。",
              zh: "原始资料未能保存到案件。请通过案件资料补传入口重新选择原件。",
              ko: "원본 자료를 안건에 저장하지 못했습니다. 안건 자료 보완 입구에서 원본을 다시 선택해 주세요.",
            })
        : query?.flash === "case_upload_archive_partial"
          ? tr(locale, {
              ja: "一部の原本資料だけ案件に保存しました。案件の資料追加欄から未保存の資料を選んでください。",
              zh: "只有部分原始资料保存到了案件。请通过案件资料补传入口选择未保存的原件。",
              ko: "일부 원본 자료만 안건에 저장했습니다. 안건 자료 보완 입구에서 저장되지 않은 자료를 선택해 주세요.",
            })
        : query?.flash === "case_upload_archived"
          ? tr(locale, {
              ja: "原本資料を案件に保存しました。",
              zh: "原始资料已保存到案件。",
              ko: "원본 자료를 안건에 저장했습니다.",
            })
    : objectImportStatusFlash
      ? objectImportStatusFlash
      : query?.flash === "extraction_review_saved"
      ? tr(locale, {
          ja: "確認結果を案件に保存しました。必要な項目を続けて整理できます。",
          zh: "核对结果已保存到案件。可以继续整理需要的项目。",
          ko: "확인 결과를 안건에 저장했습니다. 필요한 항목을 계속 정리할 수 있습니다.",
        })
      : query?.flash === "blank_case_created"
        ? tr(locale, {
            ja: "空の案件を作成しました。必要な項目から入力できます。",
            zh: "空案件已创建。可以从需要的项目开始填写。",
            ko: "빈 안건을 만들었습니다. 필요한 항목부터 입력할 수 있습니다.",
          })
        : query?.flash === "case_associations_updated"
          ? tr(locale, {
              ja: "案件の関連資料を更新しました。",
              zh: "案件关联资料已更新。",
              ko: "안건 연결 자료를 업데이트했습니다.",
            })
      : query?.flash === "case_workbench_saved"
        ? tr(locale, {
            ja: "情報整理を保存しました。",
            zh: "信息整理已保存。",
            ko: "정보 정리를 저장했습니다.",
          })
        : query?.flash === "case_person_prefilled"
          ? tr(locale, {
              ja: "登録済みの関係者情報を申込者欄へ読み込みました。",
              zh: "已将已有的人物资料读取到申请人字段。",
              ko: "기존 인물 정보를 신청자 항목으로 읽어왔습니다.",
            })
          : query?.flash === "case_person_prefill_noop"
            ? tr(locale, {
                ja: "既存値を変更せず、読み込める空欄はありませんでした。",
                zh: "未修改现有值，没有可读取的空白字段。",
                ko: "기존 값은 변경하지 않았으며 읽을 빈 항목이 없습니다.",
              })
        : query?.flash === "object_import_processed"
          ? tr(locale, {
              ja: "資料の読み取りが完了しました。候補項目を案件の入力欄で確認できます。",
              zh: "资料读取完成，可在案件输入栏确认候选项目。",
              ko: "자료 읽기가 완료되었습니다. 안건 입력란에서 후보 항목을 확인할 수 있습니다.",
            })
        : query?.flash === "case_field_invalid"
          ? invalidFieldKey.endsWith(".email")
            ? tr(locale, {
                ja: "有効なメールアドレスを入力してください。変更は保存されていません。",
                zh: "请输入有效的邮箱地址，修改未保存。",
                ko: "유효한 이메일 주소를 입력해 주세요. 변경 사항은 저장되지 않았습니다.",
              })
            : invalidFieldKey.endsWith(".phone") || invalidFieldKey.includes("Phone") || invalidFieldKey.includes("phone") || invalidFieldKey.endsWith(".fax") || invalidFieldKey.endsWith("Fax")
              ? tr(locale, {
                  ja: "有効な日本の携帯電話または市外局番付きの固定電話を入力してください。変更は保存されていません。",
                  zh: "请输入有效的日本手机或带区号座机号码，修改未保存。",
                  ko: "유효한 일본 휴대전화 또는 지역번호가 있는 유선전화를 입력해 주세요. 변경 사항은 저장되지 않았습니다.",
                })
              : tr(locale, {
                  ja: "郵便番号は7桁で入力してください。変更は保存されていません。",
                  zh: "日本邮政编码必须为7位数字，修改未保存。",
                  ko: "일본 우편번호는 7자리여야 하며 변경 사항은 저장되지 않았습니다.",
                })
          : query?.flash === "case_required_field_missing"
            ? tr(locale, {
                ja: `必須項目「${getBusinessFieldLabel(locale, invalidFieldKey)}」を入力してください。変更は保存されていません。`,
                zh: `请填写必填项“${getBusinessFieldLabel(locale, invalidFieldKey)}”。修改未保存。`,
                ko: `필수 항목 "${getBusinessFieldLabel(locale, invalidFieldKey)}"을(를) 입력해 주세요. 변경 사항은 저장되지 않았습니다.`,
              })
          : query?.flash === "case_applicability_saved"
            ? tr(locale, {
                ja: "保存しました。",
                zh: "设置已保存。",
                ko: "저장했습니다.",
              })
          : query?.flash === "case_source_merged"
            ? tr(locale, {
                ja: "資料を既存案件へ追加しました。合併履歴から確認・分離できます。",
                zh: "资料已追加到既有案件。可在合并历史中确认或拆分回退。",
                ko: "자료를 기존 안건에 추가했습니다. 합병 이력에서 확인하거나 분리할 수 있습니다.",
              })
            : query?.flash === "object_attachment_uploaded"
              ? tr(locale, {
                  ja: "添付資料を追加しました。",
                  zh: "附件已添加。",
                  ko: "첨부 자료를 추가했습니다.",
                })
            : query?.flash === "case_merge_rolled_back"
              ? tr(locale, {
                  ja: "最新の合併を分離して戻しました。分離した資料は別案件として残っています。",
                  zh: "已将最新合并拆分回退；拆出的资料已作为独立案件保留。",
                  ko: "최신 합병을 분리해 되돌렸습니다. 분리한 자료는 별도 안건으로 남아 있습니다.",
                })
              : query?.flash === "excel_upload_missing"
                ? tr(locale, {
                    ja: "Excel ファイルを選択してください。",
                    zh: "请选择 Excel 文件。",
                    ko: "Excel 파일을 선택해 주세요.",
                  })
                : query?.flash === "excel_upload_type"
                  ? tr(locale, {
                      ja: ".xlsx ファイルを選択してください。",
                      zh: "请选择 .xlsx 文件。",
                      ko: ".xlsx 파일을 선택해 주세요.",
                    })
                  : query?.flash === "excel_upload_read_failed"
                    ? tr(locale, {
                        ja: "Excel ファイルを読み取れませんでした。ファイル形式を確認してください。",
                        zh: "无法读取 Excel 文件，请确认文件格式。",
                        ko: "Excel 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요.",
                      })
	                : query?.flash === "excel_upload_empty"
	                  ? tr(locale, {
	                      ja: "Excel 内に読み取れるデータがありません。",
	                      zh: "Excel 内没有可读取的数据。",
	                      ko: "Excel 안에 읽을 수 있는 데이터가 없습니다.",
	                    })
	                  : query?.flash === "identity_upload_missing"
	                    ? tr(locale, {
	                        ja: "本人資料ファイルを選択してください。",
	                        zh: "请选择本人资料文件。",
	                        ko: "본인 자료 파일을 선택해 주세요.",
	                      })
	                    : query?.flash === "identity_upload_too_many"
	                      ? tr(locale, {
	                          ja: "本人資料は一度に6件まで選択できます。",
	                          zh: "本人资料一次最多选择6个文件。",
	                          ko: "본인 자료는 한 번에 6개까지 선택할 수 있습니다.",
	                        })
	                      : query?.flash === "identity_upload_too_large"
	                        ? tr(locale, {
	                            ja: "1ファイル25MB以下にしてください。",
	                            zh: "单个文件请控制在25MB以内。",
	                            ko: "파일 1개는 25MB 이하로 선택해 주세요.",
	                          })
	                        : query?.flash === "identity_upload_total_too_large"
	                          ? tr(locale, {
	                              ja: "ファイル合計を60MB以下にしてください。",
	                              zh: "文件合计请控制在60MB以内。",
	                              ko: "전체 파일 합계는 60MB 이하로 선택해 주세요.",
	                            })
	                          : query?.flash === "identity_upload_type"
	                            ? tr(locale, {
	                                ja: "PDF または画像ファイルを選択してください。",
	                                zh: "请选择 PDF 或图片文件。",
	                                ko: "PDF 또는 이미지 파일을 선택해 주세요.",
	                              })
	                            : query?.flash === "import_service_unavailable"
	                              ? tr(locale, {
	                                  ja: "資料読み取りサービスを利用できません。今回の資料は保存されておらず、読み取りも開始していません。管理者に対応を依頼してください。",
	                                  zh: "资料读取服务暂不可用，本次资料未保存，也未开始读取。请联系管理员处理。",
	                                  ko: "자료 읽기 서비스를 이용할 수 없습니다. 이번 자료는 저장되지 않았고 읽기도 시작되지 않았습니다. 관리자에게 처리를 요청해 주세요.",
	                                })
	              : undefined;
  const flashTone =
    objectImportNoSupportedFieldsFailed || query?.flash === "object_import_review_conflict" || query?.flash === "object_import_review_already_reviewed" || query?.flash === "object_import_review_invalid_value" || query?.flash === "case_upload_archived_limited" || query?.flash === "case_upload_preview_audit_failed" || query?.flash === "case_upload_archive_failed" || query?.flash === "case_upload_archive_partial" || query?.flash?.startsWith("excel_upload_") || query?.flash?.startsWith("identity_upload_") || query?.flash === "import_service_unavailable" || query?.flash === "case_required_field_missing" || query?.flash === "case_field_invalid" ? "error" : undefined;
  const archiveRecoveryAction = query?.flash === "case_upload_archive_failed" || query?.flash === "case_upload_archive_partial" || query?.flash === "case_upload_archived_limited"
    ? {
        href: `/import-center?flow=case&targetCaseId=${encodeURIComponent(brokerageCase.id)}#source-upload`,
        label: tr(locale, { ja: "資料追加欄を開く", zh: "打开案件资料补传入口", ko: "안건 자료 보완 입구 열기" }),
      }
    : undefined;
  const activeView = query?.view === "quick" || query?.view === "overview"
    ? query.view
    : downloadGate && downloadGate.blockedReasons.length > 0
      ? "quick"
      : "overview";
  const calendarAnchor = calendarModuleState === "enabled"
    ? <Link href="#calendar-record-panel" className="inline-flex w-fit items-center rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-black text-blue-800 underline-offset-4 hover:bg-blue-100 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">{tr(locale, { ja: "予定・対応履歴", zh: "预约与处理历史", ko: "일정·처리 이력" })}</Link>
    : null;
  const parsedScrollTop = query?.scrollTop ? Number(query.scrollTop) : Number.NaN;
  const initialScrollTop = Number.isSafeInteger(parsedScrollTop) && parsedScrollTop >= 0 ? parsedScrollTop : undefined;
  const initialFieldKey = query?.field && allWorkbenchFields.some((field) => field.fieldKey === query.field) ? query.field : undefined;
  const renderQuickFieldRows = (fields: WorkbenchField[], returnNode: string) => fields.map((field) => {
    const selected = selectedWorkbenchField?.fieldKey === field.fieldKey;
    const objectImportBinding = objectImportFieldBindings[field.fieldKey];
    const preserveExistingObjectValue = Boolean(objectImportBinding && field.value.trim());
    const candidateValue = objectImportBinding && !preserveExistingObjectValue ? objectImportBinding.candidateValue : field.value;
    const canRefreshObjectImport = query?.flash === "object_import_review_conflict" &&
      invalidFieldKey === field.fieldKey &&
      objectImportBinding?.importJobId === objectImportJobId &&
      Boolean(objectImportBinding?.observedVersion);
    const objectImportMessage = objectImportBinding
      ? preserveExistingObjectValue
        ? tr(locale, { ja: `既存値を優先。候補「${objectImportBinding.candidateValue}」は確認待ち`, zh: `已有值优先；候选「${objectImportBinding.candidateValue}」待核对`, ko: `기존 값을 우선합니다. 후보「${objectImportBinding.candidateValue}」는 확인 대기` })
        : objectImportBinding.status === "conflict"
          ? tr(locale, { ja: "資料間で不一致があります。内容を確認して保存してください", zh: "资料存在冲突，请核对后保存", ko: "자료가 서로 다릅니다. 확인 후 저장하세요" })
          : objectImportBinding.status === "low_confidence"
            ? tr(locale, { ja: "根拠が弱いため、確認前に出典を確認してください", zh: "来源清晰度不足，确认前请核对", ko: "근거가 약하므로 확인 전에 출처를 확인하세요" })
            : tr(locale, { ja: "資料候補。確認すると保存します", zh: "资料候选，确认后写入", ko: "자료 후보입니다. 확인하면 저장합니다" })
      : undefined;
    const objectImportReviewJson = objectImportBinding
      ? JSON.stringify({ ...objectImportBinding, preserveExisting: preserveExistingObjectValue, caseFieldKey: field.fieldKey })
      : undefined;
    const serverConfirmed = field.serverConfirmed && !objectImportBinding;
    return (
      <CaseWorkbenchFieldRow
        key={field.fieldKey}
        rowKey={`${field.fieldKey}-${serverConfirmed ? "confirmed" : "unconfirmed"}-${brokerageCase.updatedAt.toISOString()}`}
        action={saveCaseWorkbenchAction}
        refreshAction={refreshObjectImportReviewAction}
        caseId={brokerageCase.id}
        fieldKey={field.fieldKey}
        candidateValue={candidateValue}
        returnNode={returnNode}
        label={getCaseOverviewFieldLabel(locale, field)}
        path={getCaseOverviewFieldPath(locale, field)}
        inputLabel={getCaseAddressDisplayLabel(locale, field) ?? field.label}
        inputSpec={field.inputSpec}
        locale={locale}
        tone={fieldNeedsAttention(field) || Boolean(objectImportBinding?.status === "low_confidence" || objectImportBinding?.status === "conflict") ? "attention" : "default"}
        issueLabel={fieldNeedsAttention(field) ? getWorkbenchFieldIssueLabel(locale, field) : undefined}
        selected={selected}
        serverConfirmed={serverConfirmed}
        required={field.required}
        editLabel={tr(locale, { ja: "変更", zh: "修改", ko: "수정" })}
        editButtonAriaLabel={locale === "zh" ? `修改：${getCaseOverviewFieldLabel(locale, field)}` : locale === "ko" ? `${getCaseOverviewFieldLabel(locale, field)} 수정` : `${getCaseOverviewFieldLabel(locale, field)}を変更`}
        saveLabel={tr(locale, { ja: "確認", zh: "确认", ko: "확인" })}
        savingLabel={tr(locale, { ja: "保存中", zh: "保存中", ko: "저장 중" })}
        saveButtonAriaLabel={getCaseWorkbenchSaveAriaLabel(locale, getCaseOverviewFieldLabel(locale, field))}
        objectImportBinding={objectImportBinding}
        objectImportMessage={objectImportBinding?.sourceEvidence ? `${objectImportMessage ?? ""}（${objectImportBinding.sourceEvidence}）` : objectImportMessage}
        objectImportReviewJson={objectImportReviewJson}
        canRefreshObjectImport={canRefreshObjectImport}
      />
    );
  });

  if (!canWriteCase) {
    return (
      <div
        className="space-y-6"
        data-import-processing-mode={importRuntimeDiagnostics.processingMode}
        data-import-required-capability={importRuntimeDiagnostics.requiredCapability}
        data-import-required-capability-status={importRuntimeDiagnostics.requiredCapabilityStatus}
        data-import-deployment-version={importRuntimeDiagnostics.deploymentVersion}
      >
        <CaseOverview
          key={`case-overview-${query?.flash ?? "initial"}-${initialFieldKey ?? "none"}`}
          caseId={brokerageCase.id}
          caseTitle={brokerageCase.caseTitle}
          caseTypeLabel={caseTypeLabel}
          applicantSummary={applicantSummary}
          propertySummary={propertySummary}
          guaranteeCompanySummary={guaranteeCompanySummary}
          currentHandlerSummary={currentHandlerSummary}
          sections={groupedOverviewSections}
          locale={locale}
          issueCount={overviewIssueCount}
          outputHref=""
          downloadHref={null}
          dataVersion={brokerageCase.updatedAt.toISOString()}
          outputBlockers={[]}
          hasOutputTemplate={false}
          saveAction={saveCaseWorkbenchAction}
          readOnly
          showViewSwitch={canWriteCase}
          sourceNavigation={sourceNavigation}
          sourcePropertyContext={sourcePropertyContext}
          associationPanel={associationPanel}
          applicantPersonInfo={applicantPersonInfo}
          visibilityLabel={caseVisibilityLabel}
          flash={<PageFlashBanner message={flashMessage} tone={flashTone} action={archiveRecoveryAction} />}
          calendarAnchor={calendarAnchor}
        />
        <CalendarRecordPanel locale={locale} moduleState={calendarModuleState} scope={{ caseId: brokerageCase.id }} sourceHref={`/calendar?create=1&caseId=${encodeURIComponent(brokerageCase.id)}`} />
      </div>
    );
  }

  if (activeView === "overview") {
    return (
      <div
        className="space-y-6"
        data-import-processing-mode={importRuntimeDiagnostics.processingMode}
        data-import-required-capability={importRuntimeDiagnostics.requiredCapability}
        data-import-required-capability-status={importRuntimeDiagnostics.requiredCapabilityStatus}
        data-import-deployment-version={importRuntimeDiagnostics.deploymentVersion}
      >
        <CaseOverview
          key={`case-overview-${query?.flash ?? "initial"}-${query?.edit ?? "0"}-${initialFieldKey ?? "none"}-${brokerageCase.updatedAt.toISOString()}`}
          caseId={brokerageCase.id}
          caseTitle={brokerageCase.caseTitle}
          caseTypeLabel={caseTypeLabel}
          applicantSummary={applicantSummary}
          propertySummary={propertySummary}
          guaranteeCompanySummary={guaranteeCompanySummary}
          currentHandlerSummary={currentHandlerSummary}
          sections={groupedOverviewSections}
          locale={locale}
          issueCount={overviewIssueCount}
          outputHref={outputHref}
          downloadHref={overviewDownloadHref}
          dataVersion={brokerageCase.updatedAt.toISOString()}
          outputBlockers={outputBlockers}
          hasOutputTemplate={overviewHasOutputTemplate}
          saveAction={saveCaseWorkbenchAction}
          showViewSwitch={canWriteCase}
          sourceNavigation={sourceNavigation}
          sourcePropertyContext={sourcePropertyContext}
          viewContext={{ field: initialFieldKey, scrollTop: initialScrollTop }}
          associationPanel={associationPanel}
          applicantPersonInfo={applicantPersonInfo}
          flash={<PageFlashBanner message={flashMessage} tone={flashTone} action={archiveRecoveryAction} />}
          calendarAnchor={calendarAnchor}
          initialFieldKey={initialFieldKey}
          initialScrollTop={initialScrollTop}
          resumeGroupEditing={Boolean(initialFieldKey && (["case_required_field_missing", "case_field_invalid"].includes(query?.flash ?? "") || (query?.flash === "case_workbench_saved" && query?.edit === "1")))}
          resumeSavedReadOnly={Boolean(initialFieldKey && query?.flash === "case_workbench_saved" && query?.edit !== "1")}
        />
        <CalendarRecordPanel locale={locale} moduleState={calendarModuleState} scope={{ caseId: brokerageCase.id }} sourceHref={`/calendar?create=1&caseId=${encodeURIComponent(brokerageCase.id)}`} />
      </div>
    );
  }

  return (
    <CaseDensityWorkspace className="flex min-w-0 flex-col gap-6">
      <DisclosureControls locale={locale} files={objectAttachments} />
      <ObjectPageShell
        data-import-processing-mode={importRuntimeDiagnostics.processingMode}
        data-import-required-capability={importRuntimeDiagnostics.requiredCapability}
        data-import-required-capability-status={importRuntimeDiagnostics.requiredCapabilityStatus}
        data-import-deployment-version={importRuntimeDiagnostics.deploymentVersion}
        header={
          <CaseIdentityHeader
            caseId={brokerageCase.id}
            caseTitle={brokerageCase.caseTitle}
            caseTypeLabel={caseTypeLabel}
            applicantSummary={applicantSummary}
            propertySummary={propertySummary}
            guaranteeCompanySummary={guaranteeCompanySummary}
            currentHandlerSummary={currentHandlerSummary}
            locale={locale}
            activeView="quick"
            showViewSwitch={canWriteCase}
            sourceNavigation={sourceNavigation}
            sourcePropertyContext={sourcePropertyContext}
            viewContext={{ field: initialFieldKey, scrollTop: initialScrollTop }}
            issueCount={overviewIssueCount}
            calendarAnchor={calendarAnchor}
            actions={
              <>
                {canArchiveCase ? <span className="hidden sm:inline-flex">
                  <ArchiveRecordButton
                    entityType="case"
                    entityId={brokerageCase.id}
                    recordLabel={brokerageCase.caseTitle}
                    status={brokerageCase.lifecycleStatus ?? "active"}
                    locale={locale}
                    returnTo={caseArchiveReturnTo}
                    returnStateScope={"organize"}
                    returnFocusKey={`case:${brokerageCase.id}`}
                    preserveExistingReturnState={true}
                    tableLink
                  />
                </span> : null}
              </>
            }
          />
        }
        feedback={<PageFlashBanner message={flashMessage} tone={flashTone} action={archiveRecoveryAction} />}
      >
        {quickAssociationPanel}
        <CalendarRecordPanel locale={locale} moduleState={calendarModuleState} scope={{ caseId: brokerageCase.id }} sourceHref={`/calendar?create=1&caseId=${encodeURIComponent(brokerageCase.id)}`} />

        {selectedWorkbenchField ? (
          <section className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 sm:hidden" aria-label={tr(locale, { ja: "次の対応項目", zh: "下一项任务", ko: "다음 처리 항목" })}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-black text-amber-900">{tr(locale, { ja: "次の対応項目", zh: "下一项任务", ko: "다음 처리 항목" })}</p>
                <CaseFieldValue label={getCaseOverviewFieldLabel(locale, selectedWorkbenchField)} value={getWorkbenchFieldDisplayValue(selectedWorkbenchField)} />
                <CaseFieldState issueLabel={fieldNeedsAttention(selectedWorkbenchField) ? getWorkbenchFieldIssueLabel(locale, selectedWorkbenchField) : undefined} />
              </div>
              <Link href={caseWorkbenchHref({ node: selectedChapterNode?.id, field: selectedWorkbenchField.fieldKey })} scroll={false} className="shrink-0 rounded-lg bg-slate-950 px-3 py-2 text-xs font-black text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
                {getWorkbenchFieldActionLabel(locale, selectedWorkbenchField)}
              </Link>
            </div>
          </section>
        ) : null}

        <section id="case-review-desk" className="scroll-mt-24 rounded-xl border border-slate-200 bg-white">
          <p className={quickStyles.keyboardHint}>{tr(locale, { ja: "Enter で確認・保存。複数行は Ctrl / ⌘ + Enter。選択肢は選んだ後に Enter。", zh: "回车确认并保存；多行文本用 Ctrl / ⌘ + 回车；下拉选项选定后再按回车。", ko: "Enter로 확인·저장. 여러 줄은 Ctrl / ⌘ + Enter. 선택 항목은 선택 후 Enter." })}</p>
          <div className="border-b border-slate-200 px-5 py-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-blue-700">{tr(locale, { ja: "確認範囲", zh: "核对范围", ko: "확인 범위" })}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-slate-950">{dossierProgressPercent}%</p>
              </div>
              <div className="text-right text-[11px] font-black text-slate-500">
                <p>{getReviewQueueLabel(locale, caseProgressSnapshot.reviewOpen)}</p>
                <p className="mt-1">{tr(locale, { ja: "確認済み", zh: "已确认", ko: "확인됨" })} <span className="text-emerald-700">{caseProgressSnapshot.reviewCompleted}</span></p>
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-blue-700" style={{ width: `${dossierProgressPercent}%` }} />
            </div>
          </div>
          <div className="space-y-2 p-3 sm:p-4">
            {dossierTopNodes.map((node) => {
              const nodeFields = applicableWorkbenchFields.filter((field) => fieldMatchesTreeNode(field, node));
              const status = getTreeNodeStatus(nodeFields);
              const progress = status.reviewTotal > 0 ? Math.round((status.reviewCompleted / status.reviewTotal) * 100) : 100;
              const childNodes = (node.children ?? []).filter((child) => nodeFields.some((field) => fieldMatchesTreeNode(field, child)));
              const effectiveChildren = childNodes.length > 0 ? childNodes : [node];
              return (
                <details key={node.id} name="case-quick-category" open={selectedTopTreeNode?.id === node.id} className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-300 sm:px-4 [&::-webkit-details-marker]:hidden">
                    <span className="material-symbols-outlined shrink-0 text-[20px] text-slate-500 transition-transform group-open:rotate-90" aria-hidden="true">chevron_right</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-black text-slate-950">{localizeCaseOverviewTreeLabel(locale, node.label)}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${status.reviewOpen > 0 ? "bg-rose-100 text-rose-800 ring-1 ring-rose-200" : "bg-emerald-50 text-emerald-800"}`}>
                      {status.reviewOpen > 0 ? getReviewQueueLabel(locale, status.reviewOpen) : tr(locale, { ja: "確認済み", zh: "已确认", ko: "확인됨" })}
                    </span>
                    <span className="hidden w-24 shrink-0 items-center gap-2 sm:flex">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-700" style={{ width: `${progress}%` }} /></span>
                      <span className="text-[11px] font-black tabular-nums text-slate-500">{status.reviewCompleted}/{status.reviewTotal}</span>
                    </span>
                  </summary>
                  <div className="border-t border-slate-200 bg-slate-50/40 p-2 sm:p-3">
                    {effectiveChildren.map((child) => {
                      const childFields = sortWorkbenchEditFields(nodeFields.filter((field) => fieldMatchesTreeNode(field, child) && fieldShouldShowInSectionReview(field)));
                      const childStatus = getTreeNodeStatus(nodeFields.filter((field) => fieldMatchesTreeNode(field, child)));
                      return (
                        <section key={child.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
                            <h3 className="text-xs font-black text-slate-700 sm:text-sm">{localizeCaseOverviewTreeLabel(locale, child.label)}</h3>
                            <div className="flex items-center gap-2 text-[10px] font-black">
                              {childStatus.reviewOpen > 0 ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-800 ring-1 ring-rose-200">{getReviewQueueLabel(locale, childStatus.reviewOpen)}</span> : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">{tr(locale, { ja: "確認済み", zh: "已确认", ko: "확인됨" })}</span>}
                              <span className="text-slate-500">{childStatus.reviewCompleted}/{childStatus.reviewTotal}</span>
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className={quickStyles.fieldList}>
                              {renderQuickFieldRows(childFields, node.id)}
                              {childFields.length === 0 ? <div className="px-5 py-8 text-center text-sm font-semibold text-slate-500">{tr(locale, { ja: "表示する項目はありません。", zh: "没有可核对项目。", ko: "표시할 항목이 없습니다." })}</div> : null}
                            </div>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </div>
        </section>

        {mergeHistory.length > 0 ? (
          <section className="order-7 rounded-xl border border-emerald-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-emerald-950">
                  {tr(locale, { ja: "資料合併履歴", zh: "资料合并历史", ko: "자료 합병 이력" })}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {tr(locale, {
                    ja: "既存案件へ追加した資料、照合理由、差分、分離可否を残します。",
                    zh: "保留追加到既有案件的资料、匹配理由、差异和可拆分状态。",
                    ko: "기존 안건에 추가한 자료, 대조 이유, 차이, 분리 가능 상태를 남깁니다.",
                  })}
                </p>
              </div>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                {tr(locale, { ja: "合併中", zh: "已合并", ko: "합병 중" })} {mergeHistory.filter((item) => item.status === "active").length}
              </span>
            </div>
            <div className="mt-3 space-y-3">
              {mergeHistory
                .slice()
                .reverse()
                .map((item) => {
                  const canRollback = latestActiveMerge?.id === item.id;
                  return (
                    <article key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{item.sourceImportJobTitle}</p>
                          <p className="mt-1 text-xs text-slate-600">
                            {formatDate(new Date(item.mergedAt), locale)} / {tr(locale, { ja: "割当参考", zh: "归属参考", ko: "귀속 참고" })} {item.confidenceScore}%
                          </p>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${item.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                          {item.status === "active"
                            ? tr(locale, { ja: "合併中", zh: "已合并", ko: "합병 중" })
                            : tr(locale, { ja: "分離済み", zh: "已拆分", ko: "분리됨" })}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-600">
                        {item.matchReasons.map((reason) => (
                          <span key={reason} className="rounded bg-white px-2 py-1 font-semibold text-slate-700">
                            {reason}
                          </span>
                        ))}
                        <span className="rounded bg-white px-2 py-1 font-semibold text-slate-700">
                          {tr(locale, { ja: "追加", zh: "新增", ko: "추가" })}: {item.addedFields.length}
                        </span>
                        <span className="rounded bg-white px-2 py-1 font-semibold text-slate-700">
                          {tr(locale, { ja: "差分", zh: "差异", ko: "차이" })}: {item.conflictFields.length}
                        </span>
                      </div>
                      {item.conflictDetails?.length > 0 ? (
                        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
                          <p className="font-bold">{tr(locale, { ja: "差分内容", zh: "差异内容", ko: "차이 내용" })}</p>
                          {item.conflictDetails.map((detail) => (
                            <p key={detail.fieldKey} className="mt-1">
                              {getBusinessFieldLabel(locale, detail.fieldKey)}: {detail.existingValue} / {detail.incomingValue}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      {canRollback ? (
                        <form action={rollbackCaseMergeAction} className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                          <input type="hidden" name="caseId" value={brokerageCase.id} />
                          <input type="hidden" name="mergeId" value={item.id} />
                          <label className="flex items-start gap-2 text-xs text-amber-900">
                            <input type="checkbox" name="rollbackConfirm" required className="mt-0.5" />
                            <span>
                              {tr(locale, {
                                ja: "この資料を別案件へ分離し、現在の案件を合併前の状態へ戻すことを確認します。",
                                zh: "确认将这份资料拆成独立案件，并把当前案件恢复到合并前状态。",
                                ko: "이 자료를 별도 안건으로 분리하고 현재 안건을 합병 전 상태로 되돌리는 것을 확인합니다.",
                              })}
                            </span>
                          </label>
                          <button type="submit" className="mt-2 rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800">
                            {tr(locale, { ja: "この合併を分離して戻す", zh: "拆分并回退这次合并", ko: "이 합병을 분리해 되돌리기" })}
                          </button>
                        </form>
                      ) : null}
                    </article>
                  );
                })}
            </div>
          </section>
        ) : null}

      </ObjectPageShell>
    </CaseDensityWorkspace>
  );
}
