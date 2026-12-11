"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/locale";

type RecentRecordType = "property" | "case" | "party";

type RecentRecord = {
  type: RecentRecordType;
  id: string;
  name: string;
  href: string;
  viewedAt: number;
};

const MAX_RECENT_RECORDS = 5;
const STORAGE_PREFIX = "brokerdesk:recent-viewed:v1:";
const ACTIVE_SCOPE_KEY = "brokerdesk:recent-viewed-active-scope:v1";

function copyFor(locale: Locale) {
  if (locale === "zh") {
    return {
      label: "最近查看",
      empty: "尚无最近查看",
      clear: "清除最近查看",
      property: "物件",
      case: "案件",
      party: "人物／法人",
    };
  }
  if (locale === "ko") {
    return {
      label: "최근 확인",
      empty: "최근 확인한 기록 없음",
      clear: "최근 기록 지우기",
      property: "매물",
      case: "안건",
      party: "인물·법인",
    };
  }
  return {
    label: "最近見た記録",
    empty: "最近見た記録はありません",
    clear: "最近見た記録を消去",
    property: "物件",
    case: "案件",
    party: "関係者",
  };
}

function storageKey(scopeKey: string) {
  return `${STORAGE_PREFIX}${encodeURIComponent(scopeKey)}`;
}

function isRecentRecordType(value: unknown): value is RecentRecordType {
  return value === "property" || value === "case" || value === "party";
}

function readStoredRecords(scopeKey: string): RecentRecord[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(scopeKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentRecord => {
        if (!item || typeof item !== "object") return false;
        const value = item as Partial<RecentRecord>;
        return isRecentRecordType(value.type)
          && typeof value.id === "string"
          && Boolean(value.id.trim())
          && typeof value.name === "string"
          && Boolean(value.name.trim())
          && typeof value.href === "string"
          && value.href.startsWith("/")
          && !value.href.startsWith("//")
          && typeof value.viewedAt === "number";
      })
      .map((item) => ({ ...item, href: canonicalHref(item.type, item.id) }))
      .slice(0, MAX_RECENT_RECORDS);
  } catch {
    return [];
  }
}

function writeStoredRecords(scopeKey: string, records: RecentRecord[]) {
  try {
    window.sessionStorage.setItem(storageKey(scopeKey), JSON.stringify(records.slice(0, MAX_RECENT_RECORDS)));
  } catch {
    // Private browsing and full session storage must not block navigation.
  }
}

function readVisibleDetail(pathname: string): { type: RecentRecordType; id: string; name: string } | null {
  const detailPattern = pathname.match(/^\/(properties|cases|clients)\/([^/]+)(?:\/edit)?$/);
  if (!detailPattern) return null;
  const expectedType: RecentRecordType = detailPattern[1] === "properties"
    ? "property"
    : detailPattern[1] === "cases"
      ? "case"
      : "party";
  const marker = Array.from(document.querySelectorAll<HTMLElement>("[data-route-record-name]"))
    .find((candidate) => candidate.dataset.routeRecordPath === pathname);
  if (!marker) return null;
  const type = marker.dataset.routeRecordType;
  const id = marker.dataset.routeRecordId?.trim();
  const name = marker.dataset.routeRecordName?.trim();
  if (type !== expectedType || !isRecentRecordType(type) || !id || !name) return null;
  return { type, id, name };
}

function canonicalHref(type: RecentRecordType, id: string) {
  const encodedId = encodeURIComponent(id);
  return type === "property"
    ? `/properties/${encodedId}/edit`
    : type === "case"
      ? `/cases/${encodedId}`
      : `/clients/${encodedId}/edit`;
}

function typeLabel(locale: Locale, type: RecentRecordType) {
  const copy = copyFor(locale);
  return copy[type];
}

export function RecentViewedMenu({ locale, scopeKey }: { locale: Locale; scopeKey: string }) {
  const pathname = usePathname() ?? "/";
  const [records, setRecords] = useState<RecentRecord[]>([]);
  const [hydratedScope, setHydratedScope] = useState<string | null>(null);
  const activeScopeRef = useRef<string | null>(null);
  const suppressCurrentRecordRef = useRef(false);
  const [open, setOpen] = useState(false);
  const copy = copyFor(locale);

  useEffect(() => {
    let previousScope: string | null = null;
    let frame = 0;
    try {
      previousScope = window.sessionStorage.getItem(ACTIVE_SCOPE_KEY);
      if (previousScope && previousScope !== scopeKey) window.sessionStorage.removeItem(storageKey(previousScope));
      if (scopeKey === "anonymous") {
        if (previousScope) window.sessionStorage.removeItem(storageKey(previousScope));
        window.sessionStorage.removeItem(ACTIVE_SCOPE_KEY);
        frame = window.requestAnimationFrame(() => {
          setRecords([]);
          setHydratedScope(scopeKey);
        });
      } else {
        window.sessionStorage.setItem(ACTIVE_SCOPE_KEY, scopeKey);
        frame = window.requestAnimationFrame(() => {
          setRecords(readStoredRecords(scopeKey));
          setHydratedScope(scopeKey);
        });
      }
    } catch {
      frame = window.requestAnimationFrame(() => {
        setRecords([]);
        setHydratedScope(scopeKey);
      });
    }
    activeScopeRef.current = scopeKey;
    return () => window.cancelAnimationFrame(frame);
  }, [scopeKey]);

  useEffect(() => {
    if (scopeKey === "anonymous" || hydratedScope !== scopeKey) return;
    let disposed = false;
    let observer: MutationObserver | null = null;
    let frame = 0;
    const updateFromVisiblePage = () => {
      if (disposed || activeScopeRef.current !== scopeKey || suppressCurrentRecordRef.current) return false;
      const visible = readVisibleDetail(pathname);
      if (!visible) return false;
      const next: RecentRecord = {
        ...visible,
        href: canonicalHref(visible.type, visible.id),
        viewedAt: Date.now(),
      };
      setRecords((current) => {
        const withoutCurrent = current.filter((item) => !(item.type === next.type && item.id === next.id));
        const updated = [next, ...withoutCurrent].slice(0, MAX_RECENT_RECORDS);
        writeStoredRecords(scopeKey, updated);
        return updated;
      });
      return true;
    };
    const tryUpdate = () => {
      if (updateFromVisiblePage()) observer?.disconnect();
    };
    const foundImmediately = updateFromVisiblePage();
    if (!foundImmediately) {
      observer = new MutationObserver(tryUpdate);
      observer.observe(document.body, { childList: true, subtree: true });
      frame = window.requestAnimationFrame(tryUpdate);
    }
    return () => {
      disposed = true;
      suppressCurrentRecordRef.current = false;
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [hydratedScope, pathname, scopeKey]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(false));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, scopeKey]);

  const clear = () => {
    suppressCurrentRecordRef.current = true;
    setRecords([]);
    if (scopeKey !== "anonymous") {
      try { window.sessionStorage.removeItem(storageKey(scopeKey)); } catch { /* ignore storage failures */ }
    }
  };

  const menuItems: MenuProps["items"] = records.length > 0
    ? [
        ...records.map((record) => ({
          key: `${record.type}:${record.id}`,
          label: (
            <Link href={record.href} className="block min-w-0 py-0.5" onClick={() => setOpen(false)}>
              <span className="block text-[10px] font-bold text-slate-500">{typeLabel(locale, record.type)}</span>
              <span className="block truncate text-sm font-bold text-slate-900" title={record.name}>{record.name}</span>
            </Link>
          ),
        })),
        { type: "divider", key: "divider" },
        { key: "clear", label: copy.clear },
      ]
    : [{ key: "empty", disabled: true, label: copy.empty }];

  const menu: MenuProps = {
    items: menuItems,
    onClick: ({ key }) => {
      if (key === "clear") clear();
      setOpen(false);
    },
  };

  return (
    <Dropdown
      open={open}
      trigger={["click"]}
      placement="bottomRight"
      menu={menu}
      onOpenChange={setOpen}
    >
      <Button
        type="default"
        size="middle"
        data-recent-viewed-menu
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${copy.label}${records.length > 0 ? ` ${records.length}` : ""}`}
      >
        <span>{copy.label}</span>
        {records.length > 0 ? <Badge color="blue" count={records.length} overflowCount={MAX_RECENT_RECORDS} size="small" /> : null}
      </Button>
    </Dropdown>
  );
}
