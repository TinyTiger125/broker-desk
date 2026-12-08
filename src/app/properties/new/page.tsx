import { type PropertyFormValues } from "@/app/actions";
import { createPropertyEntryAction } from "@/app/entry-actions";
import { PropertyResponsiveForm } from "@/components/property-responsive-form";
import { HelpHint } from "@/components/help-hint";
import Link from "next/link";
import { normalizeImportCenterObjectReturnTo } from "@/lib/import-center-return";
import { getLocale } from "@/lib/locale";
import { isDemoAuthEnabled } from "@/lib/auth-mode";
import { requireTenantSession } from "@/lib/tenant-session";
import { emptyPropertyBusinessFields, PROPERTY_BUSINESS_FIELDS, PROPERTY_BUSINESS_GROUPS } from "@/lib/property-business-field-catalog";
import { getPropertyFieldSemantics } from "@/lib/property-business-semantics";
import type { PropertyRoadRow } from "@/lib/property-road-rows";

export const dynamic = "force-dynamic";
// The property preview invokes a bounded external reader. Keep the Server
// Action above the non-fluid Hobby default while the reader owns its own
// shorter abort deadline.
export const maxDuration = 60;

type NewPropertyPageProps = {
  searchParams?: Promise<{ returnTo?: string; from?: string; sample?: string }>;
};

const copy = {
  ja: {
    title: "物件を追加",
    desc: "資料をアップロードすると、判読できて不一致のない既存項目は正式な物件記録へ自動保存されます。必須項目が不足する場合は補完後に保存でき、保存後も編集・再確認できます。",
    save: "保存",
    localSample: "ローカルサンプルを開く（基本情報レビュー）",
  },
  zh: {
    title: "新增物件",
    desc: "上传资料后，清晰且无冲突的现有字段会自动写入正式物件记录；缺少必填项时请补充后保存，保存后仍可编辑和复核。",
    save: "保存",
    localSample: "打开本地合成样例（基本信息复核）",
  },
  ko: {
    title: "매물 추가",
    desc: "자료를 업로드하면 명확하고 불일치가 없는 기존 항목은 정식 매물 기록에 자동 저장됩니다. 필수 항목이 없으면 보완 후 저장할 수 있으며, 저장 후에도 수정하고 다시 확인할 수 있습니다.",
    save: "저장",
    localSample: "로컬 합성 샘플 열기（기본 정보 검토）",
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

export default async function NewPropertyPage({ searchParams }: NewPropertyPageProps) {
  const [locale] = await Promise.all([
    getLocale(),
    requireTenantSession({ permission: "record.update" }),
  ]);
  const params = (await searchParams) ?? {};
  const localSampleVariant = params.sample === "c3-1205-v2" ? "v2" : "v7";
  const localSampleEnabled = isDemoAuthEnabled() && (params.sample === "c3-1205" || params.sample === "c3-1205-v2");
  // The isolated reader fixture supplies row identities and values only after
  // the normal Read action returns; the page starts with an empty row list so
  // it never presents a prefilled demo as if it came from a document.
  const localRoadRows: readonly PropertyRoadRow[] | undefined = process.env.BROKER_DESK_LOCAL_RUNTIME === "1"
    && (process.env.BROKER_DESK_READER_FIXTURE === "c3-1207-r3" && process.env.BROKER_DESK_R3_ROAD_ROWS_PATH
      || process.env.BROKER_DESK_READER_FIXTURE === "c3-1207-r4"
      || process.env.BROKER_DESK_READER_FIXTURE === "c3-1207-r5"
      || process.env.BROKER_DESK_READER_FIXTURE === "c3-1207-r7")
    ? []
    : undefined;
  const legacyReturnTo = params.from === "entry" ? "/import-center" : undefined;
  const returnTo = normalizeReturnTo(params.returnTo ?? legacyReturnTo);
  const text = copy[locale];
  const sampleValues: PropertyFormValues = localSampleEnabled ? {
    ...emptyValues,
    name: "C3 LOCAL SAMPLE 1205",
    area: "千代田区（ローカル合成）",
    address: "東京都千代田区（ローカル合成）",
    furigana: "C3ローカルサンプル",
    postalCode: "100-0001",
    usage: "居住用（ローカル合成）",
  } : emptyValues;
  const sampleBusinessFields = emptyPropertyBusinessFields();
  if (localSampleEnabled) {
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
  const localSampleReviewKeys = localSampleEnabled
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
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-3xl font-bold tracking-tight text-slate-950">{text.title}</h1><HelpHint id="property-new-help" label={text.title} size="md">{text.desc}</HelpHint></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDemoAuthEnabled() ? <Link href="/properties/new?sample=c3-1205-v2" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100">{text.localSample}</Link> : null}
          <button type="submit" form="property-new-form" className="rounded-lg bg-slate-950 px-3 py-2 text-sm font-bold text-white hover:bg-slate-800">{text.save}</button>
        </div>
      </header>
      <PropertyResponsiveForm
        action={createPropertyEntryAction}
        locale={locale}
        initialValues={sampleValues}
        initialBusinessFields={sampleBusinessFields}
        returnTo={returnTo}
        formId="property-new-form"
        entryUpload
        entryDraftKey={localSampleEnabled ? `broker-desk:local-sample:c3-1205:${localSampleVariant}:values` : undefined}
        localSample={localSampleEnabled ? {
          storageKey: `broker-desk:local-sample:c3-1205:${localSampleVariant}`,
          reviews: localSampleReviewKeys,
        } : undefined}
        localRoadRows={localRoadRows}
      />
    </div>
  );
}
