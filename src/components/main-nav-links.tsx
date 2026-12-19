"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { UiIcon } from "@/components/ui-icon";

type NavLink = {
  href: string;
  label: string;
};

type MainNavLinksProps = {
  links: NavLink[];
  orientation?: "row" | "column";
};

function isActive(pathname: string, href: string) {
  const hrefPath = href.split(/[?#]/)[0] || "/";
  if (hrefPath === "/") return pathname === "/";
  if (hrefPath === "/platform/accounts" && pathname.startsWith("/platform/closed-beta")) return true;
  return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
}

function MainNavLinkContent({ icon, label, isRow }: { icon: string; label: string; isRow: boolean }) {
  const { pending } = useLinkStatus();

  return (
    <>
      <UiIcon
        name={pending ? "progress_activity" : icon}
        className={`app-nav-link-icon ${pending ? "inline-block animate-spin text-[20px] motion-reduce:animate-none" : isRow ? "hidden" : "text-[20px]"}`}
      />
      <span className={isRow ? "" : "app-nav-link-label"}>{label}</span>
    </>
  );
}

function MainNavLink({ href, label, icon, active, isRow }: NavLink & { icon: string; active: boolean; isRow: boolean }) {
  const [hasNavigationIntent, setHasNavigationIntent] = useState(false);
  const base = isRow
    ? "ui-nav-stable rounded-md px-3 py-2 text-sm font-semibold transition"
    : "app-nav-link rounded-md px-3 py-2.5 text-sm font-semibold transition";
  const tone = active
    ? isRow
      ? "bg-[#e7edff] text-[#173b9f]"
      : "bg-[#3158d8] text-white"
    : isRow
      ? "text-slate-600 hover:bg-slate-200/60 hover:text-slate-950"
      : "text-slate-300 hover:bg-[#263149] hover:text-white";

  return (
    <Link
      href={href}
      prefetch={hasNavigationIntent ? null : false}
      onMouseEnter={() => setHasNavigationIntent(true)}
      onMouseLeave={() => setHasNavigationIntent(false)}
      onFocus={() => setHasNavigationIntent(true)}
      className={`${base} ${tone} ${isRow ? "justify-center" : "flex items-center gap-3"}`}
    >
      <MainNavLinkContent icon={icon} label={label} isRow={isRow} />
    </Link>
  );
}

export function MainNavLinks({ links, orientation = "row" }: MainNavLinksProps) {
  const pathname = usePathname() ?? "/";
  const isRow = orientation === "row";
  const iconByHref: Record<string, string> = {
    "/": "space_dashboard",
    "/calendar": "calendar_month",
    "/clients": "person_search",
    "/import-center": "upload_file",
    "/organize-center": "fact_check",
    "/properties": "domain",
    "/parties": "group",
    "/quotes": "request_quote",
    "/contracts": "description",
    "/service-requests": "support_agent",
    "/output-center": "print",
    "/templates": "library_books",
    "/settings/members": "manage_accounts",
    "/settings/case-workbench-fields": "rule",
    "/settings/output-templates": "edit_document",
    "/platform/accounts": "admin_panel_settings",
    "/platform/templates": "dashboard_customize",
    "/service-status": "health_and_safety",
  };

  return (
    <nav className={isRow ? "flex min-w-max items-center gap-1 pb-1" : "flex flex-col gap-1"}>
      {links.map((link) => {
        const active = isActive(pathname, link.href);
        const hrefPath = link.href.split(/[?#]/)[0] || "/";
        const icon = iconByHref[hrefPath] ?? (hrefPath.startsWith("/cases/") ? "fact_check" : "circle");

        return (
          <MainNavLink
            key={`${link.label}:${link.href}`}
            {...link}
            icon={icon}
            active={active}
            isRow={isRow}
          />
        );
      })}
    </nav>
  );
}
