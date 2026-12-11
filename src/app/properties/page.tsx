import { PropertyListFilters } from "@/components/property-list-filters";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import { ListReportShell, PageFrame, PageHeader, StateSurface } from "@/components/layout-system";
import { ListReturnState } from "@/components/list-return-state";
import { PageFlashBanner } from "@/components/page-flash-banner";
import { formatCurrency } from "@/lib/format";
import { listHubProperties, type HubPropertyItem } from "@/lib/hub";
import { getLocale } from "@/lib/locale";
import { normalizeLifecycleFilter, type LifecycleFilter } from "@/lib/record-lifecycle";
import { getTenantCapability, requireTenantSession } from "@/lib/tenant-session";
import { capabilityHasTenantPermission } from "@/lib/tenant-permissions";
import { createRequestContext } from "@/lib/visibility-resolver";
import { LocalPropertyRecentSample } from "@/components/local-property-recent-sample";
import { PropertiesDesktopList } from "@/components/property-desktop-list";
import { isDemoAuthEnabled } from "@/lib/auth-mode";
import { matchesPropertyQuery, normalizePropertySearchText } from "@/lib/property-search";

export const dynamic = "force-dynamic";

const PROPERTIES_PAGE_SIZE = 12;
type PropertySort = "default" | "name";

type PropertiesPageProps = {
  searchParams?: Promise<{
    q?: string;
    lifecycle?: string;
    sort?: string;
    page?: string;
    flash?: string;
  }>;
};

type PropertyFilters = {
  query: string;
  lifecycle: LifecycleFilter;
  sort: PropertySort;
  page?: number;
};

const propertiesCopy = {
  ja: {
    pageTitle: "物件",
    description: "物件を探し、詳細を確認・更新します。",
    addProperty: "新規物件",
    searchLabel: "物件を検索",
    queryPlaceholder: "物件名・フリガナ・郵便番号・住所・区域・棟・階・号室・地番",
    lifecycle: "記録状態",
    active: "未アーカイブ",
    archived: "アーカイブ済み",
    all: "すべて",
    sort: "並び順",
    defaultSort: "標準",
    nameSort: "物件名順",
    search: "検索",
    clear: "条件をクリア",
    viewAll: "すべての物件を表示",
    results: "物件一覧",
    resultRange: (start: number, end: number, total: number) => `${start}–${end} / ${total}件`,
    name: "物件名",
    area: "エリア",
    listingPrice: "販売価格",
    managementFee: "管理費",
    repairFee: "修繕費",
    status: "状態",
    actions: "操作",
    notSet: "未設定",
    noProperties: "登録されている物件はまだありません。",
    noResult: "条件に一致する物件がありません。",
    noResultHint: "条件を変更するか、すべての条件をクリアしてください。",
    readError: "物件一覧を読み込めませんでした。",
    retry: "再試行",
    previous: "前のページ",
    next: "次のページ",
    page: (current: number, total: number) => `${current} / ${total}ページ`,
    created: "物件を登録しました。",
    updated: "物件を更新しました。",
    archivedFeedback: "物件をアーカイブしました。",
    restoredFeedback: "物件を復元しました。",
    companyRead: "会社メンバーが閲覧できます（変更不可）",
    ownerReadOnly: "現在のアカウントは閲覧のみです。",
  },
  zh: {
    pageTitle: "物件",
    description: "查找物件并查看或更新详细内容。",
    addProperty: "新增物件",
    searchLabel: "查找物件",
    queryPlaceholder: "搜索物件名称、假名、邮编、地址、区域、栋、楼层、房号或地番",
    lifecycle: "记录状态",
    active: "未归档",
    archived: "已归档",
    all: "全部",
    sort: "排序",
    defaultSort: "默认顺序",
    nameSort: "按物件名称",
    search: "搜索",
    clear: "清除条件",
    viewAll: "显示全部物件",
    results: "物件列表",
    resultRange: (start: number, end: number, total: number) => `${start}–${end} / 共 ${total} 条`,
    name: "物件名称",
    area: "区域",
    listingPrice: "售价",
    managementFee: "管理费",
    repairFee: "修缮费",
    status: "记录状态",
    actions: "操作",
    notSet: "未设置",
    noProperties: "当前还没有已登记的物件。",
    noResult: "没有符合条件的物件。",
    noResultHint: "请调整条件或清除全部筛选。",
    readError: "无法读取物件列表。",
    retry: "重试",
    previous: "上一页",
    next: "下一页",
    page: (current: number, total: number) => `第 ${current} / ${total} 页`,
    created: "物件已创建。",
    updated: "物件已更新。",
    archivedFeedback: "物件已归档。",
    restoredFeedback: "物件已恢复。",
    companyRead: "公司成员可查看（不能修改）",
    ownerReadOnly: "当前账号仅可查看。",
  },
  ko: {
    pageTitle: "매물",
    description: "매물을 찾아 상세 내용을 확인하거나 수정합니다.",
    addProperty: "매물 추가",
    searchLabel: "매물 검색",
    queryPlaceholder: "매물명·후리가나·우편번호·주소·지역·동·층·호실·지번 검색",
    lifecycle: "기록 상태",
    active: "사용 중",
    archived: "보관됨",
    all: "전체",
    sort: "정렬",
    defaultSort: "기본 순서",
    nameSort: "매물명순",
    search: "검색",
    clear: "조건 지우기",
    viewAll: "모든 매물 보기",
    results: "매물 목록",
    resultRange: (start: number, end: number, total: number) => `${start}–${end} / ${total}건`,
    name: "매물명",
    area: "지역",
    listingPrice: "판매 가격",
    managementFee: "관리비",
    repairFee: "수선비",
    status: "상태",
    actions: "작업",
    notSet: "미설정",
    noProperties: "아직 등록된 매물이 없습니다.",
    noResult: "조건에 맞는 매물이 없습니다.",
    noResultHint: "조건을 변경하거나 모든 조건을 지워 주세요.",
    readError: "매물 목록을 읽을 수 없습니다.",
    retry: "다시 시도",
    previous: "이전 페이지",
    next: "다음 페이지",
    page: (current: number, total: number) => `${current} / ${total}페이지`,
    created: "매물을 등록했습니다.",
    updated: "매물을 업데이트했습니다.",
    archivedFeedback: "매물을 보관했습니다.",
    restoredFeedback: "매물을 복원했습니다.",
    companyRead: "회사 구성원이 볼 수 있음(변경 불가)",
    ownerReadOnly: "현재 계정은 보기 전용입니다.",
  },
} as const;

function parsePage(value?: string): number {
  const raw = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : 1;
}

function normalizeSort(value?: string): PropertySort {
  // Keep accepting old bookmarked ?sort=price links, but give them the new name ordering.
  return value === "name" || value === "price" ? "name" : "default";
}

function buildPropertiesHref(filters: PropertyFilters): string {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.lifecycle !== "active") params.set("lifecycle", filters.lifecycle);
  if (filters.sort !== "default") params.set("sort", filters.sort);
  if (filters.page && filters.page > 1) params.set("page", String(filters.page));
  const search = params.toString();
  return search ? `/properties?${search}` : "/properties";
}

function formatListingPrice(property: HubPropertyItem, notSet: string, locale: Parameters<typeof formatCurrency>[1]): string {
  return property.listingPrice > 0 ? formatCurrency(property.listingPrice, locale) : notSet;
}

function formatFee(value: number | null, notSet: string, locale: Parameters<typeof formatCurrency>[1]): string {
  return value === null ? notSet : formatCurrency(value, locale);
}

export default async function PropertiesPage({ searchParams }: PropertiesPageProps) {
  const [locale, session] = await Promise.all([
    getLocale(),
    requireTenantSession({ permission: "record.read" }),
  ]);
  const copy = propertiesCopy[locale];
  const context = createRequestContext(session);
  const capability = getTenantCapability(session.membership);
  const canUpdateRecords = session.membership.status === "active" && capabilityHasTenantPermission(capability, "record.update");
  const canArchiveRecords = session.membership.status === "active" && capabilityHasTenantPermission(capability, "record.archive");
  const params = (await searchParams) ?? {};
  const query = params.q?.trim() ?? "";
  const lifecycle = normalizeLifecycleFilter(params.lifecycle);
  const sort = normalizeSort(params.sort);
  const requestedPage = parsePage(params.page);
  const filters = { query, lifecycle, sort } satisfies Omit<PropertyFilters, "page">;

  let properties: HubPropertyItem[] = [];
  let readError = false;
  try {
    properties = await listHubProperties(locale, {
      requestContext: context,
      lifecycleStatus: "all",
      canUpdateRecords,
      canArchiveRecords,
    });
  } catch {
    readError = true;
  }

  const lifecycleFiltered = lifecycle === "all"
    ? properties
    : properties.filter((property) => property.status === lifecycle);
  const searched = query
    ? lifecycleFiltered.filter((property) => {
        return matchesPropertyQuery(property.propertyIdentity, query);
      })
    : lifecycleFiltered;
  const sorted = [...searched];
  if (sort === "name") {
    sorted.sort((a, b) => normalizePropertySearchText(a.propertyIdentity.title).localeCompare(normalizePropertySearchText(b.propertyIdentity.title), "ja", { numeric: true }) || a.id.localeCompare(b.id));
  }

  const pageCount = Math.max(1, Math.ceil(sorted.length / PROPERTIES_PAGE_SIZE));
  const safePage = Math.min(requestedPage, pageCount);
  if (!readError && params.page !== undefined && (params.page !== String(safePage) || safePage === 1)) {
    redirect(buildPropertiesHref({ ...filters, page: safePage }));
  }
  const visibleProperties = sorted.slice((safePage - 1) * PROPERTIES_PAGE_SIZE, safePage * PROPERTIES_PAGE_SIZE);
  const desktopRecords = visibleProperties.map(({ id, propertyIdentity: { title, unit, location, kind }, status, canArchive, readOnly, readOnlyReason }) => ({
    id, propertyIdentity: { title, unit, location, kind }, status, canArchive, readOnly, readOnlyReason,
  }));
  const rangeStart = sorted.length === 0 ? 0 : (safePage - 1) * PROPERTIES_PAGE_SIZE + 1;
  const rangeEnd = Math.min(sorted.length, safePage * PROPERTIES_PAGE_SIZE);
  const returnTo = buildPropertiesHref({ ...filters, page: safePage });
  const createHref = `/properties/new?returnTo=${encodeURIComponent(returnTo)}`;
  const clearHref = buildPropertiesHref({ query: "", lifecycle: "active", sort: "default" });
  const allPropertiesHref = buildPropertiesHref({ query: "", lifecycle: "all", sort: "default" });
  const hasNonDefaultFilters = query.length > 0 || lifecycle !== "active" || sort !== "default";
  const hasArchivedOnlyAtDefault =
    !readError &&
    query.length === 0 &&
    lifecycle === "active" &&
    sort === "default" &&
    properties.length > 0 &&
    sorted.length === 0;
  const emptyRecoveryHref = hasArchivedOnlyAtDefault ? allPropertiesHref : clearHref;
  const flashMap = {
    property_created: copy.created,
    property_updated: copy.updated,
    record_archived: copy.archivedFeedback,
    record_restored: copy.restoredFeedback,
  } as const;
  const flashMessage = flashMap[String(params.flash ?? "").trim() as keyof typeof flashMap];

  return (
    <PageFrame className="space-y-6 pb-12">
      <PageHeader title={copy.pageTitle} description={copy.description}>
        {canUpdateRecords ? (
          <Link
            href={createHref}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--bd-ink)] px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)] lg:hidden"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">add</span>
            {copy.addProperty}
          </Link>
        ) : null}
      </PageHeader>

      <PageFlashBanner message={flashMessage} />
      <LocalPropertyRecentSample enabled={isDemoAuthEnabled()} locale={locale} />

      <ListReturnState scope="properties" listUrl={returnTo}>
        <section
          tabIndex={-1}
          data-list-return-fallback
          aria-labelledby="properties-results-heading"
          className="rounded-lg focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]"
        >
          <ListReportShell
            scope={<h2 id="properties-results-heading" className="m-0 text-lg font-bold text-slate-900">{copy.results}</h2>}
            filters={(
              <><div className="hidden lg:block"><PropertyListFilters key={returnTo} action="/properties" query={query} label={copy.searchLabel} placeholder={copy.queryPlaceholder} submit={copy.search} clear={copy.clear} clearHref={hasNonDefaultFilters?clearHref:undefined} fields={[{name:"lifecycle",value:lifecycle,label:copy.lifecycle,options:[{value:"active",label:copy.active},{value:"archived",label:copy.archived},{value:"all",label:copy.all}]},{name:"sort",value:sort,label:copy.sort,options:[{value:"default",label:copy.defaultSort},{value:"name",label:copy.nameSort}]}]}/></div><section className="lg:hidden" aria-labelledby="properties-filter-heading">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2 id="properties-filter-heading" className="text-lg font-bold text-slate-900">{copy.searchLabel}</h2>
                  {hasNonDefaultFilters ? (
                    <Link href={clearHref} className="inline-flex min-h-11 items-center text-sm font-bold text-slate-700 hover:text-[#002fa7] focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">{copy.clear}</Link>
                  ) : null}
                </div>
                <form action="/properties" method="get" className="grid gap-3 lg:grid-cols-[minmax(240px,1fr)_auto_auto_auto]">
                  <label className="sr-only" htmlFor="property-query">{copy.searchLabel}</label>
                  <input
                    id="property-query"
                    name="q"
                    defaultValue={query}
                    placeholder={copy.queryPlaceholder}
                    className="min-h-11 rounded-lg border border-slate-200 bg-white px-3 text-base font-medium text-slate-800 outline-none focus:border-[var(--bd-focus-ring-color)] focus:ring-2 focus:ring-blue-100 sm:text-sm"
                  />
                  <label className="bd-inline-select-frame flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700">
                    <span className="sr-only">{copy.lifecycle}</span>
                    <select name="lifecycle" defaultValue={lifecycle} className="min-w-32 bg-transparent text-base outline-none sm:text-sm">
                      <option value="active">{copy.lifecycle}: {copy.active}</option>
                      <option value="archived">{copy.archived}</option>
                      <option value="all">{copy.lifecycle}: {copy.all}</option>
                    </select>
                  </label>
                  <label className="bd-inline-select-frame flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700">
                    <span className="sr-only">{copy.sort}</span>
                    <select name="sort" defaultValue={sort} className="min-w-36 bg-transparent text-base outline-none sm:text-sm">
                      <option value="default">{copy.sort}: {copy.defaultSort}</option>
                      <option value="name">{copy.nameSort}</option>
                    </select>
                  </label>
                  <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#001e40] px-4 text-sm font-bold text-white focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">search</span>
                    {copy.search}
                  </button>
                </form>
              </section></>
            )}
            summary={!readError ? <p className="m-0 text-xs font-medium text-slate-500">{copy.resultRange(rangeStart, rangeEnd, sorted.length)}</p> : undefined}
            pagination={pageCount > 1 && !readError ? (
            <nav aria-label={copy.results} className="flex items-center gap-2 text-sm font-bold">
              {safePage > 1 ? <Link href={buildPropertiesHref({ ...filters, page: safePage - 1 })} className="inline-flex min-h-11 items-center rounded-md border border-slate-200 px-3 py-2 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">{copy.previous}</Link> : null}
              <span className="px-2 text-slate-500">{copy.page(safePage, pageCount)}</span>
              {safePage < pageCount ? <Link href={buildPropertiesHref({ ...filters, page: safePage + 1 })} className="inline-flex min-h-11 items-center rounded-md border border-slate-200 px-3 py-2 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">{copy.next}</Link> : null}
            </nav>
            ) : undefined}
            state={readError ? (
            <StateSurface
              tone="error"
              title={copy.readError}
              action={<Link href={returnTo} className="inline-flex min-h-11 items-center rounded-lg bg-[#001e40] px-4 text-sm font-bold text-white focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">{copy.retry}</Link>}
            />
          ) : sorted.length === 0 ? (
            <StateSurface
              tone="empty"
              title={properties.length === 0 ? copy.noProperties : copy.noResult}
              description={properties.length === 0 ? undefined : copy.noResultHint}
              action={properties.length === 0 ? undefined : <Link href={emptyRecoveryHref} className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]">{hasArchivedOnlyAtDefault ? copy.viewAll : copy.clear}</Link>}
            />
            ) : undefined}
            results={!readError && sorted.length > 0 ? (
              <div data-property-results>
              <PropertiesDesktopList
                records={desktopRecords}
                showKind={sorted.some((property) => Boolean(property.propertyIdentity.kind))}
                labels={{
                  companyRead: copy.companyRead,
                  ownerReadOnly: copy.ownerReadOnly,
                }}
                locale={locale}
                returnTo={returnTo}
              />
              <div className="lg:hidden overflow-x-auto">
              <div role="table" aria-label={copy.results} className="w-full min-w-0">
            <div role="rowgroup">
              <div role="row" className="hidden gap-4 border-b border-slate-200/80 bg-slate-50/70 px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-500 lg:grid lg:grid-cols-[minmax(10rem,1.4fr)_minmax(5.5rem,.8fr)_minmax(7rem,1fr)_minmax(6rem,.8fr)_minmax(6rem,.8fr)_minmax(5.5rem,.6fr)_minmax(7rem,auto)] lg:items-center">
                <span role="columnheader">{copy.name}</span>
                <span role="columnheader">{copy.area}</span>
                <span role="columnheader">{copy.listingPrice}</span>
                <span role="columnheader">{copy.managementFee}</span>
                <span role="columnheader">{copy.repairFee}</span>
                <span role="columnheader">{copy.status}</span>
                <span role="columnheader" className="min-w-28 whitespace-nowrap text-right">{copy.actions}</span>
              </div>
            </div>
            <div role="rowgroup" className="divide-y divide-slate-200/80">
              {visibleProperties.map((property) => {
                const statusLabel = property.status === "archived" ? copy.archived : copy.active;
                const editHref = `/properties/${encodeURIComponent(property.id)}/edit?${new URLSearchParams({ returnTo }).toString()}`;
                return (
                  <div key={property.id} role="row" data-list-row-link={editHref} data-list-row-return-trigger={`property:${property.id}`} tabIndex={0} aria-label={`${property.name} · ${copy.name}`} className="grid cursor-pointer gap-4 px-5 py-4 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0046ad] lg:grid-cols-[minmax(10rem,1.4fr)_minmax(5.5rem,.8fr)_minmax(7rem,1fr)_minmax(6rem,.8fr)_minmax(6rem,.8fr)_minmax(5.5rem,.6fr)_minmax(7rem,auto)] lg:items-center">
                    <div role="cell" className="min-w-0">
                      <Link
                        href={`/properties/${encodeURIComponent(property.id)}/edit?returnTo=${encodeURIComponent(returnTo)}`}
                        data-list-return-trigger={`property:${property.id}`}
                        className="inline-flex min-h-11 max-w-full items-center break-words text-sm font-bold leading-relaxed text-slate-900 underline-offset-4 [overflow-wrap:anywhere] hover:text-[#002fa7] hover:underline focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]"
                      >
                        {property.name}
                      </Link>
                      {property.readOnly ? (
                        <p className="mt-1 text-xs font-semibold text-sky-800">
                          {property.readOnlyReason === "company_read" ? copy.companyRead : copy.ownerReadOnly}
                        </p>
                      ) : null}
                    </div>
                    <div role="cell" className="text-sm text-slate-700"><span className="mr-2 text-xs font-bold text-slate-400 lg:hidden">{copy.area}</span>{property.area || copy.notSet}</div>
                    <div role="cell" className="text-sm tabular-nums text-slate-900"><span className="mr-2 text-xs font-bold text-slate-400 lg:hidden">{copy.listingPrice}</span>{formatListingPrice(property, copy.notSet, locale)}</div>
                    <div role="cell" className="text-sm tabular-nums text-slate-700"><span className="mr-2 text-xs font-bold text-slate-400 lg:hidden">{copy.managementFee}</span>{formatFee(property.managementFeeValue, copy.notSet, locale)}</div>
                    <div role="cell" className="text-sm tabular-nums text-slate-700"><span className="mr-2 text-xs font-bold text-slate-400 lg:hidden">{copy.repairFee}</span>{formatFee(property.repairFeeValue, copy.notSet, locale)}</div>
                    <div role="cell" className={property.status === "archived" ? "text-sm font-semibold text-slate-500" : "text-sm text-slate-700"}><span className="mr-2 text-xs font-bold text-slate-400 lg:hidden">{copy.status}</span>{statusLabel}</div>
                    <div role="cell" className="flex min-w-28 items-center justify-start gap-2 whitespace-nowrap lg:justify-end">
                      {property.canArchive ? (
                        <ArchiveRecordButton
                          entityType="property"
                          entityId={property.id}
                          recordLabel={property.name}
                          status={property.status}
                          locale={locale}
                          returnTo={returnTo}
                          returnStateScope={"properties"}
                          returnFocusKey={`property:${property.id}`}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
              </div>
              </div>
              </div>
            ) : undefined}
          />
        </section>
      </ListReturnState>
    </PageFrame>
  );
}
