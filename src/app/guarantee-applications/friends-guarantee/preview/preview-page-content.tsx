import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  saveGuaranteeApplicationPreviewAction,
  saveGuaranteeApplicationTemplateCalibrationAction,
} from "@/app/actions";
import { FriendsGuaranteeCalibrationPreview } from "@/components/friends-guarantee-calibration-preview";
import { OfficialTemplateSaveButton } from "@/components/official-template-save-button";
import { PageFlashBanner } from "@/components/page-flash-banner";
import { CASE_FIELD_DEFINITIONS, type CatalogCaseFieldDefinition } from "@/lib/case-field-catalog";
import { getActiveTenantGuaranteeTemplateInstall, getBrokerageCaseById, getBrokerageCaseByIdForContext, getGuaranteeApplicationDraft, listBrokerageCases, listBrokerageCasesForContext } from "@/lib/data";
import { formatDate } from "@/lib/format";
import {
  buildGuaranteeDraftReadiness,
  buildGuaranteeApplicationReadiness,
  GUARANTEE_FIELD_COMPLETION_LABELS,
  getGuaranteeFieldCompletionMode,
  getGuaranteeFieldCompletionSummary,
  getGuaranteeCaseFieldValue,
  getGuaranteeDraftFieldDefinitions,
  findGuaranteeCompanyTemplate,
  type GuaranteeReadinessStatus,
} from "@/lib/guarantee-application";
import {
  FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID,
  getGuaranteeConfirmedOverlayFieldKeys,
  type FriendsOverlayField,
  getFriendsGuaranteeCaseCustomOverlayFields,
  getFriendsGuaranteeCaseDeletedOverlayFieldKeys,
  getFriendsGuaranteeCaseLayoutOverrides,
  getFriendsOverlayFieldPrintMode,
  formatFriendsOverlayValue,
  isFriendsOverlayFieldManualOnly,
  isFriendsOverlayFieldNeverPrinted,
  getGuaranteePdfTemplateConfig,
} from "@/lib/friends-guarantee-pdf";
import { resolveGuaranteeTemplateLayout } from "@/lib/guarantee-template-layout-runtime";
import { getFriendsOverlayEstimatedTextFit, type FriendsOverlayTextFitStatus } from "@/lib/friends-guarantee-fit";
import { evaluateGuaranteeDownloadGate } from "@/lib/guarantee-download-gate";
import { getLocale, type Locale } from "@/lib/locale";
import { requireTenantSession } from "@/lib/tenant-session";
import { PlatformSessionError, requirePlatformOwnerSession } from "@/lib/platform-session";
import { createRequestContext } from "@/lib/visibility-resolver";
import { areCaseSourcesReadable } from "@/lib/w93-access";

export const dynamic = "force-dynamic";

type GuaranteeApplicationPreviewSearchParams = {
  caseId?: string;
  engine?: string;
  flash?: string;
  templateId?: string;
};

type GuaranteeApplicationPreviewPageProps = {
  searchParams?: Promise<{
    caseId?: string;
    engine?: string;
    flash?: string;
    templateId?: string;
  }>;
};

export type GuaranteeApplicationPreviewMode = "broker" | "authoring";

export type SharedGuaranteeApplicationPreviewPageProps = {
  mode?: GuaranteeApplicationPreviewMode;
  searchParams?: Promise<GuaranteeApplicationPreviewSearchParams>;
  templateId?: string;
};

function statusClass(status: GuaranteeReadinessStatus) {
  if (status === "available") return "bg-emerald-100 text-emerald-800";
  if (status === "needs_confirmation") return "bg-amber-100 text-amber-800";
  return "bg-rose-100 text-rose-800";
}

function statusLabel(status: GuaranteeReadinessStatus) {
  if (status === "available") return "入力済み";
  if (status === "needs_confirmation") return "要確認";
  return "未入力";
}

function getDraftValue(draftValues: Record<string, unknown>, fieldKey: string) {
  const value = draftValues[fieldKey];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function templateAccessCopy(locale: Locale) {
  if (locale === "zh") {
    return {
      title: "官方文书模板",
      denied: "需要平台管理员权限。当前账号无法编辑或发布官方模板。",
      saveDenied: "当前账号没有保存官方模板的权限。未保存任何修改；离开页面后未保存的编辑内容可能丢失。",
    };
  }
  if (locale === "ko") {
    return {
      title: "공식 문서 템플릿",
      denied: "플랫폼 관리자 권한이 필요합니다. 현재 계정은 공식 템플릿을 편집하거나 게시할 수 없습니다.",
      saveDenied: "현재 계정에는 공식 템플릿 저장 권한이 없습니다. 변경 사항은 저장되지 않았으며 페이지를 떠나면 저장하지 않은 편집 내용이 사라질 수 있습니다.",
    };
  }
  return {
    title: "公式帳票テンプレート",
    denied: "プラットフォーム管理者権限が必要です。現在のアカウントでは公式テンプレートを編集・公開できません。",
    saveDenied: "現在のアカウントには公式テンプレートの保存権限がありません。変更は保存されておらず、ページを離れると未保存の編集内容が失われる可能性があります。",
  };
}

function previewFieldId(fieldKey: string) {
  return `field-${fieldKey.replaceAll(".", "-")}`;
}

function isDraftSpecificField(fieldKey: string) {
  return fieldKey.startsWith("company_option.");
}

function formatPreviewFieldValue(field: FriendsOverlayField, value: string) {
  return formatFriendsOverlayValue(field, value);
}

function fitStatusLabel(status: FriendsOverlayTextFitStatus, locale: Locale) {
  if (status === "overflows") return "長すぎ";
  if (status === "segment_overflows") return "桁数超過";
  if (status === "wrapped") return locale === "ja" ? "自動改行" : "自動折行";
  if (status === "shrinks") return "縮小印字";
  return "";
}

const ADDITIONAL_TEMPLATE_BINDING_FIELDS = [
  ["property.postalCode", "物件郵便番号"],
  ["applicant.homePhone", "自宅電話"],
  ["applicant.mobilePhone", "携帯電話"],
  ["applicant.identityDocumentType", "確認資料種別"],
  ["applicant.nationality", "国籍"],
  ["applicant.residenceStatus", "在留資格"],
  ["applicant.residencePeriod", "在留期間"],
  ["applicant.residenceCardExpiry", "在留カード有効期限"],
  ["applicant.residenceCardNumber", "在留カード番号"],
  ["applicant.workRestriction", "就労制限"],
  ["applicant.driverLicenseNumber", "免許証番号"],
  ["applicant.driverLicenseExpiry", "免許証有効期限"],
  ["applicant.driverLicenseConditions", "免許条件"],
  ["guarantor.postalCode", "連帯保証人1 郵便番号"],
  ["guarantor.driverLicenseNumber", "連帯保証人1 免許証番号"],
  ["guarantor.homePhone", "連帯保証人1 自宅電話"],
  ["guarantor.mobilePhone", "連帯保証人1 携帯電話"],
  ["emergencyContact.driverLicenseNumber", "緊急連絡先 免許証番号"],
  ["emergencyContact.homePhone", "緊急連絡先 自宅電話"],
  ["emergencyContact.mobilePhone", "緊急連絡先 携帯電話"],
] as const;

const TEMPLATE_BINDING_VALUE_FALLBACKS: Record<string, string[]> = {
  "applicant.mobilePhone": ["applicant.phone"],
  "guarantor.mobilePhone": ["guarantor.phone"],
  "emergencyContact.mobilePhone": ["emergencyContact.phone"],
};

type PreviewBindingOption = {
  fieldKey: string;
  label: string;
  value: string;
  groupId?: string;
  groupLabel?: string;
  valueKind?: CatalogCaseFieldDefinition["valueKind"];
  storageScope?: CatalogCaseFieldDefinition["storageScope"];
};

export async function GuaranteeApplicationPreviewPage({
  searchParams,
  mode = "broker",
  templateId: lockedTemplateId,
}: SharedGuaranteeApplicationPreviewPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const isTemplateAuthoring = mode === "authoring";
  const locale = await getLocale();
  const accessCopy = templateAccessCopy(locale);
  const session = await requireTenantSession(isTemplateAuthoring ? {} : { permission: "output.preview" });
  if (isTemplateAuthoring) {
    try {
      await requirePlatformOwnerSession();
    } catch (error) {
      if (error instanceof PlatformSessionError && error.code === "platform_forbidden") {
        return (
          <main className="mx-auto max-w-3xl p-6">
            <section className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
              <h1 className="text-xl font-black">{accessCopy.title}</h1>
              <p className="mt-2 text-sm font-semibold">{accessCopy.denied}</p>
            </section>
          </main>
        );
      }
      throw error;
    }
  }
  const user = session.user;
  const tenantId = session.tenant.id;

  const requestContext = isTemplateAuthoring ? null : createRequestContext(session);
  const cases = isTemplateAuthoring
    ? await listBrokerageCases(user.id, 50, tenantId)
    : (await listBrokerageCasesForContext({ context: requestContext!, limit: 50 })).flatMap((entry) =>
        entry.brokerageCase && entry.resolution.canWrite ? [entry.brokerageCase] : [],
      );
  const requestedCaseId = String(params?.caseId ?? "").trim();
  const requestedTemplateId =
    String(lockedTemplateId ?? params?.templateId ?? FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID).trim() ||
    FRIENDS_GUARANTEE_DEFAULT_TEMPLATE_ID;
  const template = findGuaranteeCompanyTemplate(requestedTemplateId);
  if (!template) notFound();
  if (!isTemplateAuthoring) {
    const installedTemplate = await getActiveTenantGuaranteeTemplateInstall({ tenantId, templateId: template.id });
    if (!installedTemplate) {
      redirect(`/templates?template=${encodeURIComponent(template.id)}`);
    }
  }
  const templateConfig = getGuaranteePdfTemplateConfig(template.id);
  const publishedTemplateLayout = await resolveGuaranteeTemplateLayout(
    template.id,
    isTemplateAuthoring ? undefined : tenantId,
  );
  const requestedCase = requestedCaseId
    ? isTemplateAuthoring
      ? await getBrokerageCaseById({ userId: user.id, tenantId, caseId: requestedCaseId })
      : (await getBrokerageCaseByIdForContext({ context: requestContext!, caseId: requestedCaseId })).brokerageCase
    : null;
  const fallbackCase = cases.find((item) => item.status === "reviewed") ?? cases[0] ?? null;
  const selectedCase = requestedCase ?? fallbackCase;
  if (!isTemplateAuthoring && selectedCase && !(await areCaseSourcesReadable(requestContext!, selectedCase))) notFound();
  const draft = selectedCase
    ? await getGuaranteeApplicationDraft({
        userId: user.id,
        tenantId,
        caseId: selectedCase.id,
        templateId: template.id,
      })
    : null;
  const draftValues = draft?.fieldValuesJson ?? {};
  const draftDefinitions = getGuaranteeDraftFieldDefinitions(template.id);
  const draftReadiness = buildGuaranteeDraftReadiness(draft, template.id);
  const draftMissingCount = draftReadiness.requiredMissingCount;
  const readinessGroups = buildGuaranteeApplicationReadiness({
    brokerageCase: selectedCase ?? undefined,
    template,
    draft,
  });
  const requiredFieldKeys = new Set(template.requiredFieldKeys);
  const unresolvedRequiredFields = readinessGroups.find((group) => group.id === "unresolved")?.fields ?? [];
  const requiredMissingCount = unresolvedRequiredFields.length;
  const templateCustomFields = publishedTemplateLayout.snapshot.customOverlayFields;
  const caseCustomFields = selectedCase
    ? getFriendsGuaranteeCaseCustomOverlayFields({ templateId: template.id, confirmedDataJson: selectedCase.confirmedDataJson })
    : [];
  const customFields = isTemplateAuthoring
    ? templateCustomFields
    : [...new Map([...templateCustomFields, ...caseCustomFields].map((field) => [field.fieldKey, field])).values()];
  const deletedOverlayFieldKeys = new Set([
    ...publishedTemplateLayout.snapshot.deletedOverlayFieldKeys,
    ...(selectedCase && !isTemplateAuthoring
      ? getFriendsGuaranteeCaseDeletedOverlayFieldKeys({ templateId: template.id, confirmedDataJson: selectedCase.confirmedDataJson })
      : []),
  ]);
  const overlayFields = [...templateConfig.overlayFields, ...customFields].filter(
    (field) => !isFriendsOverlayFieldNeverPrinted(field) && !deletedOverlayFieldKeys.has(field.fieldKey),
  );
  const getSourceValue = (fieldKey: string) => {
    const value = selectedCase
      ? getGuaranteeCaseFieldValue(selectedCase.confirmedDataJson, fieldKey) || getDraftValue(draftValues, fieldKey)
      : getDraftValue(draftValues, fieldKey);
    if (value) return value;
    for (const fallbackKey of TEMPLATE_BINDING_VALUE_FALLBACKS[fieldKey] ?? []) {
      const fallbackValue = selectedCase
        ? getGuaranteeCaseFieldValue(selectedCase.confirmedDataJson, fallbackKey) || getDraftValue(draftValues, fallbackKey)
        : getDraftValue(draftValues, fallbackKey);
      if (fallbackValue) return fallbackValue;
    }
    return "";
  };
  const catalogDefinitionByKey = new Map(CASE_FIELD_DEFINITIONS.map((definition) => [definition.fieldKey, definition]));
  const bindingOptionsByKey = new Map<string, PreviewBindingOption>();
  const addBindingOption = (fieldKey: string, label: string) => {
    if (!fieldKey || fieldKey.startsWith("custom.") || bindingOptionsByKey.has(fieldKey)) return;
    const catalogDefinition = catalogDefinitionByKey.get(fieldKey);
    bindingOptionsByKey.set(fieldKey, {
      fieldKey,
      label: catalogDefinition?.label ?? label,
      value: getSourceValue(fieldKey),
      groupId: catalogDefinition?.groupId,
      groupLabel: catalogDefinition?.groupLabel,
      valueKind: catalogDefinition?.valueKind,
      storageScope: catalogDefinition?.storageScope,
    });
  };
  readinessGroups.forEach((group) => group.fields.forEach((field) => addBindingOption(field.fieldKey, field.label)));
  draftDefinitions.forEach((definition) => addBindingOption(definition.fieldKey, definition.label));
  CASE_FIELD_DEFINITIONS.forEach((definition) => addBindingOption(definition.fieldKey, definition.label));
  ADDITIONAL_TEMPLATE_BINDING_FIELDS.forEach(([fieldKey, label]) => addBindingOption(fieldKey, label));
  templateConfig.overlayFields.forEach((field) => addBindingOption(field.sourceFieldKey ?? field.fieldKey, field.label));
  const bindingOptions = [...bindingOptionsByKey.values()];
  const getCustomFieldRawValue = (field: FriendsOverlayField) => {
    if (!field.custom) return getSourceValue(field.sourceFieldKey ?? field.fieldKey);
    const customField = customFields.find((item) => item.fieldKey === field.fieldKey);
    if (customField?.sourceFieldKey) return getSourceValue(customField.sourceFieldKey);
    return customField?.value ?? "";
  };
  const filledCount =
    overlayFields.filter((field) => {
      if (!selectedCase && !isTemplateAuthoring) return false;
      if (field.custom) return Boolean(getCustomFieldRawValue(field));
      return Boolean(getCustomFieldRawValue(field));
    }).length +
    draftReadiness.readyCount;
  const totalEditableCount = overlayFields.length + draftDefinitions.length;
  const downloadHref = selectedCase
    ? `/api/guarantee-applications/${encodeURIComponent(template.id)}/download?caseId=${encodeURIComponent(selectedCase.id)}`
    : "#";
  const caseWorkbenchHref = selectedCase
    ? `/cases/${encodeURIComponent(selectedCase.id)}?guaranteeTemplate=${encodeURIComponent(template.id)}`
    : "#";
  const companyDraftHref = selectedCase ? "#company-draft-fields" : "#";
  const layoutOverrides = {
    ...publishedTemplateLayout.snapshot.layoutOverrides,
    ...(selectedCase && !isTemplateAuthoring
      ? getFriendsGuaranteeCaseLayoutOverrides({ templateId: template.id, confirmedDataJson: selectedCase.confirmedDataJson })
      : {}),
  };
  const previewFieldValues = Object.fromEntries(
    overlayFields.map((field) => {
      const value = getCustomFieldRawValue(field);
      return [field.fieldKey, formatPreviewFieldValue(field, value)];
    }),
  );
  const confirmedOverlayFieldKeys = getGuaranteeConfirmedOverlayFieldKeys({
    confirmedDataJson: selectedCase?.confirmedDataJson,
    templateId: template.id,
  });
  const completionSummary = getGuaranteeFieldCompletionSummary({
    template,
    fieldKeys: overlayFields.map((field) => field.sourceFieldKey ?? field.fieldKey),
  });
  const printFitByFieldKey = new Map(
    overlayFields.map((field) => {
      const value = previewFieldValues[field.fieldKey] ?? "";
      const box = layoutOverrides[field.fieldKey]?.box ?? field.box;
      return [field.fieldKey, getFriendsOverlayEstimatedTextFit({ field, value, box })];
    }),
  );
  const printBlockingIssues = overlayFields.filter((field) => {
    const status = printFitByFieldKey.get(field.fieldKey)?.status;
    return status === "overflows" || status === "segment_overflows";
  });
  const printAttentionIssues = overlayFields.filter((field) => {
    const status = printFitByFieldKey.get(field.fieldKey)?.status;
    return status === "shrinks" || status === "wrapped";
  });
  const manualAdjustedCount = Object.keys(layoutOverrides).length;
  const addedFieldCount = customFields.length;
  const manualPlacementCount = overlayFields.filter((field) => isFriendsOverlayFieldManualOnly(field) && !layoutOverrides[field.fieldKey]).length;
  const candidateConfirmationCount = overlayFields.filter((field) => {
    if (getFriendsOverlayFieldPrintMode(field) !== "candidate") return false;
    if (layoutOverrides[field.fieldKey]) return false;
    if (confirmedOverlayFieldKeys.has(field.fieldKey)) return false;
    if (field.sourceFieldKey && confirmedOverlayFieldKeys.has(field.sourceFieldKey)) return false;
    return Boolean(previewFieldValues[field.fieldKey]);
  }).length;
  const templateNeedsCalibration = template.qualityStatus !== "verified";
  const downloadGate = selectedCase ? evaluateGuaranteeDownloadGate({ brokerageCase: selectedCase, draft, template }) : null;
  const canDownloadPreview = Boolean(downloadGate?.canDownload);
  return (
    <main className="min-h-screen bg-slate-100">
      <div className="border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
              <Link href={isTemplateAuthoring ? "/platform/templates" : "/output-center"} className="hover:text-slate-900">
                {isTemplateAuthoring ? "公式帳票テンプレート" : "PDF出力"}
              </Link>
              <span className="material-symbols-outlined text-[14px]">chevron_right</span>
              <span>{template.companyDisplayName}{isTemplateAuthoring ? "校正" : "申込書確認"}</span>
            </div>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
              {isTemplateAuthoring
                ? `${template.companyDisplayName}公式テンプレートを校正する`
                : `${template.companyDisplayName}申込書を確認する`}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {isTemplateAuthoring
                ? (locale === "ja" ? "公式原本、入力枠、項目の対応付けはこの画面で管理します。保存内容は次の案件に反映されます。" : "公式底版、入力枠、フィールド紐付けはここでだけ管理します。保存内容は次の案件に反映されます。")
                : (locale === "ja" ? "自動入力できる項目を反映します。残りは申込書上で確認・修正してから印字してください。" : "安全項目は自動入力し、残りは申込書上で確認・修正してから印字します。")}
            </p>
            {templateNeedsCalibration ? (
              <p className="mt-2 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                {isTemplateAuthoring
                  ? "校正中：保存前に枠位置と文字の収まりを確認してください"
                  : "この申込書はプレビュー確認が必要です。入力内容と印字位置を確認してから保存してください"}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-black">
              <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-800">
                {GUARANTEE_FIELD_COMPLETION_LABELS.certified_auto} {completionSummary.certified_auto}
              </span>
              <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">
                {GUARANTEE_FIELD_COMPLETION_LABELS.assisted_candidate} {completionSummary.assisted_candidate}
              </span>
              <span className="rounded-full bg-slate-200 px-2 py-1 text-slate-700">
                {GUARANTEE_FIELD_COMPLETION_LABELS.manual_electronic} {completionSummary.manual_electronic}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isTemplateAuthoring ? (
              <Link href="/platform/templates" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                テンプレート一覧へ
              </Link>
            ) : selectedCase ? (
              <Link href={caseWorkbenchHref} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
                <span className="material-symbols-outlined text-[18px]">edit_note</span>
                {locale === "ja" ? "案件概要を編集" : "案件全体を編集"}
              </Link>
            ) : null}
            {!isTemplateAuthoring && canDownloadPreview ? (
              <Link href={downloadHref} className="inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800">
                <span className="material-symbols-outlined text-[18px]">download</span>
                確認済みPDFをダウンロード
              </Link>
            ) : !isTemplateAuthoring ? (
              <button disabled className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg bg-slate-300 px-4 py-2 text-sm font-bold text-white">
                <span className="material-symbols-outlined text-[18px]">lock</span>
                {draftMissingCount > 0
                  ? "申込書追加情報を入力してからダウンロード"
                  : requiredMissingCount > 0
                  ? "未入力を補ってからダウンロード"
                  : printBlockingIssues.length > 0
                    ? "印字リスクを直してからダウンロード"
                    : templateNeedsCalibration
                      ? "精校中テンプレートは直ダウンロード不可"
                      : candidateConfirmationCount > 0
                        ? "候補を保存してからダウンロード"
                        : manualPlacementCount > 0
                          ? "位置を保存してからダウンロード"
                          : "生成チェックを完了してください"}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 p-4 2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]">
        <section className="min-h-[calc(100vh-132px)] rounded-xl border border-slate-200 bg-white shadow-sm">
          {selectedCase || isTemplateAuthoring ? (
            <FriendsGuaranteeCalibrationPreview
              key={`${selectedCase?.id ?? "blank-template"}:${template.id}:${JSON.stringify(layoutOverrides)}:${[...deletedOverlayFieldKeys].join(",")}`}
              fields={overlayFields}
              prematchReferenceFields={templateConfig.overlayFields.filter((field) => !isFriendsOverlayFieldNeverPrinted(field))}
              fieldValues={previewFieldValues}
              formId="guarantee-application-preview-form"
              imageAlt={`${template.companyDisplayName}申込書テンプレート`}
              imageHeight={templateConfig.imageHeight}
              imageSrc={templateConfig.imageSrc}
              imageWidth={templateConfig.imageWidth}
              templateId={template.id}
              bindingOptions={bindingOptions}
              initialDeletedFieldKeys={[...deletedOverlayFieldKeys]}
              initialLayoutOverrides={layoutOverrides}
              pageSize={templateConfig.pageSize}
              requiredFieldKeys={[...requiredFieldKeys]}
              mode={isTemplateAuthoring ? "authoring" : "broker"}
            />
          ) : (
            <div className="flex h-[calc(100vh-164px)] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm font-bold text-slate-500">
              プレビューできる案件がありません。
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <PageFlashBanner
            tone={params?.flash === "template_layout_forbidden" ? "error" : "success"}
            message={
              params?.flash === "template_layout_saved"
                ? "テンプレート位置を保存しました。次の案件にもこの位置が反映されます。"
                : params?.flash === "template_layout_unchanged"
                  ? "保存するテンプレート変更はありません。"
                  : params?.flash === "template_layout_forbidden"
                    ? accessCopy.saveDenied
                : params?.flash === "preview_saved"
                  ? "プレビュー用の入力内容を保存しました。左のPDFを確認してください。"
                  : undefined
            }
          />

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-slate-500">{isTemplateAuthoring ? "参照案件" : "対象案件"}</p>
                <h2 className="mt-1 text-base font-black text-slate-950">{selectedCase?.caseTitle ?? (isTemplateAuthoring ? "参照案件なし" : "未選択")}</h2>
                <p className="mt-1 text-xs font-bold text-slate-500">{template.companyLegalName}</p>
              </div>
              <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${isTemplateAuthoring ? "bg-violet-100 text-violet-800" : downloadGate?.canDownload ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                {isTemplateAuthoring ? "校正環境" : downloadGate?.canDownload ? "ダウンロード可" : `要確認 ${downloadGate?.blockedReasons.length ?? requiredMissingCount}`}
              </span>
            </div>
            {isTemplateAuthoring ? (
              <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-900">
                {selectedCase
                  ? "この案件の値は確認用の参照です。案件資料や申込書追加情報はここでは変更しません。"
                  : "案件を選ばなくても公式テンプレートを編集・保存できます。入力値の収まりを確認するときだけ参照案件を使用してください。"}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link href={companyDraftHref} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100">
                  申込書追加情報 {draftReadiness.readyCount}/{draftReadiness.fields.length}
                </Link>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
                  追加情報保存 {formatDate(draft?.lastReviewedAt ?? draft?.updatedAt, "ja")}
                </div>
              </div>
            )}
            {templateNeedsCalibration ? (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                {isTemplateAuthoring
                  ? "長い住所・分割マス・電話番号・金額欄の位置を確認し、必要なら入力枠、紐付け、標準位置を調整してください。"
                  : "データが全部入っていても、長い住所・分割マス・電話番号・金額欄はプレビューで確認してください。必要な場合は、この案件だけの印字位置を調整できます。"}
              </div>
            ) : null}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-bold text-slate-500">入力済み</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-slate-950">{filledCount}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[11px] font-bold text-slate-500">全項目</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-slate-950">{totalEditableCount}</p>
              </div>
              <div className={requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "rounded-lg bg-rose-50 p-3" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "rounded-lg bg-amber-50 p-3" : "rounded-lg bg-emerald-50 p-3"}>
                <p className={`text-[11px] font-bold ${requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "text-rose-700" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                  {requiredMissingCount > 0 ? "未入力" : printBlockingIssues.length > 0 ? "印字不可" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "要確認" : "完了"}
                </p>
                <p className={`mt-1 text-2xl font-black tabular-nums ${requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "text-rose-900" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "text-amber-900" : "text-emerald-900"}`}>
                  {requiredMissingCount > 0 ? requiredMissingCount : printBlockingIssues.length > 0 ? printBlockingIssues.length : manualPlacementCount + candidateConfirmationCount + printAttentionIssues.length}
                </p>
              </div>
            </div>
          </section>

          {isTemplateAuthoring ? (
            <form id="guarantee-application-preview-form" action={saveGuaranteeApplicationTemplateCalibrationAction} className="space-y-4">
              {selectedCase ? <input type="hidden" name="caseId" value={selectedCase.id} /> : null}
              <input type="hidden" name="templateId" value={template.id} />
              <section className="rounded-xl border border-violet-200 bg-violet-50 p-4">
                <p className="text-sm font-black text-violet-950">公式テンプレートの変更</p>
                <p className="mt-1 text-xs leading-5 text-violet-800">
                  ここで保存するのは、公式書類の入力枠・入力項目・標準位置です。案件データや申込書追加情報は変更されません。
                </p>
              </section>
              <div className="sticky bottom-3 rounded-xl border border-violet-200 bg-white/95 p-3 shadow-lg backdrop-blur">
                <OfficialTemplateSaveButton
                  initialFeedback={
                    params?.flash === "template_layout_saved"
                      ? "saved"
                      : params?.flash === "template_layout_unchanged"
                        ? "unchanged"
                        : undefined
                  }
                />
              </div>
            </form>
          ) : selectedCase ? (
            <form id="guarantee-application-preview-form" action={saveGuaranteeApplicationPreviewAction} className="space-y-4">
              <input type="hidden" name="caseId" value={selectedCase.id} />
              <input type="hidden" name="templateId" value={template.id} />

              {requiredMissingCount > 0 ? (
                <section className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <p className="text-sm font-black text-rose-950">先に確認する項目</p>
                  {draftMissingCount > 0 ? (
                    <Link href={companyDraftHref} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-700 px-3 py-2 text-xs font-black text-white hover:bg-rose-800">
                      <span className="material-symbols-outlined text-[14px]">edit_note</span>
                      会社別確認項目を補う
                    </Link>
                  ) : null}
                  <div className="mt-3 grid gap-2">
                    {unresolvedRequiredFields.map((field) => (
                      <a
                        key={`missing-${field.fieldKey}`}
                        href={isDraftSpecificField(field.fieldKey) ? companyDraftHref : `#${previewFieldId(field.fieldKey)}`}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-50"
                      >
                        {field.label}
                      </a>
                    ))}
                  </div>
                </section>
              ) : null}

              {printBlockingIssues.length > 0 || printAttentionIssues.length > 0 ? (
                <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-black text-amber-950">印字前に確認する項目</p>
                  <p className="mt-1 text-xs font-semibold text-amber-800">{locale === "ja" ? "住所は枠の高さに合わせて自動改行します。枠に収まらない住所やマス目の桁数超過は、左の申込書上で修正してください。" : "住所は枠高内で自動折行します。枠に収まらない住所や分格の桁数超過は、左の申込書上で修正してください。"}</p>
                  <div className="mt-3 grid gap-2">
                    {[...printBlockingIssues, ...printAttentionIssues].map((field) => {
                      const fit = printFitByFieldKey.get(field.fieldKey);
                      return (
                        <a key={`fit-${field.fieldKey}`} href={`#${previewFieldId(field.fieldKey)}`} className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-50">
                          <span>{field.label}</span>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px]">{fitStatusLabel(fit?.status ?? "fits", locale)}</span>
                        </a>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="text-sm font-black text-slate-950">申込書上の入力欄</h3>
                <p className="mt-1 text-xs font-semibold text-slate-500">ここは確認用の索引です。修正は左の申込書上で直接行います。</p>
                <div className="mt-3 grid gap-2">
                  {overlayFields.map((field) => {
                    const rawValue = getCustomFieldRawValue(field);
                    const value = formatPreviewFieldValue(field, rawValue);
                    const required = requiredFieldKeys.has(field.fieldKey);
                    const manualPlacementRequired = isFriendsOverlayFieldManualOnly(field) && !layoutOverrides[field.fieldKey];
                    const fieldCompletionMode = getGuaranteeFieldCompletionMode(template, field.sourceFieldKey ?? field.fieldKey);
                    const candidateNeedsConfirmation =
                      getFriendsOverlayFieldPrintMode(field) === "candidate" &&
                      Boolean(value) &&
                      !layoutOverrides[field.fieldKey] &&
                      !confirmedOverlayFieldKeys.has(field.fieldKey) &&
                      !(field.sourceFieldKey && confirmedOverlayFieldKeys.has(field.sourceFieldKey));
                    const fitStatus = printFitByFieldKey.get(field.fieldKey)?.status ?? "fits";
                    const hasBlockingFitIssue = fitStatus === "overflows" || fitStatus === "segment_overflows";
                    const hasFitWarning = hasBlockingFitIssue || fitStatus === "shrinks" || fitStatus === "wrapped";
                    const status: GuaranteeReadinessStatus = value ? "available" : required ? "missing" : "missing";
                    return (
                      <a
                        key={`index-${field.fieldKey}`}
                        href={`#${previewFieldId(field.fieldKey)}`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs hover:border-slate-300 hover:bg-white"
                      >
                        <span className="min-w-0">
                          <span className="block font-black text-slate-900">{field.label}</span>
                          <span className="mt-0.5 block truncate font-semibold text-slate-500">{value || "左の赤枠に入力"}</span>
                          {manualPlacementRequired && field.calibrationNote ? (
                            <span className="mt-0.5 block truncate font-semibold text-amber-700">{field.calibrationNote}</span>
                          ) : null}
                          {candidateNeedsConfirmation ? (
                            <span className="mt-0.5 block truncate font-semibold text-amber-700">保存するとPDFに印字されます</span>
                          ) : null}
                          {hasFitWarning ? (
                            <span className={`mt-0.5 block truncate font-semibold ${hasBlockingFitIssue ? "text-rose-700" : "text-amber-700"}`}>
                              {fitStatusLabel(fitStatus, locale)}
                            </span>
                          ) : null}
                        </span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${hasBlockingFitIssue ? "bg-rose-100 text-rose-800" : manualPlacementRequired || candidateNeedsConfirmation || fitStatus === "shrinks" || fitStatus === "wrapped" ? "bg-amber-100 text-amber-800" : fieldCompletionMode === "certified_auto" && value ? "bg-emerald-100 text-emerald-800" : required ? statusClass(status) : value ? "bg-slate-200 text-slate-700" : "bg-slate-200 text-slate-600"}`}>
                          {hasBlockingFitIssue ? fitStatusLabel(fitStatus, locale) : manualPlacementRequired ? "要配置" : candidateNeedsConfirmation ? "要保存" : fitStatus === "shrinks" ? "縮小" : fitStatus === "wrapped" ? (locale === "ja" ? "自動改行" : "自動折行") : fieldCompletionMode === "certified_auto" && value ? "自動" : required ? statusLabel(status) : value ? "候補" : "任意"}
                        </span>
                      </a>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="text-sm font-black text-slate-950">生成チェック</h3>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] font-bold text-slate-500">手動位置</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-slate-950">{manualAdjustedCount}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] font-bold text-slate-500">追加欄</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-slate-950">{addedFieldCount}</p>
                  </div>
                  <div className={requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "rounded-lg bg-rose-50 p-3" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "rounded-lg bg-amber-50 p-3" : "rounded-lg bg-emerald-50 p-3"}>
                    <p className={`text-[11px] font-bold ${requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "text-rose-700" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "text-amber-700" : "text-emerald-700"}`}>PDF</p>
                    <p className={`mt-1 text-sm font-black ${requiredMissingCount > 0 || printBlockingIssues.length > 0 ? "text-rose-900" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "text-amber-900" : "text-emerald-900"}`}>
                      {requiredMissingCount > 0 ? "未完了" : printBlockingIssues.length > 0 ? "印字不可" : manualPlacementCount > 0 || candidateConfirmationCount > 0 || printAttentionIssues.length > 0 ? "要確認" : "出力可"}
                    </p>
                  </div>
                </div>
              </section>

              <section id="company-draft-fields" className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="text-sm font-black text-slate-950">{template.companyDisplayName}の確認項目</h3>
                <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
                  この申込書だけで使う会社別の選択肢をここで補います。保存するとPDFプレビューへ反映されます。
                </p>
                <div className="mt-3 grid gap-3">
                  {draftDefinitions.map((definition) => {
                    const value = getDraftValue(draftValues, definition.fieldKey);
                    const missing = definition.required && !value;
                    return (
                      <label key={definition.fieldKey} id={`field-${definition.fieldKey.replaceAll(".", "-")}`} className="block scroll-mt-24 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900">{definition.label}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${missing ? "bg-rose-100 text-rose-800" : value ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}>
                            {missing ? "未入力" : value ? "入力済み" : "任意"}
                          </span>
                        </div>
                        {definition.inputType === "textarea" ? (
                          <textarea
                            name={`draft:${definition.fieldKey}`}
                            defaultValue={value}
                            rows={3}
                            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-950 outline-none focus:border-slate-950"
                          />
                        ) : definition.inputType === "select" ? (
                          <select
                            name={`draft:${definition.fieldKey}`}
                            defaultValue={value}
                            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-950 outline-none focus:border-slate-950"
                          >
                            <option value="">未入力</option>
                            {definition.options?.map((option) => (
                              <option key={option} value={option}>{option}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            name={`draft:${definition.fieldKey}`}
                            defaultValue={value}
                            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-950 outline-none focus:border-slate-950"
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              </section>

              <div className="sticky bottom-3 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
                <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-950 px-4 py-3 text-sm font-black !text-white shadow-sm hover:bg-slate-800 [&_.material-symbols-outlined]:!text-white">
                  <span className="material-symbols-outlined text-[18px] !text-white">refresh</span>
                  保存してPDFを更新
                </button>
              </div>
            </form>
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-600">
              先に入力ファイルから案件を作成してください。
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

export default async function BrokerGuaranteeApplicationPreviewPage({
  searchParams,
}: GuaranteeApplicationPreviewPageProps) {
  return GuaranteeApplicationPreviewPage({ searchParams, mode: "broker" });
}
