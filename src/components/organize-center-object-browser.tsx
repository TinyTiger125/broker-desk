"use client";

import { Button as AntButton } from "antd";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import { ListReportShell, StateSurface } from "@/components/layout-system";
import { ListReturnState } from "@/components/list-return-state";
import { PropertyListFilters } from "./property-list-filters";
import { OrganizePropertyDesktopList } from "@/components/property-desktop-list";
import { OrganizePartyDesktopList } from "@/components/party-desktop-list";
import { CaseDesktopList } from "@/components/case-desktop-list";
import { OrganizeCenterBranchCards } from "@/components/organize-center-branch-cards";
import {
  Button,
  SectionHeader,
  SelectInput,
  StatusBadge,
  TextInput,
} from "@/components/ui-foundation";
import type { Locale } from "@/lib/locale";
import { matchesPropertyQuery, normalizePropertySearchText, type PropertyIdentity } from "@/lib/property-search";
import type { LifecycleFilter, LifecycleStatus } from "@/lib/record-lifecycle";

type ObjectType = "all" | "case" | "party" | "property";

export type OrganizeCenterBrowserItem = {
  id: string;
  type: Exclude<ObjectType, "all">;
  title: string;
  subtitle: string;
  propertyIdentity?: PropertyIdentity;
  relation: string;
  relationLabel: string;
  relatedObjects?: Array<{
    type: "party" | "property";
    label: string;
    value: string;
    placeholder?: boolean;
  }>;
  updatedLabel: string;
  href: string;
  lifecycleStatus: LifecycleStatus;
  visibilityLabel?: string;
  readOnly?: boolean;
  canArchive: boolean;
};

type OrganizeCenterObjectBrowserProps = {
  items: OrganizeCenterBrowserItem[];
  counts: Record<Exclude<ObjectType, "all">, number>;
  selectedType: ObjectType;
  query: string;
  copy: Record<string, string>;
  lifecycleFilter: LifecycleFilter;
  locale: Locale;
  page: number;
  returnTo?: string;
  canCreateCase: boolean;
};

const LIST_PAGE_SIZE = 6;

function getTypeLabel(type: ObjectType, copy: Record<string, string>) {
  if (type === "case") return copy.case;
  if (type === "party") return copy.party;
  if (type === "property") return copy.property;
  return copy.all;
}

function getTypeIcon(type: OrganizeCenterBrowserItem["type"]) {
  if (type === "case") return "work";
  if (type === "party") return "person";
  if (type === "property") return "apartment";
  return "work";
}

function buildSearchText(item: OrganizeCenterBrowserItem) {
  return [item.title, item.subtitle, item.relation, ...(item.relatedObjects ?? []).map((related) => related.value)].join(" ");
}

function getRelatedObjectUi(type: "party" | "property") {
  return type === "party"
    ? { icon: "group", iconClass: "bg-emerald-50 text-emerald-700", valueClass: "text-emerald-700" }
    : { icon: "apartment", iconClass: "bg-violet-50 text-violet-700", valueClass: "text-violet-700" };
}

function filterItems(items: OrganizeCenterBrowserItem[], type: ObjectType, query: string) {
  return items.filter((item) => {
    if (type !== "all" && item.type !== type) return false;
    if (query.trim()) {
      const matches = item.type === "property" && item.propertyIdentity
        ? matchesPropertyQuery(item.propertyIdentity, query)
        : normalizePropertySearchText(buildSearchText(item)).includes(normalizePropertySearchText(query));
      if (!matches) return false;
    }
    return true;
  });
}

function buildListHref(type: ObjectType, query: string, lifecycleFilter: LifecycleFilter, page = 1, returnTo?: string) {
  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (query.trim()) params.set("q", query.trim());
  if (lifecycleFilter !== "active") params.set("lifecycle", lifecycleFilter);
  if (page > 1) params.set("page", String(page));
  if (returnTo) params.set("returnTo", returnTo);
  const search = params.toString();
  return search ? `/organize-center?${search}` : "/organize-center";
}

export function OrganizeCenterObjectBrowser({
  items,
  counts,
  selectedType,
  query,
  copy,
  lifecycleFilter,
  locale,
  page,
  returnTo,
  canCreateCase,
}: OrganizeCenterObjectBrowserProps) {
  if (selectedType === "all") {
    const branchCards = ([
      { type: "case" as const, icon: "work", title: copy.case, description: copy.branchCaseDesc },
      { type: "party" as const, icon: "person", title: copy.party, description: copy.branchPartyDesc },
      { type: "property" as const, icon: "apartment", title: copy.property, description: copy.branchPropertyDesc },
    ]).map((card) => {
      return {
        ...card,
        total: counts[card.type],
      };
    });

    return <OrganizeCenterBranchCards branches={branchCards} copy={copy} returnTo={returnTo} />;
  }

  const filteredItems = filterItems(items, selectedType, query);
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / LIST_PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 1), pageCount);
  const visibleItems = filteredItems.slice((safePage - 1) * LIST_PAGE_SIZE, safePage * LIST_PAGE_SIZE);
  const rangeStart = filteredItems.length === 0 ? 0 : (safePage - 1) * LIST_PAGE_SIZE + 1;
  const rangeEnd = Math.min(filteredItems.length, safePage * LIST_PAGE_SIZE);
  const listHref = buildListHref(selectedType, query, lifecycleFilter, safePage, returnTo);
  const hasKeyword = query.trim().length > 0;
  const resultSummary = (
    <p className="m-0 text-sm font-bold text-slate-700">
      {copy.pageStatus} {rangeStart}-{rangeEnd} / {filteredItems.length}
      <span className="ml-2 text-xs font-semibold text-slate-500">{copy.pageOf} {safePage} / {pageCount}</span>
    </p>
  );
  const isPropertyList = selectedType === "property";
  const isPartyList = selectedType === "party";
  const isCaseList = selectedType === "case";
  const isNativeDesktopList = isPropertyList || isPartyList;

  return (
    <ListReturnState scope={"organize"} listUrl={listHref}>
      <section
        tabIndex={-1}
        data-list-return-fallback
        aria-label={`${getTypeLabel(selectedType, copy)} ${copy.objectCenter}`}
        className="rounded-lg focus-visible:outline focus-visible:outline-[length:var(--bd-focus-ring-width)] focus-visible:outline-[color:var(--bd-focus-ring-color)] focus-visible:outline-offset-[var(--bd-focus-ring-offset)]"
      >
        <ListReportShell
      className={isPropertyList ? "organize-object-browser property-list-browser" : isPartyList ? "organize-object-browser party-list-browser" : "organize-object-browser"}
      scope={isPropertyList ? undefined :
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <AntButton href={returnTo ?? "/organize-center"}>{copy.backToSelector}</AntButton>
            {!isPropertyList ? (
              <div className="mt-4">
                <SectionHeader level="h2" title={getTypeLabel(selectedType, copy)} />
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {selectedType === "case" && canCreateCase ? <AntButton type="primary" href="/cases/new" data-testid="organize-create-case">{copy.createCase}</AntButton> : null}
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">
              <span className="material-symbols-outlined text-[16px] text-[#3158d8]" aria-hidden="true">{getTypeIcon(selectedType)}</span>
              {getTypeLabel(selectedType, copy)}
            </span>
          </div>
        </div>
      }
      filters={<>{(isPropertyList || selectedType==="party" || isCaseList) && <div className="hidden lg:block"><PropertyListFilters key={listHref} action="/organize-center" query={query} label={copy.keyword} placeholder={isPropertyList?copy.propertySearchPlaceholder:copy.searchPlaceholder} hidden={{type:selectedType,...(returnTo?{returnTo}:{})}} fields={[{name:"lifecycle",label:copy.lifecycle,value:lifecycleFilter,options:[{value:"active",label:copy.activeRecords},{value:"archived",label:copy.archivedRecords},{value:"all",label:copy.allRecords}]}]} submit={copy.filter} clear={copy.clear} clearHref={hasKeyword?buildListHref(selectedType,"",lifecycleFilter,1,returnTo):undefined}/></div>}<div className={isPropertyList||selectedType==="party"||isCaseList?"lg:hidden":""}>
        <form action="/organize-center" method="get" data-organize-object-filters className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(12rem,0.42fr)_auto_auto] md:items-end">
          <input type="hidden" name="type" value={selectedType} />
          {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
          <TextInput
            id="organize-center-query"
            name="q"
            label={copy.keyword}
            defaultValue={query}
            placeholder={isPropertyList ? copy.propertySearchPlaceholder : copy.searchPlaceholder}
            className="min-w-0"
            controlSize="touch"
          />
          <SelectInput id="organize-center-lifecycle" name="lifecycle" label={copy.lifecycle} defaultValue={lifecycleFilter} controlSize="touch">
            <option value="active">{copy.activeRecords}</option>
            <option value="archived">{copy.archivedRecords}</option>
            <option value="all">{copy.allRecords}</option>
          </SelectInput>
          <Button type="submit" tone={isPropertyList ? "quiet" : "primary"} controlSize="touch">{copy.filter}</Button>
          <AntButton href={buildListHref(selectedType, "", lifecycleFilter, 1, returnTo)} hidden={isPropertyList && !hasKeyword}>
            {copy.clear}
          </AntButton>
        </form></div></>}
      summary={isPropertyList && pageCount === 1 ? <span className="text-sm font-medium text-slate-600">{copy.propertyTotal.replace("{count}", String(filteredItems.length))}</span> : resultSummary}
      results={filteredItems.length > 0 ? (
        <div
          data-organize-list-type={selectedType}
          role={isPropertyList ? "table" : undefined}
          aria-label={isPropertyList ? `${copy.property} ${copy.objectCount}` : undefined}
        >
          {isPropertyList ? (
            <OrganizePropertyDesktopList
              items={visibleItems}
              showKind={filteredItems.some((item) => Boolean(item.propertyIdentity?.kind))}
              locale={locale}
              listHref={listHref}
            />
          ) : null}
          {isPartyList ? (
            <OrganizePartyDesktopList
              items={visibleItems}
              filteredTotal={filteredItems.length}
              page={safePage}
              pageCount={pageCount}
              copy={copy}
              locale={locale}
              listHref={listHref}
            />
          ) : null}
          {isCaseList ? (
            <CaseDesktopList
              items={visibleItems}
              filteredTotal={filteredItems.length}
              page={safePage}
              pageCount={pageCount}
              copy={copy}
              locale={locale}
              listHref={listHref}
            />
          ) : null}
          <div className={isNativeDesktopList || isCaseList ? "lg:hidden" : ""}>
          {isPropertyList ? (
            <div role="row" className="gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-2 text-[11px] font-bold tracking-wide text-slate-500 lg:grid lg:grid-cols-[minmax(14rem,2fr)_minmax(5rem,.65fr)_minmax(7rem,.8fr)_minmax(11rem,1fr)] lg:items-center">
              <span role="columnheader">{copy.property}</span>
              <span role="columnheader">{copy.area}</span>
              <span role="columnheader">{copy.lifecycle}</span>
              <span role="columnheader" className="text-right">{copy.actions}</span>
            </div>
          ) : null}
          <div className={isPropertyList ? "" : "divide-y divide-slate-200"} role={isPropertyList ? "rowgroup" : undefined}>
          {visibleItems.map((item) => {
            if (isPropertyList) {
              return <PropertyListRow key={`${item.type}:${item.id}`} item={item} copy={copy} locale={locale} listHref={listHref} />;
            }
            const itemHref = `${item.href}${item.href.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(listHref)}`;
            return (
            <article
              key={`${item.type}:${item.id}`}
              data-list-row-link={itemHref}
              data-list-row-return-trigger={`${item.type}:${item.id}`}
              className="grid min-w-0 cursor-pointer gap-3 px-4 py-3 transition hover:bg-[#eef1f6] sm:px-5 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.45fr)_auto]"
            >
              <a
                href={itemHref}
                data-list-row-anchor
                data-list-return-trigger={`${item.type}:${item.id}`}
                aria-label={`${item.title} · ${getTypeLabel(item.type, copy)}`}
                className="group/record grid min-w-0 gap-3 rounded-md focus-visible:outline-none md:col-span-2 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] xl:col-span-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.45fr)]"
              >
                <div className="min-w-0">
                <div className="flex min-w-0 flex-col rounded-md p-2 text-base font-black leading-6 text-slate-950 group-focus-visible/record:bg-[#e8efff] group-focus-visible/record:ring-2 group-focus-visible/record:ring-[#3158d8] group-focus-visible/record:ring-inset group-focus-visible/record:shadow-[inset_3px_0_0_#3158d8]">
                  <span className="flex min-w-0 items-start justify-between gap-3">
                    <span className="min-w-0 break-words">{item.title}</span>
                    <span className="material-symbols-outlined mt-1 shrink-0 text-[18px] text-slate-400" aria-hidden="true">arrow_forward</span>
                  </span>
                  <span className="mt-1 break-words text-xs font-bold text-slate-500">{item.subtitle}</span>
                  {item.visibilityLabel ? <span className="mt-2 inline-flex w-fit rounded-full bg-slate-100 px-2 py-1 text-[11px] font-black text-slate-600">{item.visibilityLabel}</span> : null}
                </div>
                </div>

                {item.relatedObjects?.length ? (
                  <div className="min-w-0 space-y-2 rounded-md bg-slate-50 px-3 py-2">
                    {item.relatedObjects.map((related) => {
                      const relatedUi = getRelatedObjectUi(related.type);
                      return (
                        <div key={`${related.type}:${related.label}`} className="flex min-w-0 items-start gap-2">
                          <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${relatedUi.iconClass}`} aria-hidden="true">
                            <span className="material-symbols-outlined text-[16px]">{relatedUi.icon}</span>
                          </span>
                          <p className="min-w-0 break-words font-semibold leading-5">
                            <span className="mr-1 text-[11px] font-black text-slate-500">[{related.label}]</span>
                            <span className={related.placeholder ? "text-slate-500" : relatedUi.valueClass}>{related.value}</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="min-w-0 rounded-md bg-slate-50 px-3 py-2">
                    <p className="text-[11px] font-black text-slate-500">{item.relationLabel}</p>
                    <p className="mt-1 break-words font-semibold leading-5 text-slate-800">{item.relation}</p>
                  </div>
                )}

                <div className="min-w-0 rounded-md bg-slate-50 px-3 py-2">
                  <p className="text-[11px] font-black text-slate-500">{copy.lifecycle}</p>
                  <StatusBadge tone={item.lifecycleStatus === "archived" ? "neutral" : "info"}>
                    {item.lifecycleStatus === "archived" ? copy.archivedRecords : copy.activeRecords}
                  </StatusBadge>
                </div>
              </a>

              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 md:col-span-2 xl:col-span-1 xl:flex-col xl:items-end xl:justify-start">
                <span className="text-xs font-bold tabular-nums text-slate-500">{copy.taskUpdated}: {item.updatedLabel}</span>
                {item.canArchive ? (
                  <div data-list-row-ignore className="min-w-0 max-w-full space-y-1 text-left xl:max-w-44 xl:text-right"><ArchiveRecordButton
                    entityType={item.type}
                    entityId={item.id}
                    recordLabel={item.title}
                    status={item.lifecycleStatus}
                    locale={locale}
                    returnTo={listHref}
                    returnStateScope={"organize"}
                    returnFocusKey={`${item.type}:${item.id}`}
                    compact
                  /></div>
                ) : null}
              </div>
            </article>
            );
          })}
          </div>
          </div>
        </div>
      ) : null}
      pagination={
        pageCount > 1 ? (
          <nav aria-label={copy.pageStatus} className="flex flex-wrap items-center justify-end gap-2">
            {safePage > 1 ? (
              <AntButton href={buildListHref(selectedType, query, lifecycleFilter, safePage - 1, returnTo)} data-testid="organize-page-previous">
                {copy.previousPage}
              </AntButton>
            ) : null}
            {safePage < pageCount ? (
              <AntButton href={buildListHref(selectedType, query, lifecycleFilter, safePage + 1, returnTo)} data-testid="organize-page-next">
                {copy.nextPage}
              </AntButton>
            ) : null}
          </nav>
        ) : null
      }
      state={
        filteredItems.length === 0 ? (
          <StateSurface
            tone="empty"
            title={copy.noResults}
            description={hasKeyword ? copy.clearKeywordHint : undefined}
            action={hasKeyword ? <AntButton href={buildListHref(selectedType, "", lifecycleFilter, 1, returnTo)}>{copy.clearFilters}</AntButton> : undefined}
          />
        ) : null
      }
        />
      </section>
    </ListReturnState>
  );
}

function PropertyListRow({
  item,
  copy,
  locale,
  listHref,
}: {
  item: OrganizeCenterBrowserItem;
  copy: Record<string, string>;
  locale: Locale;
  listHref: string;
}) {
  const itemHref = `${item.href}${item.href.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(listHref)}`;
  const statusLabel = item.lifecycleStatus === "archived" ? copy.archivedRecords : copy.activeRecords;

  return (
    <article
      role="row"
      data-list-row-link={itemHref}
      data-list-row-return-trigger={`${item.type}:${item.id}`}
      className="grid min-w-0 cursor-pointer gap-2 border-b border-slate-200/80 px-5 py-3 transition-colors motion-reduce:transition-none last:border-b-0 hover:bg-slate-50 focus-within:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3158d8] lg:grid-cols-[minmax(14rem,2fr)_minmax(5rem,.65fr)_minmax(7rem,.8fr)_minmax(11rem,1fr)] lg:items-center"
    >
      <div role="cell" className="min-w-0">
        <a
          href={itemHref}
          data-list-row-anchor
          data-list-return-trigger={`${item.type}:${item.id}`}
          aria-label={`${item.title} · ${getTypeLabel(item.type, copy)}`}
          className="group/record inline-flex min-h-10 max-w-full min-w-0 items-center gap-2 rounded-md text-sm font-bold leading-5 text-slate-950 underline-offset-4 hover:text-[#002fa7] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3158d8] focus-visible:ring-offset-2"
        >
          <span className="min-w-0 break-words">{item.title}</span>
          <span className="material-symbols-outlined shrink-0 text-[17px] text-slate-400 transition-transform motion-reduce:transition-none group-hover/record:translate-x-0.5 group-hover/record:text-[#002fa7]" aria-hidden="true">arrow_forward</span>
        </a>
        {item.visibilityLabel ? <p className="mt-0.5 text-xs font-semibold text-slate-500">{item.visibilityLabel}</p> : null}
      </div>

      <div role="cell" className="min-w-0 text-sm font-medium text-slate-700">
        <span className="mr-2 text-[11px] font-bold text-slate-400 lg:hidden">{copy.area}</span>
        <span className="break-words">{item.subtitle || copy.noRelation}</span>
      </div>

      <div role="cell" className="text-sm font-semibold text-slate-700">
        <span className="mr-2 text-[11px] font-bold text-slate-400 lg:hidden">{copy.lifecycle}</span>
        <StatusBadge tone={item.lifecycleStatus === "archived" ? "neutral" : "info"}>
          {statusLabel}
        </StatusBadge>
      </div>

      <div role="cell" className="flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs font-semibold text-slate-500 lg:justify-end">
        {item.updatedLabel && item.updatedLabel !== copy.noDate ? <span className="tabular-nums">{copy.taskUpdated}: {item.updatedLabel}</span> : null}
        {item.canArchive ? (
          <div data-list-row-ignore className="min-w-0 max-w-full">
            <ArchiveRecordButton
              entityType={item.type}
              entityId={item.id}
              recordLabel={item.title}
              status={item.lifecycleStatus}
              locale={locale}
              returnTo={listHref}
              returnStateScope="organize"
              returnFocusKey={`${item.type}:${item.id}`}
              compact
              tone="quiet"
            />
          </div>
        ) : null}
      </div>
    </article>
  );
}
