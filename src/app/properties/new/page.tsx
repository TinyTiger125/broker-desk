import { type PropertyFormValues } from "@/app/actions";
import { createPropertyEntryAction } from "@/app/entry-actions";
import { PropertyResponsiveForm } from "@/components/property-responsive-form";
import { AntContextHelp } from "@/components/ant-context-help";
import { Button as AntButton } from "antd";
import { PropertyNewTitle } from "@/components/property-edit-desk";
import { normalizeImportCenterObjectReturnTo } from "@/lib/import-center-return";
import { standardPropertyReaderEnabled } from "@/lib/property-quick-fields";
import { getLocale } from "@/lib/locale";
import { isDemoAuthEnabled } from "@/lib/auth-mode";
import { requireTenantSession } from "@/lib/tenant-session";
import { emptyPropertyBusinessFields, PROPERTY_BUSINESS_FIELDS, PROPERTY_BUSINESS_GROUPS } from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";
import type { PropertyRoadRow } from "@/lib/property-road-rows";

export const dynamic = "force-dynamic";
// The property preview invokes a bounded external reader. Keep the Server
// Action within the Fluid Compute ceiling while the reader owns its own
// shorter abort deadline.
export const maxDuration = 300;

type NewPropertyPageProps = {
  searchParams?: Promise<{ returnTo?: string; from?: string; sample?: string; resume?: string }>;
};

const copy = {
  ja: {
    title: "物件を追加",
    desc: "資料をアップロードすると、判読できて不一致のない既存項目は正式な物件記録へ自動保存されます。必須項目が不足する場合は補完後に保存でき、保存後も編集・再確認できます。",
    save: "保存",
    localSample: "ローカルサンプルを開く（基本情報レビュー）",
    localJourneySample: "本地物件流程样例",
    localRoadSample: "接道状況の合成サンプル",
  },
  zh: {
    title: "新增物件",
    desc: "上传资料后，清晰且无冲突的现有字段会自动写入正式物件记录；缺少必填项时请补充后保存，保存后仍可编辑和复核。",
    save: "保存",
    localSample: "打开本地合成样例（基本信息复核）",
    localJourneySample: "打开本地物件流程样例",
    localRoadSample: "打开本地接道合成样例",
  },
  ko: {
    title: "매물 추가",
    desc: "자료를 업로드하면 명확하고 불일치가 없는 기존 항목은 정식 매물 기록에 자동 저장됩니다. 필수 항목이 없으면 보완 후 저장할 수 있으며, 저장 후에도 수정하고 다시 확인할 수 있습니다.",
    save: "저장",
    localSample: "로컬 합성 샘플 열기（기본 정보 검토）",
    localJourneySample: "로컬 매물 흐름 샘플 열기",
    localRoadSample: "접도 합성 샘플 열기",
  },
} as const;

function normalizeReturnTo(value: string | undefined): string {
  const fallback = "/properties";
  const path = (value ?? "").trim();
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
    const allowed = ["flow", "targetCaseId", "job", "xlsxJob", "intake", "advanced", "flash", "panel", "targetId"];
    if (parsed.searchParams.get("targetId") && !/^[A-Za-z0-9_-]{1,160}$/.test(parsed.searchParams.get("targetId") ?? "")) return fallback;
    if (keys.some((key) => !allowed.includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  return fallback;
}

const emptyValues: PropertyFormValues = {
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
};

const localRoadPreviewRows: readonly PropertyRoadRow[] = [
  { id: "road-north", label: "北側道路（合成）", fields: { c3_077: { value: "北側" }, c3_078: { value: "公道" }, c3_080: { value: "4.00", unit: "m" } } },
  { id: "road-east", label: "東側道路（合成）", fields: { c3_077: { value: "東側" }, c3_078: { value: "私道" }, c3_080: { value: "3.50", unit: "m" } } },
];

export default async function NewPropertyPage({ searchParams }: NewPropertyPageProps) {
  const [locale] = await Promise.all([
    getLocale(),
    requireTenantSession({ permission: "record.update" }),
  ]);
  const params = (await searchParams) ?? {};
  const localRoadSampleEnabled = isDemoAuthEnabled() && params.sample === "c3-local-road";
  const localSampleVariant = params.sample === "c3-1205-v2" ? "v2" : localRoadSampleEnabled ? "road" : "v7";
  const localJourneyEnabled = isDemoAuthEnabled() && params.sample === "c3-local-journey";
  const localSampleEnabled = isDemoAuthEnabled() && (params.sample === "c3-1205" || params.sample === "c3-1205-v2" || localJourneyEnabled || localRoadSampleEnabled);
  // Road rows are part of the normal property form contract.  The optional
  // sample only seeds its own demo values; production never depends on the
  // offline reader gate to render or submit roadRows.
  const localRoadRows: readonly PropertyRoadRow[] = localRoadSampleEnabled ? localRoadPreviewRows : [];
  const legacyReturnTo = params.from === "entry" ? "/import-center" : undefined;
  const returnTo = normalizeReturnTo(params.returnTo ?? legacyReturnTo);
  const text = copy[locale];
  const quickRead = standardPropertyReaderEnabled();
  if (quickRead && !localSampleEnabled) {
    // Warm only the server modules while the user picks a document. No file
    // is requested, parsed or cached here. The read action handles failures.
    void Promise.all([
      import("@/lib/property-quick-reader"),
      import("pdfjs-dist/legacy/build/pdf.mjs").then(({ PDFWorker }) => {
        const worker = new PDFWorker({ verbosity: 0 });
        return worker.promise.finally(() => worker.destroy());
      }),
    ]).catch(() => undefined);
  }
  const quickHelp = locale === "zh" ? "选择一份可复制文字的区分所有建筑重説 PDF。核对草稿后保存，不调用外部 AI。" : locale === "ko" ? "텍스트 선택이 가능한 구분소유 건물 중요사항설명서 PDF 한 부를 선택하세요. 외부 AI 없이 읽고 확인 후 저장합니다." : "文字を選択できる区分所有建物の重要事項説明書（PDF）を1部選んでください。外部AIを使わずに読み取ります。";
  const localJourneyValues: Partial<PropertyFormValues> = {
    name: "合成サンプル青葉レジデンス",
    area: "千代田区",
    address: "東京都千代田区神田1-1",
    furigana: "ごうせいさんぷるあおばれじでんす",
    postalCode: "101-0001",
    usage: "居住用",
  };
  const localJourneyBusinessFields: Record<string, string> = {
    c3_002: "A棟",
    c3_003: "3階",
    c3_006: "神田1-1",
    c3_007: "鉄筋コンクリート造",
    c3_016: "62.30",
  };
  const sampleValues: PropertyFormValues = localSampleEnabled && !localJourneyEnabled ? {
    ...emptyValues,
    name: "C3 LOCAL SAMPLE 1205",
    area: "千代田区（ローカル合成）",
    address: "東京都千代田区（ローカル合成）",
    furigana: "C3ローカルサンプル",
    postalCode: "100-0001",
    usage: "居住用（ローカル合成）",
  } : emptyValues;
  const sampleBusinessFields = emptyPropertyBusinessFields();
  if (localSampleEnabled && !localJourneyEnabled) {
    Object.assign(sampleBusinessFields, {
      c3_002: "A棟（ローカル合成）",
      c3_003: "3階",
      c3_006: "地番（ローカル合成）",
      c3_007: "鉄筋コンクリート造（ローカル合成）",
      c3_008: "10",
      c3_010: "1234.56",
      c3_011: "2020年（ローカル合成）",
      c3_012: "専有部分（ローカル合成）",
      c3_013: "3階（ローカル合成）",
      c3_014: "住戸（ローカル合成）",
      c3_015: "南向き（ローカル合成）",
      c3_016: "62.30",
      c3_017: "61.80",
      c3_018: "有",
    });
    for (const group of PROPERTY_BUSINESS_GROUPS) {
      if (localRoadRows && group.id === "接道状況") continue;
      const representative = PROPERTY_BUSINESS_FIELDS.find((field) => field.groupId === group.id && !field.duplicateOf && !field.legacyKey && !sampleBusinessFields[field.key]);
      if (!representative) continue;
      const semantics = getPropertyFieldSemantics(representative.sourceRow);
      const value = semantics.multiple
        ? JSON.stringify([semantics.options?.[0] ?? "ローカル合成"])
        : (semantics.options?.[0] ?? (representative.kind === "number" ? "1" : `ローカル合成（${representative.label}）`));
      sampleBusinessFields[representative.key] = value;
    }
    const multiRepresentative = PROPERTY_BUSINESS_FIELDS.find((field) => !field.duplicateOf && !field.legacyKey && getPropertyFieldSemantics(field.sourceRow).multiple && !sampleBusinessFields[field.key]);
    if (multiRepresentative) {
      const semantics = getPropertyFieldSemantics(multiRepresentative.sourceRow);
      sampleBusinessFields[multiRepresentative.key] = JSON.stringify([semantics.options?.[0] ?? "ローカル合成"]);
    }
  }
  const localSampleReviewKeys = localJourneyEnabled
    ? ["name", "area", "address", "postalCode", "furigana", "usage", "c3_002", "c3_003", "c3_006", "c3_007", "c3_016"]
    : localSampleEnabled
    ? [...new Set([
      "postalCode", "area", "furigana", "usage",
      ...PROPERTY_BUSINESS_FIELDS
        .filter((field) => {
          const value = field.legacyKey ? sampleValues[field.legacyKey] : sampleBusinessFields[field.key];
          return typeof value === "string" && value.trim().length > 0;
        })
        .map((field) => field.legacyKey ?? field.key),
    ])]
    : [];

  return (
    <div className="bd-property-edit-native space-y-4 pb-12">
      <PropertyNewTitle title={text.title} help={<AntContextHelp label={text.title}>{quickRead ? quickHelp : text.desc}</AntContextHelp>} actions={<>
        {!quickRead && isDemoAuthEnabled() && !localJourneyEnabled && <><AntButton href="/properties/new?sample=c3-1205-v2">{text.localSample}</AntButton><AntButton href="/properties/new?sample=c3-local-journey">{text.localJourneySample}</AntButton><AntButton href="/properties/new?sample=c3-local-road">{text.localRoadSample}</AntButton></>}
        <AntButton href={returnTo}>{locale==="zh"?"返回":locale==="ko"?"돌아가기":"戻る"}</AntButton>
      </>}/>
      <PropertyResponsiveForm
        quickRead={quickRead && !localSampleEnabled}
        action={createPropertyEntryAction}
        locale={locale}
        initialValues={sampleValues}
        initialBusinessFields={sampleBusinessFields}
        returnTo={returnTo}
        formId="property-new-form"
        entryUpload={localSampleEnabled ? !localJourneyEnabled : true}
        entryDraftKey={localJourneyEnabled ? undefined : localSampleEnabled ? `broker-desk:local-sample:c3-1205:${localSampleVariant}:values` : undefined}
        localSample={localSampleEnabled ? {
          storageKey: localJourneyEnabled ? "broker-desk:local-property-journey" : `broker-desk:local-sample:c3-1205:${localSampleVariant}`,
          reviews: localSampleReviewKeys,
          ...(localJourneyEnabled ? {
            localOnly: true,
            resumeSaved: params.resume === "1",
            journey: {
              fileName: "合成重要事項説明書-青葉レジデンス.pdf",
              values: localJourneyValues,
              businessFields: localJourneyBusinessFields,
            },
          } : {}),
        } : undefined}
        localRoadRows={localRoadRows}
      />
    </div>
  );
}
