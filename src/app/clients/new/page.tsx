import { createClientEntryAction } from "@/app/entry-actions";
import Link from "next/link";
import { ClientForm, type ClientFormDefaults } from "@/components/client-form";
import { HelpHint } from "@/components/help-hint";
import { normalizeImportCenterObjectReturnTo } from "@/lib/import-center-return";
import { getLocale } from "@/lib/locale";
import { isDemoAuthEnabled } from "@/lib/auth-mode";

export const dynamic = "force-dynamic";

type NewClientPageProps = { searchParams?: Promise<{ returnTo?: string; sample?: string }> };

const copy = {
  ja: { title: "新規顧客登録", desc: "資料をアップロードすると、判読できて不一致のない既存項目は正式な顧客記録へ自動保存されます。氏名など必須項目が不足する場合は補完後に保存でき、保存後も編集・再確認できます。", save: "保存" },
  zh: { title: "新建客户", desc: "上传资料后，清晰且无冲突的现有字段会自动写入正式客户记录；缺少姓名等必填项时请补充后保存，保存后仍可编辑和复核。", save: "保存" },
  ko: { title: "신규 고객 등록", desc: "자료를 업로드하면 명확하고 불일치가 없는 기존 항목은 정식 고객 기록에 자동 저장됩니다. 이름 등 필수 항목이 없으면 보완 후 저장할 수 있으며, 저장 후에도 수정하고 다시 확인할 수 있습니다.", save: "저장" },
} as const;

function normalizeReturnTo(value: string | undefined): string {
  const fallback = "/clients";
  const path = (value ?? "").trim();
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback;
  const rawPathname = path.split(/[?#]/, 1)[0];
  let decoded = rawPathname;
  try { decoded = decodeURIComponent(rawPathname); } catch { return fallback; }
  if (decoded.includes("\\") || decoded.split("/").some((segment) => segment === "." || segment === "..")) return fallback;
  let parsed: URL;
  try { parsed = new URL(path, "http://broker-desk.local"); } catch { return fallback; }
  if (parsed.origin !== "http://broker-desk.local") return fallback;
  const keys = [...new Set([...parsed.searchParams.keys()])];
  if (parsed.pathname === "/clients") {
    if (keys.some((key) => !["q", "stage", "purpose", "temperature", "sort", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/organize-center" && ["", "all", "client", "party"].includes(parsed.searchParams.get("type") ?? "")) {
    if (keys.some((key) => !["type", "q", "lifecycle", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/import-center") {
    return normalizeImportCenterObjectReturnTo(path, "person", true) ?? fallback;
  }
  return fallback;
}

const defaults: ClientFormDefaults = {
  stage: "lead",
  budgetType: "total_price",
  loanPreApprovalStatus: "not_applied",
  brokerageContractType: "none",
  amlCheckStatus: "not_required",
};

export default async function NewClientPage({ searchParams }: NewClientPageProps) {
  const locale = await getLocale();
  const params = (await searchParams) ?? {};
  const localSampleEnabled = isDemoAuthEnabled() && params.sample === "person-1205";
  const returnTo = normalizeReturnTo(params.returnTo);
  const text = copy[locale];
  const sampleDefaults: ClientFormDefaults = localSampleEnabled ? { ...defaults, phone: "090-1111-2222" } : defaults;
  return (
    <div className="mx-auto max-w-screen-xl space-y-4 pb-12">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div><div className="flex items-center gap-2"><h1 className="text-3xl font-bold tracking-tight text-slate-950">{text.title}</h1><HelpHint id="client-new-help" label={text.title} size="md">{text.desc}</HelpHint></div></div>
        <div className="flex flex-wrap items-center gap-2">{isDemoAuthEnabled() ? <Link href="/clients/new?sample=person-1205" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100">{locale === "ja" ? "ローカル確認用サンプル" : "本地合成样例"}</Link> : null}<button type="submit" form="client-new-form" className="lg:hidden rounded-lg bg-slate-950 px-3 py-2 text-sm font-bold text-white hover:bg-slate-800">{text.save}</button></div>
      </header>
      <ClientForm action={createClientEntryAction} mode="create" defaults={sampleDefaults} locale={locale} returnTo={returnTo} formId="client-new-form" entryUpload entryDraftKey={localSampleEnabled ? "broker-desk:local-sample:person-1205:values" : undefined} localSample={localSampleEnabled ? { storageKey: "broker-desk:local-sample:person-1205", candidates: { nameLatin: "TARO SAMPLE", nameKanji: "合成太郎", currentPostalCode: "100-0001", currentAddress: "東京都千代田区ローカル", partyType: "individual" } } : undefined} />
    </div>
  );
}
