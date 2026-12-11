"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { UiIcon } from "@/components/ui-icon";
import type { Locale } from "@/lib/locale";

type DesktopOrganizeNavProps = {
  locale: Locale;
};

type OrganizeItem = {
  href: string;
  label: string;
  icon: string;
  kind: "case" | "party" | "property";
};

function copyFor(locale: Locale) {
  if (locale === "zh") {
    return {
      group: "整理信息",
      overview: "整理信息总览",
      cases: "案件",
      parties: "人物与法人",
      properties: "物件",
      expand: "展开整理信息",
      collapse: "收起整理信息",
    };
  }
  if (locale === "ko") {
    return {
      group: "정보 정리",
      overview: "정보 정리 개요",
      cases: "안건",
      parties: "인물·법인",
      properties: "매물",
      expand: "정보 정리 펼치기",
      collapse: "정보 정리 접기",
    };
  }
  return {
    group: "情報整理",
    overview: "情報整理の概要",
    cases: "案件",
    parties: "関係者",
    properties: "物件",
    expand: "情報整理を開く",
    collapse: "情報整理を閉じる",
  };
}

function isPath(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

type SearchParamsLike = { get(name: string): string | null };

function hasImportReturn(searchParams: SearchParamsLike) {
  const returnTo = searchParams.get("returnTo") ?? "";
  return searchParams.get("from") === "entry" || returnTo.split(/[?#]/, 1)[0] === "/import-center";
}

function activeKind(pathname: string, type: string | null, searchParams: SearchParamsLike): OrganizeItem["kind"] | null {
  // New records opened from the intake workflow belong to that workflow in
  // the shell, just as AppRouteTitle does. Do not double-highlight a list.
  if ((pathname === "/clients/new" || pathname === "/properties/new") && hasImportReturn(searchParams)) return null;
  if (isPath(pathname, "/cases") || (pathname === "/organize-center" && type === "case")) return "case";
  // Parties are listed at /parties, while their existing edit route is kept
  // under /clients. Both are one person/legal-entity workstream.
  if (isPath(pathname, "/parties") || isPath(pathname, "/clients") || (pathname === "/organize-center" && type === "party")) return "party";
  if (pathname === "/relationship-tree") {
    if (type === "case") return "case";
    if (type === "party") return "party";
    if (type === "property") return "property";
  }
  if (isPath(pathname, "/properties") || (pathname === "/organize-center" && type === "property")) return "property";
  return null;
}

export function DesktopOrganizeNav({ locale }: DesktopOrganizeNavProps) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const copy = copyFor(locale);
  const type = searchParams.get("type");
  const active = activeKind(pathname, type, searchParams);
  const overviewActive = pathname === "/organize-center" && !["case", "party", "property"].includes(type ?? "");
  const routeIsOrganize = pathname === "/organize-center" || active !== null;
  const userToggled = useRef(false);
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const previousRouteKey = useRef(routeKey);
  const [expanded, setExpanded] = useState(routeIsOrganize);

  useEffect(() => {
    if (previousRouteKey.current === routeKey) return;
    previousRouteKey.current = routeKey;
    if (routeIsOrganize) {
      userToggled.current = false;
      setExpanded(true);
    }
  }, [routeIsOrganize, routeKey]);

  useEffect(() => {
    const revealForHistoryNavigation = () => {
      if (!routeIsOrganize) return;
      userToggled.current = false;
      setExpanded(true);
    };
    window.addEventListener("popstate", revealForHistoryNavigation);
    window.addEventListener("pageshow", revealForHistoryNavigation);
    return () => {
      window.removeEventListener("popstate", revealForHistoryNavigation);
      window.removeEventListener("pageshow", revealForHistoryNavigation);
    };
  }, [routeIsOrganize]);

  const items: OrganizeItem[] = [
    { href: "/organize-center?type=case", label: copy.cases, icon: "fact_check", kind: "case" },
    { href: "/organize-center?type=party", label: copy.parties, icon: "group", kind: "party" },
    { href: "/organize-center?type=property", label: copy.properties, icon: "domain", kind: "property" },
  ];

  return (
    <section className="mt-2" data-desktop-organize-nav>
      <div className="flex items-center gap-1">
        <Link
          href="/organize-center"
          aria-current={overviewActive ? "page" : undefined}
          onClick={() => {
            userToggled.current = false;
            setExpanded(true);
          }}
          className={`app-nav-link flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition ${overviewActive ? "bg-[#3158d8] text-white" : "text-slate-300 hover:bg-[#263149] hover:text-white"}`}
        >
          <UiIcon name="fact_check" className="app-nav-link-icon text-[20px]" />
          <span className="app-nav-link-label whitespace-nowrap">{copy.group}</span>
        </Link>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="desktop-organize-nav-items"
          aria-label={expanded ? copy.collapse : copy.expand}
          title={expanded ? copy.collapse : copy.expand}
          onClick={() => {
            userToggled.current = true;
            setExpanded((current) => !current);
          }}
          className="app-nav-group-toggle app-nav-expanded-only flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-300 transition hover:bg-[#263149] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a9baff]"
        >
          <UiIcon name={expanded ? "expand_less" : "expand_more"} className="text-[20px]" />
        </button>
      </div>
      <div
        id="desktop-organize-nav-items"
        hidden={!expanded}
        className="app-nav-expanded-only mt-1 flex flex-col gap-1 border-l border-slate-700 pl-2"
      >
        {items.map((item) => {
          const isActive = active === item.kind;
          return (
            <Link
              key={item.kind}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                userToggled.current = false;
                setExpanded(true);
              }}
              className={`app-nav-link flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition ${isActive ? "bg-[#3158d8] text-white" : "text-slate-300 hover:bg-[#263149] hover:text-white"}`}
            >
              <UiIcon name={item.icon} className="app-nav-link-icon text-[18px]" />
              <span className="app-nav-link-label whitespace-nowrap">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
