"use server";

import { readOperations } from "@/lib/platform-operations";
import { createHash, randomUUID } from "crypto";
import {
  AML_CHECK_STATUSES,
  BROKERAGE_CONTRACT_TYPES,
  BUDGET_TYPES,
  FOLLOWUP_TYPES,
  LOAN_PREAPPROVAL_STATUSES,
  TEMPERATURES,
  isAmlCheckStatus,
  isBrokerageContractType,
  isBudgetType,
  isClientStage,
  isLoanPreApprovalStatus,
  resolveEditablePurpose,
  isQuoteStatus,
  isTemperature,
  type AmlCheckStatus,
  type BrokerageContractType,
  type BudgetType,
  type FollowUpType,
  type LoanPreApprovalStatus,
  type Purpose,
  type Temperature,
  type ClientStage,
} from "@/lib/domain";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { cookies } from "next/headers";
import {
  addAttachment,
  addGuaranteeBlankFormVersion,
  addGuaranteeCompanyMaskVersion,
  addPrivateAttachment,
  deletePrivateAttachmentForTenant,
  linkAttachmentToObject,
  addCorrectionEvents,
  addAuditLog,
  addClient,
  addProperty,
  addImportJob,
  preparePropertyRowImport,
  addTask,
  createTenantAccount,
  createTenantAccountForUser,
  createGuaranteeBlankForm,
  createGuaranteeCompanyMask,
  acceptTenantInvitation,
  getDefaultUser,
  applyOutputTemplateVersion,
  addQuotation,
  createOutputTemplateVersion,
  publishGuaranteeTemplateLayoutVersion,
  installGuaranteeTemplateForTenant,
  getTenantMemberById,
  appendFollowUp,
  createComplianceTaskFromAlert,
  duplicateQuotation,
  getBrokerageCaseByImportJobId,
  getClientById,
  getClientDetail,
  getGuaranteeApplicationDraft,
  getOutputTemplateSettings,
  getQuotationById,
  getQuotationByIdForContext,
  listClients,
  listCaseWorkbenchFieldRules,
  listExtractionReviewItems,
  listImportJobs,
  listPropertiesForContext,
  listGuaranteeCompanyMaskVersions,
  listTenantMembers,
  mergeBrokerageCaseExtractionReview,
  rollbackBrokerageCaseMerge,
  rescheduleTask,
  resolveComplianceAlert,
  resolveClientVisibilityForContext,
  resolvePropertyVisibilityForContext,
  resolveCaseVisibilityForContext,
  refreshObjectImportReview,
  getObjectImportTarget,
  saveCaseWorkbenchWithObjectReview,
  saveBrokerageCaseExtractionReview,
  saveGuaranteeApplicationDraft,
  setRecordLifecycleWithAudit,
  setClientStageWithLog,
  setClientStage,
  updateImportJobMapping,
  updateAiExperienceDraftStatus,
  updateTenantMemberRole,
  updateTenantMemberStatus,
  updateTenantAccountLifecycle,
  updateTenantMemberInvitation,
  refreshTenantMemberInvitation,
  inviteTenantMember,
  updateCaseWorkbenchFieldRules,
  updateOutputTemplateSettings,
  updateProperty,
  updateTaskStatus,
  updateClient,
  updateBrokerageCaseConfirmedData,
  updateQuotationStatus,
  type ExtractionReviewItem,
  type ExtractionReviewStatus,
  type AiExperienceDraftStatus,
  type TenantAccountType,
  type TenantStatus,
  tenantRoleForCapabilityPreset,
  type TenantCapabilityPreset,
} from "@/lib/data";
import {
  getAttachmentStorageMode,
  getPostgresPrivateAttachmentLimitBytes,
  isValidStoragePath,
  persistAttachmentToLocalPrivate,
} from "@/lib/attachment-storage";
import {
  assertProductionAttachmentStorageReady,
  assertProductionDocumentReaderReady,
  assertProductionImportWorkerReady,
  isProductionRuntime,
  ProductionReadinessError,
} from "@/lib/production-readiness";
import { type ComplianceAlertType } from "@/lib/compliance-alerts";
import { readSubmittedPropertyReview, type PropertyReviewState } from "@/lib/property-review-state";
import { normalizePropertyBusinessFields, PROPERTY_BUSINESS_FIELDS } from "@/lib/property-business-field-catalog";
import { isCaseWorkflowType } from "@/lib/options";
import { normalizeImportCenterObjectReturnTo } from "@/lib/import-center-return";
import {
  buildMappingFromLists,
  parseCommaList,
  stringifyImportValidationPayload,
  suggestImportMapping,
  validateImportMapping,
  type ImportValidationIssue,
  type ImportValidationIssueAction,
  type ImportValidationIssueCode,
  type ImportValidationIssueLevel,
} from "@/lib/import-mapping";
import {
  getExtractionReviewFieldId,
  materializeExtractionReviewValue,
} from "@/lib/extraction-review-materialization";
import { buildPropertyImportKey, buildPropertyImportRowFingerprint, normalizeImportCellValue } from "@/lib/import-row-policy";
import { archiveCaseFile } from "@/app/case-entry-actions";
import {
  assertTenantPermission,
  requireTenantSession,
  TenantSessionError,
  type TenantSession,
} from "@/lib/tenant-session";
import { createRequestContext } from "@/lib/visibility-resolver";
import { ACTIVE_TENANT_COOKIE_NAME } from "@/lib/tenant-permissions";
import { PlatformSessionError, requirePlatformOwnerSession } from "@/lib/platform-session";
import {
  CalendarModuleStateError,
  setCalendarModuleState,
  type CalendarModuleDisableSummary,
  type CalendarModuleState,
  type CalendarModuleStateAction,
} from "@/lib/calendar/module-state";
import { isLifecycleStatus, type LifecycleStatus } from "@/lib/record-lifecycle";
import { FORBIDDEN_RECORD_INPUT_FIELDS } from "@/lib/record-input-guard";
import { deriveTenantServiceState, isTenantServiceOperational, validateTenantServicePeriod } from "@/lib/tenant-service";
import { isCustomerGenderValue, normalizeCustomerIdentityValue } from "@/lib/customer-identity-field-catalog";

async function rejectForbiddenRecordInput(
  formData: FormData,
  session: Awaited<ReturnType<typeof requireTenantSession>>,
  targetType: "case" | "client" | "property",
  targetId?: string,
) {
  const submittedFields = FORBIDDEN_RECORD_INPUT_FIELDS.filter((field) => formData.has(field));
  if (submittedFields.length === 0) return;

  await addAuditLog({
    tenantId: session.tenant.id,
    userId: session.user.id,
    action: "security_record_field_rejected",
    targetType,
    targetId,
    message: "请求包含不可由普通资料接口提交的归属字段。",
    context: { fields: submittedFields },
  });
  throw new Error("请求包含不可修改的资料归属字段。");
}

async function requireWritableCase(session: TenantSession, caseId: string) {
  const context = createRequestContext(session);
  const result = await resolveCaseVisibilityForContext({ context, caseId });
  if (!result.record || !result.resolution.canWrite) {
    throw new Error("案件が見つかりません。");
  }
  await assertCaseSourcesReadable(context, result.record);
  return result.record;
}

/** Lifecycle archive/restore changes only the case record and does not expose source data. */
async function requireWritableCaseForLifecycle(session: TenantSession, caseId: string) {
  const context = createRequestContext(session);
  const result = await resolveCaseVisibilityForContext({ context, caseId });
  if (!result.record || !result.resolution.canWrite) {
    throw new Error("案件が見つかりません。");
  }
  return result.record;
}
import type { InputFileExtractionResult } from "@/lib/input-file-extractor";
import { queueExcelImportSource } from "@/lib/excel-import-queue";
import { getIdentityDocumentUploadLimitBytes, queueIdentityImportSources } from "@/lib/identity-import-queue";
import { classifyClerkInvitationError, createClerkInvitationForTenantMember } from "@/lib/clerk-invitations";
import { makeInvitationDeliveryUnknownError } from "@/lib/invitation-delivery-state";
import { inviteSupabaseUserByEmail } from "@/lib/supabase/admin";
import { classifySupabaseInvitationError } from "@/lib/supabase-invitations";
import { assertCaseSourcesReadable } from "@/lib/w93-access";
import { detectIdentityDocumentKind } from "@/lib/upload-validation";
import { getVerifiedAuthIdentity } from "@/lib/auth-provider";
import { isClerkAuthEnabled, isSupabaseAuthEnabled } from "@/lib/auth-mode";
import { persistTenantMembershipStatus } from "@/lib/supabase/membership-lifecycle";
import { CASE_FIELD_KEYS, getCaseFieldDefinition, getCaseFieldInformation, isKnownCaseFieldKey } from "@/lib/case-field-catalog";
import {
  CASE_WORKBENCH_FIELD_KEYS,
  buildCaseWorkbenchRuleMap,
  isCaseWorkbenchFieldKey,
  normalizeCaseFieldRequirement,
  resolveCaseWorkbenchFieldRequirement,
} from "@/lib/case-workbench-field-rules";
import { canonicalizeCaseFieldKey, clearCaseFieldValueAliases, getCaseFieldValue } from "@/lib/case-field-normalization";
import { buildApplicantPrefillValues, CASE_PERSON_PREFILL_FIELDS, isCasePersonPrefillFieldKey, type CasePersonPrefillFieldKey } from "@/lib/case-person-prefill";
import {
  parseCaseApplicabilitySettings,
  readCaseApplicabilitySettings,
  writeCaseApplicabilitySettings,
} from "@/lib/case-field-applicability";
import { getCaseWorkbenchProgressSnapshot } from "@/lib/case-workbench-progress";
import { applyJapanesePostalCodeAddressCompletions, isValidJapanesePostalCode, normalizeJapanesePostalCode } from "@/lib/japan-postal-code";
import { getCaseContactValidationError, normalizeCasePhoneValue } from "@/lib/case-contact-validation";
import { isJapanesePhone, isUnchangedLegacyPhone, normalizeJapanesePhone } from "@/lib/japanese-mobile-phone";
import { isValidCaseDateInput, normalizeCaseDateValue } from "@/lib/case-date";
import {
  buildExtractionReviewCorrectionEvents,
  buildGuaranteeDraftCorrectionEvents,
  buildPdfPreviewCorrectionEvents,
  buildWorkbenchCorrectionEvents,
} from "@/lib/correction-event-builder";
import {
  buildGuaranteeApplicationReadiness,
  buildGuaranteeDraftReadiness,
  findGuaranteeCompanyTemplate,
  getGuaranteeDraftFieldDefinitions,
} from "@/lib/guarantee-application";
import {
  FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY,
  FRIENDS_GUARANTEE_LAYOUT_OVERRIDES_KEY,
  FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY,
  FRIENDS_GUARANTEE_CUSTOM_FIELDS_KEY,
  GUARANTEE_CONFIRMED_OVERLAY_FIELDS_KEY,
  FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID,
  getFriendsGuaranteeCustomOverlayFields,
  getFriendsGuaranteeEffectiveLayoutOverrides,
  getGuaranteePdfTemplateConfig,
  hasFriendsGuaranteeLayoutOverrides,
  setFriendsGuaranteeCaseDeletedOverlayFieldKeys,
  setFriendsGuaranteeCaseCustomOverlayFields,
  setFriendsGuaranteeCaseLayoutOverrideVersion,
  setGuaranteeConfirmedOverlayFieldKeys,
  sanitizeFriendsGuaranteeCustomOverlayFields,
  sanitizeFriendsGuaranteeDeletedOverlayFieldKeys,
  sanitizeFriendsGuaranteeLayoutOverrides,
} from "@/lib/friends-guarantee-pdf";
import { resolveGuaranteeTemplateLayout } from "@/lib/guarantee-template-layout-runtime";
import { buildOfficialTemplateCompanyCopy } from "@/lib/official-template-company-copy";
import { isGuaranteeSlice1EnabledForTenant } from "@/lib/guarantee-slice1-gate";
import {
  CASE_MERGE_MIN_CONFIDENCE,
  createCaseMergeHistoryItem,
  evaluateCaseMergeCandidates,
  getCaseMergeHistory,
  getLatestActiveCaseMerge,
  markCaseMergeRolledBack,
  mergeConfirmedCaseData,
  setCaseMergeHistory,
} from "@/lib/case-merge";
import { listHubContracts } from "@/lib/hub";
import { draftAiExperiencesFromRecentCorrections } from "@/lib/ai-experience-job";
import { getLocale, type Locale } from "@/lib/locale";
import { CLIENT_INDIVIDUAL_FORM_FIELDS } from "@/lib/client-form-state";
import { parseClientMoneyInput } from "@/lib/client-money";
import { getDefaultOutputTemplateSettings } from "@/lib/output-doc";
import { type TenantRole } from "@/lib/tenant-permissions";
import {
  isObjectAttachmentCategory,
  isObjectAttachmentTargetType,
  linkImportJobAttachmentsToObject,
} from "@/lib/object-attachments";
import {
  getPrimaryPartyId,
  normalizeCaseAssociationDraft,
  readCaseAssociationDraft,
  validateCaseAssociationDraft,
  writeCaseAssociationData,
  type CaseAssociationDraft,
} from "@/lib/case-associations";
import {
  buildPartyProfileNotes,
  extractPartyProfileFromNotes,
  inferPurposeFromPartyRole,
  isPartyProfileRole,
  isPartyProfileType,
  mergePartyProfileNotes,
  mergePartyProfileMetadataNotes,
  normalizePartyReturnTo,
  type PartyProfileRole,
  type PartyProfileType,
} from "@/lib/party-profile";

function parseNumber(value: FormDataEntryValue | null, fallback = 0): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseDate(value: FormDataEntryValue | null): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseCheckbox(value: FormDataEntryValue | null): boolean {
  return value === "on" || value === "true" || value === "1";
}

function parseTenantCapabilityPreset(value: FormDataEntryValue | null): TenantCapabilityPreset {
  const preset = String(value ?? "").trim();
  if (preset === "company_owner" || preset === "company_form_admin" || preset === "ordinary_member") return preset;
  throw new Error("成员能力设置不正确。");
}

function parseTenantAccountType(value: FormDataEntryValue | null): TenantAccountType {
  const accountType = String(value ?? "").trim();
  if (accountType === "individual" || accountType === "company") return accountType;
  throw new Error("アカウント種別が不正です。");
}

function parseTenantLifecycleStatus(value: FormDataEntryValue | null): TenantStatus {
  const status = String(value ?? "").trim();
  if (status === "trial" || status === "active" || status === "pending_activation" || status === "suspended" || status === "cancelled") return status;
  throw new Error("テナント状態が不正です。");
}

function isComplianceAlertType(value: string): value is ComplianceAlertType {
  return (
    value === "brokerage_expired" ||
    value === "brokerage_expiring" ||
    value === "missing_35" ||
    value === "missing_37" ||
    value === "aml_pending" ||
    value === "missing_pii_consent"
  );
}

function isTaskStatus(value: string): value is "pending" | "done" | "canceled" {
  return value === "pending" || value === "done" || value === "canceled";
}

function isImportSourceType(value: string): value is "excel" | "pdf" | "scan" | "manual" {
  return value === "excel" || value === "pdf" || value === "scan" || value === "manual";
}

function isImportTargetEntity(value: string): value is "properties" | "parties" | "contracts" | "service_requests" {
  return value === "properties" || value === "parties" || value === "contracts" || value === "service_requests";
}

function isAttachmentTargetType(
  value: string
): value is "property" | "party" | "contract" | "service_request" | "import_job" | "quote" {
  return (
    value === "property" ||
    value === "party" ||
    value === "contract" ||
    value === "service_request" ||
    value === "import_job" ||
    value === "quote"
  );
}

function tr(locale: Locale, message: { ja: string; zh: string; ko: string }): string {
  if (locale === "zh") return message.zh;
  if (locale === "ko") return message.ko;
  return message.ja;
}

function withFlash(path: string, flash: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}flash=${encodeURIComponent(flash)}`;
}

const PLATFORM_ACCOUNTS_RETURN_PATH = "/platform/accounts";
const PLATFORM_ACCOUNTS_RETURN_BASE = "http://broker-desk.local";
const PLATFORM_ACCOUNTS_RETURN_ORDER = [
  "customerKind",
  "accountStatus",
  "serviceStatus",
  "memberStatus",
  "seatStatus",
  "quickFilter",
  "sort",
  "page",
] as const;
const PLATFORM_ACCOUNTS_RETURN_VALUES: Record<string, ReadonlySet<string>> = {
  customerKind: new Set(["all", "standard", "trial", "internal", "unclassified"]),
  accountStatus: new Set(["all", "trial", "active", "pending_activation", "suspended", "cancelled"]),
  serviceStatus: new Set(["all", "pending", "active", "expiring", "expired", "suspended", "cancelled"]),
  memberStatus: new Set(["all", "active", "invited", "suspended", "removed"]),
  seatStatus: new Set(["all", "available", "full"]),
  quickFilter: new Set(["all", "service", "trial", "expiring_7", "expired", "today", "pending_owner"]),
  sort: new Set(["updated_desc", "name_asc", "service_end_asc", "service_end_desc", "seat_usage_desc"]),
};
const PLATFORM_ACCOUNTS_RETURN_DEFAULTS: Record<string, string> = {
  customerKind: "all",
  accountStatus: "all",
  serviceStatus: "all",
  memberStatus: "all",
  seatStatus: "all",
  quickFilter: "all",
  sort: "updated_desc",
  page: "1",
};

function safePlatformAccountsReturnTo(value: FormDataEntryValue | null): string {
  const raw = String(value ?? "").trim();
  if (!raw) return PLATFORM_ACCOUNTS_RETURN_PATH;

  let parsed: URL;
  try {
    parsed = new URL(raw, PLATFORM_ACCOUNTS_RETURN_BASE);
  } catch {
    return PLATFORM_ACCOUNTS_RETURN_PATH;
  }
  if (
    parsed.origin !== PLATFORM_ACCOUNTS_RETURN_BASE
    || parsed.pathname !== PLATFORM_ACCOUNTS_RETURN_PATH
    || parsed.hash
  ) {
    return PLATFORM_ACCOUNTS_RETURN_PATH;
  }

  const allowedKeys = new Set<string>(PLATFORM_ACCOUNTS_RETURN_ORDER);
  const seen = new Set<string>();
  for (const [key, entry] of parsed.searchParams.entries()) {
    if (seen.has(key) || !allowedKeys.has(key)) return PLATFORM_ACCOUNTS_RETURN_PATH;
    seen.add(key);
    if (key === "page") {
      if (!/^[1-9]\d*$/.test(entry) || !Number.isSafeInteger(Number(entry))) return PLATFORM_ACCOUNTS_RETURN_PATH;
      continue;
    }
    if (!PLATFORM_ACCOUNTS_RETURN_VALUES[key]?.has(entry)) return PLATFORM_ACCOUNTS_RETURN_PATH;
  }

  const sanitized = new URL(PLATFORM_ACCOUNTS_RETURN_PATH, PLATFORM_ACCOUNTS_RETURN_BASE);
  for (const key of PLATFORM_ACCOUNTS_RETURN_ORDER) {
    const entry = parsed.searchParams.get(key);
    if (entry && entry !== PLATFORM_ACCOUNTS_RETURN_DEFAULTS[key]) sanitized.searchParams.set(key, entry);
  }
  return `${sanitized.pathname}${sanitized.search}`;
}

function platformAccountsRedirect(formData: FormData, flash: string): never {
  const destination = withFlash(safePlatformAccountsReturnTo(formData.get("returnTo")), flash);
  redirect(destination);
}

type PlatformAccountMutation = "create" | "update";

export type PlatformAccountMutationErrorFlash =
  | "tenant_update_conflict"
  | "tenant_validation_failed"
  | "tenant_create_required"
  | "tenant_service_dates_invalid"
  | "tenant_seat_limit"
  | "tenant_duplicate"
  | "tenant_not_found";

export type PlatformAccountUpdateActionState =
  | { status: "idle" }
  | { status: "error"; flash: PlatformAccountMutationErrorFlash };

function platformAccountErrorSignal(error: unknown): { code: string; message: string } {
  if (!error || typeof error !== "object") return { code: "", message: "" };
  const candidate = error as { code?: unknown; message?: unknown };
  return {
    code: typeof candidate.code === "string" ? candidate.code.toLowerCase() : "",
    message: typeof candidate.message === "string" ? candidate.message.toLowerCase() : "",
  };
}

function classifyPlatformAccountMutationError(
  error: unknown,
  operation: PlatformAccountMutation,
): PlatformAccountMutationErrorFlash | null {
  const { code, message } = platformAccountErrorSignal(error);
  const signal = code + " " + message;
  if (
    code === "40001"
    || signal.includes("account changed")
    || signal.includes("serialization failure")
    || signal.includes("concurrent update")
  ) return "tenant_update_conflict";
  if (
    code === "23514"
    || signal.includes("purchased seat count")
    || signal.includes("seat count exceeded")
    || signal.includes("席数")
  ) return "tenant_seat_limit";
  if (
    code === "23505"
    || signal.includes("duplicate")
    || signal.includes("already exists")
    || signal.includes("unique constraint")
    || signal.includes("unique violation")
  ) return "tenant_duplicate";
  if (
    signal.includes("tenant not found")
    || signal.includes("テナントが見つかりません")
    || signal.includes("account not found")
  ) return "tenant_not_found";
  if (
    signal.includes("service start date")
    || signal.includes("service end date")
    || signal.includes("service_start_at")
    || signal.includes("service_end_at")
    || signal.includes("calendar date")
    || signal.includes("サービス")
  ) return "tenant_service_dates_invalid";
  if (
    signal.includes("invalid account details")
    || signal.includes("invalid platform tenant account fields")
    || signal.includes("invalid tenant status")
    || signal.includes("アカウント種別が不正")
    || signal.includes("テナント状態が不正")
    || signal.includes("テナントidが不正")
    || signal.includes("invalid account")
    || signal.includes("account details")
  ) return "tenant_validation_failed";
  if (
    signal.includes("tenant name is required")
    || signal.includes("owner email is required")
    || signal.includes("tenant name and owner email are required")
    || signal.includes("テナント名は必須")
    || signal.includes("初期オーナーのメールアドレスは必須")
  ) return operation === "create" ? "tenant_create_required" : "tenant_validation_failed";
  if (
    signal.includes("購入席数")
    || signal.includes("purchased seat")
    || signal.includes("seat count")
  ) return "tenant_validation_failed";
  return null;
}

function redirectPlatformAccountMutationError(
  formData: FormData,
  error: unknown,
  operation: PlatformAccountMutation,
): never {
  const flash = classifyPlatformAccountMutationError(error, operation);
  if (!flash) throw error;
  platformAccountsRedirect(formData, flash);
}

function platformAccountMutationErrorState(
  error: unknown,
  operation: PlatformAccountMutation,
): PlatformAccountUpdateActionState | null {
  const flash = classifyPlatformAccountMutationError(error, operation);
  return flash ? { status: "error", flash } : null;
}

function appendQuery(path: string, key: string, value: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

type ImportValidationSource = "mapping" | "auto_mapping" | "import_execution" | "manual_resolution" | "retry";

function createImportValidationIssue(input: {
  code: ImportValidationIssueCode;
  level: ImportValidationIssueLevel;
  action: ImportValidationIssueAction;
  message: string;
  count?: number;
}): ImportValidationIssue {
  return {
    code: input.code,
    level: input.level,
    action: input.action,
    message: input.message,
    count: input.count,
  };
}

function buildImportValidationMessage(input: {
  source: ImportValidationSource;
  summary: string;
  issues: ImportValidationIssue[];
  metrics?: {
    requiredCount?: number;
    coveredRequiredCount?: number;
    successCount?: number;
    skippedCount?: number;
  };
  details?: Record<string, unknown>;
}): string {
  return stringifyImportValidationPayload({
    version: 1,
    source: input.source,
    summary: input.summary,
    issues: input.issues,
    updatedAt: new Date().toISOString(),
    metrics: input.metrics,
    details: input.details,
  });
}

function safeReturnTo(value: FormDataEntryValue | null, fallback: string): string {
  const path = String(value ?? "").trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return fallback;
  return path;
}

export type PropertyFormValues = {
  name: string;
  area: string;
  address: string;
  furigana: string;
  roomNumber: string;
  postalCode: string;
  usage: string;
  sizeSqm: string;
  listingPrice: string;
  listingRent: string;
  listingCommonFee: string;
  managementFee: string;
  repairFee: string;
  notes: string;
};

export type PropertyFormActionState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors: Partial<Record<keyof PropertyFormValues, string>>;
  values: PropertyFormValues;
  businessFields?: Record<string, string>;
  createdRecord?: { id: string; name: string };
  auditWarning?: boolean;
  updatedRecord?: { id: string; name: string; values: PropertyFormValues; businessFields?: Record<string, string> };
};

export type CaseCreationActionState = {
  status: "idle" | "error";
  message?: string;
};

export type ClientFormValues = {
  clientId: string;
  name: string;
  nameLatin: string;
  nameKanji: string;
  nameKatakana: string;
  phone: string;
  lineId: string;
  email: string;
  partyType: string;
  furigana: string;
  birthDate: string;
  gender: string;
  currentPostalCode: string;
  currentAddress: string;
  employerName: string;
  employerAddress: string;
  employerPhone: string;
  employerFax: string;
  annualIncome: string;
  annualIncomeAsOf: string;
  annualIncomeSource: string;
  budgetMin: string;
  budgetMax: string;
  budgetType: string;
  preferredArea: string;
  firstChoiceArea: string;
  secondChoiceArea: string;
  purpose: string;
  loanPreApprovalStatus: string;
  desiredMoveInPeriod: string;
  stage: string;
  temperature: string;
  brokerageContractType: string;
  brokerageContractSignedAt: string;
  brokerageContractExpiresAt: string;
  importantMattersExplainedAt: string;
  contractDocumentDeliveredAt: string;
  personalInfoConsentAt: string;
  amlCheckStatus: string;
  nextFollowUpAt: string;
  notes: string;
};

export type ClientFormActionState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors: Partial<Record<keyof ClientFormValues, string>>;
  values: ClientFormValues;
  createdRecord?: { id: string; name: string };
  auditWarning?: boolean;
  updatedRecord?: { id: string; name: string; values: ClientFormValues };
};

export type PartyProfileFormValues = {
  partyId: string;
  name: string;
  phone: string;
  email: string;
  lineId: string;
  partyType: string;
  partyRole: string;
};

export type PartyProfileFormActionState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors: Partial<Record<keyof PartyProfileFormValues, string>>;
  values: PartyProfileFormValues;
};

function propertyFormValues(formData: FormData): PropertyFormValues {
  const read = (key: keyof PropertyFormValues) => String(formData.get(key) ?? "");
  return {
    name: read("name"),
    area: read("area"),
    address: read("address"),
    furigana: read("furigana"),
    roomNumber: read("roomNumber"),
    postalCode: read("postalCode"),
    usage: read("usage"),
    sizeSqm: read("sizeSqm"),
    listingPrice: read("listingPrice"),
    listingRent: read("listingRent"),
    listingCommonFee: read("listingCommonFee"),
    managementFee: read("managementFee"),
    repairFee: read("repairFee"),
    notes: read("notes"),
  };
}

function propertyBusinessFields(formData: FormData, values?: PropertyFormValues): Record<string, string> {
  const raw = String(formData.get("businessFields") ?? "").trim();
  let normalized: Record<string, string> = {};
  try {
    normalized = raw ? normalizePropertyBusinessFields(JSON.parse(raw)) : {};
  } catch {
    normalized = {};
  }
  // Keep the three historical profile columns and their C3 controls as one
  // logical value.  This makes old reader aliases and the new catalog key
  // converge on the same persisted record without guessing legacy size
  // measurement semantics.
  for (const field of PROPERTY_BUSINESS_FIELDS) {
    if (!field.legacyKey || !values) continue;
    const value = values[field.legacyKey].trim();
    if (value) normalized[field.key] = value;
    else delete normalized[field.key];
  }
  return normalized;
}

function propertyValidationMessage(locale: Locale, field: keyof PropertyFormValues): string {
  const messages: Record<Locale, Partial<Record<keyof PropertyFormValues, string>>> = {
    ja: {
      name: "物件名を入力してください。",
      postalCode: "郵便番号は7桁（例: 100-0005）で入力してください。",
      listingPrice: "価格は空欄または0より大きい数値で入力してください。",
      sizeSqm: "面積は空欄または0より大きい数値で入力してください。",
      managementFee: "管理費は空欄または0以上の数値で入力してください。",
      repairFee: "修繕積立金は空欄または0以上の数値で入力してください。",
    },
    zh: {
      name: "请输入物件名称。",
      postalCode: "邮编请输入7位数字（例如 100-0005）。",
      listingPrice: "售价可留空，填写时必须是大于 0 的数字。",
      sizeSqm: "面积可留空，填写时必须是大于 0 的数字。",
      managementFee: "管理费可留空，填写时必须是 0 或更大的数字。",
      repairFee: "修缮费可留空，填写时必须是 0 或更大的数字。",
    },
    ko: {
      name: "매물명을 입력해 주세요.",
      postalCode: "우편번호는 7자리(예: 100-0005)로 입력해 주세요.",
      listingPrice: "가격은 비워 두거나 0보다 큰 숫자를 입력해 주세요.",
      sizeSqm: "면적은 비워 두거나 0보다 큰 숫자를 입력해 주세요.",
      managementFee: "관리비는 비워 두거나 0 이상의 숫자를 입력해 주세요.",
      repairFee: "수선 적립금은 비워 두거나 0 이상의 숫자를 입력해 주세요.",
    },
  };
  return messages[locale][field] ?? "入力内容を確認してください。";
}

function parsePropertyForm(formData: FormData, locale: Locale) {
  const values = propertyFormValues(formData);
  const businessFields = propertyBusinessFields(formData, values);
  const fieldErrors: PropertyFormActionState["fieldErrors"] = {};
  let reviewState: PropertyReviewState | undefined;
  try { reviewState = readSubmittedPropertyReview(formData); } catch {
    fieldErrors.name = tr(locale, { zh: "道路明细或核对状态无效，未保存。", ja: "接道明細または確認状態が無効です。保存していません。", ko: "도로 내역 또는 확인 상태가 잘못되어 저장하지 않았습니다." });
  }
  const name = values.name.trim();
  if (!name) fieldErrors.name = propertyValidationMessage(locale, "name");
  if (values.postalCode.trim() && !isValidJapanesePostalCode(values.postalCode.trim())) {
    fieldErrors.postalCode = propertyValidationMessage(locale, "postalCode");
  }

  const parseOptionalNumber = (field: "listingPrice" | "sizeSqm" | "managementFee" | "repairFee" | "listingRent" | "listingCommonFee", minimum: number) => {
    const raw = values[field].trim();
    if (!raw) return undefined;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < minimum || (field === "listingPrice" && parsed === 0)) {
      fieldErrors[field] = propertyValidationMessage(locale, field);
      return undefined;
    }
    return parsed;
  };

  const listingPrice = values.listingPrice.trim() ? parseOptionalNumber("listingPrice", 0) : 0;
  const sizeSqm = parseOptionalNumber("sizeSqm", Number.MIN_VALUE);
  const managementFee = parseOptionalNumber("managementFee", 0);
  const repairFee = parseOptionalNumber("repairFee", 0);
  const listingRent = parseOptionalNumber("listingRent", 0);
  const listingCommonFee = parseOptionalNumber("listingCommonFee", 0);
  const propertyAddressData: Record<string, unknown> = {
    "property.postalCode": values.postalCode.trim() ? normalizeJapanesePostalCode(values.postalCode) : "",
    "property.address": values.address.trim(),
  };
  applyJapanesePostalCodeAddressCompletions({ confirmedData: propertyAddressData });
  return {
    values,
    fieldErrors,
    normalized: {
      name,
      area: values.area.trim() || undefined,
      address: String(propertyAddressData["property.address"] ?? "").trim() || undefined,
      furigana: values.furigana.trim() || undefined,
      roomNumber: values.roomNumber.trim() || undefined,
      postalCode: String(propertyAddressData["property.postalCode"] ?? "").trim() || undefined,
      usage: values.usage.trim() || undefined,
      sizeSqm,
      listingPrice: listingPrice ?? 0,
      listingRent,
      listingCommonFee,
      managementFee,
      repairFee,
      notes: values.notes.trim() || undefined,
      businessFields,
      ...(reviewState ? { reviewState } : {}),
    },
    businessFields,
  };
}

function propertyValidationState(
  values: PropertyFormValues,
  fieldErrors: PropertyFormActionState["fieldErrors"],
  locale: Locale,
  message?: string,
  businessFields?: Record<string, string>,
): PropertyFormActionState {
  const summary = message ?? (locale === "zh" ? "请修正以下字段后再保存。" : locale === "ko" ? "다음 항목을 확인한 후 저장해 주세요." : "入力内容を確認してから保存してください。");
  return { status: "error", message: summary, fieldErrors, values, ...(businessFields ? { businessFields } : {}) };
}

function safePropertyReturnTo(value: FormDataEntryValue | null): string {
  const fallback = "/properties";
  const path = String(value ?? "").trim();
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.includes("\\")) return fallback;
  const rawPathname = path.split(/[?#]/, 1)[0];
  let decodedPathname = rawPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return fallback;
  }
  if (decodedPathname.split("/").some((segment) => segment === "." || segment === "..")) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(path, "http://broker-desk.local");
  } catch {
    return fallback;
  }
  if (parsed.origin !== "http://broker-desk.local") return fallback;
  const keys = [...new Set([...parsed.searchParams.keys()])];
  if (parsed.pathname === "/properties") {
    if (keys.some((key) => !["q", "lifecycle", "sort", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/organize-center") {
    if (keys.some((key) => !["type", "q", "lifecycle", "page"].includes(key)) || !["", "all", "property"].includes(parsed.searchParams.get("type") ?? "")) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/import-center") {
    if (parsed.searchParams.has("object")) {
      return normalizeImportCenterObjectReturnTo(path, "property", true) ?? fallback;
    }
    const allowedImportKeys = ["flow", "targetCaseId", "job", "xlsxJob", "intake", "advanced", "flash", "panel", "object", "targetId"];
    if (parsed.searchParams.get("targetId") && !/^[A-Za-z0-9_-]{1,160}$/.test(parsed.searchParams.get("targetId") ?? "")) return fallback;
    if (keys.some((key) => !allowedImportKeys.includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  return fallback;
}

function safeObjectImportRefreshReturnTo(value: FormDataEntryValue | null, targetType: "party" | "property", targetId: string): string {
  const fallback = targetType === "party" ? `/clients/${encodeURIComponent(targetId)}/edit` : `/properties/${encodeURIComponent(targetId)}/edit`;
  const requested = String(value ?? "").trim();
  if (!requested) return fallback;
  try {
    const parsed = new URL(requested, "http://broker-desk.local");
    const expectedObject = targetType === "party" ? "person" : "property";
    const allowedKeys = new Set(["object", "targetId", "targetPropertyId", "targetClientId", "objectImportJob", "flash"]);
    if (parsed.origin === "http://broker-desk.local" && parsed.pathname === "/import-center"
      && parsed.searchParams.get("object") === expectedObject
      && parsed.searchParams.get("targetId") === targetId
      && [...parsed.searchParams.keys()].every((key) => allowedKeys.has(key))) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Fall through to the owned object detail page.
  }
  return fallback;
}

export type RecordLifecycleActionFailure = {
  status: "error";
  code: "update_failed" | "not_found";
};

export async function setRecordLifecycleAction(formData: FormData): Promise<RecordLifecycleActionFailure> {
  const session = await requireTenantSession({ permission: "record.archive" });
  const entityType = String(formData.get("entityType") ?? "");
  const entityId = String(formData.get("entityId") ?? "").trim();
  const statusRaw = String(formData.get("status") ?? "");

  await rejectForbiddenRecordInput(
    formData,
    session,
    entityType === "party" ? "client" : entityType === "property" ? "property" : "case",
    entityId || undefined,
  );

  if (!(entityType === "case" || entityType === "party" || entityType === "property") || !entityId || !isLifecycleStatus(statusRaw)) {
    throw new Error("归档对象或状态无效。");
  }

  const status = statusRaw as LifecycleStatus;
  if (entityType === "case") {
    await requireWritableCaseForLifecycle(session, entityId);
  } else if (entityType === "party") {
    await ensureClientOwnership(entityId, session);
  } else {
    await ensurePropertyOwnership(entityId, session);
  }

  let updated: Awaited<ReturnType<typeof setRecordLifecycleWithAudit>>;
  try {
    updated = await setRecordLifecycleWithAudit({
      tenantId: session.tenant.id,
      userId: session.user.id,
      entityType,
      entityId,
      status,
      archivedById: session.user.id,
    });
  } catch {
    return { status: "error", code: "update_failed" };
  }

  if (!updated) return { status: "error", code: "not_found" };

  revalidatePath("/organize-center");
  revalidatePath("/parties");
  revalidatePath("/properties");
  revalidatePath("/");
  redirect(withFlash(
    safeReturnTo(formData.get("returnTo"), "/organize-center"),
    status === "archived" ? "record_archived" : "record_restored",
  ));
}

async function ensureClientOwnership(clientId: string, session: TenantSession) {
  const context = createRequestContext(session);
  const resolved = await resolveClientVisibilityForContext({ context, clientId });
  if (!resolved.record || !resolved.resolution.canWrite) {
    throw new Error("顧客が見つかりません。");
  }
  return resolved.record;
}

async function ensurePropertyOwnership(propertyId: string, session: TenantSession) {
  const context = createRequestContext(session);
  const resolved = await resolvePropertyVisibilityForContext({ context, propertyId });
  if (!resolved.record || !resolved.resolution.canWrite) {
    throw new Error("物件が見つからないか、操作権限がありません。");
  }
  return resolved.record;
}

function clientFormValues(formData: FormData): ClientFormValues {
  const read = (key: keyof ClientFormValues) => String(formData.get(key) ?? "");
  return {
    clientId: read("clientId"),
    name: read("name"),
    nameLatin: read("nameLatin"),
    nameKanji: read("nameKanji"),
    nameKatakana: read("nameKatakana"),
    phone: read("phone"),
    lineId: read("lineId"),
    email: read("email"),
    partyType: read("partyType"),
    furigana: read("furigana"),
    birthDate: read("birthDate"),
    gender: read("gender"),
    currentPostalCode: read("currentPostalCode"),
    currentAddress: read("currentAddress"),
    employerName: read("employerName"),
    employerAddress: read("employerAddress"),
    employerPhone: read("employerPhone"),
    employerFax: read("employerFax"),
    annualIncome: read("annualIncome"),
    annualIncomeAsOf: read("annualIncomeAsOf"),
    annualIncomeSource: read("annualIncomeSource"),
    budgetMin: read("budgetMin"),
    budgetMax: read("budgetMax"),
    budgetType: read("budgetType"),
    preferredArea: read("preferredArea"),
    firstChoiceArea: read("firstChoiceArea"),
    secondChoiceArea: read("secondChoiceArea"),
    purpose: read("purpose"),
    loanPreApprovalStatus: read("loanPreApprovalStatus"),
    desiredMoveInPeriod: read("desiredMoveInPeriod"),
    stage: read("stage"),
    temperature: read("temperature"),
    brokerageContractType: read("brokerageContractType"),
    brokerageContractSignedAt: read("brokerageContractSignedAt"),
    brokerageContractExpiresAt: read("brokerageContractExpiresAt"),
    importantMattersExplainedAt: read("importantMattersExplainedAt"),
    contractDocumentDeliveredAt: read("contractDocumentDeliveredAt"),
    personalInfoConsentAt: read("personalInfoConsentAt"),
    amlCheckStatus: read("amlCheckStatus"),
    nextFollowUpAt: read("nextFollowUpAt"),
    notes: read("notes"),
  };
}

function withoutClientIndividualFields<T extends Record<string, unknown>>(values: T) {
  const individualFields = new Set<string>(CLIENT_INDIVIDUAL_FORM_FIELDS);
  return Object.fromEntries(Object.entries(values).filter(([key]) => !individualFields.has(key))) as Omit<T, "birthDate" | "gender" | "employerName" | "employerAddress" | "employerPhone" | "employerFax" | "annualIncome" | "annualIncomeAsOf" | "annualIncomeSource">;
}

function clientValidationMessage(locale: Locale, field: keyof ClientFormValues): string {
  const messages: Record<Locale, Partial<Record<keyof ClientFormValues, string>>> = {
    ja: {
      name: "顧客名を入力してください。",
      nameLatin: "ローマ字氏名を確認してください。",
      nameKanji: "漢字氏名を確認してください。",
      nameKatakana: "カタカナ氏名を確認してください。",
      phone: "電話番号は日本の携帯または固定電話で入力してください。",
      email: "メールアドレスの形式を確認してください。",
      currentPostalCode: "郵便番号は7桁（例: 100-0005）で入力してください。",
      gender: "性別は男性・女性・その他のいずれかで入力してください。",
      employerPhone: "勤務先電話番号の形式を確認してください。",
      employerFax: "勤務先FAX番号の形式を確認してください。",
      annualIncome: "年収は整数の万円単位で入力してください。",
      partyType: "関係者種別を選択するか、未設定のままにしてください。",
      budgetMin: "予算下限は整数の万円単位で入力してください。",
      budgetMax: "予算上限は整数の万円単位で入力してください。",
      budgetType: "予算種別を選択してください。",
      purpose: "用途を選択してください。",
      temperature: "温度感を選択してください。",
      stage: "ステージを選択してください。",
      loanPreApprovalStatus: "ローン事前審査の状態を選択してください。",
      brokerageContractType: "媒介契約の状態を選択してください。",
      amlCheckStatus: "本人確認/AMLの状態を選択してください。",
      desiredMoveInPeriod: "希望時期を確認してください。",
      brokerageContractSignedAt: "媒介契約締結日を確認してください。",
      brokerageContractExpiresAt: "媒介契約満了日を確認してください。",
      importantMattersExplainedAt: "35条の日付を確認してください。",
      contractDocumentDeliveredAt: "37条の日付を確認してください。",
      personalInfoConsentAt: "個人情報同意確認日を確認してください。",
      nextFollowUpAt: "次回フォロー日を確認してください。",
    },
    zh: {
      name: "请输入客户姓名。",
      nameLatin: "请检查拉丁字母姓名。",
      nameKanji: "请检查汉字姓名。",
      nameKatakana: "请检查片假名姓名。",
      phone: "电话号码须为有效的日本手机或座机号码。",
      email: "请检查邮箱地址格式。",
      currentPostalCode: "邮编请输入7位数字（例如 100-0005）。",
      gender: "性别请输入男性、女性或其他。",
      employerPhone: "请检查工作单位电话号码格式。",
      employerFax: "请检查工作单位FAX号码格式。",
      annualIncome: "年收入必须是整数的万日元单位。",
      partyType: "请选择主体类型，或保留为未设置。",
      budgetMin: "预算下限必须是大于 0 的整数（万日元）。",
      budgetMax: "预算上限必须是大于 0 的整数（万日元）。",
      budgetType: "请选择预算类型。",
      purpose: "请选择用途。",
      temperature: "请选择温度。",
      stage: "请选择阶段。",
      loanPreApprovalStatus: "请选择贷款预审状态。",
      brokerageContractType: "请选择媒介合同状态。",
      amlCheckStatus: "请选择实名/AML状态。",
      desiredMoveInPeriod: "请检查期望时间。",
      brokerageContractSignedAt: "请检查媒介合同签订日。",
      brokerageContractExpiresAt: "请检查媒介合同到期日。",
      importantMattersExplainedAt: "请检查35条日期。",
      contractDocumentDeliveredAt: "请检查37条日期。",
      personalInfoConsentAt: "请检查个人信息同意日期。",
      nextFollowUpAt: "请检查下次跟进日期。",
    },
    ko: {
      name: "고객명을 입력해 주세요.",
      nameLatin: "라틴 문자 이름을 확인해 주세요.",
      nameKanji: "한자 이름을 확인해 주세요.",
      nameKatakana: "가타카나 이름을 확인해 주세요.",
      phone: "전화번호는 유효한 일본 휴대전화 또는 유선전화여야 합니다.",
      email: "이메일 주소 형식을 확인해 주세요.",
      currentPostalCode: "우편번호는 7자리(예: 100-0005)로 입력해 주세요.",
      gender: "성별은 남성·여성·기타 중 하나로 입력해 주세요.",
      employerPhone: "근무처 전화번호 형식을 확인해 주세요.",
      employerFax: "근무처 FAX 번호 형식을 확인해 주세요.",
      annualIncome: "연소득은 만 엔 단위의 정수로 입력해 주세요.",
      partyType: "관계자 유형을 선택하거나 미설정으로 두세요.",
      budgetMin: "예산 하한은 0보다 큰 정수(만 엔)여야 합니다.",
      budgetMax: "예산 상한은 0보다 큰 정수(만 엔)여야 합니다.",
      budgetType: "예산 유형을 선택해 주세요.",
      purpose: "용도를 선택해 주세요.",
      temperature: "온도를 선택해 주세요.",
      stage: "단계를 선택해 주세요.",
      loanPreApprovalStatus: "대출 사전심사 상태를 선택해 주세요.",
      brokerageContractType: "중개 계약 상태를 선택해 주세요.",
      amlCheckStatus: "본인확인/AML 상태를 선택해 주세요.",
      desiredMoveInPeriod: "희망 시기를 확인해 주세요.",
      brokerageContractSignedAt: "중개 계약 체결일을 확인해 주세요.",
      brokerageContractExpiresAt: "중개 계약 만료일을 확인해 주세요.",
      importantMattersExplainedAt: "35조 날짜를 확인해 주세요.",
      contractDocumentDeliveredAt: "37조 날짜를 확인해 주세요.",
      personalInfoConsentAt: "개인정보 동의 확인일을 확인해 주세요.",
      nextFollowUpAt: "다음 후속 날짜를 확인해 주세요.",
    },
  };
  return messages[locale][field] ?? (locale === "zh" ? "请检查此字段。" : locale === "ko" ? "이 입력을 확인해 주세요." : "この入力を確認してください。");
}

function parseClientDate(value: string, locale: Locale, field: keyof ClientFormValues, fieldErrors: ClientFormActionState["fieldErrors"]): Date | undefined {
  const raw = value.trim();
  if (!raw) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    fieldErrors[field] = clientValidationMessage(locale, field);
    return undefined;
  }
  const date = new Date(`${raw}T00:00:00`);
  const [year, month, day] = raw.split("-").map(Number);
  const invalidCalendarDate = Number.isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day;
  if (invalidCalendarDate) fieldErrors[field] = clientValidationMessage(locale, field);
  return invalidCalendarDate ? undefined : date;
}

type AuthoritativeClientMoney = {
  annualIncome?: number;
  budgetMin?: number;
  budgetMax?: number;
};

type AuthoritativeClientPhones = {
  phone?: string;
  employerPhone?: string;
  employerFax?: string;
};

function parseClientForm(
  formData: FormData,
  locale: Locale,
  mode: "create" | "edit",
  compatibilityDefaults = false,
  authoritativeMoney?: AuthoritativeClientMoney,
  authoritativePhones?: AuthoritativeClientPhones,
  authoritativePurpose?: string,
) {
  const values = clientFormValues(formData);
  const fieldErrors: ClientFormActionState["fieldErrors"] = {};
  const nameLatin = values.nameLatin.trim();
  const nameKanji = values.nameKanji.trim();
  const nameKatakana = values.nameKatakana.trim();
  const name = values.name.trim() || nameKanji || nameLatin || nameKatakana;
  if (!name) fieldErrors.name = clientValidationMessage(locale, "name");
  // Identity documents generally contain no telephone number. An empty phone
  // is a genuine pending detail, not a value to invent or a reason to lose an
  // otherwise readable customer record.
  const validateOptionalFormat = (field: "phone" | "email" | "currentPostalCode" | "employerPhone" | "employerFax", valid: (value: string) => boolean, authoritativeValue?: string) => {
    const value = values[field].trim();
    const unchangedLegacy = mode === "edit" && isUnchangedLegacyPhone(value, authoritativeValue);
    if (value && !valid(value) && !unchangedLegacy) fieldErrors[field] = clientValidationMessage(locale, field);
    return unchangedLegacy ? authoritativeValue?.trim() ?? value : value;
  };
  const normalizedPhone = validateOptionalFormat("phone", (value) => isJapanesePhone(value), authoritativePhones?.phone);
  const normalizedEmployerPhone = validateOptionalFormat("employerPhone", (value) => isJapanesePhone(value), authoritativePhones?.employerPhone);
  const normalizedEmployerFax = validateOptionalFormat("employerFax", (value) => isJapanesePhone(value), authoritativePhones?.employerFax);
  validateOptionalFormat("email", (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
  const normalizedCurrentPostalCode = validateOptionalFormat("currentPostalCode", (value) => isValidJapanesePostalCode(value));
  const rawGender = values.gender.trim();
  const normalizedGender = rawGender ? normalizeCustomerIdentityValue("gender", rawGender) : "";
  if (rawGender && !isCustomerGenderValue(normalizedGender)) fieldErrors.gender = clientValidationMessage(locale, "gender");

  const requiredEnum = <T extends string>(field: keyof ClientFormValues, raw: string, valid: (value: string) => value is T, fallback?: T) => {
    const value = raw.trim() || (compatibilityDefaults ? fallback ?? "" : "");
    if (!valid(value)) fieldErrors[field] = clientValidationMessage(locale, field);
    return value;
  };
  const stage = values.stage.trim() || (mode === "create" ? "lead" : "");
  const purposeResolution = resolveEditablePurpose(
    values.purpose,
    mode,
    authoritativePurpose,
    formData.get("purposeTouched") === "1",
  );
  if (purposeResolution.error) fieldErrors.purpose = clientValidationMessage(locale, "purpose");
  const purpose = purposeResolution.value;
  const temperature = values.temperature.trim() ? requiredEnum("temperature", values.temperature, isTemperature, compatibilityDefaults ? TEMPERATURES[1] : undefined) : TEMPERATURES[0];
  const budgetType = requiredEnum("budgetType", values.budgetType, isBudgetType, compatibilityDefaults ? BUDGET_TYPES[0] : undefined);
  const loanPreApprovalStatus = requiredEnum("loanPreApprovalStatus", values.loanPreApprovalStatus, isLoanPreApprovalStatus, compatibilityDefaults ? LOAN_PREAPPROVAL_STATUSES[0] : undefined);
  const brokerageContractType = requiredEnum("brokerageContractType", values.brokerageContractType, isBrokerageContractType, compatibilityDefaults ? BROKERAGE_CONTRACT_TYPES[0] : undefined);
  const amlCheckStatus = requiredEnum("amlCheckStatus", values.amlCheckStatus, isAmlCheckStatus, compatibilityDefaults ? AML_CHECK_STATUSES[0] : undefined);
  if (!isClientStage(stage)) fieldErrors.stage = clientValidationMessage(locale, "stage");

  const parseBudget = (field: "budgetMin" | "budgetMax", authoritativeYen?: number) => {
    const parsed = parseClientMoneyInput(values[field], authoritativeYen == null ? "" : String(authoritativeYen), false);
    if (parsed.error) fieldErrors[field] = clientValidationMessage(locale, field);
    return parsed.value;
  };
  const budgetMin = parseBudget("budgetMin", authoritativeMoney?.budgetMin);
  const budgetMax = parseBudget("budgetMax", authoritativeMoney?.budgetMax);
  if (budgetMin !== undefined && budgetMax !== undefined && budgetMin > budgetMax) {
    fieldErrors.budgetMin = clientValidationMessage(locale, "budgetMin");
    fieldErrors.budgetMax = clientValidationMessage(locale, "budgetMax");
  }

  const dates = {
    birthDate: parseClientDate(values.birthDate, locale, "birthDate", fieldErrors),
    annualIncomeAsOf: parseClientDate(values.annualIncomeAsOf, locale, "annualIncomeAsOf", fieldErrors),
    brokerageContractSignedAt: parseClientDate(values.brokerageContractSignedAt, locale, "brokerageContractSignedAt", fieldErrors),
    brokerageContractExpiresAt: parseClientDate(values.brokerageContractExpiresAt, locale, "brokerageContractExpiresAt", fieldErrors),
    importantMattersExplainedAt: parseClientDate(values.importantMattersExplainedAt, locale, "importantMattersExplainedAt", fieldErrors),
    contractDocumentDeliveredAt: parseClientDate(values.contractDocumentDeliveredAt, locale, "contractDocumentDeliveredAt", fieldErrors),
    personalInfoConsentAt: parseClientDate(values.personalInfoConsentAt, locale, "personalInfoConsentAt", fieldErrors),
    nextFollowUpAt: parseClientDate(values.nextFollowUpAt, locale, "nextFollowUpAt", fieldErrors),
  };

  const annualIncomeInput = parseClientMoneyInput(
    values.annualIncome,
    authoritativeMoney?.annualIncome == null ? "" : String(authoritativeMoney.annualIncome),
    true,
  );
  if (annualIncomeInput.error) fieldErrors.annualIncome = clientValidationMessage(locale, "annualIncome");
  const annualIncome = annualIncomeInput.value;
  const clientAddressData: Record<string, unknown> = {
    "client.currentPostalCode": normalizedCurrentPostalCode ? normalizeJapanesePostalCode(normalizedCurrentPostalCode) : "",
    "client.currentAddress": values.currentAddress.trim(),
  };
  applyJapanesePostalCodeAddressCompletions({ confirmedData: clientAddressData });

  return {
    values,
    fieldErrors,
    normalized: {
      name,
      nameLatin: nameLatin || undefined,
      nameKanji: nameKanji || undefined,
      nameKatakana: nameKatakana || undefined,
      phone: normalizedPhone ? isJapanesePhone(normalizedPhone) ? normalizeJapanesePhone(normalizedPhone) : normalizedPhone : "",
      lineId: values.lineId.trim() || undefined,
      email: values.email.trim() || undefined,
      furigana: values.furigana.trim() || undefined,
      ...dates,
      gender: normalizedGender || undefined,
      currentPostalCode: String(clientAddressData["client.currentPostalCode"] ?? "").trim() || undefined,
      currentAddress: String(clientAddressData["client.currentAddress"] ?? "").trim() || undefined,
      employerName: values.employerName.trim() || undefined,
      employerAddress: values.employerAddress.trim() || undefined,
      employerPhone: normalizedEmployerPhone ? isJapanesePhone(normalizedEmployerPhone) ? normalizeJapanesePhone(normalizedEmployerPhone) : normalizedEmployerPhone : undefined,
      employerFax: normalizedEmployerFax ? isJapanesePhone(normalizedEmployerFax) ? normalizeJapanesePhone(normalizedEmployerFax) : normalizedEmployerFax : undefined,
      annualIncome,
      annualIncomeSource: values.annualIncomeSource.trim() || undefined,
      budgetMin,
      budgetMax,
      budgetType: budgetType as BudgetType,
      preferredArea: values.preferredArea.trim() || undefined,
      firstChoiceArea: values.firstChoiceArea.trim() || undefined,
      secondChoiceArea: values.secondChoiceArea.trim() || undefined,
      purpose: purpose as Purpose,
      loanPreApprovalStatus: loanPreApprovalStatus as LoanPreApprovalStatus,
      desiredMoveInPeriod: values.desiredMoveInPeriod.trim() || undefined,
      stage: stage as ClientStage,
      temperature: temperature as Temperature,
      brokerageContractType: brokerageContractType as BrokerageContractType,
      amlCheckStatus: amlCheckStatus as AmlCheckStatus,
      notes: values.notes.trim() || undefined,
    },
  };
}

function clientValidationState(values: ClientFormValues, fieldErrors: ClientFormActionState["fieldErrors"], locale: Locale, message?: string): ClientFormActionState {
  return {
    status: "error",
    message: message ?? (locale === "zh" ? "请修正以下字段后再保存。" : locale === "ko" ? "다음 항목을 확인한 후 저장해 주세요." : "入力内容を確認してから保存してください。"),
    fieldErrors,
    values,
  };
}

const IMPORT_CENTER_RETURN_PATH = "/import-center";

function buildImportCenterObjectCreateRedirect(returnTo: string, object: "person" | "property", targetId: string, flash: string): string | null {
  const normalizedReturnTo = normalizeImportCenterObjectReturnTo(returnTo, object, true);
  if (!normalizedReturnTo) return null;
  let parsed: URL;
  try {
    parsed = new URL(normalizedReturnTo, "http://broker-desk.local");
  } catch {
    return null;
  }
  if (parsed.origin !== "http://broker-desk.local" || parsed.pathname !== IMPORT_CENTER_RETURN_PATH || parsed.searchParams.get("object") !== object) return null;
  parsed.searchParams.set("targetId", targetId);
  parsed.searchParams.set("flash", flash);
  parsed.hash = "#source-upload";
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function safeClientReturnTo(value: FormDataEntryValue | null, fallback: string, currentClientId?: string, allowImportCenter = false): string {
  const path = String(value ?? "").trim();
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback;
  const rawPathname = path.split(/[?#]/, 1)[0];
  let decodedPathname = rawPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return fallback;
  }
  if (decodedPathname.includes("\\") || decodedPathname.split("/").some((segment) => segment === "." || segment === "..")) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(path, "http://broker-desk.local");
  } catch {
    return fallback;
  }
  if (parsed.origin !== "http://broker-desk.local") return fallback;
  const keys = [...new Set([...parsed.searchParams.keys()])];
  if (parsed.pathname === "/clients") {
    if (keys.some((key) => !["q", "stage", "purpose", "temperature", "sort", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/parties") {
    if (keys.some((key) => !["q", "type", "lifecycle", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/organize-center") {
    if (!["", "all", "client", "party"].includes(parsed.searchParams.get("type") ?? "") || keys.some((key) => !["type", "q", "lifecycle", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (allowImportCenter && parsed.pathname === IMPORT_CENTER_RETURN_PATH) {
    return normalizeImportCenterObjectReturnTo(path, "person", true) ?? fallback;
  }
  if (currentClientId && parsed.pathname === `/clients/${encodeURIComponent(currentClientId)}` && keys.length === 0) return parsed.pathname;
  if (currentClientId && parsed.pathname === `/parties/${encodeURIComponent(currentClientId)}/edit` && keys.length === 0) return parsed.pathname;
  return fallback;
}

function getClientCreateCompletion(input: {
  returnTo: string;
  clientId: string;
  clientName: string;
  values: ClientFormValues;
  caseDraftReturn: boolean;
  auditWarning?: boolean;
}) {
  if (input.caseDraftReturn) {
    return {
      kind: "state" as const,
      state: {
        status: "idle" as const,
        fieldErrors: {},
        values: input.values,
        createdRecord: { id: input.clientId, name: input.clientName },
        ...(input.auditWarning ? { auditWarning: true } : {}),
      },
    };
  }
  let objectImportHref: string | null = null;
  objectImportHref = buildImportCenterObjectCreateRedirect(input.returnTo, "person", input.clientId, "client_created");
  return {
    kind: "redirect" as const,
    href: objectImportHref
      ?? (input.returnTo === IMPORT_CENTER_RETURN_PATH ? `${IMPORT_CENTER_RETURN_PATH}?flash=client_created` : `/clients/${encodeURIComponent(input.clientId)}?flash=client_created`),
  };
}

async function persistClientForm(
  formData: FormData,
  mode: "create" | "edit",
  previousState?: ClientFormActionState,
  compatibilityDefaults = false,
  inline = false,
) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const values = clientFormValues(formData);
  await rejectForbiddenRecordInput(formData, session, "client", values.clientId.trim() || undefined);
  const clientId = values.clientId.trim();
  // Legacy money preservation is only valid when the edit target was read
  // from the current tenant scope.  Browser-submitted hidden fields are not
  // authoritative and are deliberately not passed into parseClientForm.
  const existingClientForEdit = mode === "edit" && clientId
    ? await ensureClientOwnership(clientId, session)
    : undefined;
  const parsed = parseClientForm(formData, locale, mode, compatibilityDefaults, existingClientForEdit ? {
    annualIncome: existingClientForEdit.annualIncome,
    budgetMin: existingClientForEdit.budgetMin,
    budgetMax: existingClientForEdit.budgetMax,
  } : undefined, existingClientForEdit ? {
    phone: existingClientForEdit.phone,
    employerPhone: existingClientForEdit.employerPhone,
    employerFax: existingClientForEdit.employerFax,
  } : undefined, existingClientForEdit?.purpose);
  const partyTypeSubmitted = formData.has("partyType");
  const partyTypeRaw = values.partyType.trim();
  if (partyTypeSubmitted && partyTypeRaw && !isPartyProfileType(partyTypeRaw)) {
    parsed.fieldErrors.partyType = clientValidationMessage(locale, "partyType");
  }
  if (Object.keys(parsed.fieldErrors).length > 0) {
    if (previousState) return clientValidationState(parsed.values, parsed.fieldErrors, locale);
    throw new Error(Object.values(parsed.fieldErrors)[0] ?? "顧客データの形式が不正です。");
  }

  const fallback = mode === "create" || !clientId ? "/clients" : `/clients/${encodeURIComponent(clientId)}`;
  const returnTo = safeClientReturnTo(formData.get("returnTo"), fallback, mode === "edit" ? clientId : undefined, mode === "create");
  const submitReturnTo = safeClientReturnTo(formData.get("submitReturnTo"), returnTo, mode === "edit" ? clientId : undefined, mode === "create");
  let client;
  if (mode === "create") {
    const normalized = partyTypeRaw === "corporate" ? withoutClientIndividualFields(parsed.normalized) : parsed.normalized;
    client = await addClient({
      tenantId,
      ownerUserId: user.id,
      ...(formData.get("entryTargetId") ? { id: String(formData.get("entryTargetId")) } : {}),
      ...(formData.get("entryRequestKey") && formData.get("entryClaimToken")
        ? { entryRequest: { requestKey: String(formData.get("entryRequestKey")), claimToken: String(formData.get("entryClaimToken")) } }
        : {}),
      ...normalized,
      notes: mergePartyProfileNotes({
        type: partyTypeRaw ? partyTypeRaw as PartyProfileType : undefined,
        note: parsed.normalized.notes,
        locale,
      }),
    });
  } else {
    if (!clientId) {
      if (previousState) return clientValidationState(parsed.values, { clientId: "顧客IDは必須です。" }, locale, "顧客IDを確認してください。");
      throw new Error("顧客IDは必須です。");
    }
    const existingClient = existingClientForEdit ?? await ensureClientOwnership(clientId, session);
    const existingProfile = extractPartyProfileFromNotes(existingClient.notes);
    const effectivePartyType = partyTypeSubmitted ? (partyTypeRaw || undefined) : existingProfile.type;
    const normalizedValues = effectivePartyType === "corporate" ? withoutClientIndividualFields(parsed.normalized) : parsed.normalized;
    const normalized = {
      ...normalizedValues,
      notes: mergePartyProfileNotes({
        existingNotes: existingClient.notes,
        type: partyTypeSubmitted ? (partyTypeRaw ? partyTypeRaw as PartyProfileType : undefined) : existingProfile.type,
        role: existingProfile.role,
        note: parsed.normalized.notes,
        locale,
      }),
    };
    client = await updateClient(clientId, { tenantId, ...normalized });
    if (!client) {
      if (previousState) return clientValidationState(parsed.values, {}, locale, "顧客が見つからないか、更新権限がありません。");
      throw new Error("顧客が見つからないか、更新権限がありません。");
    }
  }

  // An inline profile edit runs inside a case workbench.  Revalidating the
  // current route here would remount the server-rendered workbench and can
  // replace its unsaved case-field draft with the old snapshot.  The drawer
  // consumes updatedRecord locally; ordinary client/party edits still
  // revalidate their normal pages below.
  if (!inline) {
    revalidatePath("/clients");
    revalidatePath(`/clients/${client.id}`);
    revalidatePath("/");
    revalidatePath("/board");
  }
  let creationAuditWarning = false;
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: mode === "create" ? "client_created" : "client_updated",
    targetType: "client",
    targetId: client.id,
    message: mode === "create" ? `顧客を新規登録しました: ${client.name}` : "顧客情報を更新しました。",
    ...(mode === "create" && formData.get("entryRequestKey")
      ? { context: { entryRequestKey: String(formData.get("entryRequestKey")), ...(formData.get("entryPayloadDigest") ? { entryPayloadDigest: String(formData.get("entryPayloadDigest")) } : {}), source: "unified_entry" } }
      : {}),
  }).catch((error: unknown) => {
    if (mode !== "create") throw error;
    creationAuditWarning = true;
  });

  // The parser resolves an untouched edit against the tenant-owned record.
  // Return that resolved purpose to inline callers as well; returning the raw
  // browser value here would let a legacy purpose look like `unspecified` in
  // the mounted workbench even though the database was preserved correctly.
  const savedFormValues: ClientFormValues = {
    ...parsed.values,
    purpose: parsed.normalized.purpose,
  };

  if (inline && mode === "edit") {
    return {
      status: "idle" as const,
      fieldErrors: {},
      values: savedFormValues,
      updatedRecord: { id: client.id, name: client.name, values: savedFormValues },
    } satisfies ClientFormActionState;
  }

  const createCompletion = mode === "create" ? getClientCreateCompletion({
    returnTo,
    clientId: client.id,
    clientName: client.name,
    values: parsed.values,
    caseDraftReturn: formData.get("caseDraftReturn") === "1",
    auditWarning: creationAuditWarning,
  }) : undefined;
  if (createCompletion?.kind === "state") return createCompletion.state satisfies ClientFormActionState;
  if (mode === "create" && creationAuditWarning) redirect(`/clients/${encodeURIComponent(client.id)}/edit?createAuditWarning=1`);

  if (compatibilityDefaults) {
    const afterSave = String(formData.get("afterSave") ?? "detail");
    if (afterSave === "quote") redirect(`/quotes/new?clientId=${client.id}`);
    if (afterSave === "list") redirect("/clients");
  }
  if (createCompletion?.kind === "redirect" && createCompletion.href.startsWith(`${IMPORT_CENTER_RETURN_PATH}?`)) redirect(createCompletion.href);
  if (mode === "create") redirect(`/clients/${client.id}?flash=client_created`);
  const partyEditPath = `/parties/${encodeURIComponent(client.id)}/edit`;
  const isPartyEdit = submitReturnTo === partyEditPath;
  redirect(withFlash(`${isPartyEdit ? partyEditPath : `/clients/${encodeURIComponent(client.id)}/edit`}?returnTo=${encodeURIComponent(returnTo)}`, isPartyEdit ? "party_updated" : "client_updated"));
}

export async function createClientFormAction(_previousState: ClientFormActionState, formData: FormData): Promise<ClientFormActionState> {
  return persistClientForm(formData, "create", _previousState, false);
}

export async function updateClientProfileAction(_previousState: ClientFormActionState, formData: FormData): Promise<ClientFormActionState> {
  return persistClientForm(formData, "edit", _previousState, false);
}

export async function updateClientProfileInlineAction(_previousState: ClientFormActionState, formData: FormData): Promise<ClientFormActionState> {
  return persistClientForm(formData, "edit", _previousState, false, true);
}

/** Compatibility wrapper for the existing /clients quick-create form. */
export async function createClient(formData: FormData): Promise<void> {
  await persistClientForm(formData, "create", undefined, true);
}

/** Compatibility wrapper for older edit callers. The Responsive Form uses updateClientProfileAction. */
export async function updateClientProfile(formData: FormData): Promise<void> {
  await persistClientForm(formData, "edit", undefined, false);
}

export async function addFollowUp(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const clientId = String(formData.get("clientId") ?? "");
  const content = String(formData.get("content") ?? "").trim();
  if (!clientId || !content) {
    throw new Error("顧客IDと内容は必須です。");
  }
  await ensureClientOwnership(clientId, session);

  const type =
    (String(formData.get("type") ?? FOLLOWUP_TYPES[5]) as FollowUpType) ??
    FOLLOWUP_TYPES[5];

  await appendFollowUp({
    tenantId,
    clientId,
    createdById: user.id,
    type,
    content,
    nextAction: String(formData.get("nextAction") ?? "").trim() || undefined,
    nextFollowUpAt: parseDate(formData.get("nextFollowUpAt")),
  });

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/");
  revalidatePath("/board");
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "followup_added",
    targetType: "client",
    targetId: clientId,
    message: "フォロー履歴を追加しました。",
  });
}

export async function updateClientStage(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const clientId = String(formData.get("clientId") ?? "");
  const stage = String(formData.get("stage") ?? "lead");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!clientId) {
    throw new Error("顧客IDは必須です。");
  }
  if (!isClientStage(stage)) {
    throw new Error("ステージの値が不正です。");
  }
  await ensureClientOwnership(clientId, session);

  await setClientStageWithLog({
    tenantId,
    clientId,
    stage,
    createdById: user.id,
    reason: reason || "顧客詳細画面でステージを手動更新",
    locale,
  });

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/clients");
  revalidatePath("/");
  revalidatePath("/board");
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "client_stage_updated",
    targetType: "client",
    targetId: clientId,
    message: `ステージを更新しました: ${stage}`,
  });
}

export async function createComplianceTask(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.create" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const clientId = String(formData.get("clientId") ?? "").trim();
  const alertType = String(formData.get("alertType") ?? "").trim();
  const alertTitle = String(formData.get("alertTitle") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!clientId || !alertTitle || !reason) {
    throw new Error("タスク作成に必要な情報が不足しています。");
  }
  if (!isComplianceAlertType(alertType)) {
    throw new Error("法定アラート種別の値が不正です。");
  }
  await ensureClientOwnership(clientId, session);

  const task = await createComplianceTaskFromAlert({
    tenantId,
    clientId,
    alertType,
    alertTitle,
    reason,
    dueAt: parseDate(formData.get("dueAt")),
    createdById: user.id,
  });

  if (!task) {
    throw new Error("顧客が見つからないため、タスクを作成できませんでした。");
  }

  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/board");
}

export async function resolveComplianceAlertAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const clientId = String(formData.get("clientId") ?? "").trim();
  const alertType = String(formData.get("alertType") ?? "").trim();
  const extendDays = parseNumber(formData.get("extendDays"), 90);

  if (!clientId) {
    throw new Error("顧客IDは必須です。");
  }
  if (!isComplianceAlertType(alertType)) {
    throw new Error("法定アラート種別の値が不正です。");
  }
  await ensureClientOwnership(clientId, session);

  const updated = await resolveComplianceAlert({
    tenantId,
    clientId,
    alertType,
    resolvedById: user.id,
    resolvedAt: parseDate(formData.get("resolvedAt")),
    extendDays,
  });
  if (!updated) {
    throw new Error("法定対応の更新対象が見つかりません。");
  }

  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/board");
}

export async function changeTaskStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.resolve" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const taskId = String(formData.get("taskId") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const returnTo = safeReturnTo(formData.get("returnTo"), `/clients/${clientId}`);
  const previousStatusRaw = String(formData.get("previousStatus") ?? "").trim();

  if (!taskId || !clientId) {
    throw new Error("タスクIDと顧客IDは必須です。");
  }
  if (!isTaskStatus(status)) {
    throw new Error("タスク状態が不正です。");
  }
  const previousStatus = isTaskStatus(previousStatusRaw) ? previousStatusRaw : undefined;
  await ensureClientOwnership(clientId, session);

  const updated = await updateTaskStatus({
    tenantId,
    taskId,
    expectedClientId: clientId,
    status,
    updatedById: user.id,
  });
  if (!updated) {
    throw new Error("タスクが見つかりません。");
  }

  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/service-requests");
  let destination = withFlash(returnTo, "request_status_updated");
  if (previousStatus) {
    destination = appendQuery(destination, "undoTaskId", taskId);
    destination = appendQuery(destination, "undoStatus", previousStatus);
    destination = appendQuery(destination, "undoClientId", clientId);
  }
  redirect(destination);
}

export async function batchUpdateServiceRequestStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.resolve" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const status = String(formData.get("status") ?? "").trim();
  const returnTo = safeReturnTo(formData.get("returnTo"), "/service-requests");
  const taskIds = formData
    .getAll("taskIds")
    .map((value) => String(value).trim())
    .filter(Boolean);

  if (!isTaskStatus(status)) {
    throw new Error("タスク状態が不正です。");
  }
  if (taskIds.length === 0) {
    throw new Error(
      tr(locale, {
        ja: "対象の対応履歴を選択してください。",
        zh: "请先选择要处理的跟进记录。",
        ko: "처리할 후속 기록을 먼저 선택해 주세요.",
      })
    );
  }

  const clients = await listClients(user.id, { sort: "follow_up", tenantId });
  const details = await Promise.all(clients.map((client) => getClientDetail(client.id, tenantId)));
  const allowedTaskClients = new Map<string, string>();
  details.forEach((detail) => detail?.tasks.forEach((task) => {
    if (task.clientId === detail.id) allowedTaskClients.set(task.id, detail.id);
  }));
  const targets = taskIds.flatMap((taskId) => {
    const expectedClientId = allowedTaskClients.get(taskId);
    return expectedClientId ? [{ taskId, expectedClientId }] : [];
  });
  const targetIds = targets.map((target) => target.taskId);
  if (targetIds.length === 0) {
    throw new Error(
      tr(locale, {
        ja: "更新可能な対応履歴が見つかりません。",
        zh: "未找到可更新的跟进记录。",
        ko: "업데이트 가능한 후속 기록이 없습니다.",
      })
    );
  }

  await Promise.all([...new Set(targets.map((target) => target.expectedClientId))]
    .map((clientId) => ensureClientOwnership(clientId, session)));
  await Promise.all(targets.map(({ taskId, expectedClientId }) =>
    updateTaskStatus({ tenantId, taskId, expectedClientId, status, updatedById: user.id })));

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "service_request_batch_updated",
    targetType: "task",
    targetId: targetIds[0],
    message: tr(locale, {
      ja: `対応履歴を一括更新しました: ${targetIds.length}件`,
      zh: `已批量更新跟进记录：${targetIds.length}条`,
      ko: `후속 기록 일괄 업데이트: ${targetIds.length}건`,
    }),
  });

  revalidatePath("/");
  revalidatePath("/service-requests");
  revalidatePath("/clients");
  redirect(withFlash(returnTo, "request_batch_updated"));
}

export async function batchUpdateContractStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const status = String(formData.get("status") ?? "").trim();
  const returnTo = safeReturnTo(formData.get("returnTo"), "/contracts");
  const contractIds = formData
    .getAll("ids")
    .map((value) => String(value).trim())
    .filter(Boolean);

  const stageByStatus: Record<string, "quoted" | "won" | "negotiating"> = {
    active: "won",
    pending: "quoted",
    closed: "negotiating",
  };
  const targetStage = stageByStatus[status];
  if (!targetStage) {
    throw new Error("契約状態が不正です。");
  }
  if (contractIds.length === 0) {
    throw new Error(
      tr(locale, {
        ja: "対象契約を選択してください。",
        zh: "请选择要更新的合同。",
        ko: "업데이트할 계약을 선택해 주세요.",
      })
    );
  }

  const hubContext = { userId: user.id, tenantId };
  const contracts = await listHubContracts(locale, hubContext);
  const clients = await listClients(user.id, { sort: "follow_up", tenantId });
  const clientStageMap = new Map(clients.map((client) => [client.id, client.stage]));
  const uniqueClientIds = [
    ...new Set(
      contractIds
        .map((contractId) => contracts.find((item) => item.id === contractId)?.clientId)
        .filter(Boolean) as string[]
    ),
  ];
  if (uniqueClientIds.length === 0) {
    throw new Error(
      tr(locale, {
        ja: "更新対象の契約が見つかりません。",
        zh: "未找到可更新的合同。",
        ko: "업데이트할 계약을 찾을 수 없습니다.",
      })
    );
  }

  const undoPairs = uniqueClientIds
    .map((clientId) => {
      const previousStage = clientStageMap.get(clientId);
      if (!previousStage || !isClientStage(previousStage)) return null;
      return { clientId, previousStage };
    })
    .filter(Boolean) as Array<{ clientId: string; previousStage: string }>;

  await Promise.all(
    uniqueClientIds.map(async (clientId) => {
      const client = await ensureClientOwnership(clientId, session);
      await setClientStage(client.id, targetStage, tenantId);
      await addAuditLog({
        tenantId,
        userId: user.id,
        action: "contract_batch_status_updated",
        targetType: "client",
        targetId: client.id,
        message: tr(locale, {
          ja: `契約一括更新: ${client.name} -> ${targetStage}`,
          zh: `合同批量更新：${client.name} -> ${targetStage}`,
          ko: `계약 일괄 업데이트: ${client.name} -> ${targetStage}`,
        }),
      });
    })
  );

  revalidatePath("/");
  revalidatePath("/contracts");
  revalidatePath("/clients");
  let destination = withFlash(returnTo, "contract_batch_updated");
  if (undoPairs.length > 0) {
    destination = appendQuery(destination, "undoClientIds", undoPairs.map((pair) => pair.clientId).join(","));
    destination = appendQuery(destination, "undoStages", undoPairs.map((pair) => pair.previousStage).join(","));
  }
  redirect(destination);
}

export async function undoContractBatchStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const returnTo = safeReturnTo(formData.get("returnTo"), "/contracts");
  const clientIds = parseCommaList(String(formData.get("clientIds") ?? ""));
  const stagesRaw = parseCommaList(String(formData.get("stages") ?? ""));

  if (clientIds.length === 0 || stagesRaw.length === 0 || clientIds.length !== stagesRaw.length) {
    throw new Error(
      tr(locale, {
        ja: "取り消しに必要な情報が不足しています。",
        zh: "撤销所需参数不完整。",
        ko: "되돌리기에 필요한 정보가 부족합니다.",
      })
    );
  }

  const validPairs: Array<{ clientId: string; stage: ClientStage }> = [];
  clientIds.forEach((clientId, index) => {
    const stage = stagesRaw[index];
    if (!isClientStage(stage)) return;
    validPairs.push({ clientId, stage });
  });

  if (validPairs.length === 0) {
    throw new Error(
      tr(locale, {
        ja: "取り消し可能な更新履歴が見つかりません。",
        zh: "未找到可撤销的更新记录。",
        ko: "되돌릴 수 있는 변경 이력이 없습니다.",
      })
    );
  }

  await Promise.all(
    validPairs.map(async ({ clientId, stage }) => {
      const client = await ensureClientOwnership(clientId, session);
      await setClientStage(client.id, stage, tenantId);
    })
  );

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "contract_batch_status_undone",
    targetType: "client",
    targetId: validPairs[0].clientId,
    message: tr(locale, {
      ja: `契約一括更新を取り消しました: ${validPairs.length}件`,
      zh: `已撤销合同批量更新：${validPairs.length}条`,
      ko: `계약 일괄 업데이트를 되돌렸습니다: ${validPairs.length}건`,
    }),
  });

  revalidatePath("/");
  revalidatePath("/contracts");
  revalidatePath("/clients");
  redirect(withFlash(returnTo, "contract_batch_undone"));
}

export async function rescheduleTaskAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.resolve" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const taskId = String(formData.get("taskId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const dueAt = parseDate(formData.get("dueAt"));
  const returnTo = safeReturnTo(formData.get("returnTo"), `/clients/${clientId}`);

  if (!taskId || !clientId || !dueAt) {
    throw new Error("タスクID・顧客ID・新しい期限は必須です。");
  }
  await ensureClientOwnership(clientId, session);

  const updated = await rescheduleTask({
    tenantId,
    taskId,
    expectedClientId: clientId,
    dueAt,
    updatedById: user.id,
  });
  if (!updated) {
    throw new Error("タスクが見つかりません。");
  }

  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/service-requests");
  redirect(withFlash(returnTo, "request_status_updated"));
}

export async function undoTaskStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.resolve" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const taskId = String(formData.get("taskId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const statusRaw = String(formData.get("status") ?? "").trim();
  const returnTo = safeReturnTo(formData.get("returnTo"), "/service-requests");
  if (!taskId || !clientId || !isTaskStatus(statusRaw)) {
    throw new Error("元に戻す情報が不足しています。");
  }
  await ensureClientOwnership(clientId, session);
  const updated = await updateTaskStatus({
    tenantId,
    taskId,
    expectedClientId: clientId,
    status: statusRaw,
    updatedById: user.id,
  });
  if (!updated) throw new Error("タスクが見つかりません。");
  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/service-requests");
  redirect(withFlash(returnTo, "request_status_undone"));
}

export async function createImportJobAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "source.upload" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const sourceType = String(formData.get("sourceType") ?? "").trim();
  const targetEntity = String(formData.get("targetEntity") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (!isImportSourceType(sourceType)) {
    throw new Error("資料種別が不正です。");
  }
  if (!isImportTargetEntity(targetEntity)) {
    throw new Error("保存先が不正です。");
  }

  const job = await addImportJob({
    tenantId,
    userId: user.id,
    sourceType,
    targetEntity,
    title,
    notes: notes || undefined,
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "import_job_created",
    targetType: "task",
    targetId: job.id,
    message: `資料読取記録を作成しました: ${job.title}`,
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?job=${job.id}`, "import_job_created"));
}

export async function updateImportJobMappingAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.override_result" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();

  const jobId = String(formData.get("jobId") ?? "").trim();
  const targetEntity = String(formData.get("targetEntity") ?? "").trim();
  const sourceColumns = formData.getAll("sourceColumn").map((value) => typeof value === "string" ? value : "");
  const targetFields = formData.getAll("targetField").map((value) => typeof value === "string" ? value : "");
  const notes = String(formData.get("notes") ?? "").trim();

  if (!jobId) {
    throw new Error("ジョブIDは必須です。");
  }
  if (!isImportTargetEntity(targetEntity)) {
    throw new Error("保存先が不正です。");
  }

  if (sourceColumns.length === 0 || targetFields.length === 0) {
    throw new Error("元列とマッピング先項目を入力してください。");
  }

  const mappingJson = buildMappingFromLists(sourceColumns, targetFields);
  if (Object.keys(mappingJson).length === 0) {
    throw new Error("有効なマッピングが作成できませんでした。");
  }

  const validation = validateImportMapping(targetEntity, mappingJson, locale);
  const status = validation.missingRequired.length === 0 ? "mapped" : "queued";
  const issues: ImportValidationIssue[] = [];
  if (validation.missingRequired.length > 0) {
    issues.push(
      createImportValidationIssue({
        code: "missing_required_mapping",
        level: "critical",
        action: "resolve_now",
        message:
          locale === "zh"
            ? `必填项目还没有保存位置（${validation.missingRequired.length} 项）`
            : locale === "ko"
              ? `필수 필드 매핑 누락 (${validation.missingRequired.length}개)`
              : `必須フィールドのマッピング不足（${validation.missingRequired.length}件）`,
        count: validation.missingRequired.length,
      })
    );
  }
  if (validation.unknownTargets.length > 0) {
    issues.push(
      createImportValidationIssue({
        code: "unknown_target_fields",
        level: "warning",
        action: "auto_fix",
        message:
          locale === "zh"
            ? `检测到无法识别的保存项目（${validation.unknownTargets.length} 项）`
            : locale === "ko"
              ? `알 수 없는 대상 필드 감지 (${validation.unknownTargets.length}개)`
              : `未知ターゲット項目を検出（${validation.unknownTargets.length}件）`,
        count: validation.unknownTargets.length,
      })
    );
  }
  if (issues.length === 0) {
    issues.push(
      createImportValidationIssue({
        code: "mapping_ready",
        level: "info",
        action: "apply_mapping",
        message:
          locale === "zh"
            ? "保存位置已确认。"
            : locale === "ko"
              ? "저장 위치가 확인되었습니다."
              : "保存先の確認が完了しました。",
      })
    );
  }
  const message = buildImportValidationMessage({
    source: "mapping",
    summary: validation.summary,
    issues,
    metrics: {
      coveredRequiredCount: validation.coveredRequiredCount,
      requiredCount: validation.requiredCount,
    },
  });

  const updated = await updateImportJobMapping({
    tenantId,
    userId: user.id,
    jobId,
    mappingJson,
    validationMessage: message,
    notes: notes || undefined,
    status,
  });
  if (!updated) {
    throw new Error("資料読取記録が見つかりません。");
  }

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "import_mapping_updated",
    targetType: "task",
    targetId: updated.id,
    message: `資料の保存先を更新しました: ${updated.title}`,
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?job=${updated.id}&advanced=1`, "import_mapping_saved"));
}

export async function autoMapImportJobAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.override_result" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();

  const jobId = String(formData.get("jobId") ?? "").trim();
  const targetEntity = String(formData.get("targetEntity") ?? "").trim();
  const sourceColumnsText = String(formData.get("sourceColumns") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (!jobId) {
    throw new Error("ジョブIDは必須です。");
  }
  if (!isImportTargetEntity(targetEntity)) {
    throw new Error("保存先が不正です。");
  }

  const sourceColumns = parseCommaList(sourceColumnsText);
  if (sourceColumns.length === 0) {
    throw new Error("自動マッピング用の元列を入力してください。");
  }

  const mappingJson = suggestImportMapping(targetEntity, sourceColumns);
  if (Object.keys(mappingJson).length === 0) {
    throw new Error("候補が見つかりませんでした。列名を確認してください。");
  }

  const validation = validateImportMapping(targetEntity, mappingJson, locale);
  const status = validation.missingRequired.length === 0 ? "mapped" : "queued";
  const issues: ImportValidationIssue[] = [];
  if (validation.missingRequired.length > 0) {
    issues.push(
      createImportValidationIssue({
        code: "missing_required_mapping",
        level: "critical",
        action: "resolve_now",
        message:
          locale === "zh"
            ? `自动整理后仍有必填项目没有保存位置（${validation.missingRequired.length} 项）`
            : locale === "ko"
              ? `자동 매핑 후에도 필수 필드 누락 (${validation.missingRequired.length}개)`
              : `自動マッピング後も必須項目が不足（${validation.missingRequired.length}件）`,
        count: validation.missingRequired.length,
      })
    );
  }
  if (validation.unknownTargets.length > 0) {
    issues.push(
      createImportValidationIssue({
        code: "unknown_target_fields",
        level: "warning",
        action: "auto_fix",
        message:
          locale === "zh"
            ? `自动整理包含无法识别的保存项目（${validation.unknownTargets.length} 项）`
            : locale === "ko"
              ? `자동 매핑에 알 수 없는 필드 포함 (${validation.unknownTargets.length}개)`
              : `自動マッピングに未知項目を含む（${validation.unknownTargets.length}件）`,
        count: validation.unknownTargets.length,
      })
    );
  }
  if (issues.length === 0) {
    issues.push(
      createImportValidationIssue({
        code: "mapping_ready",
        level: "info",
        action: "apply_mapping",
        message:
          locale === "zh"
            ? "保存位置建议已确认。"
            : locale === "ko"
              ? "저장 위치 제안이 확인되었습니다."
              : "保存先の提案を確認しました。",
      })
    );
  }
  const autoSummaryPrefix = tr(locale, {
    ja: "整理提案",
    zh: "整理建议",
    ko: "정리 제안",
  });
  const message = buildImportValidationMessage({
    source: "auto_mapping",
    summary: `${autoSummaryPrefix}: ${validation.summary}`,
    issues,
    metrics: {
      coveredRequiredCount: validation.coveredRequiredCount,
      requiredCount: validation.requiredCount,
    },
  });

  const updated = await updateImportJobMapping({
    tenantId,
    userId: user.id,
    jobId,
    mappingJson,
    validationMessage: message,
    notes: notes || undefined,
    status,
  });
  if (!updated) {
    throw new Error("資料読取記録が見つかりません。");
  }

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "import_mapping_updated",
    targetType: "task",
    targetId: updated.id,
    message: `自動マッピング候補を適用しました: ${updated.title}`,
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?job=${updated.id}`, "import_mapping_autofilled"));
}

export async function resolveImportValidationAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.override_result" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();

  const jobId = String(formData.get("jobId") ?? "").trim();
  const operation = String(formData.get("operation") ?? "").trim();
  if (!jobId) {
    throw new Error("ジョブIDは必須です。");
  }

  const jobs = await listImportJobs(user.id, 200, tenantId);
  const job = jobs.find((item) => item.id === jobId);
  if (!job) {
    throw new Error("資料読取記録が見つかりません。");
  }

  const operationLabel = tr(locale, {
    ja: operation === "auto_fix" ? "自動補正" : operation === "apply_mapping" ? "マッピング適用" : "手動修正",
    zh: operation === "auto_fix" ? "自动修复" : operation === "apply_mapping" ? "应用映射" : "手动处理",
    ko: operation === "auto_fix" ? "자동 보정" : operation === "apply_mapping" ? "매핑 적용" : "수동 수정",
  });

  const nextStatus = operation === "apply_mapping" ? "mapped" : "queued";
  const nextMessage = buildImportValidationMessage({
    source: "manual_resolution",
    summary: tr(locale, {
      ja: `検証対応済み: ${operationLabel}`,
      zh: `校验已处理：${operationLabel}`,
      ko: `검증 조치 완료: ${operationLabel}`,
    }),
    issues: [
      createImportValidationIssue({
        code: "validation_resolved",
        level: "info",
        action: "apply_mapping",
        message: tr(locale, {
          ja: `${operationLabel} を実行しました。`,
          zh: `已执行：${operationLabel}`,
          ko: `${operationLabel} 작업을 실행했습니다.`,
        }),
      }),
    ],
  });
  const nextNotes = [job.notes, `${new Date().toISOString()} ${operationLabel}`].filter(Boolean).join("\n");

  const resolved = await updateImportJobMapping({
    tenantId,
    userId: user.id,
    jobId: job.id,
    mappingJson: job.mappingJson ?? {},
    validationMessage: nextMessage,
    notes: nextNotes,
    status: nextStatus,
  });
  if (!resolved) {
    throw new Error("資料読取記録はすでに処理開始済みのため、検証結果を上書きできません。");
  }

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "import_validation_resolved",
    targetType: "task",
    targetId: job.id,
    message: `${operationLabel}: ${job.title}`,
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?job=${job.id}`, "import_validation_resolved"));
}

export async function retryImportJobAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.run" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();

  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) {
    throw new Error("ジョブIDは必須です。");
  }

  const jobs = await listImportJobs(user.id, 200, tenantId);
  const job = jobs.find((item) => item.id === jobId);
  if (!job) {
    throw new Error("資料読取記録が見つかりません。");
  }

  const retryAt = new Date().toISOString();
  const retryMemo = tr(locale, {
    ja: `再試行予約: ${retryAt}`,
    zh: `重试时间：${retryAt}`,
    ko: `재시도 예약: ${retryAt}`,
  });
  const nextNotes = [job.notes, retryMemo].filter(Boolean).join("\n");
  const preservedValidation = buildImportValidationMessage({
    source: "retry",
    summary: tr(locale, {
      ja: "再試行キューへ戻しました",
      zh: "已退回重试队列",
      ko: "재시도 대기열로 되돌렸습니다",
    }),
    issues: [
      createImportValidationIssue({
        code: "retry_queued",
        level: "info",
        action: "retry",
        message: tr(locale, {
          ja: "前回の検証情報を保持したまま再試行します。",
          zh: "已保留上次校验信息并进入重试。",
          ko: "이전 검증 정보를 유지한 채 재시도합니다.",
        }),
      }),
    ],
  });

  const retried = await updateImportJobMapping({
    tenantId,
    userId: user.id,
    jobId,
    mappingJson: job.mappingJson ?? {},
    validationMessage: preservedValidation,
    notes: nextNotes,
    status: "queued",
    allowRetry: true,
  });
  if (!retried) {
    throw new Error("資料読取記録の再処理に失敗しました。");
  }

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "import_job_retried",
    targetType: "import_job",
    targetId: jobId,
    message: tr(locale, {
      ja: `資料読取記録を再処理へ戻しました: ${retried.title}`,
      zh: `已将资料读取记录退回待处理：${retried.title}`,
      ko: `자료 읽기 기록을 다시 처리하도록 되돌렸습니다: ${retried.title}`,
    }),
    context: {
      previousStatus: job.status,
      nextStatus: "queued",
    },
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?job=${jobId}`, "import_job_retried"));
}

export async function registerAttachmentAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "source.upload" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const targetType = String(formData.get("targetType") ?? "").trim();
  const targetId = String(formData.get("targetId") ?? "").trim();
  const fileNameInput = String(formData.get("fileName") ?? "").trim();
  const fileTypeInput = String(formData.get("fileType") ?? "").trim();
  const fileSizeBytes = parseNumber(formData.get("fileSizeBytes"), 0);
  const externalStoragePathInput = String(formData.get("externalStoragePath") ?? "").trim();
  const upload = formData.get("uploadFile");

  if (!isAttachmentTargetType(targetType)) {
    throw new Error("添付対象種別が不正です。");
  }
  if (!targetId) {
    throw new Error("対象IDは必須です。");
  }

  const requestContext = createRequestContext(session);
  if (targetType === "property") await ensurePropertyOwnership(targetId, session);
  if (targetType === "party") await ensureClientOwnership(targetId, session);
  if (targetType === "contract") {
    const quote = await getQuotationById(targetId, session.tenant.id);
    const client = quote?.client?.id
      ? await resolveClientVisibilityForContext({ context: requestContext, clientId: quote.client.id })
      : null;
    if (!client?.resolution.canWrite) throw new Error("合同の関連資料に添付する権限がありません。");
  }
  if (targetType === "quote") {
    const quote = await getQuotationByIdForContext({ context: requestContext, quoteId: targetId });
    if (!quote?.client) throw new Error("提案が見つかりません。");
    const client = await resolveClientVisibilityForContext({ context: requestContext, clientId: quote.client.id });
    const property = quote.propertyId
      ? await resolvePropertyVisibilityForContext({ context: requestContext, propertyId: quote.propertyId })
      : null;
    if (!client.resolution.canWrite || (quote.propertyId && !property?.resolution.canWrite)) {
      throw new Error("提案の関連資料に添付する権限がありません。");
    }
  }

  let fileName = fileNameInput;
  let fileType = fileTypeInput || undefined;
  let size = fileSizeBytes > 0 ? fileSizeBytes : undefined;
  let storagePath: string | undefined;
  let privateContent: Buffer | undefined;

  if (upload instanceof File && upload.size > 0) {
    fileName = upload.name || fileNameInput || "upload.bin";
    fileType = upload.type || fileType || undefined;
    size = upload.size;

    assertProductionAttachmentStorageReady();
    const mode = getAttachmentStorageMode();
    if (mode === "local_private") {
      const persisted = await persistAttachmentToLocalPrivate(upload, tenantId);
      fileName = persisted.fileName;
      fileType = persisted.fileType || fileType;
      size = persisted.fileSizeBytes;
      storagePath = persisted.storagePath;
    } else if (mode === "postgres_private") {
      if (upload.size > getPostgresPrivateAttachmentLimitBytes()) {
        throw new Error("公测环境中单个附件不能超过 10 MB。");
      }
      privateContent = Buffer.from(await upload.arrayBuffer());
    } else {
      throw new Error("この環境では直接アップロードを利用できません。保存先の設定を確認してください。");
    }
  } else if (externalStoragePathInput) {
    if (isProductionRuntime()) {
      throw new Error("本番環境では外部公開URLを資料の保存先として利用できません。");
    }
    if (!isValidStoragePath(externalStoragePathInput)) {
      throw new Error("保存先URLは http(s) で指定してください。");
    }
    storagePath = externalStoragePathInput;
  }

  if (!fileName) {
    throw new Error("ファイル名またはアップロードファイルを指定してください。");
  }

  const attachment = privateContent
    ? await addPrivateAttachment({
        tenantId,
        userId: user.id,
        targetType,
        targetId,
        fileName,
        fileType,
        content: privateContent,
      })
    : await addAttachment({
        tenantId,
        userId: user.id,
        targetType,
        targetId,
        fileName,
        fileType,
        fileSizeBytes: size,
        storagePath,
      });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "attachment_registered",
    targetType: "task",
    targetId: attachment.id,
    message: `添付を登録しました: ${attachment.fileName}`,
  });

  revalidatePath("/");
  revalidatePath("/import-center");
  revalidatePath("/properties");
  revalidatePath("/contracts");
  revalidatePath("/service-requests");
  redirect(withFlash("/import-center", "attachment_registered"));
}

export async function uploadObjectAttachmentAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "source.upload" });
  assertTenantPermission(session, "record.update");
  const targetType = String(formData.get("targetType") ?? "").trim();
  const targetId = String(formData.get("targetId") ?? "").trim();
  const category = String(formData.get("category") ?? "other").trim();
  const upload = formData.get("attachmentFile");
  if (!isObjectAttachmentTargetType(targetType) || !targetId || !isObjectAttachmentCategory(category)) {
    throw new Error("添付先または分類が不正です。");
  }
  if (!(upload instanceof File) || upload.size <= 0) throw new Error("ファイルを選択してください。");
  if (!/^(application\/pdf|image\/(jpeg|png|webp|heic)|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)$/.test(upload.type)) {
    throw new Error("PDF、画像、Excel ファイルのみ登録できます。");
  }
  if (targetType === "case") await requireWritableCase(session, targetId);
  if (targetType === "party") await ensureClientOwnership(targetId, session);
  if (targetType === "property") await ensurePropertyOwnership(targetId, session);
  assertProductionAttachmentStorageReady();
  const storageMode = getAttachmentStorageMode();
  let attachment;
  if (storageMode === "local_private") {
    const persisted = await persistAttachmentToLocalPrivate(upload, session.tenant.id);
    attachment = await addAttachment({
      tenantId: session.tenant.id,
      userId: session.user.id,
      targetType,
      targetId,
      ...persisted,
    });
  } else if (storageMode === "postgres_private") {
    if (upload.size > getPostgresPrivateAttachmentLimitBytes()) {
      throw new Error("公测环境中单个附件不能超过 10 MB。");
    }
    attachment = await addPrivateAttachment({
      tenantId: session.tenant.id,
      userId: session.user.id,
      targetType,
      targetId,
      fileName: upload.name || "attachment.bin",
      fileType: upload.type,
      content: Buffer.from(await upload.arrayBuffer()),
    });
  } else {
    throw new Error("この環境では対象資料への直接添付を利用できません。");
  }
  try {
    await linkAttachmentToObject({
      tenantId: session.tenant.id,
      attachmentId: attachment.id,
      targetType,
      targetId,
      category,
      createdByUserId: session.user.id,
    });
  } catch (error) {
    await deletePrivateAttachmentForTenant({ tenantId: session.tenant.id, id: attachment.id });
    throw error;
  }
  await addAuditLog({
    tenantId: session.tenant.id,
    userId: session.user.id,
    action: "object_attachment_uploaded",
    targetType,
    targetId,
    message: `対象資料へ添付しました: ${attachment.fileName}`,
    context: { attachmentId: attachment.id, category },
  });
  const targetPath = targetType === "case" ? `/cases/${targetId}` : targetType === "party" ? `/parties/${targetId}/edit` : `/properties/${targetId}/edit`;
  revalidatePath(targetPath);
  redirect(`${targetPath}?flash=object_attachment_uploaded#object-attachments`);
}

export async function createPropertyQuickAction(
  _previousState: PropertyFormActionState,
  formData: FormData,
): Promise<PropertyFormActionState> {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  await rejectForbiddenRecordInput(formData, session, "property");

  const parsed = parsePropertyForm(formData, locale);
  if (Object.keys(parsed.fieldErrors).length > 0) {
    return propertyValidationState(parsed.values, parsed.fieldErrors, locale, undefined, parsed.businessFields);
  }
  const returnTo = safePropertyReturnTo(formData.get("returnTo"));

  const property = await addProperty({
    tenantId,
    createdByUserId: user.id,
    currentOwnerUserId: user.id,
    ...(formData.get("entryTargetId") ? { id: String(formData.get("entryTargetId")) } : {}),
    ...(formData.get("entryRequestKey") && formData.get("entryClaimToken")
      ? { entryRequest: { requestKey: String(formData.get("entryRequestKey")), claimToken: String(formData.get("entryClaimToken")) } }
      : {}),
    ...parsed.normalized,
  });

  let creationAuditWarning = false;
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "property_created",
    targetType: "property",
    targetId: property.id,
    message: tr(locale, {
      ja: `物件を登録しました: ${property.name}`,
      zh: `已新增物件：${property.name}`,
      ko: `매물을 등록했습니다: ${property.name}`,
    }),
    ...(formData.get("entryRequestKey")
      ? { context: { entryRequestKey: String(formData.get("entryRequestKey")), ...(formData.get("entryPayloadDigest") ? { entryPayloadDigest: String(formData.get("entryPayloadDigest")) } : {}), source: "unified_entry" } }
      : {}),
  }).catch(() => { creationAuditWarning = true; });

  revalidatePath("/properties");
  revalidatePath("/");

  if (formData.get("caseDraftReturn") === "1") {
    return {
      status: "idle",
      fieldErrors: {},
      values: parsed.values,
      businessFields: parsed.businessFields,
      createdRecord: { id: property.id, name: property.name },
      auditWarning: creationAuditWarning,
    } satisfies PropertyFormActionState;
  }

  const destination = `/properties/${encodeURIComponent(property.id)}/edit?returnTo=${encodeURIComponent(returnTo)}`;
  if (creationAuditWarning) redirect(`${destination}&createAuditWarning=1`);
  const importCenterDestination = buildImportCenterObjectCreateRedirect(returnTo, "property", property.id, "property_created");
  if (importCenterDestination) redirect(importCenterDestination);
  redirect(withFlash(destination, "property_created"));
}

export async function updatePropertyProfileAction(
  _previousState: PropertyFormActionState,
  formData: FormData,
): Promise<PropertyFormActionState> {
  return updatePropertyProfile(formData, _previousState, false);
}

export async function updatePropertyProfileInlineAction(
  _previousState: PropertyFormActionState,
  formData: FormData,
): Promise<PropertyFormActionState> {
  return updatePropertyProfile(formData, _previousState, true);
}

async function updatePropertyProfile(
  formData: FormData,
  _previousState: PropertyFormActionState,
  inline: boolean,
): Promise<PropertyFormActionState> {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const propertyId = String(formData.get("propertyId") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "property", propertyId || undefined);
  if (!propertyId) {
    return propertyValidationState(propertyFormValues(formData), {}, locale, tr(locale, {
      ja: "物件IDは必須です。",
      zh: "物件ID是必填项。",
      ko: "매물 ID는 필수입니다.",
    }), propertyBusinessFields(formData));
  }

  await ensurePropertyOwnership(propertyId, session);

  const parsed = parsePropertyForm(formData, locale);
  if (Object.keys(parsed.fieldErrors).length > 0) {
    return propertyValidationState(parsed.values, parsed.fieldErrors, locale, undefined, parsed.businessFields);
  }
  const returnTo = safePropertyReturnTo(formData.get("returnTo"));

  const updated = await updateProperty(propertyId, {
    tenantId,
    ...parsed.normalized,
  });
  if (!updated) {
    return propertyValidationState(parsed.values, {}, locale, tr(locale, {
      ja: "物件が見つからないか、更新権限がありません。",
      zh: "未找到物件，或没有更新权限。",
      ko: "매물을 찾을 수 없거나 업데이트 권한이 없습니다.",
    }), parsed.businessFields);
  }

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "property_updated",
    targetType: "property",
    targetId: propertyId,
    message: tr(locale, {
      ja: `物件を更新しました: ${parsed.normalized.name}`,
      zh: `已更新物件：${parsed.normalized.name}`,
      ko: `매물을 업데이트했습니다: ${parsed.normalized.name}`,
    }),
  });

  // Inline property edits run inside the case workbench.  Keep the current
  // route mounted so unsaved case fields remain in the client draft; the
  // drawer consumes updatedRecord locally.  Ordinary property edits still
  // invalidate their normal pages.
  if (!inline) {
    revalidatePath(`/properties/${propertyId}/edit`);
    revalidatePath("/properties");
    revalidatePath("/");
  }
  if (inline) {
    return {
      status: "idle",
      fieldErrors: {},
      values: parsed.values,
      businessFields: parsed.businessFields,
      updatedRecord: { id: updated.id, name: updated.name, values: { ...parsed.values, reviewState: updated.reviewState, businessFields: parsed.businessFields } as PropertyFormValues, businessFields: parsed.businessFields },
    } satisfies PropertyFormActionState;
  }
  redirect(withFlash(`/properties/${propertyId}/edit?returnTo=${encodeURIComponent(returnTo)}`, "property_updated"));
}

function parsePartyProfileForm(formData: FormData, locale: Locale, options?: { fallbackName?: string }) {
  const name = String(formData.get("name") ?? "").trim() || String(options?.fallbackName ?? "").trim();
  const partyTypeRaw = String(formData.get("partyType") ?? "individual").trim();
  const partyRoleRaw = String(formData.get("partyRole") ?? "applicant").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const lineId = String(formData.get("lineId") ?? "").trim();
  const relationHint = String(formData.get("relationHint") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (!name) {
    throw new Error(
      tr(locale, {
        ja: "氏名または会社名は必須です。",
        zh: "姓名或公司名是必填项。",
        ko: "이름 또는 회사명은 필수입니다.",
      })
    );
  }
  if (!isPartyProfileType(partyTypeRaw) || !isPartyProfileRole(partyRoleRaw)) {
    throw new Error(
      tr(locale, {
        ja: "関係者データの形式が不正です。",
        zh: "主体数据格式不正确。",
        ko: "관계자 데이터 형식이 올바르지 않습니다.",
      })
    );
  }
  if (phone && !isJapanesePhone(phone)) {
    throw new Error(tr(locale, { ja: "電話番号は日本の携帯または市外局番付きの固定電話形式で入力してください。", zh: "电话号码请输入有效的日本手机或带区号座机格式。", ko: "전화번호는 유효한 일본 휴대전화 또는 지역번호가 있는 유선전화 형식으로 입력해 주세요." }));
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(tr(locale, { ja: "メールアドレスの形式を確認してください。", zh: "请检查邮箱地址格式。", ko: "이메일 주소 형식을 확인해 주세요." }));
  }

  return {
    name,
    partyType: partyTypeRaw,
    partyRole: partyRoleRaw,
    phone: phone ? normalizeJapanesePhone(phone) : "",
    email: email || undefined,
    lineId: lineId || undefined,
    relationHint: relationHint || undefined,
    note,
    notes: buildPartyProfileNotes({
      type: partyTypeRaw,
      role: partyRoleRaw,
      status: "active",
      note,
      locale,
    }),
  };
}

export async function createPartyProfileAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  await rejectForbiddenRecordInput(formData, session, "client");
  const today = formatCaseTitleDate(new Date());
  const defaultName = tr(locale, {
    ja: `新規関係者 ${today}`,
    zh: `新主体 ${today}`,
    ko: `새 관계자 ${today}`,
  });
  const payload = parsePartyProfileForm(formData, locale, { fallbackName: defaultName });

  const client = await addClient({
    tenantId,
    ownerUserId: user.id,
    name: payload.name,
    phone: payload.phone,
    lineId: payload.lineId,
    preferredArea: payload.relationHint,
    email: payload.email,
    budgetType: "total_price",
    purpose: inferPurposeFromPartyRole(payload.partyRole),
    loanPreApprovalStatus: "not_applied",
    stage: "lead",
    temperature: "medium",
    brokerageContractType: "none",
    amlCheckStatus: "not_required",
    notes: payload.notes,
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "party_created",
    targetType: "client",
    targetId: client.id,
    message: tr(locale, {
      ja: `関係者を登録しました: ${client.name}`,
      zh: `已新增主体：${client.name}`,
      ko: `관계자를 등록했습니다: ${client.name}`,
    }),
  });

  revalidatePath("/parties");
  revalidatePath("/clients");
  revalidatePath("/");
  const afterSave = String(formData.get("afterSave") ?? "edit");
  redirect(withFlash(afterSave === "list" ? `/parties?focus=${client.id}` : `/parties/${client.id}/edit`, "party_created"));
}

function partyFormValues(formData: FormData): PartyProfileFormValues {
  const read = (key: keyof PartyProfileFormValues) => String(formData.get(key) ?? "");
  return {
    partyId: read("partyId"),
    name: read("name"),
    phone: read("phone"),
    email: read("email"),
    lineId: read("lineId"),
    partyType: read("partyType"),
    partyRole: read("partyRole"),
  };
}

function partyValidationMessage(locale: Locale, field: keyof PartyProfileFormValues): string {
  const messages: Record<Locale, Partial<Record<keyof PartyProfileFormValues, string>>> = {
    ja: {
      name: "氏名または会社名は必須です。",
      phone: "電話番号の形式を確認してください。",
      email: "メールアドレスの形式を確認してください。",
      partyType: "関係者種別を選択するか、未設定のままにしてください。",
      partyRole: "役割を選択するか、未設定のままにしてください。",
    },
    zh: {
      name: "姓名或公司名是必填项。",
      phone: "请检查电话号码格式。",
      email: "请检查邮箱地址格式。",
      partyType: "请选择主体类型，或保留为未设置。",
      partyRole: "请选择主体角色，或保留为未设置。",
    },
    ko: {
      name: "이름 또는 회사명은 필수입니다.",
      phone: "전화번호 형식을 확인해 주세요.",
      email: "이메일 주소 형식을 확인해 주세요.",
      partyType: "관계자 유형을 선택하거나 미설정으로 두세요.",
      partyRole: "역할을 선택하거나 미설정으로 두세요.",
    },
  };
  return messages[locale][field] ?? tr(locale, { ja: "入力内容を確認してください。", zh: "请检查输入内容。", ko: "입력 내용을 확인해 주세요." });
}

function partyValidationState(
  values: PartyProfileFormValues,
  fieldErrors: PartyProfileFormActionState["fieldErrors"],
  locale: Locale,
): PartyProfileFormActionState {
  return {
    status: "error",
    message: tr(locale, {
      ja: "入力内容を確認してから保存してください。",
      zh: "请修正以下字段后再保存。",
      ko: "다음 항목을 확인한 후 저장해 주세요.",
    }),
    fieldErrors,
    values,
  };
}

function parsePartyUpdateForm(formData: FormData, locale: Locale) {
  const values = partyFormValues(formData);
  const fieldErrors: PartyProfileFormActionState["fieldErrors"] = {};
  const name = values.name.trim();
  const phone = values.phone.trim();
  const partyTypeRaw = values.partyType.trim();
  const partyRoleRaw = values.partyRole.trim();
  const metadataSubmitted = formData.has("partyType") || formData.has("partyRole");
  if (!name) fieldErrors.name = partyValidationMessage(locale, "name");
  // A party linked to a customer must remain editable while its contact
  // number is pending; the empty value is intentional, not a fake number.
  if (phone && !isJapanesePhone(phone)) fieldErrors.phone = tr(locale, { ja: "電話番号は日本の携帯または市外局番付きの固定電話形式で入力してください。", zh: "电话号码请输入有效的日本手机或带区号座机格式。", ko: "전화번호는 유효한 일본 휴대전화 또는 지역번호가 있는 유선전화 형식으로 입력해 주세요." });
  if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) fieldErrors.email = partyValidationMessage(locale, "email");
  if (metadataSubmitted && partyTypeRaw && !isPartyProfileType(partyTypeRaw)) fieldErrors.partyType = partyValidationMessage(locale, "partyType");
  if (metadataSubmitted && partyRoleRaw && !isPartyProfileRole(partyRoleRaw)) fieldErrors.partyRole = partyValidationMessage(locale, "partyRole");

  return {
    values,
    fieldErrors,
    normalized: {
      name,
      phone: phone ? normalizeJapanesePhone(phone) : "",
      email: values.email.trim() || undefined,
      lineId: values.lineId.trim() || undefined,
      partyType: partyTypeRaw ? (partyTypeRaw as PartyProfileType) : undefined,
      partyRole: partyRoleRaw ? (partyRoleRaw as PartyProfileRole) : undefined,
    },
  };
}

export async function updatePartyProfileAction(
  _previousState: PartyProfileFormActionState,
  formData: FormData,
): Promise<PartyProfileFormActionState> {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  const values = partyFormValues(formData);
  const clientId = values.partyId.trim();
  await rejectForbiddenRecordInput(formData, session, "client", clientId || undefined);
  if (!clientId) {
    return partyValidationState(values, { partyId: tr(locale, { ja: "関係者IDは必須です。", zh: "主体ID是必填项。", ko: "관계자 ID는 필수입니다." }) }, locale);
  }
  await ensureClientOwnership(clientId, session);
  const existing = await getClientById(clientId, tenantId);
  if (!existing) {
    return partyValidationState(values, {}, locale);
  }
  const payload = parsePartyUpdateForm(formData, locale);
  if (Object.keys(payload.fieldErrors).length > 0) {
    return partyValidationState(payload.values, payload.fieldErrors, locale);
  }
  const notes = formData.has("partyType") || formData.has("partyRole")
    ? (() => {
        const existingMeta = extractPartyProfileFromNotes(existing.notes);
        return mergePartyProfileMetadataNotes({
          existingNotes: existing.notes,
          type: formData.has("partyType") ? payload.normalized.partyType : existingMeta.type,
          role: formData.has("partyRole") ? payload.normalized.partyRole : existingMeta.role,
          locale,
        });
      })()
    : existing.notes;

  const updated = await updateClient(clientId, {
    tenantId,
    name: payload.normalized.name,
    phone: payload.normalized.phone,
    lineId: payload.normalized.lineId,
    email: payload.normalized.email,
    budgetMin: existing.budgetMin,
    budgetMax: existing.budgetMax,
    budgetType: existing.budgetType,
    preferredArea: existing.preferredArea,
    firstChoiceArea: existing.firstChoiceArea,
    secondChoiceArea: existing.secondChoiceArea,
    purpose: existing.purpose,
    loanPreApprovalStatus: existing.loanPreApprovalStatus,
    desiredMoveInPeriod: existing.desiredMoveInPeriod,
    stage: existing.stage,
    temperature: existing.temperature,
    brokerageContractType: existing.brokerageContractType,
    brokerageContractSignedAt: existing.brokerageContractSignedAt,
    brokerageContractExpiresAt: existing.brokerageContractExpiresAt,
    importantMattersExplainedAt: existing.importantMattersExplainedAt,
    contractDocumentDeliveredAt: existing.contractDocumentDeliveredAt,
    personalInfoConsentAt: existing.personalInfoConsentAt,
    amlCheckStatus: existing.amlCheckStatus,
    nextFollowUpAt: existing.nextFollowUpAt,
    notes,
  });
  if (!updated) return partyValidationState(payload.values, {}, locale);

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "party_updated",
    targetType: "client",
    targetId: clientId,
    message: tr(locale, {
        ja: `関係者を更新しました: ${payload.normalized.name}`,
      zh: `已更新主体：${payload.normalized.name}`,
      ko: `관계자를 업데이트했습니다: ${payload.normalized.name}`,
    }),
  });

  revalidatePath(`/parties/${clientId}/edit`);
  revalidatePath("/parties");
  revalidatePath("/clients");
  revalidatePath("/");
  const returnTo = normalizePartyReturnTo(String(formData.get("returnTo") ?? ""));
  redirect(withFlash(`/parties/${encodeURIComponent(clientId)}/edit?returnTo=${encodeURIComponent(returnTo)}`, "party_updated"));
}

export async function createPartyQuickAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    redirect("/parties/new");
  }
  redirect(`/parties/new?name=${encodeURIComponent(name)}&flash=${encodeURIComponent("continue_profile")}`);
}

export async function createServiceRequestQuickAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "review_task.create" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();

  const requestedClientId = String(formData.get("clientId") ?? "").trim();
  let clientId = requestedClientId;
  if (!clientId) {
    const clients = await listClients(user.id, { sort: "follow_up", tenantId });
    clientId = clients[0]?.id ?? "";
  }
  if (!clientId) {
    throw new Error(
      tr(locale, {
        ja: "先に関係者（顧客）を1件以上登録してください。",
        zh: "请先至少创建一条主体（客户）记录。",
        ko: "먼저 관계자(고객) 데이터를 1건 이상 등록해 주세요.",
      })
    );
  }
  await ensureClientOwnership(clientId, session);

  const title =
    String(formData.get("title") ?? "").trim() ||
    tr(locale, {
      ja: "新規対応履歴",
      zh: "新建跟进记录",
      ko: "새 후속 기록",
    });
  const dueAt = parseDate(formData.get("dueAt"));
  const returnTo = safeReturnTo(formData.get("returnTo"), "/service-requests");

  const task = await addTask({
    tenantId,
    clientId,
    title,
    dueAt,
    createdById: user.id,
    status: "pending",
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "service_request_created",
    targetType: "task",
    targetId: task.id,
    message: tr(locale, {
      ja: `対応履歴を登録しました: ${title}`,
      zh: `已新增跟进记录：${title}`,
      ko: `후속 기록을 등록했습니다: ${title}`,
    }),
  });

  revalidatePath("/service-requests");
  revalidatePath("/");
  revalidatePath(`/clients/${clientId}`);
  redirect(withFlash(returnTo, "request_created"));
}

export async function createQuotation(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const clientId = String(formData.get("clientId") ?? "").trim();
  if (!clientId) {
    throw new Error("顧客IDは必須です。");
  }
  await ensureClientOwnership(clientId, session);
  const requestedPropertyId = String(formData.get("propertyId") ?? "").trim();
  if (requestedPropertyId) {
    const property = await resolvePropertyVisibilityForContext({ context: createRequestContext(session), propertyId: requestedPropertyId });
    if (!property.record || !property.resolution.canWrite) throw new Error("物件が見つからないか、関連付ける権限がありません。");
  }

  const summaryMode = String(formData.get("summaryMode") ?? "short").trim();
  const generatedShortSummary = String(formData.get("generatedShortSummary") ?? "").trim();
  const generatedFormalSummary = String(formData.get("generatedFormalSummary") ?? "").trim();
  const fallbackSummary = String(formData.get("summaryText") ?? "").trim();
  const agentNote = String(formData.get("agentNote") ?? "").trim();
  const selectedSummary = summaryMode === "formal" ? generatedFormalSummary : generatedShortSummary;
  const finalSummary =
    selectedSummary || fallbackSummary || "未入力";
  const finalSummaryWithNote = agentNote
    ? `${finalSummary}\n\n担当者メモ：${agentNote}`
    : finalSummary;

  const quote = await addQuotation({
    tenantId,
    clientId,
    propertyId: requestedPropertyId || undefined,
    quoteTitle: String(formData.get("quoteTitle") ?? "提案プラン").trim(),
    listingPrice: parseNumber(formData.get("listingPrice")),
    brokerageFee: parseNumber(formData.get("brokerageFee")),
    taxFee: parseNumber(formData.get("taxFee")),
    managementFee: parseNumber(formData.get("managementFee")),
    repairFee: parseNumber(formData.get("repairFee")),
    otherFee: parseNumber(formData.get("otherFee")),
    downPayment: parseNumber(formData.get("downPayment")),
    interestRate: parseNumber(formData.get("interestRate")),
    loanYears: parseNumber(formData.get("loanYears"), 35),
    summaryText: finalSummaryWithNote,
  });

  revalidatePath("/");
  revalidatePath("/clients");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/quotes");
  revalidatePath("/quotes/new");
  revalidatePath("/board");
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "quote_created",
    targetType: "quote",
    targetId: quote.id,
    message: `提案を作成しました: ${quote.quoteTitle}`,
  });

  const returnTo = safeReturnTo(formData.get("returnTo"), `/clients/${encodeURIComponent(clientId)}`);
  redirect(`/quotes/${quote.id}?returnTo=${encodeURIComponent(returnTo)}`);
}

export async function duplicateQuotationAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const quoteId = String(formData.get("quoteId") ?? "").trim();
  if (!quoteId) {
    throw new Error("提案IDは必須です。");
  }
  const source = await getQuotationById(quoteId, tenantId);
  if (!source || !source.client) {
    throw new Error("提案が見つかりません。");
  }
  await ensureClientOwnership(source.client.id, session);
  if (source.propertyId) {
    const property = await resolvePropertyVisibilityForContext({ context: createRequestContext(session), propertyId: source.propertyId });
    if (!property.record || !property.resolution.canWrite) throw new Error("物件が見つからないか、関連付ける権限がありません。");
  }

  const duplicated = await duplicateQuotation(quoteId, tenantId);
  if (!duplicated) {
    throw new Error("提案が見つかりません。");
  }

  revalidatePath("/");
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${quoteId}`);
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "quote_duplicated",
    targetType: "quote",
    targetId: duplicated.id,
    message: `提案を複製しました: ${duplicated.quoteTitle}`,
  });

  redirect(`/quotes/${duplicated.id}`);
}

export async function changeQuotationStatus(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const quoteId = String(formData.get("quoteId") ?? "").trim();
  const status = String(formData.get("status") ?? "draft");

  if (!quoteId) {
    throw new Error("提案IDは必須です。");
  }
  if (!isQuoteStatus(status)) {
    throw new Error("ステータスの値が不正です。");
  }
  const quote = await getQuotationById(quoteId, tenantId);
  if (!quote || !quote.client) {
    throw new Error("提案が見つかりません。");
  }
  await ensureClientOwnership(quote.client.id, session);

  await updateQuotationStatus(quoteId, status, tenantId);

  revalidatePath("/");
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${quoteId}`);
  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "quote_status_updated",
    targetType: "quote",
    targetId: quoteId,
    message: `提案ステータスを更新しました: ${status}`,
  });
}

async function assertNotLastActiveTenantOwner(input: {
  tenantId: string;
  changingMembershipId: string;
  nextRole?: TenantRole;
  nextCapability?: TenantCapabilityPreset;
  nextStatus?: "active" | "invited" | "suspended" | "removed";
}) {
  const members = await listTenantMembers(input.tenantId);
  const activeOwners = members.filter(
    (member) => member.status === "active" && member.role === "tenant_owner" && member.capability === "company_owner",
  );
  const target = members.find((member) => member.id === input.changingMembershipId);
  if (
    !target ||
    target.role !== "tenant_owner" ||
    target.capability !== "company_owner" ||
    target.status !== "active"
  ) return;
  const nextCapability = input.nextCapability ?? target.capability;
  const wouldRemainActiveOwner =
    (input.nextStatus ?? target.status) === "active" &&
    (input.nextRole ?? target.role) === "tenant_owner" &&
    nextCapability === "company_owner";
  if (!wouldRemainActiveOwner && activeOwners.length <= 1) {
    throw new Error("最后一名有效公司负责人不能降级或停用。");
  }
}

async function sendTenantMemberInvitation(input: {
  tenantId: string;
  membershipId: string;
  actorId: string;
  recordSkippedAsFailure: boolean;
}) {
  const prepared = await refreshTenantMemberInvitation({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    invitedByUserId: input.actorId,
  });
  if (!prepared) throw new Error("招待対象メンバーが見つかりません。");
  const member = prepared.member;
  if (prepared.invitationDeliveryBlocked) {
    return {
      member,
      sent: false,
      skipped: false,
      uncertain: prepared.invitationDeliveryBlocked === "unknown",
      deliveryBlocked: prepared.invitationDeliveryBlocked,
    };
  }

  let result:
    | ({ ok: true; provider: "supabase"; skipped: false; providerInvitationId: string; sentAt: Date })
    | ({ ok: true; provider: "clerk"; providerInvitationId: string; invitationUrl?: string; sentAt: Date; skipped?: boolean })
    | { ok: false; skipped: boolean; reason: string };
  let providerOutcomeUncertain = false;
  let supabaseAuthEnabled = false;
  try {
    supabaseAuthEnabled = isSupabaseAuthEnabled();
    if (supabaseAuthEnabled) {
      const value = await inviteSupabaseUserByEmail({
        email: member.user.email,
        redirectTo: process.env.BROKER_DESK_SUPABASE_INVITE_REDIRECT_URL?.trim() || undefined,
      });
      result = { ...value, provider: "supabase", ok: true, skipped: false };
    } else {
      const value = await createClerkInvitationForTenantMember(prepared);
      result = value.ok
        ? { ...value, provider: "clerk" }
        : { ok: false, skipped: value.skipped, reason: value.reason };
    }
  } catch (error) {
    const failure = supabaseAuthEnabled
      ? classifySupabaseInvitationError(error)
      : classifyClerkInvitationError(error);
    providerOutcomeUncertain = failure.uncertain;
    result = { ok: false, skipped: false, reason: failure.reason };
  }
  if (providerOutcomeUncertain) {
    // Persist an explicit unknown delivery state. It is distinct from the
    // ordinary pending/accepted state and makes the prepare primitive reject
    // later sends until an operator performs the documented recovery path.
    try {
      const updated = await updateTenantMemberInvitation({
        tenantId: input.tenantId,
        membershipId: input.membershipId,
        memberContext: member,
        invitationProvider: supabaseAuthEnabled ? "supabase" : "clerk",
        invitationStatus: "pending",
        invitationError: makeInvitationDeliveryUnknownError("reason" in result ? result.reason : "provider outcome unknown"),
        actorUserId: input.actorId,
      });
      if (!updated) return { member, sent: false, skipped: false, uncertain: true, deliveryBlocked: "unknown" as const };
      return { member: updated, sent: false, skipped: false, uncertain: true, deliveryBlocked: "unknown" as const };
    } catch {
      return { member, sent: false, skipped: false, uncertain: true };
    }
  }
  if (result.ok) {
    try {
      const updated = await updateTenantMemberInvitation({
        tenantId: input.tenantId,
        membershipId: input.membershipId,
        memberContext: member,
        invitationProvider: result.provider,
        invitationStatus: "pending",
        providerInvitationId: result.providerInvitationId,
        invitationUrl: "invitationUrl" in result ? result.invitationUrl : undefined,
        sentAt: result.sentAt,
        actorUserId: input.actorId,
      });
      if (!updated) return { member, sent: false, skipped: false, uncertain: true };
      return { member: updated, sent: true, skipped: false, uncertain: false };
    } catch {
      // Clerk succeeded, but the atomic delivery+audit finalization did not.
      // Do not encourage a blind resend of an invitation that may exist.
      return { member, sent: false, skipped: false, uncertain: true };
    }
  }

  if (input.recordSkippedAsFailure || !result.skipped) {
    try {
      const updated = await updateTenantMemberInvitation({
        tenantId: input.tenantId,
        membershipId: input.membershipId,
        memberContext: member,
        invitationProvider: isSupabaseAuthEnabled() ? "supabase" : "clerk",
        invitationStatus: "failed",
        invitationError: result.reason,
        actorUserId: input.actorId,
      });
      if (!updated) return { member, sent: false, skipped: false, uncertain: true };
      return { member: updated, sent: false, skipped: result.skipped, uncertain: false };
    } catch {
      return { member, sent: false, skipped: false, uncertain: true };
    }
  }

  // Local/non-Clerk environments still expose the explicit acceptance path.
  // The invitation is pending, not active; a real Clerk delivery can replace
  // this provider record when configured.
  const pending = await updateTenantMemberInvitation({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    memberContext: member,
    invitationProvider: "manual",
    invitationStatus: "pending",
    invitationError: result.reason,
    sentAt: new Date(),
    actorUserId: input.actorId,
  });
  if (!pending) return { member, sent: false, skipped: false, uncertain: true };
  return { member: pending, sent: false, skipped: true, uncertain: false };
}

export type CreateTenantActionState = {
  status: "idle" | "error";
  message?: string;
  resetRequestKey?: boolean;
};

async function createTenantForCurrentUserCore(formData: FormData) {
  const user = await getDefaultUser();
  if (!user) throw new Error("登录身份尚未准备好，请重新登录后再试。");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("公司名称是必填项。");
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!idempotencyKey) throw new Error("创建请求已失效，请刷新后重试。");

  const result = await createTenantAccountForUser({
    userId: user.id,
    name,
    accountType: "company",
    idempotencyKey,
  });
  return { user, result };
}

async function persistTenantCreationSideEffects({ user, result }: Awaited<ReturnType<typeof createTenantForCurrentUserCore>>) {
  const store = await cookies();
  store.set(ACTIVE_TENANT_COOKIE_NAME, result.tenant.id, { httpOnly: true, sameSite: "lax", path: "/" });
  await addAuditLog({
    tenantId: result.tenant.id,
    userId: user.id,
    action: "tenant_account_created_by_owner",
    targetType: "tenant",
    targetId: result.tenant.id,
    message: `经营主体已创建: ${result.tenant.name}`,
    context: { membershipId: result.membership.id, role: result.membership.role },
  });
  revalidatePath("/workspace");
  revalidatePath("/");
}

/** Create a company for the currently authenticated user and enter it atomically. */
export async function createTenantForCurrentUserAction(formData: FormData) {
  await persistTenantCreationSideEffects(await createTenantForCurrentUserCore(formData));
  redirect("/");
}

function createTenantActionError(error: unknown): CreateTenantActionState {
  const message = error instanceof Error ? error.message : "";
  if (message === "公司名称是必填项。" || message === "tenant name is required") {
    return { status: "error", message: "公司名称是必填项。" };
  }
  if (message.includes("请求已失效") || message === "tenant idempotency key is required") {
    return { status: "error", message: "创建请求已失效，请刷新后重试。" };
  }
  if (message.includes("idempotency key was reused with different request data")) {
    return { status: "error", message: "创建内容已变化，请重新开始本次创建。", resetRequestKey: true };
  }
  return { status: "error", message: "创建公司失败，请稍后重试。" };
}

export async function createTenantForCurrentUserFormAction(
  _previousState: CreateTenantActionState,
  formData: FormData,
): Promise<CreateTenantActionState> {
  let creation: Awaited<ReturnType<typeof createTenantForCurrentUserCore>>;
  try {
    creation = await createTenantForCurrentUserCore(formData);
  } catch (error) {
    return createTenantActionError(error);
  }
  try {
    await persistTenantCreationSideEffects(creation);
  } catch {
    return { status: "error", message: "公司已创建，但进入工作区失败，请重试。" };
  }
  redirect("/");
}

export type TenantInvitationActionMessageToken =
  | "email_verification_required"
  | "invitation_identity_not_bound"
  | "invitation_email_mismatch"
  | "invitation_payload_invalid"
  | "invitation_unavailable"
  | "accepted_workspace_switch_failed"
  | "invitation_accept_failed";

export type TenantInvitationActionState = {
  status: "idle" | "error";
  message?: TenantInvitationActionMessageToken;
};

/** Explicitly accept one pending invitation for the verified, bound identity. */
export async function acceptTenantInvitationAction(
  _previousState: TenantInvitationActionState,
  formData: FormData,
): Promise<TenantInvitationActionState> {
  let tenantId = "";
  let membershipId = "";
  let invitationAccepted = false;
  const identityNotBoundError = { status: "error", message: "invitation_identity_not_bound" } as const;
  try {
    const identity = await getVerifiedAuthIdentity();
    const externalAuthEnabled = isClerkAuthEnabled() || isSupabaseAuthEnabled();
    if (externalAuthEnabled && (!identity?.subject || !identity.email)) {
      return { status: "error", message: "email_verification_required" };
    }
    const user = await getDefaultUser();
    if (!user) {
      return identityNotBoundError;
    }
    if (externalAuthEnabled && user.externalAuthSubject !== identity?.subject) {
      return identityNotBoundError;
    }
    if (identity?.email && identity.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      return { status: "error", message: "invitation_email_mismatch" };
    }
    tenantId = String(formData.get("tenantId") ?? "").trim();
    membershipId = String(formData.get("membershipId") ?? "").trim();
    const invitationToken = String(formData.get("invitationToken") ?? "").trim();
    if (!tenantId || !membershipId || !invitationToken) {
      return { status: "error", message: "invitation_payload_invalid" };
    }

    const member = await acceptTenantInvitation({ userId: user.id, tenantId, membershipId, invitationToken });
    if (!member || member.id !== membershipId || member.tenantId !== tenantId || member.user.id !== user.id) {
      return { status: "error", message: "invitation_unavailable" };
    }
    invitationAccepted = true;
    const store = await cookies();
    store.set(ACTIVE_TENANT_COOKIE_NAME, tenantId, { httpOnly: true, sameSite: "lax", path: "/" });
    revalidatePath("/workspace");
    revalidatePath("/workspace/invitations");
  } catch {
    if (invitationAccepted) {
      return { status: "error", message: "accepted_workspace_switch_failed" };
    }
    return { status: "error", message: "invitation_accept_failed" };
  }
  redirect("/");
}

export async function createTenantAccountAction(formData: FormData) {
  const session = await requirePlatformOwnerSession();
  let account: Awaited<ReturnType<typeof createTenantAccount>>;
  try {
    const name = String(formData.get("name") ?? "").trim();
    const slug = String(formData.get("slug") ?? "").trim();
    const accountType = parseTenantAccountType(formData.get("accountType"));
    const status = parseTenantLifecycleStatus(formData.get("status"));
    const purchasedSeatCount = parseNumber(formData.get("purchasedSeatCount"), 1);
    const serviceDates = validateTenantServicePeriod({
      serviceStartAt: String(formData.get("serviceStartAt") ?? "").trim() || undefined,
      serviceEndAt: String(formData.get("serviceEndAt") ?? "").trim() || undefined,
    });
    const ownerName = String(formData.get("ownerName") ?? "").trim();
    const ownerEmail = String(formData.get("ownerEmail") ?? "").trim();

    if (!name) throw new Error("テナント名は必須です。");
    if (!ownerEmail) throw new Error("初期オーナーのメールアドレスは必須です。");
    if (!Number.isInteger(purchasedSeatCount) || purchasedSeatCount < 1) {
      throw new Error("購入席数は 1 以上の整数で指定してください。");
    }

    account = await createTenantAccount({
      operations: readOperations(formData, false),
      name,
      slug: slug || undefined,
      accountType,
      status,
      purchasedSeatCount,
      ...serviceDates,
      actorUserId: session.user.id,
      ownerName,
      ownerEmail,
    });
  } catch (error) {
    redirectPlatformAccountMutationError(formData, error, "create");
  }
  const ownerMembership = account.ownerMembers[0];
  let invitationFailed = false;
  let deliveryUncertain = false;
  let deliveryInProgress = false;
  if (ownerMembership && isTenantServiceOperational(deriveTenantServiceState(account))) {
    try {
      const delivery = await sendTenantMemberInvitation({
        tenantId: account.id,
        membershipId: ownerMembership.id,
        actorId: session.user.id,
        recordSkippedAsFailure: false,
      });
      invitationFailed = !delivery.sent && !delivery.skipped;
      deliveryUncertain = delivery.uncertain;
      deliveryInProgress = delivery.deliveryBlocked === "sending";
    } catch {
      invitationFailed = true;
    }
  }
  revalidatePath("/platform/accounts");
  const flash = deliveryUncertain ? "invitation_delivery_uncertain" : deliveryInProgress ? "invitation_delivery_in_progress" : invitationFailed ? "tenant_created_invitation_failed" : "tenant_created";
  platformAccountsRedirect(formData, flash);
}

export async function updateTenantAccountLifecycleAction(
  _previousState: PlatformAccountUpdateActionState,
  formData: FormData,
): Promise<PlatformAccountUpdateActionState> {
  const session = await requirePlatformOwnerSession();
  let account: Awaited<ReturnType<typeof updateTenantAccountLifecycle>>;
  try {
    const tenantId = String(formData.get("tenantId") ?? "").trim();
    const status = parseTenantLifecycleStatus(formData.get("status"));
    const purchasedSeatCount = parseNumber(formData.get("purchasedSeatCount"), 1);
    const serviceDates = validateTenantServicePeriod({
      serviceStartAt: String(formData.get("serviceStartAt") ?? "").trim() || undefined,
      serviceEndAt: String(formData.get("serviceEndAt") ?? "").trim() || undefined,
    });
    if (!tenantId) throw new Error("テナントIDが不正です。");
    if (!Number.isInteger(purchasedSeatCount) || purchasedSeatCount < 1) {
      throw new Error("購入席数は 1 以上の整数で指定してください。");
    }

    account = await updateTenantAccountLifecycle({
      operations: readOperations(formData, true),
      tenantId,
      status,
      purchasedSeatCount,
      ...serviceDates,
      actorUserId: session.user.id,
    });
  } catch (error) {
    const errorState = platformAccountMutationErrorState(error, "update");
    if (errorState) return errorState;
    throw error;
  }
  if (!account) return { status: "error", flash: "tenant_not_found" };

  revalidatePath("/platform/accounts");
  const returnTo = safePlatformAccountsReturnTo(formData.get("returnTo"));
  if (returnTo === PLATFORM_ACCOUNTS_RETURN_PATH) redirect("/platform/accounts?flash=tenant_updated");
  redirect(withFlash(returnTo, "tenant_updated"));
}

export type CalendarModuleActionInput = {
  tenantId: string;
  action: CalendarModuleStateAction;
  expectedVersion: number;
};

export type CalendarModuleActionResponse =
  | { ok: true; state: CalendarModuleState; summary?: CalendarModuleDisableSummary }
  | {
    ok: false;
    code: "calendar_module_forbidden" | "calendar_module_not_found" | "calendar_module_conflict" | "calendar_module_invalid" | "calendar_module_unavailable";
    error: string;
  };

export async function setCalendarModuleStateAction(input: CalendarModuleActionInput): Promise<CalendarModuleActionResponse> {
  const session = await requirePlatformOwnerSession();
  if (
    !input
    || !input.tenantId?.trim()
    || !["enable", "disable"].includes(input.action)
    || !Number.isInteger(input.expectedVersion)
    || input.expectedVersion < 1
  ) {
    return { ok: false, code: "calendar_module_invalid", error: "业务日历状态参数无效。" };
  }

  try {
    const result = await setCalendarModuleState({
      tenantId: input.tenantId.trim(),
      action: input.action,
      expectedVersion: input.expectedVersion,
      actorUserId: session.user.id,
    });
    revalidatePath("/platform/accounts");
    revalidatePath("/", "layout");
    return result;
  } catch (error) {
    if (error instanceof CalendarModuleStateError) {
      if (
        error.code === "calendar_module_forbidden"
        || error.code === "calendar_module_not_found"
        || error.code === "calendar_module_conflict"
        || error.code === "calendar_module_invalid"
        || error.code === "calendar_module_unavailable"
      ) {
        return { ok: false, code: error.code, error: error.message };
      }
    }
    throw error;
  }
}

export async function sendPlatformTenantMemberInvitationAction(formData: FormData) {
  const session = await requirePlatformOwnerSession();
  const tenantId = String(formData.get("tenantId") ?? "").trim();
  const membershipId = String(formData.get("membershipId") ?? "").trim();
  if (!tenantId || !membershipId) throw new Error("招待対象が不正です。");
  const invitation = await sendTenantMemberInvitation({
    tenantId,
    membershipId,
    actorId: session.user.id,
    recordSkippedAsFailure: true,
  });
  revalidatePath("/platform/accounts");
  const flash = invitation.uncertain ? "invitation_delivery_uncertain" : invitation.deliveryBlocked === "sending" ? "invitation_delivery_in_progress" : invitation.sent ? "invitation_sent" : "invitation_failed";
  platformAccountsRedirect(formData, flash);
}

export async function sendTenantMemberInvitationAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "member.invite" });
  const membershipId = String(formData.get("membershipId") ?? "").trim();
  if (!membershipId) throw new Error("招待対象が不正です。");
  const invitation = await sendTenantMemberInvitation({
    tenantId: session.tenant.id,
    membershipId,
    actorId: session.user.id,
    recordSkippedAsFailure: true,
  });
  revalidatePath("/settings/members");
  redirect(`/settings/members?flash=${invitation.uncertain ? "invitation_delivery_uncertain" : invitation.deliveryBlocked === "sending" ? "invitation_delivery_in_progress" : invitation.sent ? "invitation_sent" : "invitation_failed"}`);
}

export async function inviteTenantMemberAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "member.invite" });
  const tenantId = session.tenant.id;
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const capabilityPreset = parseTenantCapabilityPreset(formData.get("capabilityPreset"));
  const role = tenantRoleForCapabilityPreset(capabilityPreset);
  if (!email) throw new Error("メールアドレスは必須です。");

  const member = await inviteTenantMember({
    tenantId,
    name,
    email,
    role,
    status: "invited",
    capability: capabilityPreset,
    invitedByUserId: session.user.id,
  });
  const invitation = await sendTenantMemberInvitation({
    tenantId,
    membershipId: member.id,
    actorId: session.user.id,
    recordSkippedAsFailure: false,
  });
  if (invitation.uncertain) redirect("/settings/members?flash=invitation_delivery_uncertain");
  if (invitation.deliveryBlocked === "sending") redirect("/settings/members?flash=invitation_delivery_in_progress");
  await addAuditLog({
    tenantId,
    userId: session.user.id,
    action: "member_invited",
    targetType: "member",
    targetId: member.id,
    message: `テナントメンバーを追加しました: ${member.user.email} / ${member.role}`,
    context: {
      memberUserId: member.userId,
      role: member.role,
      capabilityPreset,
      status: member.status,
    },
  });
  revalidatePath("/settings/members");
  redirect(`/settings/members?flash=${invitation.sent ? "member_invited" : invitation.skipped ? "member_invited_pending" : "member_invitation_failed"}`);
}

export async function updateTenantMemberRoleAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "member.update_role" });
  const tenantId = session.tenant.id;
  const membershipId = String(formData.get("membershipId") ?? "").trim();
  const capabilityPreset = parseTenantCapabilityPreset(formData.get("capabilityPreset"));
  const role = tenantRoleForCapabilityPreset(capabilityPreset);
  if (!membershipId) throw new Error("メンバーIDが不正です。");

  const isSelfOwnerDemotion =
    membershipId === session.membership.id &&
    session.membership.status === "active" &&
    session.membership.role === "tenant_owner" &&
    role !== "tenant_owner";
  if (isSelfOwnerDemotion && formData.get("confirmSelfDemotion") !== "true") {
    throw new Error("自分の会社責任者権限を変更する場合は、確認にチェックしてください。");
  }

  try {
    await assertNotLastActiveTenantOwner({
      tenantId,
      changingMembershipId: membershipId,
      nextRole: role,
      nextCapability: capabilityPreset,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "最后一名有效公司负责人不能降级或停用。") {
      redirect("/settings/members?flash=last_owner_protected");
    }
    throw error;
  }
  const member = await updateTenantMemberRole({ tenantId, membershipId, role, capability: capabilityPreset, actorUserId: session.user.id });
  if (!member) throw new Error("メンバーが見つかりません。");
  await addAuditLog({
    tenantId,
    userId: session.user.id,
    action: "member_role_updated",
    targetType: "member",
    targetId: member.id,
    message: `テナントメンバーのロールを更新しました: ${member.user.email} / ${member.role}`,
    context: {
      memberUserId: member.userId,
      role: member.role,
      capabilityPreset,
      status: member.status,
    },
  });
  revalidatePath("/settings/members");
  redirect("/settings/members?flash=member_role_updated");
}

export async function updateTenantMemberStatusAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "member.remove" });
  const tenantId = session.tenant.id;
  const membershipId = String(formData.get("membershipId") ?? "").trim();
  const rawStatus = String(formData.get("status") ?? "").trim();
  const status = rawStatus === "active" || rawStatus === "suspended" || rawStatus === "removed" ? rawStatus : undefined;
  if (!membershipId || !status) throw new Error("メンバー状態が不正です。");
  if (status === "active" || status === "suspended") {
    const target = await getTenantMemberById({ tenantId, membershipId });
    if (target?.status === "removed" && status === "suspended") {
      throw new Error("已移除成员必须重新邀请，不能直接转为停用成员。");
    }
    if (target?.status === "invited") {
      throw new Error("邀请成员必须使用邀请凭证明确接受，不能直接启用或停用。");
    }
    if (status === "active" && target?.status === "removed") {
      throw new Error("邀请成员必须使用邀请凭证明确接受；已移除成员必须重新邀请。");
    }
    if (((target?.status === "active" && status === "suspended")
        || (target?.status === "suspended" && status === "active"))
        && target.invitationStatus !== "accepted") {
      throw new Error("只有已接受邀请的成员可以停用或重新启用。");
    }
  }
  if (membershipId === session.membership.id && status !== "active") {
    throw new Error("現在の自分自身のメンバー権限は停止できません。");
  }

  try {
    await assertNotLastActiveTenantOwner({ tenantId, changingMembershipId: membershipId, nextStatus: status });
  } catch (error) {
    if (error instanceof Error && error.message === "最后一名有效公司负责人不能降级或停用。") {
      redirect("/settings/members?flash=last_owner_protected");
    }
    throw error;
  }
  const lifecycle = await persistTenantMembershipStatus({
    targetTenantId: tenantId,
    status,
    updateLocal: () => updateTenantMemberStatus({ tenantId, membershipId, status, actorUserId: session.user.id }),
    recordAudit: async (member) => addAuditLog({
      tenantId,
      userId: session.user.id,
      action: status === "active" ? "member_reactivated" : status === "removed" ? "member_removed" : "member_suspended",
      targetType: "member",
      targetId: member.id,
      message: `テナントメンバー状态已更新: ${member.user.email} / ${member.status}`,
      context: { memberUserId: member.userId, role: member.role, status: member.status, supabaseAccess: isSupabaseAuthEnabled() ? "local_membership_gate" : "provider_default" },
    }),
  });
  if (!lifecycle.ok) throw new Error(lifecycle.reason);
  revalidatePath("/settings/members");
  const flash = lifecycle.warning ? "member_access_updated_audit_pending" : status === "active" ? "member_reactivated" : status === "removed" ? "member_removed" : "member_suspended";
  redirect(`/settings/members?flash=${flash}`);
}

export async function revokeTenantMemberInvitationAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "member.remove" });
  const membershipId = String(formData.get("membershipId") ?? "").trim();
  if (!membershipId) throw new Error("邀请对象不正确。");
  const member = await getTenantMemberById({ tenantId: session.tenant.id, membershipId });
  if (!member || member.status !== "invited") throw new Error("待处理的邀请不存在。");
  await updateTenantMemberInvitation({
    tenantId: session.tenant.id,
    membershipId,
    memberContext: member,
    invitationProvider: member.invitationProvider,
    invitationStatus: "revoked",
    invitationError: "revoked_by_company_owner",
    actorUserId: session.user.id,
  });
  await updateTenantMemberStatus({ tenantId: session.tenant.id, membershipId, status: "removed", actorUserId: session.user.id });
  await addAuditLog({
    tenantId: session.tenant.id,
    userId: session.user.id,
    action: "member_invitation_revoked",
    targetType: "member",
    targetId: membershipId,
    message: `成员邀请已撤销: ${member.user.email}`,
  });
  revalidatePath("/settings/members");
  redirect("/settings/members?flash=invitation_revoked");
}

export async function updateOutputTemplateSettingsAction(formData: FormData) {
  const session = await requireTenantSession({ permissions: ["template.edit_draft", "template.publish"] });
  const user = session.user;
  const tenantId = session.tenant.id;

  const current = await getOutputTemplateSettings(user.id, tenantId);
  const shouldResetToStandard = parseCheckbox(formData.get("resetToStandard"));
  const standard = getDefaultOutputTemplateSettings(user.id, tenantId);
  const versionLabel = String(formData.get("versionLabel") ?? "").trim();
  const changeNote = String(formData.get("changeNote") ?? "").trim();
  const text = (name: string, fallback: string) => {
    const value = String(formData.get(name) ?? "").trim();
    return value || fallback;
  };
  const phone = shouldResetToStandard ? standard.phone : text("phone", current.phone);
  if (phone && !isJapanesePhone(phone)) {
    throw new Error("発行元電話番号は日本の携帯または市外局番付きの固定電話形式で入力してください。");
  }

  const settings = await updateOutputTemplateSettings(user.id, {
    companyName: shouldResetToStandard ? standard.companyName : text("companyName", current.companyName),
    department: shouldResetToStandard ? standard.department : text("department", current.department),
    representative: shouldResetToStandard ? standard.representative : text("representative", current.representative),
    licenseNumber: shouldResetToStandard ? standard.licenseNumber : text("licenseNumber", current.licenseNumber),
    postalAddress: shouldResetToStandard ? standard.postalAddress : text("postalAddress", current.postalAddress),
    phone: phone ? normalizeJapanesePhone(phone) : "",
    email: shouldResetToStandard ? standard.email : text("email", current.email),
    proposalTitle: current.proposalTitle,
    estimateSheetTitle: current.estimateSheetTitle,
    fundingPlanTitle: current.fundingPlanTitle,
    assumptionMemoTitle: current.assumptionMemoTitle,
    documentClassification: current.documentClassification,
    disclaimerLine1: current.disclaimerLine1,
    disclaimerLine2: current.disclaimerLine2,
    disclaimerLine3: current.disclaimerLine3,
    showApprovalSection: current.showApprovalSection,
    showLegalStatusDigest: current.showLegalStatusDigest,
    showOutstandingBalanceTable: current.showOutstandingBalanceTable,
  }, tenantId);

  await createOutputTemplateVersion({
    tenantId,
    userId: user.id,
    versionLabel: shouldResetToStandard ? "日本標準テンプレート再適用" : versionLabel || undefined,
    changeNote: changeNote || undefined,
    settingsSnapshot: {
      companyName: settings.companyName,
      department: settings.department,
      representative: settings.representative,
      licenseNumber: settings.licenseNumber,
      postalAddress: settings.postalAddress,
      phone: settings.phone,
      email: settings.email,
      proposalTitle: settings.proposalTitle,
      estimateSheetTitle: settings.estimateSheetTitle,
      fundingPlanTitle: settings.fundingPlanTitle,
      assumptionMemoTitle: settings.assumptionMemoTitle,
      documentClassification: settings.documentClassification,
      disclaimerLine1: settings.disclaimerLine1,
      disclaimerLine2: settings.disclaimerLine2,
      disclaimerLine3: settings.disclaimerLine3,
      showApprovalSection: settings.showApprovalSection,
      showLegalStatusDigest: settings.showLegalStatusDigest,
      showOutstandingBalanceTable: settings.showOutstandingBalanceTable,
    },
    activate: true,
  });

  revalidatePath("/");
  revalidatePath("/quotes");
  revalidatePath("/settings/output-templates");
  revalidatePath("/templates");
  revalidatePath("/quotes/[id]");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "output_template_updated",
    targetType: "quote",
    targetId: settings.id,
    message: "標準出力テンプレート設定を更新しました。",
  });
}

export async function updateCaseWorkbenchFieldRulesAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "tenant.update_settings" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const submittedFieldKeys = String(formData.get("fieldKeysJson") ?? "").trim();
  let fieldKeys = CASE_WORKBENCH_FIELD_KEYS;

  if (submittedFieldKeys) {
    try {
      const parsed = JSON.parse(submittedFieldKeys);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter((item): item is string => typeof item === "string" && isCaseWorkbenchFieldKey(item));
        if (filtered.length > 0) fieldKeys = filtered;
      }
    } catch {
      fieldKeys = CASE_WORKBENCH_FIELD_KEYS;
    }
  }

  const rules = fieldKeys.map((fieldKey) => ({
    fieldKey,
    requirement: normalizeCaseFieldRequirement(formData.get(`requirement:${fieldKey}`)) ?? "optional",
  }));

  const updated = await updateCaseWorkbenchFieldRules(user.id, rules, tenantId);

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_workbench_field_rules_updated",
    targetType: "case",
    message: "情報整理の項目ルールを更新しました。",
    context: {
      ruleCount: updated.length,
      requiredCount: updated.filter((rule) => rule.requirement === "required").length,
    },
  });

  revalidatePath("/settings/case-workbench-fields");
  revalidatePath("/organize-center");
  revalidatePath("/cases/[id]", "page");
  redirect("/settings/case-workbench-fields?flash=rules_saved");
}

export async function applyOutputTemplateVersionAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "template.rollback" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const versionId = String(formData.get("versionId") ?? "").trim();
  const confirmApply = parseCheckbox(formData.get("confirmApply"));
  if (!versionId) {
    throw new Error("適用対象バージョンが未指定です。");
  }
  if (!confirmApply) {
    throw new Error("版適用前の確認チェックが未完了です。");
  }

  const applied = await applyOutputTemplateVersion({
    tenantId,
    userId: user.id,
    versionId,
  });
  if (!applied) {
    throw new Error("テンプレート記録が見つかりません。");
  }

  revalidatePath("/");
  revalidatePath("/quotes");
  revalidatePath("/settings/output-templates");
  revalidatePath("/templates");
  revalidatePath("/quotes/[id]");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "output_template_version_applied",
    targetType: "quote",
    targetId: versionId,
    message: `テンプレート記録を適用しました: ${versionId}`,
  });
}

function isAiExperienceDraftStatus(value: string): value is AiExperienceDraftStatus {
  return value === "draft" || value === "approved" || value === "rejected";
}

export async function draftAiExperiencesAction() {
  const session = await requireTenantSession({ permission: "ai.experience_review" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const result = await draftAiExperiencesFromRecentCorrections({
    userId: user.id,
    tenantId,
    limit: 200,
    minEventsPerDraft: 2,
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "ai_experience_drafts_generated",
    targetType: "ai_experience",
    message: `入力ルール提案を作成しました: ${result.createdDrafts.length}件`,
    context: {
      createdDraftCount: result.createdDrafts.length,
      skippedDuplicateCount: result.skippedDuplicateCount,
      sourceEventCount: result.sourceEventCount,
      draftIds: result.createdDrafts.map((draft) => draft.id),
    },
  });

  revalidatePath("/settings/ai-experience");
  redirect(`/settings/ai-experience?flash=experience_drafted&created=${result.createdDrafts.length}`);
}

export async function reviewAiExperienceDraftAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "ai.experience_review" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const draftId = String(formData.get("draftId") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  if (!draftId) throw new Error("入力ルール提案IDが不正です。");
  if (!isAiExperienceDraftStatus(status) || status === "draft") {
    throw new Error("入力ルール提案の審査ステータスが不正です。");
  }

  const updated = await updateAiExperienceDraftStatus({
    userId: user.id,
    tenantId,
    draftId,
    status,
  });
  if (!updated) throw new Error("入力ルール提案が見つかりません。");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "ai_experience_draft_reviewed",
    targetType: "ai_experience",
    targetId: updated.id,
    message: `入力ルール提案を${status === "approved" ? "承認" : "却下"}しました: ${updated.title}`,
    context: {
      draftId: updated.id,
      status,
      eventIds: updated.eventIds,
      scopeCandidate: updated.scopeCandidate,
      fieldKey: updated.fieldKey,
      templateId: updated.templateId,
    },
  });

  revalidatePath("/settings/ai-experience");
  redirect(`/settings/ai-experience?flash=experience_reviewed&status=${status}`);
}

// ─── Excel 物件一括保存 ────────────────────────────────────────────

type ExcelImportPayload = {
  kind?: "property_row_import" | "input_file_extraction";
  headers: string[];
  autoMapping: Record<string, string>;
  rows: Record<string, unknown>[];
  originalFilename: string;
  totalRows: number;
  inputExtraction?: InputFileExtractionResult;
  targetCaseId?: string;
};

type ExtractionReviewDecision = {
  fieldId: string;
  reviewStatus: ExtractionReviewStatus;
  editedValue?: string;
};

const WORKBENCH_FIELD_STATUS_KEY = "__workbenchFieldStatuses";

function getCaseWorkbenchFieldKeysFromForm(formData: FormData): string[] {
  const requestedFields = String(formData.get("presentFieldKeysJson") ?? "").trim();
  if (!requestedFields) return [...CASE_WORKBENCH_FIELD_KEYS];

  try {
    const parsed = JSON.parse(requestedFields);
    if (!Array.isArray(parsed)) return [...CASE_WORKBENCH_FIELD_KEYS];
    const allowed = new Set<string>([...CASE_WORKBENCH_FIELD_KEYS, ...CASE_FIELD_KEYS]);
    const fieldKeys = parsed
      .map((value) => String(value).trim())
      .filter((value) => allowed.has(value));
    return fieldKeys.length > 0 ? [...new Set(fieldKeys)] : [...CASE_WORKBENCH_FIELD_KEYS];
  } catch {
    return [...CASE_WORKBENCH_FIELD_KEYS];
  }
}

function getCaseWorkbenchFieldDecision(formData: FormData, fieldKey: string): "confirmed" | "unknown" | "not_applicable" | "rejected" {
  const decision = String(formData.get(`status:${fieldKey}`) ?? "confirmed").trim();
  if (decision === "unknown" || decision === "not_applicable" || decision === "rejected") return decision;
  return "confirmed";
}

function getCaseWorkbenchSubmittedValue(formData: FormData, fieldKey: string): string {
  const submittedFieldName = `field:${fieldKey}`;
  if (formData.has(submittedFieldName)) return String(formData.get(submittedFieldName) ?? "").trim();
  // The row snapshot is updated from the same visible control on input. It
  // preserves a non-empty value if a client rerender drops the native value
  // immediately before the server action serializes the form.
  return String(formData.get("fieldValueSnapshot") ?? "").trim();
}

function normalizeCaseWorkbenchCandidateValue(fieldKey: string, value: string): string {
  const rawValue = value.trim();
  const valueKind = getCaseFieldDefinition(fieldKey)?.valueKind;
  if (valueKind === "date") return normalizeCaseDateValue(rawValue);
  if (valueKind === "phone") return normalizeCasePhoneValue(rawValue);
  return rawValue;
}

function getCaseWorkbenchNormalizedValue(formData: FormData, fieldKey: string): string {
  const rawValue = getCaseWorkbenchSubmittedValue(formData, fieldKey);
  const valueKind = getCaseFieldDefinition(fieldKey)?.valueKind;
  if (valueKind === "date") return normalizeCaseDateValue(rawValue);
  if (valueKind === "phone") return normalizeCasePhoneValue(rawValue);
  return rawValue;
}

function safeHashAnchor(value: FormDataEntryValue | null): string {
  const anchor = String(value ?? "").trim();
  return /^[a-zA-Z0-9_-]+$/.test(anchor) ? anchor : "";
}

function safeQueryToken(value: FormDataEntryValue | null): string {
  const token = String(value ?? "").trim();
  return /^[a-zA-Z0-9_-]+$/.test(token) ? token : "";
}

function safeWorkbenchFieldToken(value: FormDataEntryValue | null): string {
  const token = String(value ?? "").trim();
  return isCaseWorkbenchFieldKey(token) || isKnownCaseFieldKey(token) ? token : "";
}

function safeScrollTop(value: FormDataEntryValue | null): string {
  const token = String(value ?? "").trim();
  return /^\d+$/.test(token) ? token : "";
}

const GUARANTEE_APPLICATION_PREVIEW_CASE_FIELD_KEYS = [
  "property.name",
  "property.roomNumber",
  "property.postalCode",
  "property.address",
  "lease.moveInDate",
  "lease.rent",
  "lease.commonFee",
  "lease.parkingFee",
  "lease.monthlyRentTotal",
  "lease.deposit",
  "lease.keyMoney",
  "lease.insuranceFee",
  "lease.keyExchangeFee",
  "applicant.name",
  "applicant.furigana",
  "applicant.gender",
  "applicant.spouse",
  "applicant.birthDate",
  "applicant.phone",
  "applicant.currentPostalCode",
  "applicant.currentAddress",
  "applicant.nationality",
  "applicant.identityDocumentType",
  "applicant.residenceStatus",
  "applicant.residencePeriod",
  "applicant.residenceCardExpiry",
  "applicant.residenceCardNumber",
  "applicant.workRestriction",
  "applicant.driverLicenseNumber",
  "applicant.driverLicenseExpiry",
  "applicant.driverLicenseConditions",
  "applicant.residenceYears",
  "applicant.housingType",
  "applicant.currentRent",
  "applicant.employerFurigana",
  "applicant.employerName",
  "applicant.employerPhone",
  "applicant.employerPostalCode",
  "applicant.employerAddress",
  "applicant.occupation",
  "applicant.jobType",
  "applicant.employmentType",
  "applicant.annualIncome",
  "applicant.payday",
  "applicant.moveReason",
  "guarantor.furigana",
  "guarantor.name",
  "guarantor.gender",
  "guarantor.spouse",
  "guarantor.relationship",
  "guarantor.birthDate",
  "guarantor.postalCode",
  "guarantor.address",
  "guarantor.driverLicenseNumber",
  "guarantor.residenceYears",
  "guarantor.housingType",
  "guarantor.phone",
  "guarantor.employerFurigana",
  "guarantor.employerName",
  "guarantor.employerAddress",
  "guarantor.occupation",
  "guarantor.jobType",
  "guarantor.employmentType",
  "guarantor.annualIncome",
  "guarantor.payday",
  "emergencyContact.furigana",
  "emergencyContact.name",
  "emergencyContact.gender",
  "emergencyContact.spouse",
  "emergencyContact.relationship",
  "emergencyContact.birthDate",
  "emergencyContact.postalCode",
  "emergencyContact.address",
  "emergencyContact.driverLicenseNumber",
  "emergencyContact.residenceYears",
  "emergencyContact.housingType",
  "emergencyContact.phone",
  "emergencyContact.employerFurigana",
  "emergencyContact.employerName",
  "emergencyContact.employerAddress",
  "emergencyContact.occupation",
  "emergencyContact.jobType",
  "emergencyContact.employmentType",
  "emergencyContact.annualIncome",
  "emergencyContact.payday",
  "coOccupants.0.furigana",
  "coOccupants.0.name",
  "coOccupants.0.relationship",
  "coOccupants.0.birthDate",
  "coOccupants.0.phone",
  "coOccupants.0.employerName",
  "coOccupants.1.furigana",
  "coOccupants.1.name",
  "coOccupants.1.relationship",
  "coOccupants.1.birthDate",
  "coOccupants.1.phone",
  "coOccupants.1.employerName",
  "coOccupants.2.furigana",
  "coOccupants.2.name",
  "coOccupants.2.relationship",
  "coOccupants.2.birthDate",
  "coOccupants.2.phone",
  "coOccupants.2.employerName",
  "broker.companyName",
  "broker.address",
  "broker.phone",
  "broker.staffName",
  "management.companyName",
  "management.address",
  "management.phone",
  "management.staffName",
] as const;

const LEGACY_GUARANTEE_APPLICATION_PREVIEW_CASE_FIELD_KEYS = new Set<string>(GUARANTEE_APPLICATION_PREVIEW_CASE_FIELD_KEYS);

function getSubmittedGuaranteePreviewCaseFieldKeys(formData: FormData): string[] {
  const fieldKeys = new Set<string>();
  for (const key of formData.keys()) {
    if (!key.startsWith("field:")) continue;
    const fieldKey = key.slice("field:".length).trim();
    if (isKnownCaseFieldKey(fieldKey) || LEGACY_GUARANTEE_APPLICATION_PREVIEW_CASE_FIELD_KEYS.has(fieldKey)) fieldKeys.add(fieldKey);
  }
  return [...fieldKeys];
}

function isExtractionReviewStatus(value: string): value is ExtractionReviewStatus {
  return (
    value === "suggested" ||
    value === "accepted" ||
    value === "edited" ||
    value === "unknown" ||
    value === "rejected"
  );
}

function buildCaseTitle(extraction: InputFileExtractionResult, fallbackTitle: string) {
  const propertyName = extraction.fields.find((field) => field.fieldKey === "property_name" || field.fieldKey === "property.name")?.normalizedValue;
  const applicantName = extraction.fields.find((field) => field.fieldKey === "applicant.name")?.normalizedValue;
  return [propertyName || applicantName, extraction.documentTypeLabel, extraction.sourceFilename || fallbackTitle]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(" / ");
}

function formatCaseTitleDate(date: Date) {
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
}

export async function createBlankBrokerageCaseAction(
  _previousState: CaseCreationActionState,
  formData: FormData,
): Promise<CaseCreationActionState> {
  try {
  const session = await requireTenantSession({ permission: "case.create" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  await rejectForbiddenRecordInput(formData, session, "case");
  const requestedTitle = String(formData.get("caseTitle") ?? "").trim();
  const workflowType = String(formData.get("workflowType") ?? "").trim();
  if (workflowType && !isCaseWorkflowType(workflowType)) throw new Error("案件类型不正确，请重新选择。");
  let associationDraft: CaseAssociationDraft;
  try {
    const rawDraft = String(formData.get("associationDraftJson") ?? "").trim();
    associationDraft = rawDraft
      ? normalizeCaseAssociationDraft(JSON.parse(rawDraft))
      : normalizeCaseAssociationDraft({
          parties: String(formData.get("primaryPartyId") ?? "").trim()
            ? [{ partyId: String(formData.get("primaryPartyId") ?? "").trim(), roles: ["主要申请人"] }]
            : [],
          primaryPropertyId: String(formData.get("primaryPropertyId") ?? "").trim() || undefined,
        });
  } catch {
    throw new Error("案件草稿格式不正确，请重新选择资料。");
  }
  const associationError = validateCaseAssociationDraft(associationDraft);
  if (associationError) throw new Error(associationError);
  const requestContext = createRequestContext(session);
  const partyResults = await Promise.all(
    associationDraft.parties.map((party) => resolveClientVisibilityForContext({ context: requestContext, clientId: party.partyId })),
  );
  if (partyResults.some((result) => !result.record || !result.resolution.canWrite)) {
    throw new Error("选择的人物不存在或当前用户无法使用。");
  }
  const propertyResult = associationDraft.primaryPropertyId
    ? await resolvePropertyVisibilityForContext({ context: requestContext, propertyId: associationDraft.primaryPropertyId })
    : null;
  if (associationDraft.primaryPropertyId && (!propertyResult?.record || !propertyResult.resolution.canWrite)) {
    throw new Error("选择的物件不存在或当前用户无法使用。");
  }
  const primaryPartyId = getPrimaryPartyId(associationDraft);
  const primaryParty = primaryPartyId
    ? partyResults[associationDraft.parties.findIndex((party) => party.partyId === primaryPartyId)]?.record
    : undefined;
  if (primaryPartyId && !primaryParty?.name?.trim()) {
    throw new Error("主要申请人资料缺少姓名，无法保存关联。");
  }
  const primaryProperty = propertyResult?.record;
  const today = formatCaseTitleDate(new Date());
  const defaultTitle = tr(locale, {
    ja: `新規案件 ${today}`,
    zh: `新开案件 ${today}`,
    ko: `새 안건 ${today}`,
  });
  const relationshipTitle = [primaryParty?.name, primaryProperty?.name].filter(Boolean).join(" / ");
  const initialConfirmedData = writeCaseAssociationData(
    {},
    associationDraft,
    { primaryPartyName: primaryParty?.name, propertyName: primaryProperty?.name },
  );
  if (workflowType) {
    initialConfirmedData.__workflowType = workflowType;
  }

  const brokerageCase = await saveBrokerageCaseExtractionReview({
    tenantId,
    userId: user.id,
    caseType: "unit_sale",
    caseTitle: requestedTitle || relationshipTitle || defaultTitle,
    primaryPropertyId: associationDraft.primaryPropertyId,
    status: "draft",
    confirmedDataJson: initialConfirmedData,
    sourceImportJobIds: [],
    reviewItems: [],
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_created_blank",
    targetType: "case",
    targetId: brokerageCase.id,
    message: tr(locale, {
      ja: `空の案件を作成しました: ${brokerageCase.caseTitle}`,
      zh: `已创建空案件：${brokerageCase.caseTitle}`,
      ko: `빈 안건을 만들었습니다: ${brokerageCase.caseTitle}`,
    }),
    context: {
      source: "case_create_flow",
      primaryPartyId,
      primaryPropertyId: associationDraft.primaryPropertyId,
      associatedPartyIds: associationDraft.parties.map((party) => party.partyId),
      workflowType,
    },
  });

  revalidatePath("/import-center");
  revalidatePath("/organize-center");
  revalidatePath(`/cases/${brokerageCase.id}`);
    redirect(`/cases/${encodeURIComponent(brokerageCase.id)}?flash=blank_case_created`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return {
      status: "error",
      message: error instanceof Error ? error.message : "案件保存失败，请保留当前草稿后重试。",
    };
  }
}

export async function saveCaseAssociationsAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const caseId = String(formData.get("caseId") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "case", caseId || undefined);
  if (!caseId) throw new Error("案件IDが不正です。");

  let associationDraft: CaseAssociationDraft;
  try {
    associationDraft = normalizeCaseAssociationDraft(JSON.parse(String(formData.get("associationDraftJson") ?? "{}")));
  } catch {
    throw new Error("案件资料草稿格式不正确，请重新操作。");
  }
  const associationError = validateCaseAssociationDraft(associationDraft);
  if (associationError) throw new Error(associationError);

  const brokerageCase = await requireWritableCase(session, caseId);
  const requestContext = createRequestContext(session);
  const partyResults = await Promise.all(
    associationDraft.parties.map((party) => resolveClientVisibilityForContext({ context: requestContext, clientId: party.partyId })),
  );
  if (partyResults.some((result) => !result.record || !result.resolution.canWrite)) {
    throw new Error("选择的人物不存在或当前用户无法使用。");
  }
  const propertyResult = associationDraft.primaryPropertyId
    ? await resolvePropertyVisibilityForContext({ context: requestContext, propertyId: associationDraft.primaryPropertyId })
    : null;
  if (associationDraft.primaryPropertyId && (!propertyResult?.record || !propertyResult.resolution.canWrite)) {
    throw new Error("选择的物件不存在或当前用户无法使用。");
  }

  const primaryPartyId = getPrimaryPartyId(associationDraft);
  const primaryParty = primaryPartyId
    ? partyResults[associationDraft.parties.findIndex((party) => party.partyId === primaryPartyId)]?.record
    : undefined;
  if (primaryPartyId && !primaryParty?.name?.trim()) {
    throw new Error("主要申请人资料缺少姓名，无法保存关联。");
  }
  const previousAssociation = readCaseAssociationDraft(brokerageCase.confirmedDataJson);
  const previousPrimaryPartyId = getPrimaryPartyId(previousAssociation);
  const previousPrimaryPartyResult = previousPrimaryPartyId && previousPrimaryPartyId !== primaryPartyId
    ? await resolveClientVisibilityForContext({ context: requestContext, clientId: previousPrimaryPartyId })
    : undefined;
  const previousPrimaryPropertyId = previousAssociation.primaryPropertyId;
  const previousPropertyResult = previousPrimaryPropertyId && previousPrimaryPropertyId !== associationDraft.primaryPropertyId
    ? await resolvePropertyVisibilityForContext({ context: requestContext, propertyId: previousPrimaryPropertyId })
    : undefined;
  const nextConfirmedData = writeCaseAssociationData(
    brokerageCase.confirmedDataJson,
    associationDraft,
    {
      primaryPartyName: primaryParty?.name,
      propertyName: propertyResult?.record?.name,
      previousPrimaryPartyName: previousPrimaryPartyResult?.record?.name,
      previousPrimaryPropertyName: previousPropertyResult?.record?.name,
    },
  );
  const updatedCase = await updateBrokerageCaseConfirmedData({
    userId: user.id,
    tenantId,
    caseId,
    confirmedDataJson: nextConfirmedData,
    primaryPropertyId: associationDraft.primaryPropertyId ?? null,
  });
  if (!updatedCase) throw new Error("案件が見つからないか、保存できませんでした。");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_associations_updated",
    targetType: "case",
    targetId: caseId,
    message: "案件资料关联已更新。",
    context: {
      associatedPartyIds: associationDraft.parties.map((party) => party.partyId),
      primaryPropertyId: associationDraft.primaryPropertyId,
    },
  });
  revalidatePath(`/cases/${encodeURIComponent(caseId)}`);
  revalidatePath("/organize-center");
  redirect(`/cases/${encodeURIComponent(caseId)}?flash=case_associations_updated`);
}

export async function readExistingCasePersonInfoAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const caseId = String(formData.get("caseId") ?? "").trim();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const targetGroup = String(formData.get("targetGroup") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "case", caseId || undefined);
  if (!caseId) throw new Error("案件IDが不正です。");
  if (targetGroup !== "applicant") throw new Error("読み込み対象の人物グループが不正です。");
  if (!clientId) throw new Error("読み込む人物を選択してください。");

  const brokerageCase = await requireWritableCase(session, caseId);
  const requestContext = createRequestContext(session);
  const clientResult = await resolveClientVisibilityForContext({ context: requestContext, clientId });
  if (!clientResult.record || !clientResult.resolution.canRead) {
    throw new Error("選択した人物が存在しないか、現在のテナントで利用できません。");
  }
  if (clientResult.record.lifecycleStatus === "archived") {
    throw new Error("選択した人物が存在しないか、現在のテナントで利用できません。");
  }

  const overwriteFieldKeys = new Set(
    formData.getAll("overwriteFieldKey")
      .map((value) => String(value).trim())
      .filter(isCasePersonPrefillFieldKey),
  );
  const sourceValues = buildApplicantPrefillValues(clientResult.record);
  const nextConfirmedData: Record<string, unknown> = { ...brokerageCase.confirmedDataJson };
  const existingStatusMap =
    nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] && typeof nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] === "object"
      ? { ...(nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] as Record<string, string>) }
      : {};
  const changedFieldKeys: string[] = [];

  for (const { fieldKey } of CASE_PERSON_PREFILL_FIELDS) {
    const sourceValue = sourceValues[fieldKey];
    if (!sourceValue) continue;
    const previousValue = getCaseFieldValue(brokerageCase.confirmedDataJson, fieldKey);
    if (previousValue && !overwriteFieldKeys.has(fieldKey as CasePersonPrefillFieldKey)) continue;
    if (previousValue === sourceValue) continue;
    clearCaseFieldValueAliases(nextConfirmedData, fieldKey);
    nextConfirmedData[fieldKey] = sourceValue;
    existingStatusMap[fieldKey] = previousValue ? "edited" : "confirmed";
    changedFieldKeys.push(fieldKey);
  }

  nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] = existingStatusMap;
  const updatedCase = await updateBrokerageCaseConfirmedData({
    userId: user.id,
    tenantId,
    caseId,
    confirmedDataJson: nextConfirmedData,
  });
  if (!updatedCase) throw new Error("案件が見つからないか、保存できませんでした。");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_person_info_prefilled",
    targetType: "case",
    targetId: caseId,
    message: "既存人物情報を案件の申込者欄へ読み込みました。",
    context: { clientId, targetGroup, changedFieldKeys },
  });
  revalidatePath(`/cases/${encodeURIComponent(caseId)}`);
  const params = new URLSearchParams({ view: "overview", node: "participants_applicant_basic" });
  params.set("flash", changedFieldKeys.length > 0 ? "case_person_prefilled" : "case_person_prefill_noop");
  if (changedFieldKeys[0]) params.set("field", changedFieldKeys[0]);
  redirect(`/cases/${encodeURIComponent(caseId)}?${params.toString()}`);
}

export async function refreshObjectImportReviewAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.accept_result" });
  const targetId = String(formData.get("importTargetId") ?? "").trim();
  const fieldId = String(formData.get("fieldId") ?? "").trim();
  const expectedVersion = String(formData.get("expectedVersion") ?? "").trim();
  const observedVersion = String(formData.get("observedVersion") ?? "").trim();
  const expectedCandidateValue = String(formData.get("expectedCandidateValue") ?? "");
  if (!targetId || !fieldId || !expectedVersion || !observedVersion) throw new Error("object_import_review_refresh_invalid");
  const result = await refreshObjectImportReview({
    context: createRequestContext(session), targetId, fieldId, expectedVersion, observedVersion, expectedCandidateValue,
  });
  if (!result.ok && result.reason !== "conflict" && result.reason !== "already_reviewed") {
    throw new Error(`object_import_review_refresh_${result.reason}`);
  }
  const target = await getObjectImportTarget({ tenantId: session.tenant.id, userId: session.user.id, id: targetId });
  const caseId = result.ok ? result.caseId : target?.caseId;
  const params = new URLSearchParams();
  const importJobId = String(formData.get("importJobId") ?? target?.importJobId ?? "").trim();
  const field = String(formData.get("field") ?? "").trim();
  const returnNode = safeQueryToken(formData.get("returnNode"));
  const returnView = safeQueryToken(formData.get("returnView"));
  const returnScrollTop = safeScrollTop(formData.get("returnScrollTop"));
  const returnAnchor = safeHashAnchor(formData.get("returnAnchor"));
  if (returnNode) params.set("node", returnNode);
  if (returnView) params.set("view", returnView);
  if (returnScrollTop) params.set("scrollTop", returnScrollTop);
  if (importJobId) params.set("objectImportJob", importJobId);
  if (field) params.set("field", field);
  params.set("flash", result.ok ? "object_import_review_rebased" : result.reason === "already_reviewed" ? "object_import_review_already_reviewed" : "object_import_review_conflict");
  if (caseId) {
    revalidatePath(`/cases/${caseId}`);
    redirect(`/cases/${encodeURIComponent(caseId)}?${params.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
  }
  if (!target || (target.targetType !== "property" && target.targetType !== "party")) throw new Error(`object_import_review_refresh_${"reason" in result ? result.reason : "conflict"}`);
  const path = safeObjectImportRefreshReturnTo(formData.get("returnTo"), target.targetType, target.targetId);
  revalidatePath(path);
  const redirectUrl = new URL(path, "http://broker-desk.local");
  for (const [key, value] of params) redirectUrl.searchParams.set(key, value);
  if (returnAnchor) redirectUrl.hash = `#${returnAnchor}`;
  redirect(`${redirectUrl.pathname}${redirectUrl.search}${redirectUrl.hash}`);
}

export async function saveCaseWorkbenchAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const caseId = String(formData.get("caseId") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "case", caseId || undefined);
  if (!caseId) throw new Error("案件IDが不正です。");
  const brokerageCase = await requireWritableCase(session, caseId);
  const objectReviewRaw = String(formData.get("objectImportReviewJson") ?? "").trim();
  let parsedObjectReview: { targetId?: unknown; fieldId?: unknown; expectedVersion?: unknown; expectedCandidateValue?: unknown; caseFieldKey?: unknown; preserveExisting?: unknown; importJobId?: unknown } | undefined;
  if (objectReviewRaw) {
    try {
      parsedObjectReview = JSON.parse(objectReviewRaw) as typeof parsedObjectReview;
    } catch {
      throw new Error("object_import_review_invalid");
    }
  }
  const [reviewItems, fieldRules] = await Promise.all([
    listExtractionReviewItems({ userId: user.id, tenantId, caseId }),
    listCaseWorkbenchFieldRules(user.id, tenantId),
  ]);
  const ruleMap = buildCaseWorkbenchRuleMap(fieldRules);
  const progressBefore = getCaseWorkbenchProgressSnapshot({
    confirmedData: brokerageCase.confirmedDataJson,
    reviewItems,
    ruleMap,
  });

  const nextConfirmedData: Record<string, unknown> = { ...brokerageCase.confirmedDataJson };
  const existingStatusMap =
    nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] && typeof nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] === "object"
      ? { ...(nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] as Record<string, string>) }
      : {};

  const fieldKeysToSave = getCaseWorkbenchFieldKeysFromForm(formData);
  const useCandidateFieldKey = String(formData.get("useCandidateField") ?? "").trim();
  const saveMode = String(formData.get("saveMode") ?? "").trim();
  const shouldBatchUseCandidates = saveMode === "confirm_visible_candidates" || saveMode === "confirm_trusted_candidates";
  const returnAnchor = safeHashAnchor(formData.get("returnAnchor"));
  const returnView = safeQueryToken(formData.get("returnView"));
  const returnScrollTop = safeScrollTop(formData.get("returnScrollTop"));
  const guaranteeTemplate = safeQueryToken(formData.get("guaranteeTemplate"));
  const returnNode = safeQueryToken(formData.get("returnNode"));
  const returnField = safeWorkbenchFieldToken(formData.get("returnField"));
  const continuationFieldKey = returnField && !fieldKeysToSave.includes(returnField) ? returnField : "";
  const requiredMissingFieldKey = fieldKeysToSave.find((fieldKey) => {
    const decision = getCaseWorkbenchFieldDecision(formData, fieldKey);
    if (decision !== "confirmed") return false;
    const definition = getCaseFieldDefinition(fieldKey);
    const information = definition ? getCaseFieldInformation(definition) : undefined;
    if (!information || resolveCaseWorkbenchFieldRequirement(fieldKey, information.importance, ruleMap) !== "required") return false;
    const rawValue = getCaseWorkbenchNormalizedValue(formData, fieldKey);
    const candidateValue = normalizeCaseWorkbenchCandidateValue(fieldKey, String(formData.get(`candidate:${fieldKey}`) ?? ""));
    const nextValue = (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) && candidateValue ? candidateValue : rawValue;
    return !nextValue;
  });
  if (requiredMissingFieldKey) {
    const requiredParams = new URLSearchParams();
    if (returnView) requiredParams.set("view", returnView);
    requiredParams.set("flash", "case_required_field_missing");
    requiredParams.set("field", requiredMissingFieldKey);
    if (returnScrollTop) requiredParams.set("scrollTop", returnScrollTop);
    redirect(`/cases/${caseId}?${requiredParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
  }
  const invalidDateFieldKey = fieldKeysToSave.find((fieldKey) => {
    if (getCaseFieldDefinition(fieldKey)?.valueKind !== "date") return false;
    const rawValue = getCaseWorkbenchNormalizedValue(formData, fieldKey);
    const candidateValue = normalizeCaseWorkbenchCandidateValue(fieldKey, String(formData.get(`candidate:${fieldKey}`) ?? ""));
    const nextValue = (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) && candidateValue ? candidateValue : rawValue;
    return Boolean(nextValue) && !isValidCaseDateInput(nextValue);
  });
  if (invalidDateFieldKey) {
    const invalidParams = new URLSearchParams();
    if (returnView) invalidParams.set("view", returnView);
    invalidParams.set("flash", "case_field_invalid");
    invalidParams.set("field", invalidDateFieldKey);
    if (returnScrollTop) invalidParams.set("scrollTop", returnScrollTop);
    redirect(`/cases/${caseId}?${invalidParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
  }
  const invalidPostalFieldKey = fieldKeysToSave.find((fieldKey) => {
    if (getCaseFieldDefinition(fieldKey)?.valueKind !== "postal_code") return false;
    const rawValue = getCaseWorkbenchNormalizedValue(formData, fieldKey);
    const candidateValue = normalizeCaseWorkbenchCandidateValue(fieldKey, String(formData.get(`candidate:${fieldKey}`) ?? ""));
    const nextValue = (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) && candidateValue ? candidateValue : rawValue;
    return Boolean(nextValue) && !isValidJapanesePostalCode(nextValue);
  });
  const locale = await getLocale();
  const invalidContactFieldKey = fieldKeysToSave.find((fieldKey) => {
    const rawValue = getCaseWorkbenchNormalizedValue(formData, fieldKey);
    const candidateValue = normalizeCaseWorkbenchCandidateValue(fieldKey, String(formData.get(`candidate:${fieldKey}`) ?? ""));
    const nextValue = (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) && candidateValue ? candidateValue : rawValue;
    let decision = getCaseWorkbenchFieldDecision(formData, fieldKey);
    if (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) decision = "confirmed";
    if (decision === "unknown" || decision === "not_applicable" || decision === "rejected") return false;
    return Boolean(getCaseContactValidationError(fieldKey, nextValue, locale));
  });
  if (invalidContactFieldKey) {
    const invalidParams = new URLSearchParams();
    if (returnView) invalidParams.set("view", returnView);
    invalidParams.set("flash", "case_field_invalid");
    invalidParams.set("field", invalidContactFieldKey);
    if (returnScrollTop) invalidParams.set("scrollTop", returnScrollTop);
    redirect(`/cases/${caseId}?${invalidParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
  }
  if (invalidPostalFieldKey) {
    const invalidParams = new URLSearchParams();
    if (returnView) invalidParams.set("view", returnView);
    invalidParams.set("flash", "case_field_invalid");
    invalidParams.set("field", invalidPostalFieldKey);
    if (returnScrollTop) invalidParams.set("scrollTop", returnScrollTop);
    redirect(`/cases/${caseId}?${invalidParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
  }
  fieldKeysToSave.forEach((fieldKey) => {
    const previousValue = getCaseFieldValue(brokerageCase.confirmedDataJson, fieldKey);
    let nextValue = getCaseWorkbenchNormalizedValue(formData, fieldKey);
    let decision = getCaseWorkbenchFieldDecision(formData, fieldKey);
    if (fieldKey === useCandidateFieldKey || shouldBatchUseCandidates) {
      const candidateValue = normalizeCaseWorkbenchCandidateValue(fieldKey, String(formData.get(`candidate:${fieldKey}`) ?? ""));
      if (candidateValue) {
        nextValue = candidateValue;
        decision = "confirmed";
      }
    }
    if (decision === "unknown" || decision === "not_applicable" || decision === "rejected") {
      clearCaseFieldValueAliases(nextConfirmedData, fieldKey);
      existingStatusMap[fieldKey] = decision;
      return;
    }

    if (nextValue) {
      nextConfirmedData[fieldKey] = nextValue;
      if (nextValue !== previousValue) {
        existingStatusMap[fieldKey] = previousValue ? "edited" : "confirmed";
      } else if (existingStatusMap[fieldKey] !== "confirmed" && existingStatusMap[fieldKey] !== "edited") {
        existingStatusMap[fieldKey] = "confirmed";
      }
    } else {
      clearCaseFieldValueAliases(nextConfirmedData, fieldKey);
      delete existingStatusMap[fieldKey];
    }
  });

  const postalCompletionResult = applyJapanesePostalCodeAddressCompletions({
    confirmedData: nextConfirmedData,
    statusMap: existingStatusMap,
  });

  nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] = existingStatusMap;
  const progressAfter = getCaseWorkbenchProgressSnapshot({
    confirmedData: nextConfirmedData,
    reviewItems,
    ruleMap,
  });
  const progressGain = Math.max(0, progressBefore.open - progressAfter.open);
  const eventFieldKeys = [...new Set([...fieldKeysToSave, ...postalCompletionResult.completedFieldKeys])];
  const labelsByFieldKey = Object.fromEntries(eventFieldKeys.map((fieldKey) => [fieldKey, fieldKey]));
  const correctionEventDrafts = buildWorkbenchCorrectionEvents({
    caseId,
    trigger: "case_workbench_save",
    fieldKeys: eventFieldKeys,
    labelsByFieldKey,
    beforeData: brokerageCase.confirmedDataJson,
    afterData: nextConfirmedData,
    reviewItems,
  });

  const objectReviewFieldKey = String(parsedObjectReview?.caseFieldKey ?? "").trim();
  const objectReviewSubmittedValue = objectReviewFieldKey ? getCaseWorkbenchNormalizedValue(formData, objectReviewFieldKey) : "";
  const objectReviewExistingValue = objectReviewFieldKey ? getCaseFieldValue(brokerageCase.confirmedDataJson, objectReviewFieldKey) : "";
  const preserveExistingObjectReview = parsedObjectReview?.preserveExisting === true || parsedObjectReview?.preserveExisting === "true";
  const objectReviewDecision = preserveExistingObjectReview && objectReviewSubmittedValue.trim() === objectReviewExistingValue.trim() ? "reject" : "confirm";
  const updatedResult = await saveCaseWorkbenchWithObjectReview({
    context: createRequestContext(session),
    caseId,
    confirmedDataJson: nextConfirmedData,
    objectReview: parsedObjectReview
      ? {
          context: createRequestContext(session),
          targetId: String(parsedObjectReview.targetId ?? ""),
          fieldId: String(parsedObjectReview.fieldId ?? ""),
          expectedVersion: String(parsedObjectReview.expectedVersion ?? ""),
          expectedCandidateValue: String(parsedObjectReview.expectedCandidateValue ?? ""),
          decision: objectReviewDecision,
          caseFieldKey: objectReviewFieldKey,
          value: objectReviewDecision === "confirm" ? objectReviewSubmittedValue : undefined,
          caseFieldValue: objectReviewDecision === "confirm" ? getCaseFieldValue(nextConfirmedData, objectReviewFieldKey) : undefined,
        }
      : undefined,
  });
  if (!updatedResult.ok) {
    if (updatedResult.reason === "case_not_writable") throw new Error("案件の保存に失敗しました。");
    if (updatedResult.reason === "conflict" || updatedResult.reason === "already_reviewed") {
      const reviewConflictParams = new URLSearchParams();
      if (guaranteeTemplate) reviewConflictParams.set("guaranteeTemplate", guaranteeTemplate);
      if (returnNode) reviewConflictParams.set("node", returnNode);
      if (returnView) reviewConflictParams.set("view", returnView);
      if (returnScrollTop) reviewConflictParams.set("scrollTop", returnScrollTop);
      const objectReviewJobId = safeQueryToken(String(parsedObjectReview?.importJobId ?? ""));
      if (objectReviewJobId) reviewConflictParams.set("objectImportJob", objectReviewJobId);
      reviewConflictParams.set("flash", updatedResult.reason === "already_reviewed" ? "object_import_review_already_reviewed" : "object_import_review_conflict");
      const reviewFieldKey = objectReviewFieldKey || returnField;
      if (reviewFieldKey) reviewConflictParams.set("field", reviewFieldKey);
      redirect(`/cases/${caseId}?${reviewConflictParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
    }
    throw new Error(`object_import_review_${updatedResult.reason}`);
  }
  const updatedCase = updatedResult.brokerageCase;

  const correctionEvents = await addCorrectionEvents({
    userId: user.id,
    tenantId,
    events: correctionEventDrafts,
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_workbench_saved",
    targetType: "import_job",
    targetId: caseId,
    message: `案件ワークベンチを保存しました: ${updatedCase.caseTitle}`,
    context: {
      caseId,
      confirmedFieldCount: Object.keys(nextConfirmedData).filter((key) => !key.startsWith("__")).length,
      progressCompletedBefore: progressBefore.completed,
      progressCompletedAfter: progressAfter.completed,
      progressOpenBefore: progressBefore.open,
      progressOpenAfter: progressAfter.open,
      progressGain,
      postalCodeLookupCount: postalCompletionResult.lookupCount,
      postalCodeConflictCount: postalCompletionResult.conflictCount,
      correctionEventCount: correctionEvents.length,
      correctionEventIds: correctionEvents.map((event) => event.id),
    },
  });

  revalidatePath(`/cases/${caseId}`);
  revalidatePath("/output-center");
  const redirectParams = new URLSearchParams();
  if (guaranteeTemplate) redirectParams.set("guaranteeTemplate", guaranteeTemplate);
  if (returnNode) redirectParams.set("node", returnNode);
  if (returnField) redirectParams.set("field", returnField);
  if (continuationFieldKey) redirectParams.set("edit", "1");
  if (returnView) redirectParams.set("view", returnView);
  if (returnScrollTop) redirectParams.set("scrollTop", returnScrollTop);
  redirectParams.set("flash", "case_workbench_saved");
  if (progressGain > 0) {
    redirectParams.set("progressFrom", String(progressBefore.percent));
    redirectParams.set("progressGain", String(progressGain));
  }
  redirect(`/cases/${caseId}?${redirectParams.toString()}${returnAnchor ? `#${returnAnchor}` : ""}`);
}

export async function saveCaseApplicabilityAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const caseId = String(formData.get("caseId") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "case", caseId || undefined);
  if (!caseId) throw new Error("案件IDが不正です。");
  const brokerageCase = await requireWritableCase(session, caseId);

  const [reviewItems, fieldRules] = await Promise.all([
    listExtractionReviewItems({ userId: user.id, tenantId, caseId }),
    listCaseWorkbenchFieldRules(user.id, tenantId),
  ]);
  const ruleMap = buildCaseWorkbenchRuleMap(fieldRules);
  const progressBefore = getCaseWorkbenchProgressSnapshot({
    confirmedData: brokerageCase.confirmedDataJson,
    reviewItems,
    ruleMap,
  });
  const parsedSettings = parseCaseApplicabilitySettings(formData);
  const nextSettings = {
    ...readCaseApplicabilitySettings(brokerageCase.confirmedDataJson),
    ...parsedSettings,
  };
  const nextConfirmedData = writeCaseApplicabilitySettings(brokerageCase.confirmedDataJson, nextSettings);
  const progressAfter = getCaseWorkbenchProgressSnapshot({
    confirmedData: nextConfirmedData,
    reviewItems,
    ruleMap,
  });
  const progressGain = Math.max(0, progressBefore.open - progressAfter.open);

  const updatedCase = await updateBrokerageCaseConfirmedData({
    userId: user.id,
    tenantId,
    caseId,
    confirmedDataJson: nextConfirmedData,
  });
  if (!updatedCase) throw new Error("案件条件の保存に失敗しました。");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_applicability_saved",
    targetType: "case",
    targetId: caseId,
    message: `案件条件を保存しました: ${updatedCase.caseTitle}`,
    context: {
      caseId,
      settings: nextSettings,
      progressCompletedBefore: progressBefore.completed,
      progressCompletedAfter: progressAfter.completed,
      progressOpenBefore: progressBefore.open,
      progressOpenAfter: progressAfter.open,
      progressGain,
    },
  });

  revalidatePath(`/cases/${caseId}`);
  revalidatePath("/organize-center");
  const returnNode = safeQueryToken(formData.get("returnNode"));
  const redirectParams = new URLSearchParams();
  if (returnNode) redirectParams.set("node", returnNode);
  redirectParams.set("flash", "case_applicability_saved");
  if (progressGain > 0) {
    redirectParams.set("progressFrom", String(progressBefore.percent));
    redirectParams.set("progressGain", String(progressGain));
  }
  redirect(`/cases/${caseId}?${redirectParams.toString()}#case-applicability-settings`);
}

export async function saveGuaranteeApplicationDraftAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "output.update_draft" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const caseId = String(formData.get("caseId") ?? "").trim();
  if (!caseId) throw new Error("案件IDが不正です。");
  const templateId = String(formData.get("templateId") ?? FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID).trim() || FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID;
  const template = findGuaranteeCompanyTemplate(templateId);
  if (!template) throw new Error("保証会社テンプレートが見つかりません。");

  const brokerageCase = await requireWritableCase(session, caseId);

  const draftDefinitions = getGuaranteeDraftFieldDefinitions(template.id);
  const fieldValuesJson: Record<string, unknown> = {};
  const fieldStatusesJson: Record<string, string> = {};
  draftDefinitions.forEach((definition) => {
    const value = String(formData.get(`draft:${definition.fieldKey}`) ?? "").trim();
    if (!value || value === "未確認" || value === "未定") return;
    fieldValuesJson[definition.fieldKey] = value;
    fieldStatusesJson[definition.fieldKey] = "confirmed";
  });

  const draftReadiness = buildGuaranteeDraftReadiness({
    id: "case-workbench",
    tenantId,
    userId: user.id,
    caseId,
    templateId: template.id,
    companyCode: template.companyCode,
    status: "draft",
    fieldValuesJson,
    fieldStatusesJson,
    createdAt: new Date(),
    updatedAt: new Date(),
  }, template.id);

  const previousDraft = await getGuaranteeApplicationDraft({ userId: user.id, tenantId, caseId, templateId: template.id });
  const draft = await saveGuaranteeApplicationDraft({
    userId: user.id,
    tenantId,
    caseId,
    templateId: template.id,
    companyCode: template.companyCode,
    status: draftReadiness.status,
    fieldValuesJson,
    fieldStatusesJson,
    lastReviewedAt: new Date(),
  });
  const draftCorrectionEvents = await addCorrectionEvents({
    userId: user.id,
    tenantId,
    events: buildGuaranteeDraftCorrectionEvents({
      caseId,
      templateId: template.id,
      fieldKeys: draftDefinitions.map((definition) => definition.fieldKey),
      labelsByFieldKey: Object.fromEntries(draftDefinitions.map((definition) => [definition.fieldKey, definition.label])),
      beforeData: previousDraft?.fieldValuesJson ?? {},
      afterData: fieldValuesJson,
    }),
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "guarantee_application_draft_saved",
    targetType: "import_job",
    targetId: caseId,
    message: `${template.companyDisplayName}申込書追加情報を保存しました: ${brokerageCase.caseTitle}`,
    context: {
      caseId,
      draftId: draft.id,
      templateId: draft.templateId,
      companyCode: draft.companyCode,
      status: draft.status,
      savedFieldCount: Object.keys(fieldValuesJson).length,
      requiredMissingCount: draftReadiness.requiredMissingCount,
      correctionEventCount: draftCorrectionEvents.length,
      correctionEventIds: draftCorrectionEvents.map((event) => event.id),
    },
  });

  revalidatePath(`/cases/${caseId}`);
  revalidatePath("/output-center");
  revalidatePath(`/guarantee-applications/${template.id}/preview`);
  redirect(
    `/guarantee-applications/${encodeURIComponent(template.id)}/preview?caseId=${encodeURIComponent(caseId)}&flash=guarantee_draft_saved#company-draft-fields`,
  );
}

function countSubmittedCustomOverlayFieldItems(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
}

type GuaranteePreviewSaveMode = "case" | "template";

export async function saveGuaranteeApplicationPreviewAction(formData: FormData) {
  return saveGuaranteeApplicationPreviewWithScope(formData, "case");
}

export async function saveGuaranteeApplicationTemplateCalibrationAction(formData: FormData) {
  return saveGuaranteeApplicationPreviewWithScope(formData, "template");
}

export async function installGuaranteeTemplateForTenantAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "template.copy_official" });
  const templateId = String(formData.get("templateId") ?? "").trim();
  const template = findGuaranteeCompanyTemplate(templateId);
  if (!template || template.outputStatus !== "active") {
    throw new Error("利用可能な公式テンプレートが見つかりません。");
  }

  // Deliberately resolve without tenant scope. Installing always snapshots the
  // current official release, never an existing tenant copy.
  const source = await resolveGuaranteeTemplateLayout(template.id);
  const isInMemoryDevelopment =
    !isProductionRuntime() &&
    !(process.env.DATA_DRIVER?.toLowerCase() === "postgres" && process.env.DATABASE_URL);
  if (source.source !== "published" && !isInMemoryDevelopment) {
    throw new Error("公式テンプレートの公開版が未設定です。公開版を作成してから追加してください。");
  }
  const installed = await installGuaranteeTemplateForTenant({
    tenantId: session.tenant.id,
    templateId: template.id,
    sourceLayoutVersionId: source.versionId,
    sourceVersionNumber: source.versionNumber,
    sourceAssetFingerprint: source.snapshot.assetFingerprint ?? "",
    displayName: `${template.companyDisplayName} ${template.templateDisplayName}`,
    layoutSnapshot: source.snapshot,
    installedByUserId: session.user.id,
  });

  await addAuditLog({
    tenantId: session.tenant.id,
    userId: session.user.id,
    action: "guarantee_template_installed",
    targetType: "template",
    targetId: installed.id,
    message: `${template.companyDisplayName}の公式テンプレート v${source.versionNumber} をワークスペースへ追加しました。`,
    context: {
      templateId: template.id,
      sourceLayoutVersionId: source.versionId,
      sourceVersionNumber: source.versionNumber,
      tenantRevisionNumber: installed.revisionNumber,
    },
  });

  revalidatePath("/templates");
  revalidatePath("/output-center");
  revalidatePath(`/guarantee-applications/${template.id}/preview`);
  redirect(`/templates?template=${encodeURIComponent(template.id)}&flash=template_installed`);
}

export async function copyOfficialGuaranteeTemplateToCompanyAction(formData: FormData) {
  const session = await requireTenantSession({ permissions: ["template.copy_official", "template.edit_draft"] });
  if (!isGuaranteeSlice1EnabledForTenant(session.tenant.id)) {
    throw new Error("会社テンプレート編集はこのワークスペースで有効になっていません。");
  }
  const templateId = String(formData.get("templateId") ?? "").trim();
  const template = findGuaranteeCompanyTemplate(templateId);
  if (!template || template.outputStatus !== "active") {
    throw new Error("利用可能な公式テンプレートが見つかりません。");
  }

  const source = await resolveGuaranteeTemplateLayout(template.id);
  if (source.source !== "published" && isProductionRuntime()) {
    throw new Error("公式テンプレートの公開版が未設定です。");
  }
  const sourcePlatformMaskId = `official:${template.id}:${source.versionId}`;
  const existing = (await listGuaranteeCompanyMaskVersions({ tenantId: session.tenant.id }))
    .find((version) => version.sourcePlatformMaskId === sourcePlatformMaskId);
  if (existing) {
    redirect(`/guarantee-forms/${encodeURIComponent(existing.blankFormId)}/edit?blankFormVersionId=${encodeURIComponent(existing.blankFormVersionId)}&maskId=${encodeURIComponent(existing.maskId)}&flash=official_template_copy_reused`);
  }

  const companyCopy = await buildOfficialTemplateCompanyCopy({
    templateId: template.id,
    layout: source.snapshot,
  });
  const blankForm = await createGuaranteeBlankForm({
    tenantId: session.tenant.id,
    userId: session.user.id,
    name: `${template.companyDisplayName} ${template.templateDisplayName}（公司副本）`,
    recipientOrPurpose: `官方模板 ${template.id} v${source.versionNumber} 的公司编辑副本`,
  });
  const attachment = await addPrivateAttachment({
    tenantId: session.tenant.id,
    userId: session.user.id,
    targetType: "guarantee_blank_form",
    targetId: blankForm.id,
    fileName: `${template.id}-company-copy.pdf`,
    fileType: "application/pdf",
    content: companyCopy.pdfBytes,
  });
  const blankVersion = await addGuaranteeBlankFormVersion({
    tenantId: session.tenant.id,
    blankFormId: blankForm.id,
    attachmentId: attachment.id,
    uploadedByUserId: session.user.id,
    sha256: companyCopy.sha256,
    fileSizeBytes: companyCopy.pdfBytes.length,
    pageCount: 1,
    pageWidth: companyCopy.pageWidth,
    pageHeight: companyCopy.pageHeight,
    status: "ready",
  });
  const mask = await createGuaranteeCompanyMask({
    tenantId: session.tenant.id,
    blankFormId: blankForm.id,
    userId: session.user.id,
  });
  const maskVersion = await addGuaranteeCompanyMaskVersion({
    tenantId: session.tenant.id,
    maskId: mask.id,
    blankFormVersionId: blankVersion.id,
    userId: session.user.id,
    fieldCatalogVersion: "official-company-copy-v1",
    layoutSnapshot: {
      coordinateSystem: "pdf_points_bottom_left_v1",
      fields: companyCopy.fields,
      provenance: {
        sourceType: "official_template",
        templateId: template.id,
        sourceVersionId: source.versionId,
        sourceVersionNumber: source.versionNumber,
      },
    },
    status: "draft",
    sourcePlatformMaskId,
  });

  await addAuditLog({
    tenantId: session.tenant.id,
    userId: session.user.id,
    action: "official_template_copied_to_company",
    targetType: "template",
    targetId: maskVersion.id,
    message: `${template.companyDisplayName}の公式テンプレート v${source.versionNumber} を会社テンプレート草稿へコピーしました。`,
    context: {
      templateId: template.id,
      sourceVersionId: source.versionId,
      sourceVersionNumber: source.versionNumber,
      blankFormId: blankForm.id,
      maskId: mask.id,
      maskVersionId: maskVersion.id,
      copiedFieldCount: companyCopy.fields.length,
    },
  });

  revalidatePath("/templates");
  revalidatePath("/guarantee-forms");
  redirect(`/guarantee-forms/${encodeURIComponent(blankForm.id)}/edit?blankFormVersionId=${encodeURIComponent(blankVersion.id)}&maskId=${encodeURIComponent(mask.id)}&flash=official_template_copied`);
}

async function saveGuaranteeApplicationPreviewWithScope(
  formData: FormData,
  saveMode: GuaranteePreviewSaveMode,
) {
  const caseId = String(formData.get("caseId") ?? "").trim();
  if (!caseId && saveMode !== "template") throw new Error("案件IDが不正です。");
  const templateId = String(formData.get("templateId") ?? FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID).trim() || FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID;
  let session: Awaited<ReturnType<typeof requireTenantSession>>;
  try {
    // Official template layout is a platform resource. Its write authority is
    // the platform-owner membership, independent of the active tenant's case
    // draft capability. Case-scoped saves retain the tenant output permission.
    session = await requireTenantSession(saveMode === "template" ? {} : { permission: "output.update_draft" });
    if (saveMode === "template") await requirePlatformOwnerSession();
  } catch (error) {
    if (
      saveMode === "template" &&
      ((error instanceof TenantSessionError && error.code === "permission_denied") ||
        (error instanceof PlatformSessionError && error.code === "platform_forbidden"))
    ) {
      redirect(`/platform/templates/${encodeURIComponent(templateId)}?flash=template_layout_forbidden`);
    }
    throw error;
  }
  const user = session.user;
  const tenantId = session.tenant.id;

  const template = findGuaranteeCompanyTemplate(templateId);
  if (!template) throw new Error("保証会社テンプレートが見つかりません。");
  const getTemplateEditorRedirectHref = (flash: "template_layout_unchanged" | "template_layout_saved") => {
    const redirectParams = new URLSearchParams({ flash });
    if (caseId) redirectParams.set("caseId", caseId);
    return `/platform/templates/${encodeURIComponent(template.id)}?${redirectParams.toString()}`;
  };

  const brokerageCase = saveMode === "case" && caseId ? await requireWritableCase(session, caseId) : null;
  const previousDraft = brokerageCase
    ? await getGuaranteeApplicationDraft({ userId: user.id, tenantId, caseId, templateId: template.id })
    : null;
  const previousLayoutOverrides = brokerageCase
    ? getFriendsGuaranteeEffectiveLayoutOverrides({
        templateId: template.id,
        confirmedDataJson: brokerageCase.confirmedDataJson,
      })
    : {};
  const previousCustomOverlayFields = brokerageCase
    ? getFriendsGuaranteeCustomOverlayFields({
        templateId: template.id,
        confirmedDataJson: brokerageCase.confirmedDataJson,
      })
    : [];

  const nextConfirmedData: Record<string, unknown> = brokerageCase ? { ...brokerageCase.confirmedDataJson } : {};
  const existingStatusMap =
    nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] && typeof nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] === "object"
      ? { ...(nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] as Record<string, string>) }
      : {};

  const submittedPreviewCaseFieldKeys = brokerageCase ? getSubmittedGuaranteePreviewCaseFieldKeys(formData) : [];
  if (brokerageCase) {
    submittedPreviewCaseFieldKeys.forEach((fieldKey) => {
      const previousValue = getCaseFieldValue(brokerageCase.confirmedDataJson, fieldKey);
      const nextValue = String(formData.get(`field:${fieldKey}`) ?? "").trim();
      if (nextValue) {
        nextConfirmedData[fieldKey] = nextValue;
        if (nextValue !== previousValue) {
          existingStatusMap[fieldKey] = previousValue ? "edited" : "confirmed";
        }
      } else {
        clearCaseFieldValueAliases(nextConfirmedData, fieldKey);
        delete existingStatusMap[fieldKey];
      }
    });
  }
  const postalCompletionResult = applyJapanesePostalCodeAddressCompletions({
    confirmedData: nextConfirmedData,
    statusMap: existingStatusMap,
  });
  nextConfirmedData[WORKBENCH_FIELD_STATUS_KEY] = existingStatusMap;

  const layoutOverridesInput = formData.get("layoutOverrides");
  const layoutOverrides =
    typeof layoutOverridesInput === "string"
      ? sanitizeFriendsGuaranteeLayoutOverrides(layoutOverridesInput, template.id)
      : {};
  const deletedOverlayFieldsInput = formData.get("deletedOverlayFields");
  const deletedOverlayFieldKeys =
    typeof deletedOverlayFieldsInput === "string"
      ? sanitizeFriendsGuaranteeDeletedOverlayFieldKeys(deletedOverlayFieldsInput, template.id)
      : [];
  // The server action chooses the scope. Hidden form fields must never grant template authority.
  const layoutSaveScope = saveMode;
  const customFieldsInput = formData.get("customOverlayFields");
  const customFieldsSubmitted = typeof customFieldsInput === "string";
  const submittedCustomFieldCount = countSubmittedCustomOverlayFieldItems(customFieldsInput);
  const customOverlayFields = sanitizeFriendsGuaranteeCustomOverlayFields(customFieldsInput, template.id).map((field) => {
    const nextValue = String(formData.get(`field:${field.fieldKey}`) ?? field.value ?? "").trim();
    const override = layoutOverrides[field.fieldKey]?.box;
    return {
      ...field,
      value: field.sourceFieldKey ? "" : nextValue,
      box: override ?? field.box,
      maxWidth: Math.max(8, (override ?? field.box).width - 6),
    };
  });
  if (customFieldsSubmitted && submittedCustomFieldCount === null) {
    throw new Error("追加欄の保存データを読み取れませんでした。テンプレートは保存していません。");
  }
  if (
    customFieldsSubmitted &&
    typeof submittedCustomFieldCount === "number" &&
    customOverlayFields.length < submittedCustomFieldCount
  ) {
    throw new Error(
      `追加欄の一部が保存前の検証で失敗しました。テンプレートは保存していません。送信${submittedCustomFieldCount}件 / 保存可能${customOverlayFields.length}件。`,
    );
  }

  if (layoutSaveScope === "template") {
    const layoutDirty = formData.get("layoutDirty") === "true";
    if (!layoutDirty) {
      redirect(getTemplateEditorRedirectHref("template_layout_unchanged"));
    }
    if (typeof layoutOverridesInput === "string") {
      const baselineSnapshot = (await resolveGuaranteeTemplateLayout(template.id)).snapshot;
      await publishGuaranteeTemplateLayoutVersion({
        tenantId,
        templateId: template.id,
        baselineVersion: baselineSnapshot.baselineVersion,
        assetFingerprint: baselineSnapshot.assetFingerprint ?? "",
        layoutSnapshot: {
          templateId: template.id,
          baselineVersion: baselineSnapshot.baselineVersion,
          assetFingerprint: baselineSnapshot.assetFingerprint,
          layoutOverrides,
          deletedOverlayFieldKeys,
          customOverlayFields: customFieldsSubmitted ? customOverlayFields : baselineSnapshot.customOverlayFields,
        },
        publishedByUserId: user.id,
        changeNote: `公式配置を更新 (${Object.keys(layoutOverrides).length}枠)`,
      });

    }

    revalidatePath(`/platform/templates/${template.id}`);
    revalidatePath("/platform/templates");
    revalidatePath(`/guarantee-applications/${template.id}/preview`);
    redirect(getTemplateEditorRedirectHref("template_layout_saved"));
  }

  if (!brokerageCase || !caseId) throw new Error("案件IDが不正です。");

  const nextCaseCustomOverlayFields = setFriendsGuaranteeCaseCustomOverlayFields({
    currentValue: nextConfirmedData[FRIENDS_GUARANTEE_CUSTOM_FIELDS_KEY],
    templateId: template.id,
    fields: customOverlayFields,
  });
  if (Object.keys(nextCaseCustomOverlayFields).length > 0) {
    nextConfirmedData[FRIENDS_GUARANTEE_CUSTOM_FIELDS_KEY] = nextCaseCustomOverlayFields;
  } else {
    delete nextConfirmedData[FRIENDS_GUARANTEE_CUSTOM_FIELDS_KEY];
  }

  const pdfTemplateConfig = getGuaranteePdfTemplateConfig(template.id);
  const confirmedOverlayFieldKeys = new Set<string>();
  [...pdfTemplateConfig.overlayFields, ...customOverlayFields]
    .filter((field) => !deletedOverlayFieldKeys.includes(field.fieldKey))
    .forEach((field) => {
      const value = String(formData.get(`field:${field.fieldKey}`) ?? "").trim();
      if (!value) return;
      confirmedOverlayFieldKeys.add(field.fieldKey);
      if (field.sourceFieldKey) confirmedOverlayFieldKeys.add(field.sourceFieldKey);
    });
  const confirmedOverlayFieldsByTemplate = setGuaranteeConfirmedOverlayFieldKeys({
    currentValue: nextConfirmedData[GUARANTEE_CONFIRMED_OVERLAY_FIELDS_KEY],
    templateId: template.id,
    fieldKeys: confirmedOverlayFieldKeys,
  });
  if (Object.keys(confirmedOverlayFieldsByTemplate).length > 0) {
    nextConfirmedData[GUARANTEE_CONFIRMED_OVERLAY_FIELDS_KEY] = confirmedOverlayFieldsByTemplate;
  } else {
    delete nextConfirmedData[GUARANTEE_CONFIRMED_OVERLAY_FIELDS_KEY];
  }

  const layoutDirty = formData.get("layoutDirty") === "true";
  const layoutOverrideCount = Object.keys(layoutOverrides).length;
  if (typeof layoutOverridesInput === "string" && layoutDirty) {
    if (hasFriendsGuaranteeLayoutOverrides(layoutOverrides)) {
      nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDES_KEY] = layoutOverrides;
      const nextDeletedFields = setFriendsGuaranteeCaseDeletedOverlayFieldKeys({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY],
        templateId: template.id,
        fieldKeys: deletedOverlayFieldKeys,
      });
      if (Object.keys(nextDeletedFields).length > 0) nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY] = nextDeletedFields;
      else delete nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY];
      nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY] = setFriendsGuaranteeCaseLayoutOverrideVersion({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY],
        templateId: template.id,
        enabled: true,
      });
    } else if (deletedOverlayFieldKeys.length > 0) {
      delete nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDES_KEY];
      nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY] = setFriendsGuaranteeCaseDeletedOverlayFieldKeys({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY],
        templateId: template.id,
        fieldKeys: deletedOverlayFieldKeys,
      });
      nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY] = setFriendsGuaranteeCaseLayoutOverrideVersion({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY],
        templateId: template.id,
        enabled: true,
      });
    } else {
      delete nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDES_KEY];
      const nextDeletedFields = setFriendsGuaranteeCaseDeletedOverlayFieldKeys({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY],
        templateId: template.id,
        fieldKeys: [],
      });
      if (Object.keys(nextDeletedFields).length > 0) nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY] = nextDeletedFields;
      else delete nextConfirmedData[FRIENDS_GUARANTEE_DELETED_OVERLAY_FIELDS_KEY];
      const nextLayoutVersions = setFriendsGuaranteeCaseLayoutOverrideVersion({
        currentValue: nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY],
        templateId: template.id,
        enabled: false,
      });
      if (Object.keys(nextLayoutVersions).length > 0) nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY] = nextLayoutVersions;
      else delete nextConfirmedData[FRIENDS_GUARANTEE_LAYOUT_OVERRIDE_VERSIONS_KEY];
    }
  }

  await updateBrokerageCaseConfirmedData({
    userId: user.id,
    tenantId,
    caseId,
    confirmedDataJson: nextConfirmedData,
  });

  const fieldValuesJson: Record<string, unknown> = {};
  const fieldStatusesJson: Record<string, string> = {};
  const draftDefinitions = getGuaranteeDraftFieldDefinitions(template.id);
  draftDefinitions.forEach((definition) => {
    const value = String(formData.get(`draft:${definition.fieldKey}`) ?? "").trim();
    if (!value || value === "未確認" || value === "未定") return;
    fieldValuesJson[definition.fieldKey] = value;
    fieldStatusesJson[definition.fieldKey] = "confirmed";
  });

  const draftReadiness = buildGuaranteeDraftReadiness({
    id: "preview",
    tenantId,
    userId: user.id,
    caseId,
    templateId: template.id,
    companyCode: template.companyCode,
    status: "draft",
    fieldValuesJson,
    fieldStatusesJson,
    createdAt: new Date(),
    updatedAt: new Date(),
  }, template.id);
  const draft = await saveGuaranteeApplicationDraft({
    userId: user.id,
    tenantId,
    caseId,
    templateId: template.id,
    companyCode: template.companyCode,
    status: draftReadiness.status,
    fieldValuesJson,
    fieldStatusesJson,
    lastReviewedAt: new Date(),
  });
  const readinessLabels = Object.fromEntries(
    buildGuaranteeApplicationReadiness({ brokerageCase, template, draft: previousDraft })
      .flatMap((group) => group.fields)
      .map((field) => [field.fieldKey, field.label]),
  );
  const overlayLabels = Object.fromEntries(
    [...pdfTemplateConfig.overlayFields, ...previousCustomOverlayFields, ...customOverlayFields].flatMap((field) => [
      [field.fieldKey, field.label],
      field.sourceFieldKey ? [field.sourceFieldKey, field.label] : [],
    ]).filter((entry): entry is [string, string] => entry.length === 2),
  );
  const draftLabels = Object.fromEntries(draftDefinitions.map((definition) => [definition.fieldKey, definition.label]));
  const previewCorrectionEvents = await addCorrectionEvents({
    userId: user.id,
    tenantId,
    events: buildPdfPreviewCorrectionEvents({
      caseId,
      templateId: template.id,
      fieldKeys: [...submittedPreviewCaseFieldKeys, ...draftDefinitions.map((definition) => definition.fieldKey)],
      labelsByFieldKey: {
        ...readinessLabels,
        ...overlayLabels,
        ...draftLabels,
      },
      beforeData: {
        ...brokerageCase.confirmedDataJson,
        ...(previousDraft?.fieldValuesJson ?? {}),
      },
      afterData: {
        ...nextConfirmedData,
        ...fieldValuesJson,
      },
      layoutDirty,
      layoutSaveScope,
      previousLayoutOverrides,
      nextLayoutOverrides: layoutOverrides,
      previousCustomOverlayFields,
      nextCustomOverlayFields: customOverlayFields,
    }),
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "guarantee_application_preview_saved",
    targetType: "import_job",
    targetId: caseId,
    message: `${template.companyDisplayName}申込書プレビューを更新しました: ${brokerageCase.caseTitle}`,
    context: {
      caseId,
      draftId: draft.id,
      templateId: draft.templateId,
      completedDraftFieldCount: Object.keys(fieldValuesJson).length,
      editedPreviewFieldCount: submittedPreviewCaseFieldKeys.length,
      layoutOverrideCount,
      deletedOverlayFieldCount: deletedOverlayFieldKeys.length,
      layoutSaveScope,
      customOverlayFieldCount: customOverlayFields.length,
      postalCodeLookupCount: postalCompletionResult.lookupCount,
      postalCodeConflictCount: postalCompletionResult.conflictCount,
      correctionEventCount: previewCorrectionEvents.length,
      correctionEventIds: previewCorrectionEvents.map((event) => event.id),
    },
  });

  revalidatePath(`/cases/${caseId}`);
  revalidatePath("/output-center");
  revalidatePath(`/guarantee-applications/${template.id}/preview`);
  revalidatePath(`/platform/templates/${template.id}`);
  redirect(`/guarantee-applications/${encodeURIComponent(template.id)}/preview?caseId=${encodeURIComponent(caseId)}&flash=preview_saved`);
}

function parsePrice(val: unknown): number {
  if (typeof val === "number") return Math.round(val);
  if (typeof val === "string") {
    const cleaned = val.replace(/[¥,\s￥]/g, "");
    const n = parseFloat(cleaned);
    return isNaN(n) ? 0 : Math.round(n);
  }
  return 0;
}

export async function uploadAndParseExcelAction(formData: FormData) {
  const targetCaseId = String(formData.get("targetCaseId") ?? "").trim();
  const uploadContext = String(formData.get("uploadContext") ?? "").trim();
  const targetCaseQuery = targetCaseId ? `&targetCaseId=${encodeURIComponent(targetCaseId)}` : "";
  const requestedObject = String(formData.get("object") ?? "").trim();
  const objectQuery = ["case", "person", "property"].includes(requestedObject)
    ? `&object=${encodeURIComponent(requestedObject)}`
    : "";
  const redirectExcelUploadError = (flash: string): never => {
    const fragment = flash === "import_service_unavailable" ? "" : "#case-review-desk";
    if (targetCaseId && uploadContext === "case") {
      redirect(`/cases/${encodeURIComponent(targetCaseId)}?flash=${encodeURIComponent(flash)}${fragment}`);
    }
    const importFragment = flash === "import_service_unavailable" ? "" : "#source-upload";
    redirect(`/import-center?flash=${encodeURIComponent(flash)}${targetCaseQuery}${objectQuery}${importFragment}`);
  };
  try {
    assertProductionImportWorkerReady();
  } catch (error) {
    if (error instanceof ProductionReadinessError) redirectExcelUploadError("import_service_unavailable");
    throw error;
  }
  const session = await requireTenantSession({ permission: "source.upload" });
  const user = session.user;
  const tenantId = session.tenant.id;
  if (targetCaseId) {
    await requireWritableCase(session, targetCaseId);
  }

  const fileEntry = formData.get("excelFile");
  if (!(fileEntry instanceof File) || fileEntry.size === 0) {
    redirectExcelUploadError("excel_upload_missing");
  }
  const file = fileEntry as File;
  const result = await queueExcelImportSource({ tenantId, userId: user.id, file, targetCaseId: targetCaseId || undefined });
  if ("error" in result) {
    const flash = result.error === "xlsx_required" ? "excel_upload_type"
      : result.error === "file_too_large" ? "excel_upload_too_large"
      : result.error === "file_required" ? "excel_upload_missing"
      : "excel_upload_read_failed";
    redirectExcelUploadError(flash);
  } else {
    revalidatePath("/import-center");
    redirect(`/import-center?xlsxJob=${result.jobId}&flash=input_extraction_queued${targetCaseQuery}`);
  }
}

export async function uploadAndParseIdentityDocumentAction(formData: FormData) {
  const uploadMode = String(formData.get("identityUploadMode") ?? "same_person").trim();
  const targetCaseId = String(formData.get("targetCaseId") ?? "").trim();
  const uploadContext = String(formData.get("uploadContext") ?? "").trim();
  const targetCaseQuery = targetCaseId ? `&targetCaseId=${encodeURIComponent(targetCaseId)}` : "";
  const requestedObject = String(formData.get("object") ?? "").trim();
  const objectQuery = ["case", "person", "property"].includes(requestedObject)
    ? `&object=${encodeURIComponent(requestedObject)}`
    : "";
  const redirectIdentityUploadError = (flash: string): never => {
    const fragment = flash === "import_service_unavailable" ? "" : "#case-review-desk";
    if (targetCaseId && uploadContext === "case") {
      redirect(`/cases/${encodeURIComponent(targetCaseId)}?flash=${encodeURIComponent(flash)}${fragment}`);
    }
    const importFragment = flash === "import_service_unavailable" ? "" : "#source-upload";
    redirect(`/import-center?flash=${encodeURIComponent(flash)}${targetCaseQuery}${objectQuery}${importFragment}`);
  };
  try {
    assertProductionImportWorkerReady();
    assertProductionDocumentReaderReady();
  } catch (error) {
    if (error instanceof ProductionReadinessError) redirectIdentityUploadError("import_service_unavailable");
    throw error;
  }
  const session = await requireTenantSession({ permission: "source.upload" });
  const user = session.user;
  const tenantId = session.tenant.id;
  if (targetCaseId) {
    await requireWritableCase(session, targetCaseId);
  }

  const files = formData
    .getAll("identityDocumentFile")
    .filter((file): file is File => file instanceof File && file.size > 0);
  const result = await queueIdentityImportSources({
    tenantId,
    userId: user.id,
    files,
    uploadMode: uploadMode === "separate_people" ? "separate_people" : "same_person",
    targetCaseId: targetCaseId || undefined,
  });
  if ("error" in result) {
    const flash = result.error === "file_required" ? "identity_upload_missing"
      : result.error === "too_many_files" ? "identity_upload_too_many"
      : result.error === "file_too_large" ? "identity_upload_too_large"
      : result.error === "files_too_large" ? "identity_upload_total_too_large"
      : result.error === "invalid_identity_document" ? "identity_upload_type"
      : "identity_upload_save_failed";
    redirectIdentityUploadError(flash);
  } else {
    revalidatePath("/import-center");
    redirect(`/import-center?xlsxJob=${result.jobIds[0]}&flash=input_extraction_queued${targetCaseQuery}`);
  }
}

/**
 * Archive generic case documents without routing them through the identity
 * reader. This is the recovery path for contracts and other case-level
 * evidence whose only durable requirement is the existing case attachment
 * archive. Case fields remain unchanged and can be completed in the case
 * workbench after the original is retained.
 */
export async function uploadAndArchiveCaseDocumentsAction(formData: FormData) {
  const targetCaseId = String(formData.get("targetCaseId") ?? "").trim();
  const redirectUploadError = (flash: string): never => {
    if (targetCaseId) {
      redirect(`/cases/${encodeURIComponent(targetCaseId)}?flash=${encodeURIComponent(flash)}#case-review-desk`);
    }
    redirect(`/import-center?flow=case&flash=${encodeURIComponent(flash)}#source-upload`);
  };
  const session = await requireTenantSession({ permission: "source.upload" });
  if (!targetCaseId) redirectUploadError("case_upload_archive_failed");
  await requireWritableCase(session, targetCaseId);
  try {
    assertProductionAttachmentStorageReady();
  } catch (error) {
    if (error instanceof ProductionReadinessError) redirectUploadError("case_upload_archive_failed");
    throw error;
  }

  const files = formData
    .getAll("caseDocumentFile")
    .filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length === 0) redirectUploadError("case_upload_archive_failed");
  if (files.length > 6) redirectUploadError("case_upload_archive_failed");

  const maxFileBytes = getIdentityDocumentUploadLimitBytes();
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (files.some((file) => file.size > maxFileBytes) || totalBytes > 60 * 1024 * 1024) {
    redirectUploadError("case_upload_archive_failed");
  }
  for (const file of files) {
    const content = Buffer.from(await file.arrayBuffer());
    if (!detectIdentityDocumentKind(content)) redirectUploadError("case_upload_archive_failed");
  }

  let archivedCount = 0;
  for (const file of files) {
    try {
      const digest = createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex");
      await archiveCaseFile({
        tenantId: session.tenant.id,
        userId: session.user.id,
        caseId: targetCaseId,
        file,
        dedupeKey: `case-recovery:${targetCaseId}:${file.name}:${file.size}:${digest}`,
        source: "case_recovery_entry",
      });
      archivedCount += 1;
    } catch {
      // Keep already archived originals and surface a recoverable partial state.
    }
  }
  revalidatePath(`/cases/${targetCaseId}`);
  revalidatePath("/import-center");
  if (archivedCount === files.length) {
    redirect(`/cases/${encodeURIComponent(targetCaseId)}?flash=case_upload_archived#case-review-desk`);
  }
  redirect(`/cases/${encodeURIComponent(targetCaseId)}?flash=${archivedCount > 0 ? "case_upload_archive_partial" : "case_upload_archive_failed"}#case-review-desk`);
}

export async function saveExtractionReviewAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.accept_result" });
  const user = session.user;
  const tenantId = session.tenant.id;
  await rejectForbiddenRecordInput(formData, session, "case", String(formData.get("targetCaseId") ?? "").trim() || undefined);

  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) throw new Error("ジョブIDが不正です。");

  const jobs = await listImportJobs(user.id, 200, tenantId);
  const job = jobs.find((item) => item.id === jobId);
  if (!job?.notes) {
    throw new Error("抽出元ジョブが見つかりません。再度アップロードしてください。");
  }

  let payload: ExcelImportPayload;
  try {
    payload = JSON.parse(job.notes) as ExcelImportPayload;
  } catch {
    throw new Error("抽出元データの読み込みに失敗しました。再度アップロードしてください。");
  }

  if (payload.kind !== "input_file_extraction" || !payload.inputExtraction) {
    throw new Error("このジョブは業務ファイル抽出レビューとして保存できません。");
  }

  const rawDecisions = String(formData.get("reviewDecisionsJson") ?? "[]");
  let decisions: ExtractionReviewDecision[];
  try {
    const parsed = JSON.parse(rawDecisions) as ExtractionReviewDecision[];
    decisions = Array.isArray(parsed) ? parsed : [];
  } catch {
    throw new Error("確認状態の読み込みに失敗しました。もう一度保存してください。");
  }

  const decisionByFieldId = new Map(
    decisions
      .filter((decision) => decision.fieldId && isExtractionReviewStatus(String(decision.reviewStatus)))
      .map((decision) => [decision.fieldId, decision]),
  );
  const confirmedDataJson: Record<string, unknown> = {};
  const reviewedAt = new Date();

  const reviewItems = payload.inputExtraction.fields.map((field) => {
    const decision = decisionByFieldId.get(getExtractionReviewFieldId(field));
    const reviewStatus = decision?.reviewStatus ?? field.reviewStatus;
    const baseValue = field.normalizedValue || field.value;
    const materialized = materializeExtractionReviewValue({
      reviewStatus,
      editedValue: decision?.editedValue,
      baseValue,
    });
    if (materialized.shouldConfirm && materialized.finalValue) {
      confirmedDataJson[field.fieldKey] = materialized.finalValue;
      const canonicalFieldKey = canonicalizeCaseFieldKey(field.fieldKey);
      if (canonicalFieldKey !== field.fieldKey && !confirmedDataJson[canonicalFieldKey]) {
        confirmedDataJson[canonicalFieldKey] = materialized.finalValue;
      }
    }

    return {
      importJobId: job.id,
      fieldKey: field.fieldKey,
      label: field.label,
      extractedValue: field.value,
      normalizedValue: field.normalizedValue,
      editedValue: reviewStatus === "edited" ? materialized.editedValue : undefined,
      finalValue: materialized.finalValue,
      sourceSheet: field.sourceSheet,
      sourceCell: field.sourceCell,
      sourceRange: field.sourceRange,
      method: field.method,
      confidence: field.confidence,
      reviewStatus,
      sourceFileHash: field.sourceFileHash,
      templateVersion: field.templateVersion,
      reviewedById: user.id,
      reviewedAt,
    };
  });
  const postalCompletionResult = applyJapanesePostalCodeAddressCompletions({
    confirmedData: confirmedDataJson,
  });

  const targetCaseId = String(formData.get("targetCaseId") ?? payload.targetCaseId ?? "").trim();
  if (targetCaseId) {
    const targetCase = await requireWritableCase(session, targetCaseId);

    const mergedData = mergeConfirmedCaseData({
      existingData: targetCase.confirmedDataJson,
      incomingData: confirmedDataJson,
    });
    const existingHistory = getCaseMergeHistory(targetCase.confirmedDataJson);
    const sourceAlreadyLinked = targetCase.sourceImportJobIds.includes(job.id);
    const historyItem = sourceAlreadyLinked
      ? null
      : createCaseMergeHistoryItem({
          sourceImportJobId: job.id,
          sourceImportJobTitle: job.title,
          mergedById: user.id,
          confidenceScore: 100,
          matchReasons: ["案件ページから追加"],
          conflictFields: mergedData.conflictFields,
          conflictDetails: mergedData.conflictDetails,
          addedFields: mergedData.addedFields,
          preservedFields: mergedData.preservedFields,
          beforeConfirmedDataJson: targetCase.confirmedDataJson,
          beforeSourceImportJobIds: targetCase.sourceImportJobIds,
          incomingConfirmedDataJson: confirmedDataJson,
        });
    const nextConfirmedDataJson = setCaseMergeHistory(
      mergedData.nextData,
      historyItem ? [...existingHistory, historyItem] : existingHistory,
    );
    const brokerageCase = await mergeBrokerageCaseExtractionReview({
      tenantId,
      userId: user.id,
      caseId: targetCase.id,
      confirmedDataJson: nextConfirmedDataJson,
      sourceImportJobIds: sourceAlreadyLinked ? targetCase.sourceImportJobIds : [...targetCase.sourceImportJobIds, job.id],
      replaceImportJobIds: [job.id],
      reviewItems,
    });
    if (!brokerageCase) throw new Error("案件への追加保存に失敗しました。");
    await linkImportJobAttachmentsToObject({
      tenantId, userId: user.id, importJobId: job.id, targetType: "case", targetId: brokerageCase.id,
      documentType: payload.inputExtraction.documentType,
    });

    const correctionEvents = await addCorrectionEvents({
      userId: user.id,
      tenantId,
      events: buildExtractionReviewCorrectionEvents({
        caseId: brokerageCase.id,
        reviewItems,
      }),
    });

    await addAuditLog({
      tenantId,
      userId: user.id,
      action: "case_source_merged",
      targetType: "import_job",
      targetId: job.id,
      message: `抽出レビューを案件へ追加保存しました: ${brokerageCase.caseTitle}`,
      context: {
        caseId: brokerageCase.id,
        mergeId: historyItem?.id,
        addedFieldCount: mergedData.addedFields.length,
        conflictFieldCount: mergedData.conflictFields.length,
        correctionEventCount: correctionEvents.length,
        correctionEventIds: correctionEvents.map((event) => event.id),
        postalCodeLookupCount: postalCompletionResult.lookupCount,
        postalCodeConflictCount: postalCompletionResult.conflictCount,
      },
    });

    revalidatePath("/import-center");
    revalidatePath("/cases");
    revalidatePath(`/cases/${brokerageCase.id}`);
    redirect(`/cases/${brokerageCase.id}?flash=case_source_merged`);
  }

  const mergeTargetCaseId = String(formData.get("mergeTargetCaseId") ?? "").trim();
  const mergeConfirmed = parseCheckbox(formData.get("mergeConfirm"));
  const existingCase = await getBrokerageCaseByImportJobId({
    userId: user.id,
    tenantId,
    importJobId: job.id,
  });
  if (existingCase) {
    await requireWritableCase(session, existingCase.id);
  }

  if (mergeTargetCaseId) {
    if (!mergeConfirmed) {
      throw new Error("案件に追加する前に、合併確認にチェックしてください。");
    }
    const targetCase = await requireWritableCase(session, mergeTargetCaseId);
    if (targetCase.sourceImportJobIds.includes(job.id)) {
      throw new Error("この資料はすでに選択した案件に含まれています。");
    }

    const [candidate] = evaluateCaseMergeCandidates({
      incomingData: confirmedDataJson,
      cases: [targetCase],
      currentImportJobId: job.id,
    });
    if (!candidate || candidate.confidenceScore < CASE_MERGE_MIN_CONFIDENCE) {
      throw new Error("照合の確度が不足しているため、この案件へは合併できません。新規案件として保存してください。");
    }

    const mergedData = mergeConfirmedCaseData({
      existingData: targetCase.confirmedDataJson,
      incomingData: confirmedDataJson,
    });
    const historyItem = createCaseMergeHistoryItem({
      sourceImportJobId: job.id,
      sourceImportJobTitle: job.title,
      mergedById: user.id,
      confidenceScore: candidate.confidenceScore,
      matchReasons: candidate.matchReasons,
      conflictFields: mergedData.conflictFields,
      conflictDetails: mergedData.conflictDetails,
      addedFields: mergedData.addedFields,
      preservedFields: mergedData.preservedFields,
      beforeConfirmedDataJson: targetCase.confirmedDataJson,
      beforeSourceImportJobIds: targetCase.sourceImportJobIds,
      incomingConfirmedDataJson: confirmedDataJson,
    });
    const nextConfirmedDataJson = setCaseMergeHistory(mergedData.nextData, [
      ...getCaseMergeHistory(targetCase.confirmedDataJson),
      historyItem,
    ]);
    const brokerageCase = await mergeBrokerageCaseExtractionReview({
      tenantId,
      userId: user.id,
      caseId: targetCase.id,
      confirmedDataJson: nextConfirmedDataJson,
      sourceImportJobIds: [...targetCase.sourceImportJobIds, job.id],
      replaceImportJobIds: [job.id],
      reviewItems,
    });
    if (!brokerageCase) throw new Error("案件の合併保存に失敗しました。");
    await linkImportJobAttachmentsToObject({
      tenantId, userId: user.id, importJobId: job.id, targetType: "case", targetId: brokerageCase.id,
      documentType: payload.inputExtraction.documentType,
    });
    const correctionEvents = await addCorrectionEvents({
      userId: user.id,
      tenantId,
      events: buildExtractionReviewCorrectionEvents({
        caseId: brokerageCase.id,
        reviewItems,
      }),
    });

    await addAuditLog({
      tenantId,
      userId: user.id,
      action: "case_source_merged",
      targetType: "import_job",
      targetId: job.id,
      message: `抽出レビューを既存案件へ追加しました: ${brokerageCase.caseTitle}`,
      context: {
        caseId: brokerageCase.id,
        mergeId: historyItem.id,
        confidenceScore: candidate.confidenceScore,
        addedFieldCount: mergedData.addedFields.length,
        conflictFieldCount: mergedData.conflictFields.length,
        correctionEventCount: correctionEvents.length,
        correctionEventIds: correctionEvents.map((event) => event.id),
      },
    });

    revalidatePath("/import-center");
    revalidatePath("/cases");
    revalidatePath(`/cases/${brokerageCase.id}`);
    redirect(`/cases/${brokerageCase.id}?flash=case_source_merged`);
  }

  let brokerageCase;
  if (existingCase && existingCase.sourceImportJobIds.length > 1) {
    const mergedData = mergeConfirmedCaseData({
      existingData: existingCase.confirmedDataJson,
      incomingData: confirmedDataJson,
    });
    const nextConfirmedDataJson = setCaseMergeHistory(
      mergedData.nextData,
      getCaseMergeHistory(existingCase.confirmedDataJson),
    );
    brokerageCase = await mergeBrokerageCaseExtractionReview({
      tenantId,
      userId: user.id,
      caseId: existingCase.id,
      confirmedDataJson: nextConfirmedDataJson,
      sourceImportJobIds: existingCase.sourceImportJobIds,
      replaceImportJobIds: [job.id],
      reviewItems,
    });
    if (!brokerageCase) throw new Error("案件の保存に失敗しました。");
  } else {
    brokerageCase = await saveBrokerageCaseExtractionReview({
      tenantId,
      userId: user.id,
      caseId: existingCase?.id,
      caseType: "unit_sale",
      caseTitle: buildCaseTitle(payload.inputExtraction, job.title),
      status: "reviewed",
      confirmedDataJson,
      sourceImportJobIds: [job.id],
      reviewItems,
    });
  }
  await linkImportJobAttachmentsToObject({
    tenantId, userId: user.id, importJobId: job.id, targetType: "case", targetId: brokerageCase.id,
    documentType: payload.inputExtraction.documentType,
  });
  const correctionEvents = await addCorrectionEvents({
    userId: user.id,
    tenantId,
    events: buildExtractionReviewCorrectionEvents({
      caseId: brokerageCase.id,
      reviewItems,
    }),
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "extraction_review_saved",
    targetType: "import_job",
    targetId: job.id,
    message: `抽出レビューを案件へ保存しました: ${brokerageCase.caseTitle}`,
    context: {
      caseId: brokerageCase.id,
      confirmedFieldCount: Object.keys(confirmedDataJson).length,
      reviewItemCount: reviewItems.length,
      correctionEventCount: correctionEvents.length,
      correctionEventIds: correctionEvents.map((event) => event.id),
      postalCodeLookupCount: postalCompletionResult.lookupCount,
      postalCodeConflictCount: postalCompletionResult.conflictCount,
    },
  });

  revalidatePath("/import-center");
  revalidatePath("/cases");
  revalidatePath(`/cases/${brokerageCase.id}`);
  redirect(`/cases/${brokerageCase.id}?flash=extraction_review_saved`);
}

function toReviewInput(item: ExtractionReviewItem): Omit<ExtractionReviewItem, "id" | "userId" | "caseId" | "createdAt"> {
  return {
    importJobId: item.importJobId,
    fieldKey: item.fieldKey,
    label: item.label,
    extractedValue: item.extractedValue,
    normalizedValue: item.normalizedValue,
    editedValue: item.editedValue,
    finalValue: item.finalValue,
    sourceSheet: item.sourceSheet,
    sourceCell: item.sourceCell,
    sourceRange: item.sourceRange,
    method: item.method,
    confidence: item.confidence,
    reviewStatus: item.reviewStatus,
    sourceFileHash: item.sourceFileHash,
    templateVersion: item.templateVersion,
    reviewedById: item.reviewedById,
    reviewedAt: item.reviewedAt,
  };
}

export async function rollbackCaseMergeAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "record.update" });
  const user = session.user;
  const tenantId = session.tenant.id;

  const caseId = String(formData.get("caseId") ?? "").trim();
  await rejectForbiddenRecordInput(formData, session, "case", caseId || undefined);
  const mergeId = String(formData.get("mergeId") ?? "").trim();
  if (!caseId || !mergeId) throw new Error("分離対象の案件が不正です。");
  if (!parseCheckbox(formData.get("rollbackConfirm"))) {
    throw new Error("分離して戻す前に確認チェックを入れてください。");
  }

  const brokerageCase = await requireWritableCase(session, caseId);

  const latestMerge = getLatestActiveCaseMerge(brokerageCase.confirmedDataJson);
  if (!latestMerge || latestMerge.id !== mergeId) {
    throw new Error("安全のため、分離できるのは最新の有効な合併だけです。");
  }

  const splitCaseId = `case_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const restoredConfirmedDataJson = markCaseMergeRolledBack({
    baseData: setCaseMergeHistory(
      latestMerge.beforeConfirmedDataJson,
      getCaseMergeHistory(brokerageCase.confirmedDataJson),
    ),
    mergeId: latestMerge.id,
    splitCaseId,
  });
  const reviewItems = await listExtractionReviewItems({ userId: user.id, tenantId, caseId: brokerageCase.id });
  const splitReviewItems = reviewItems
    .filter((item) => item.importJobId === latestMerge.sourceImportJobId)
    .map(toReviewInput);

  const result = await rollbackBrokerageCaseMerge({
    tenantId,
    userId: user.id,
    caseId: brokerageCase.id,
    restoredConfirmedDataJson,
    restoredSourceImportJobIds: latestMerge.beforeSourceImportJobIds,
    splitCaseId,
    splitCaseTitle: `${latestMerge.sourceImportJobTitle} / 分離案件`,
    splitConfirmedDataJson: latestMerge.incomingConfirmedDataJson,
    splitSourceImportJobIds: [latestMerge.sourceImportJobId],
    splitReviewItems,
    removeImportJobIds: [latestMerge.sourceImportJobId],
  });
  if (!result) throw new Error("案件の分離に失敗しました。");

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: "case_merge_rolled_back",
    targetType: "import_job",
    targetId: latestMerge.sourceImportJobId,
    message: `案件合併を分離して戻しました: ${result.restoredCase.caseTitle}`,
    context: {
      caseId: result.restoredCase.id,
      splitCaseId: result.splitCase.id,
      mergeId: latestMerge.id,
    },
  });

  revalidatePath("/import-center");
  revalidatePath(`/cases/${result.restoredCase.id}`);
  revalidatePath(`/cases/${result.splitCase.id}`);
  redirect(`/cases/${result.restoredCase.id}?flash=case_merge_rolled_back`);
}

export async function executePropertyImportAction(formData: FormData) {
  const session = await requireTenantSession({ permission: "extract.run" });
  const user = session.user;
  const tenantId = session.tenant.id;
  const locale = await getLocale();
  await rejectForbiddenRecordInput(formData, session, "property");

  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) throw new Error("ジョブIDが不正です。");

  const jobs = await listImportJobs(user.id, 200, tenantId);
  let job = jobs.find((j) => j.id === jobId);
  if (!job?.notes) throw new Error("資料読取記録が見つかりません。再度アップロードしてください。");

  let payload: ExcelImportPayload;
  try {
    payload = JSON.parse(job.notes) as ExcelImportPayload;
  } catch {
    throw new Error("資料データの読み込みに失敗しました。再度アップロードしてください。");
  }
  if (payload.kind === "input_file_extraction") {
    throw new Error("この資料は内容確認用です。物件台帳への一括保存は実行できません。");
  }

  // A second browser submission can arrive with a stale queued/mapped view.
  // The prepare primitive applies the mapping and durable claim under one
  // repository transaction, so a replay becomes a refresh of the existing
  // result instead of rewriting the execution audit after the claim.
  if (job.status === "completed") {
    redirect(withFlash(`/import-center?xlsxJob=${job.id}`, "excel_imported"));
  }
  if (job.status === "processing" || job.finalImportStartedAt) {
    redirect(withFlash(`/import-center?xlsxJob=${job.id}`, "input_extraction_queued"));
  }

  const sourceCols = formData.getAll("sourceCol") as string[];
  const targetFields = formData.getAll("targetField") as string[];
  const mapping: Record<string, string> = {};
  sourceCols.forEach((src, i) => {
    if (targetFields[i] && targetFields[i] !== "") mapping[src] = targetFields[i];
  });

  const prepared = await preparePropertyRowImport({
    tenantId,
    userId: user.id,
    jobId: job.id,
    mappingJson: mapping,
    validationMessage: tr(locale, {
      ja: "保存先を適用しました。保存処理を開始します。",
      zh: "保存位置已应用，开始保存。",
      ko: "저장 위치를 적용했고 저장을 시작합니다.",
    }),
  });
  if (!prepared.job) throw new Error("資料読取記録が見つかりません。再度アップロードしてください。");
  job = prepared.job;
  if (!prepared.claimed) {
    if (job.status === "completed") {
      redirect(withFlash(`/import-center?xlsxJob=${job.id}`, "excel_imported"));
    }
    if (job.status === "processing" || job.finalImportStartedAt) {
      redirect(withFlash(`/import-center?xlsxJob=${job.id}`, "input_extraction_queued"));
    }
    throw new Error(tr(locale, {
      ja: "この取込は開始済み、または開始できない状態です。再実行は行いません。",
      zh: "此导入已开始，或当前状态不允许开始。不会重复执行。",
      ko: "이미 시작했거나 시작할 수 없는 가져오기입니다. 다시 실행하지 않습니다.",
    }));
  }

  const visibleProperties = await listPropertiesForContext({
    context: createRequestContext(session),
    lifecycleStatus: "all",
  });
  const knownPropertyKeys = new Set(
    visibleProperties
      .map(({ property }) => buildPropertyImportKey(property.name, property.address))
      .filter((key): key is string => Boolean(key)),
  );
  let successCount = 0;
  const skipped: {
    row: number;
    code: "import_row_missing_name" | "import_row_invalid_listing_price" | "import_row_exact_duplicate" | "import_row_unknown_error";
    reason: string;
    originalRow?: Record<string, unknown>;
  }[] = [];
  const suspectedDuplicates: {
    row: number;
    code: "import_row_suspected_duplicate";
    reason: string;
    originalRow: Record<string, unknown>;
  }[] = [];
  const seenRowFingerprints = new Set<string>();

  for (let i = 0; i < payload.rows.length; i++) {
    const row = payload.rows[i];
    const mapped: Record<string, unknown> = {};
    for (const [srcCol, targetField] of Object.entries(mapping)) {
      mapped[targetField] = row[srcCol];
    }

    const name = normalizeImportCellValue(mapped["name"]);
    if (!name) {
      skipped.push({ row: i + 2, code: "import_row_missing_name", reason: "name（物件名）が空です", originalRow: row });
      continue;
    }

    const listingPrice = parsePrice(mapped["listing_price"]);
    if (listingPrice <= 0) {
      skipped.push({
        row: i + 2,
        code: "import_row_invalid_listing_price",
        reason: `listing_price を数値に変換できません: "${String(mapped["listing_price"] ?? "")}"`,
        originalRow: row,
      });
      continue;
    }

    const rowFingerprint = buildPropertyImportRowFingerprint(row);
    if (seenRowFingerprints.has(rowFingerprint)) {
      skipped.push({
        row: i + 2,
        code: "import_row_exact_duplicate",
        reason: "同じファイル内に完全に同じ行があるため、この行だけスキップしました。元の行データは記録に残しています。",
        originalRow: row,
      });
      continue;
    }
    seenRowFingerprints.add(rowFingerprint);

    const propertyKey = buildPropertyImportKey(name, mapped["address"]);
    if (propertyKey && knownPropertyKeys.has(propertyKey)) {
      suspectedDuplicates.push({
        row: i + 2,
        code: "import_row_suspected_duplicate",
        reason: "同名・同所在地の既存または同一ファイル内の物件があるため、疑似重複として確認してください。房号・单位或业务对象字段尚未纳入此导入模型；本行仍会新增，且不会覆盖原有数据。",
        originalRow: row,
      });
    }

    const managementFeeRaw = parsePrice(mapped["management_fee"]);
    const repairFeeRaw = parsePrice(mapped["repair_fee"]);

    try {
      await addProperty({
        tenantId,
        createdByUserId: user.id,
        currentOwnerUserId: user.id,
        name,
        area: normalizeImportCellValue(mapped["area"]) || undefined,
        address: normalizeImportCellValue(mapped["address"]) || undefined,
        listingPrice,
        managementFee: managementFeeRaw > 0 ? managementFeeRaw : undefined,
        repairFee: repairFeeRaw > 0 ? repairFeeRaw : undefined,
        notes: normalizeImportCellValue(mapped["notes"]) || undefined,
      });
      if (propertyKey) knownPropertyKeys.add(propertyKey);
      successCount++;
    } catch (e) {
      skipped.push({
        row: i + 2,
        code: "import_row_unknown_error",
        reason: `エラー: ${e instanceof Error ? e.message : "不明"}`,
      });
    }
  }

  const nextStatus = successCount > 0 ? "completed" : "failed";
  const skippedByCode = skipped.reduce<Record<string, number>>((acc, item) => {
    acc[item.code] = (acc[item.code] ?? 0) + 1;
    return acc;
  }, {});
  const executionIssues: ImportValidationIssue[] = [];
  if (successCount === 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_zero_success",
        level: "critical",
        action: "resolve_now",
        message:
          locale === "zh"
            ? "保存成功数为 0。已保留导入记录，请先核对结果；不能重复执行或删除原件。"
            : locale === "ko"
              ? "저장된 항목이 없습니다. 기록을 확인해 주세요. 다시 실행하거나 원본을 삭제할 수 없습니다."
              : "保存成功件数は0件です。記録を確認してください。再実行や原本削除はできません。",
      })
    );
  }
  if ((skippedByCode.import_row_missing_name ?? 0) > 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_row_missing_name",
        level: "warning",
        action: "resolve_now",
        message:
          locale === "zh"
            ? "存在物件名为空的行。"
            : locale === "ko"
              ? "매물명이 비어 있는 행이 있습니다."
              : "物件名が空の行があります。",
        count: skippedByCode.import_row_missing_name,
      })
    );
  }
  if ((skippedByCode.import_row_invalid_listing_price ?? 0) > 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_row_invalid_listing_price",
        level: "warning",
        action: "auto_fix",
        message:
          locale === "zh"
            ? "存在价格内容无法转换为数字的行。"
            : locale === "ko"
              ? "가격 필드를 숫자로 변환할 수 없는 행이 있습니다."
              : "価格フィールドを数値化できない行があります。",
        count: skippedByCode.import_row_invalid_listing_price,
      })
    );
  }
  if ((skippedByCode.import_row_exact_duplicate ?? 0) > 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_row_exact_duplicate",
        level: "warning",
        action: "resolve_now",
        message:
          locale === "zh"
            ? "文件内存在完全相同的重复行；仅跳过重复行，原始行和原因已保留。"
            : locale === "ko"
              ? "파일 안에 완전히 같은 중복 행이 있어 중복 행만 건너뛰고 원본 행과 이유를 남겼습니다."
              : "同一ファイル内に完全一致する重複行があるため、重複行のみスキップし、元行と理由を保存しました。",
        count: skippedByCode.import_row_exact_duplicate,
      })
    );
  }
  if (suspectedDuplicates.length > 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_row_suspected_duplicate",
        level: "warning",
        action: "resolve_now",
        message:
          locale === "zh"
            ? "发现同名同地址的疑似重复行；由于当前模型没有房号/单位等唯一业务身份字段，本行仍保留并新增，未覆盖原有数据，请人工确认。"
            : locale === "ko"
              ? "동일한 이름·주소의 의심 중복 행이 있습니다. 현재 모델에 호실/단위 같은 업무 식별자가 없어 행을 보존해 새로 저장했으며 기존 데이터는 덮어쓰지 않았습니다. 확인해 주세요."
              : "同名・同所在地の疑似重複行があります。現在のモデルに号室・単位などの業務識別子がないため、元行を残して新規保存し、既存データは上書きしていません。確認してください。",
        count: suspectedDuplicates.length,
      })
    );
  }
  if ((skippedByCode.import_row_unknown_error ?? 0) > 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_row_unknown_error",
        level: "warning",
        action: "resolve_now",
        message:
          locale === "zh"
            ? "部分行保存失败，请查看错误详情。"
            : locale === "ko"
              ? "일부 행 저장에 실패했습니다. 상세 오류를 확인해 주세요."
              : "一部行の保存に失敗しました。詳細エラーを確認してください。",
        count: skippedByCode.import_row_unknown_error,
      })
    );
  }
  if (successCount > 0 && (skipped.length > 0 || suspectedDuplicates.length > 0)) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_partial_completed",
        level: "info",
        action: "apply_mapping",
        message:
          locale === "zh"
            ? "保存已完成，但有部分行被跳过。"
            : locale === "ko"
              ? "저장은 완료되었지만 일부 행이 건너뛰어졌습니다."
              : "保存は完了しましたが、一部行はスキップされました。",
      })
    );
  }
  if (successCount > 0 && skipped.length === 0 && suspectedDuplicates.length === 0) {
    executionIssues.push(
      createImportValidationIssue({
        code: "import_completed",
        level: "info",
        action: "apply_mapping",
        message:
          locale === "zh"
            ? "保存已完成，全部记录通过。"
            : locale === "ko"
              ? "저장이 완료되었고 모든 레코드가 정상 반영되었습니다."
              : "保存が完了し、全レコードが正常反映されました。",
      })
    );
  }
  const validationMessage = buildImportValidationMessage({
    source: "import_execution",
    summary:
      locale === "zh"
        ? `保存完成：成功 ${successCount} 条，跳过 ${skipped.length} 条，疑似重复 ${suspectedDuplicates.length} 条`
        : locale === "ko"
          ? `저장 완료: 성공 ${successCount}건, 건너뜀 ${skipped.length}건, 의심 중복 ${suspectedDuplicates.length}건`
          : `保存完了: 成功 ${successCount} 件、スキップ ${skipped.length} 件、疑似重複 ${suspectedDuplicates.length} 件`,
    issues: executionIssues,
    metrics: {
      successCount,
      skippedCount: skipped.length,
    },
    details: {
      skippedRows: skipped,
      suspectedDuplicateRows: suspectedDuplicates,
    },
  });
  await updateImportJobMapping({
    tenantId,
    userId: user.id,
    jobId: job.id,
    mappingJson: mapping,
    validationMessage,
    status: nextStatus,
    allowFinalImportCompletion: true,
  });

  await addAuditLog({
    tenantId,
    userId: user.id,
    action: successCount > 0 ? "import_job_completed" : "import_job_requires_retry",
    targetType: "import_job",
    targetId: job.id,
    message: `Excel 物件保存: ${successCount} 件登録、${skipped.length} 件スキップ`,
    context: {
      successCount,
      skippedCount: skipped.length,
      status: nextStatus,
    },
  });

  revalidatePath("/properties");
  revalidatePath("/import-center");
  redirect(withFlash(`/import-center?xlsxJob=${job.id}`, "excel_imported"));
}
