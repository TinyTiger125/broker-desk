import { RelationshipTreePanel, RelationshipTreeState } from "@/components/relationship-tree-panel";
import { listBrokerageCasesForContext, type BrokerageCase } from "@/lib/data";
import { listHubParties, listHubProperties } from "@/lib/hub";
import { getLocale, type Locale } from "@/lib/locale";
import { requireTenantSession } from "@/lib/tenant-session";
import { createRequestContext } from "@/lib/visibility-resolver";
import { buildCaseFromPropertyRelationshipHref, buildPropertyEditHref, normalizeRelationshipReturnTo } from "@/lib/relationship-navigation";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type RelationshipTreePageProps = {
  searchParams?: Promise<{ type?: string; id?: string; returnTo?: string }>;
};

type TreeType = "case" | "party" | "property";

type RelationNode = {
  id: string;
  title: string;
  subtitle: string;
  href?: string;
  kind: "case" | "party" | "property";
};

const copyByLocale = {
  ja: {
    title: "関係図",
    desc: "登録済みの関係だけを表示します。推測によるつながりは表示しません。",
    root: "選択した対象",
    connections: "登録済みの関係",
    case: "案件",
    party: "関係者",
    property: "物件",
    back: "情報整理へ戻る",
    open: "開く",
    empty: "登録済みの関係はありません。",
    noSelection: "対象を選択すると、登録済みの関係を表示します。",
    noObject: "対象が見つかりません。",
  },
  zh: {
    title: "关系探索",
    desc: "只显示已保存且可明确追溯的关系，不把推测当作事实。",
    root: "当前对象",
    connections: "明确关系",
    case: "案件",
    party: "主体",
    property: "物件",
    back: "返回整理信息",
    open: "打开",
    empty: "没有可确认的已保存关系。",
    noSelection: "选择对象后，这里会显示可以确认的明确关系。",
    noObject: "没有找到对象。",
  },
  ko: {
    title: "관계 탐색기",
    desc: "저장되어 있고 추적 가능한 명시적 관계만 표시합니다. 추정 관계는 사실로 표시하지 않습니다.",
    root: "선택한 대상",
    connections: "명시적 관계",
    case: "안건",
    party: "관계자",
    property: "매물",
    back: "정보 정리로 돌아가기",
    open: "열기",
    empty: "확인할 수 있는 저장된 관계가 없습니다.",
    noSelection: "대상을 선택하면 확인 가능한 명시적 관계가 표시됩니다.",
    noObject: "대상을 찾을 수 없습니다.",
  },
} satisfies Record<Locale, Record<string, string>>;

function isTreeType(value: string | undefined): value is TreeType {
  return value === "case" || value === "party" || value === "property";
}

function getPrimaryPartyId(confirmedDataJson: Record<string, unknown>): string | undefined {
  const value = confirmedDataJson.__primaryPartyId;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export default async function RelationshipTreePage({ searchParams }: RelationshipTreePageProps) {
  const [locale, session] = await Promise.all([getLocale(), requireTenantSession({ permission: "record.read" })]);
  const copy = copyByLocale[locale];
  const params = searchParams ? await searchParams : undefined;
  const relationshipReturnTo = normalizeRelationshipReturnTo(params?.returnTo);
  if (params?.type && !isTreeType(params.type)) notFound();
  const requestedType = isTreeType(params?.type) ? params.type : undefined;
  const requestedId = String(params?.id ?? "").trim();
  const requestContext = createRequestContext(session);

  const [visibleCases, parties, properties] = await Promise.all([
    listBrokerageCasesForContext({ context: requestContext, limit: 100 }),
    listHubParties(locale, { requestContext }),
    listHubProperties(locale, { requestContext }),
  ]);
  const caseEntries = new Map(visibleCases.flatMap((entry) => entry.brokerageCase ? [[entry.brokerageCase.id, entry]] as const : []));
  const cases = visibleCases.flatMap((entry) => (entry.brokerageCase ? [entry.brokerageCase] : []));
  const displayCaseTitle = (item: BrokerageCase) => caseEntries.get(item.id)?.resolution.canWrite ? item.caseTitle : copy.case;

  const selectedCase = requestedType === "case" ? cases.find((item) => item.id === requestedId) : undefined;
  const selectedParty = requestedType === "party" ? parties.find((item) => item.id === requestedId) : undefined;
  const selectedProperty = requestedType === "property" ? properties.find((item) => item.id === requestedId) : undefined;
  const root: RelationNode | undefined = selectedCase
    ? { id: selectedCase.id, title: displayCaseTitle(selectedCase), subtitle: copy.case, href: `/cases/${encodeURIComponent(selectedCase.id)}`, kind: "case" }
    : selectedParty
      ? { id: selectedParty.id, title: selectedParty.name, subtitle: copy.party, href: `/clients/${encodeURIComponent(selectedParty.id)}/edit`, kind: "party" }
      : selectedProperty
        ? { id: selectedProperty.id, title: selectedProperty.name, subtitle: selectedProperty.area || copy.property, href: buildPropertyEditHref(selectedProperty.id, relationshipReturnTo), kind: "property" }
        : undefined;

  const relatedNodes: RelationNode[] = [];
  if (selectedCase) {
    if (selectedCase.primaryPropertyId) {
      const property = properties.find((item) => item.id === selectedCase.primaryPropertyId);
      if (property) relatedNodes.push({ id: property.id, title: property.name, subtitle: copy.property, href: buildPropertyEditHref(property.id, relationshipReturnTo), kind: "property" });
    }
    const primaryPartyId = getPrimaryPartyId(selectedCase.confirmedDataJson);
    if (primaryPartyId) {
      const party = parties.find((item) => item.id === primaryPartyId);
      if (party) relatedNodes.push({ id: party.id, title: party.name, subtitle: copy.party, href: `/clients/${encodeURIComponent(party.id)}/edit`, kind: "party" });
    }
  } else if (selectedParty) {
    for (const item of cases) {
      if (getPrimaryPartyId(item.confirmedDataJson) === selectedParty.id) {
        relatedNodes.push({ id: item.id, title: displayCaseTitle(item), subtitle: copy.case, href: `/cases/${encodeURIComponent(item.id)}`, kind: "case" });
      }
    }
  } else if (selectedProperty) {
    for (const item of cases) {
      if (item.primaryPropertyId === selectedProperty.id) {
        relatedNodes.push({ id: item.id, title: displayCaseTitle(item), subtitle: copy.case, href: buildCaseFromPropertyRelationshipHref(item.id, selectedProperty.id, relationshipReturnTo), kind: "case" });
      }
    }
  }

  if (requestedType && requestedId && !root) notFound();

  const groups = root
    ? [{ label: copy.connections, nodes: relatedNodes }]
    : [];

  const backHref = selectedProperty ? buildPropertyEditHref(selectedProperty.id, relationshipReturnTo) : "/organize-center";
  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-950">{copy.title}</h1>
          <p className="mt-2 max-w-3xl text-sm font-semibold leading-6 text-slate-600">{copy.desc}</p>
        </div>
        <a href={backHref} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-black text-slate-800 hover:bg-slate-50">
          {copy.back}
        </a>
      </header>

      {!requestedType || !requestedId ? (
        <RelationshipTreeState type="info" message={copy.noSelection} />
      ) : !root ? (
        <RelationshipTreeState type="warning" message={copy.noObject} />
      ) : (
        <RelationshipTreePanel root={root} groups={groups} copy={copy} />
      )}
    </div>
  );
}
