"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Breadcrumb } from "antd";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/locale";

const labels = {
  zh: {
    home: "工作台",
    import: "录入资料",
    organize: "整理信息",
    output: "输出文件",
    templates: "模板库",
    case: "案件资料",
    party: "人物与法人资料",
    property: "物件资料",
    unassigned: "待归属资料",
    relation: "关系图",
    propertyNode: "物件",
    caseNode: "案件",
    team: "团队成员",
    required: "必填项目",
    documentHeader: "文书抬头",
    settings: "工作区设置",
    platform: "平台管理",
    platformAccounts: "账户管理",
    platformTemplates: "官方文书模板",
    closedBeta: "公测账号",
  },
  ja: {
    home: "ホーム",
    import: "情報入力",
    organize: "情報整理",
    output: "文書出力",
    templates: "テンプレートライブラリ",
    case: "案件資料",
    party: "関係者資料",
    property: "物件資料",
    unassigned: "未分類資料",
    relation: "関係図",
    propertyNode: "物件",
    caseNode: "案件",
    team: "チーム",
    required: "必須項目",
    documentHeader: "書類情報",
    settings: "設定",
    platform: "プラットフォーム管理",
    platformAccounts: "アカウント管理",
    platformTemplates: "公式帳票テンプレート",
    closedBeta: "クローズドベータ",
  },
  ko: {
    home: "작업대",
    import: "자료 입력",
    organize: "정보 정리",
    output: "문서 출력",
    templates: "템플릿 라이브러리",
    case: "안건 자료",
    party: "인물·법인 자료",
    property: "물건 자료",
    unassigned: "미분류 자료",
    relation: "관계도",
    propertyNode: "매물",
    caseNode: "안건",
    team: "팀",
    required: "필수 항목",
    documentHeader: "문서 정보",
    settings: "설정",
    platform: "플랫폼 관리",
    platformAccounts: "계정 관리",
    platformTemplates: "공식 문서 템플릿",
    closedBeta: "클로즈드 베타",
  },
} satisfies Record<Locale, Record<string, string>>;


type RouteRecord = {
  type: "property" | "case" | "party";
  name: string;
  href?: string;
  listHref?: string;
  view?: "quick" | "overview";
};

function readRouteRecord(pathname: string): RouteRecord | null {
  const marker = Array.from(document.querySelectorAll<HTMLElement>("[data-route-record-name]"))
    .find((candidate) => candidate.dataset.routeRecordPath === pathname);
  if (!marker) return null;
  const name = marker.dataset.routeRecordName?.trim();
  const type = marker.dataset.routeRecordType;
  if (!name || (type !== "property" && type !== "case" && type !== "party")) return null;
  return {
    type,
    name,
    href: marker.dataset.routeRecordHref || undefined,
    listHref: marker.dataset.routeRecordListHref || undefined,
    view: marker.dataset.routeRecordView === "quick" || marker.dataset.routeRecordView === "overview" ? marker.dataset.routeRecordView : undefined,
  };
}

function CurrentTitle({ children }: { children: string }) {
  return <span title={children} className="min-w-0 truncate">{children}</span>;
}

function Breadcrumbs({
  locale,
  items,
}: {
  locale: Locale;
  items: Array<{ label: string; href?: string; current?: boolean }>;
}) {
  return (
    <Breadcrumb
      aria-label={locale === "zh" ? "页面路径" : locale === "ko" ? "페이지 경로" : "ページ階層"}
      className="min-w-0 max-w-[min(70vw,56rem)] truncate"
      separator={<span aria-hidden="true">/</span>}
      items={items.map((item, index) => ({
        key: `${item.label}-${index}`,
        title: item.href && !item.current ? (
          <Link href={item.href} title={item.label}>
            {item.label}
          </Link>
        ) : (
          <span className="inline-flex min-w-0 max-w-full truncate" aria-current={item.current ? "page" : undefined}>
            <CurrentTitle>{item.label}</CurrentTitle>
          </span>
        ),
      }))}
    />
  );
}

export function AppRouteTitle({ locale }: { locale: Locale }) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const l = labels[locale];
  const [routeRecord, setRouteRecord] = useState<RouteRecord | null>(null);
  const queryString = searchParams.toString();

  useEffect(() => {
    let disposed = false;
    const update = () => {
      if (disposed) return;
      const next = readRouteRecord(pathname);
      setRouteRecord((current) => {
        if (current?.type === next?.type && current?.name === next?.name && current?.href === next?.href && current?.listHref === next?.listHref) return current;
        return next;
      });
    };
    update();
    const frame = window.requestAnimationFrame(update);
    const observer = new MutationObserver(update);
    // Route transitions replace the page subtree. Observe only child-list
    // changes so typing in a form cannot cause the top bar to re-render.
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pathname, queryString]);

  const currentHref = `${pathname}${queryString ? `?${queryString}` : ""}`;

  function trail(...parts:string[]) {
    const visible=parts.filter(Boolean);
    const parents: Record<string,string> = {[l.home]:"/",[l.organize]:"/organize-center",[l.import]:"/import-center",[l.output]:"/output-center",[l.platformAccounts]:"/platform/accounts"};
    return <Breadcrumbs locale={locale} items={visible.map((label,i)=>({label,href:i<visible.length-1?parents[label]:undefined,current:i===visible.length-1}))}/>;
  }

  if (pathname === "/clients/new" || pathname === "/properties/new") {
    const returnTo = searchParams.get("returnTo") ?? (searchParams.get("from") === "entry" ? "/import-center" : "");
    let cameFromImportCenter = false;
    try {
      const rawPathname = returnTo.split(/[?#]/, 1)[0];
      const decodedPathname = decodeURIComponent(rawPathname);
      const parsed = new URL(returnTo, "http://broker-desk.local");
      const safePath = returnTo.startsWith("/") && !returnTo.startsWith("//") && !returnTo.includes("\\")
        && !decodedPathname.split("/").some((segment) => segment === "." || segment === "..");
      cameFromImportCenter = safePath && parsed.origin === "http://broker-desk.local" && parsed.pathname === "/import-center";
    } catch {
      // Keep the ordinary organize breadcrumb for malformed or external values.
    }
    if (cameFromImportCenter) return trail(l.home, l.import);
  }

  if (pathname === "/") return trail(l.home);
  if (pathname.startsWith("/import-center")) return trail(l.home, l.import);
  if (pathname.startsWith("/output-center")) return trail(l.home, l.output);
  if (pathname.startsWith("/templates")) return trail(l.home, l.templates);
  if (pathname.startsWith("/relationship-tree")) {
    const recordLabel = routeRecord?.name;
    const recordHref = routeRecord?.href;
    const relationshipType = searchParams.get("type");
    const relationshipObjectLabel = routeRecord?.type === "property"
      ? l.propertyNode
      : routeRecord?.type === "case"
        ? l.caseNode
        : routeRecord?.type === "party"
          ? l.party
          : relationshipType === "property"
            ? l.propertyNode
            : relationshipType === "case"
              ? l.caseNode
              : relationshipType === "party"
                ? l.party
                : l.organize;
    const relationshipObjectHref = routeRecord?.listHref
      ?? (relationshipType === "property" ? "/organize-center?type=property" : relationshipType === "case" ? "/organize-center?type=case" : relationshipType === "party" ? "/organize-center?type=party" : "/organize-center");
    return (
      <Breadcrumbs
        locale={locale}
        items={[
          { label: l.home, href: "/" },
          { label: l.organize, href: "/organize-center" },
          ...(relationshipObjectLabel !== l.organize ? [{ label: relationshipObjectLabel, href: relationshipObjectHref }] : []),
          ...(recordLabel ? [{ label: recordLabel, href: recordHref }] : []),
          { label: l.relation, href: currentHref, current: true },
        ]}
      />
    );
  }
  if (pathname.startsWith("/cases/")) {
    const caseViewLabel = routeRecord?.view === "quick"
      ? (locale === "zh" ? "快速补全" : locale === "ko" ? "빠른 보완" : "簡易入力")
      : routeRecord?.view === "overview"
        ? (locale === "zh" ? "案件总览" : locale === "ko" ? "안건 전체" : "案件概要")
        : l.case;
    return (
      <Breadcrumbs
        locale={locale}
        items={[
          { label: l.home, href: "/" },
          { label: l.organize, href: "/organize-center" },
          { label: l.caseNode, href: "/organize-center?type=case" },
          // The visible case name is context, not a second link to the same
          // page. Keep the real structural ancestors clickable and avoid a
          // misleading self-link when the current case is already open.
          ...(routeRecord?.type === "case" ? [{ label: routeRecord.name }] : []),
          { label: caseViewLabel, href: currentHref, current: true },
        ]}
      />
    );
  }
  if (/^\/(parties|clients)(\/|$)/.test(pathname)) {
    return <Breadcrumbs locale={locale} items={[{label:l.home,href:"/"},{label:l.organize,href:"/organize-center"},
      {label:l.party,href:"/organize-center?type=party",current:!pathname.split("/")[2]},
      ...(pathname.split("/")[2] ? [{label:routeRecord?.type==="party"?routeRecord.name : (pathname.endsWith("/new") ? ({zh:"新增",ja:"新規登録",ko:"신규 등록"}[locale]) : ({zh:"详情",ja:"詳細",ko:"상세"}[locale])),current:true}] : [])]} />;
  }
  if (pathname === "/properties" || (pathname === "/organize-center" && ["property", "case"].includes(searchParams.get("type") ?? ""))) {
    return <Breadcrumbs locale={locale} items={[
      { label: l.home, href: "/" },
      { label: l.organize, href: "/organize-center" },
      { label: searchParams.get("type") === "case" && pathname === "/organize-center" ? l.caseNode : l.propertyNode, current: true },
    ]} />;
  }
  if (pathname.startsWith("/properties/")) {
    if (routeRecord?.type === "property") {
      return (
        <Breadcrumbs
          locale={locale}
          items={[
            { label: l.home, href: "/" },
            { label: l.organize, href: "/organize-center" },
            { label: l.propertyNode, href: routeRecord.listHref && /^\/(properties|organize-center)(?:\?|$)/.test(routeRecord.listHref) ? routeRecord.listHref : "/organize-center?type=property" },
            { label: routeRecord.name },
            { label: l.property, href: currentHref, current: true },
          ]}
        />
      );
    }
    return trail(l.home, l.organize, l.property);
  }
  if (pathname.startsWith("/organize-center")) {
    const type = searchParams.get("type");
    const objectLabel =
      type === "case"
        ? l.case
        : type === "party"
          ? l.party
          : type === "property"
            ? l.property
            : type === "unassigned"
              ? l.unassigned
              : "";
    return trail(l.home, l.organize, objectLabel);
  }
  if (pathname.startsWith("/settings/members")) return trail(l.settings, l.team);
  if (pathname.startsWith("/settings/case-workbench-fields")) return trail(l.settings, l.required);
  if (pathname.startsWith("/settings/output-templates")) return trail(l.settings, l.documentHeader);
  if (pathname.startsWith("/settings")) return trail(l.settings);
  if (pathname.startsWith("/platform/closed-beta")) return trail(l.platform, l.platformAccounts, l.closedBeta);
  if (pathname.startsWith("/platform/accounts")) return trail(l.platform, l.platformAccounts);
  if (pathname.startsWith("/platform/templates")) return trail(l.platform, l.platformTemplates);

  const extra:Record<string,[string,string,string,string]> = {
    board:[l.home,"任务看板","タスクボード","작업 보드"], quotes:[l.output,"报价","見積","견적"],
    contracts:[l.organize,"契约","契約","계약"], "guarantee-forms":[l.output,"保证申请表单","保証申込書","보증신청서"],
    "guarantee-applications":[l.output,"申请书预览","申込書プレビュー","신청서 미리보기"],
    "guarantee-g1-slice1":[l.output,"保证申请","保証申込","보증 신청"],
    "service-requests":[l.home,"服务请求","サービス依頼","서비스 요청"],
    "service-status":[l.home,"服务状态","サービス状態","서비스 상태"],
    "audit-log":[l.home,"操作记录","操作履歴","작업 기록"]};
  const entry=extra[pathname.split("/")[1]];
  if(entry) return trail(l.home,...(entry[0]===l.home?[]:[entry[0]]),entry[{zh:1,ja:2,ko:3}[locale]]);
  return trail(l.home);
}
