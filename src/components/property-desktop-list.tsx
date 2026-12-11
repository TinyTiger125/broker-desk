"use client";

import Link from "next/link";
import type { HTMLAttributes } from "react";
import { Button, Flex, Table, Tag, Typography, type TableColumnsType } from "antd";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import type { HubPropertyItem } from "@/lib/hub";
import type { Locale } from "@/lib/locale";
import type { LifecycleStatus } from "@/lib/record-lifecycle";

const copy = {
  zh: { name: "物件名 / 栋・号室", address: "所在地", kind: "物件类型", actions: "操作", open: "打开", archived: "已归档", unnamed: "未命名物件" },
  ja: { name: "物件名 / 棟・号室", address: "所在地", kind: "物件種別", actions: "操作", open: "開く", archived: "アーカイブ済み", unnamed: "名称未設定" },
  ko: { name: "매물명 / 동·호수", address: "소재지", kind: "매물 유형", actions: "작업", open: "열기", archived: "보관됨", unnamed: "이름 미등록" },
};

type PropertyRow = {
  id: string;
  title: string;
  unit: string;
  location: string;
  kind: string;
  href: string;
  status: LifecycleStatus;
  visibility?: string;
  canArchive: boolean;
};

function PropertyTable({ rows, locale, scope, returnTo, showKind }: {
  rows: PropertyRow[];
  locale: Locale;
  scope: "properties" | "organize";
  showKind: boolean;
  returnTo: string;
}) {
  const labels = copy[locale];
  const columns: TableColumnsType<PropertyRow> = [
    {
      title: labels.name, key: "name", width: "38%",
      render: (_, row) => (
        <Flex vertical align="flex-start" gap={4}>
          <Link href={row.href} data-list-row-anchor data-list-return-trigger={`property:${row.id}`}>
            <strong>{row.title || row.location || labels.unnamed}</strong>{row.unit && <span> · {row.unit}</span>}
          </Link>
          {row.status === "archived" && <Tag>{labels.archived}</Tag>}
          {row.visibility && <Typography.Text type="secondary">{row.visibility}</Typography.Text>}
        </Flex>
      ),
    },
    { title: labels.address, key: "location", render: (_, row) => row.location || "—" },
    { title: labels.kind, key: "kind", width: "16%", render: (_, row) => row.kind || "—" },
    {
      title: labels.actions, key: "actions", width: locale === "ja" ? 200 : 160, align: "right",
      render: (_, row) => (
        <Flex align="center" justify="flex-end" gap={8}>
          <Button type="link" href={row.href} data-list-return-trigger={`property:${row.id}`}>{labels.open}</Button>
          {row.canArchive && <ArchiveRecordButton tableLink compact entityType="property" entityId={row.id}
            recordLabel={[row.title || row.location || labels.unnamed, row.unit].filter(Boolean).join(" · ")} status={row.status} locale={locale}
            returnTo={returnTo} returnStateScope={scope} returnFocusKey={`property:${row.id}`} />}
        </Flex>
      ),
    },
  ];
  return (
    <section className="hidden lg:block" data-testid={scope === "properties" ? "properties-desktop-list" : "property-desktop-list"} data-property-list-variant="ant">
      <Table<PropertyRow> columns={showKind ? columns : columns.filter((column) => column.key !== "kind")} dataSource={rows} rowKey={(row) => `property:${row.id}`}
        pagination={false} size="middle" tableLayout="fixed"
        onRow={(row) => ({
          "data-list-row-link": row.href,
          "data-list-row-return-trigger": `property:${row.id}`,
        } as HTMLAttributes<HTMLTableRowElement>)} />
    </section>
  );
}

type OrganizeItem = {
  id: string; title: string; subtitle: string; lifecycleStatus: LifecycleStatus;
  href: string; visibilityLabel?: string; canArchive: boolean;
  propertyIdentity?: Pick<PropertyRow, "title" | "unit" | "location" | "kind">;
};

export type PropertyDesktopObject = OrganizeItem;

export function OrganizePropertyDesktopList({ items, locale, listHref, showKind = false }: {
  items: OrganizeItem[]; showKind?: boolean; locale: Locale; listHref: string;
}) {
  const rows = items.map((item) => ({
    ...(item.propertyIdentity ?? { title: item.title, unit: "", location: item.subtitle, kind: "" }),
    id: item.id, href: item.href + (item.href.includes("?") ? "&" : "?") + new URLSearchParams({returnTo:listHref}),
    visibility: item.visibilityLabel, status: item.lifecycleStatus, canArchive: item.canArchive,
  }));
  return <PropertyTable rows={rows} locale={locale} scope="organize" showKind={showKind} returnTo={listHref} />;
}

export function PropertiesDesktopList({ records, labels, locale, returnTo, showKind = false }: {
  records: Array<Pick<HubPropertyItem, "id" | "status" | "readOnly" | "readOnlyReason" | "canArchive"> & {
    propertyIdentity: Pick<PropertyRow, "title" | "unit" | "location" | "kind">;
  }>;
  showKind: boolean;
  labels: { companyRead: string; ownerReadOnly: string };
  locale: Locale;
  returnTo: string;
}) {
  const rows = records.map((record) => ({
    ...record.propertyIdentity, id: record.id,
    href: `/properties/${encodeURIComponent(record.id)}/edit?${new URLSearchParams({ returnTo })}`,
    status: record.status, canArchive: record.canArchive,
    visibility: record.readOnly ? (record.readOnlyReason === "company_read" ? labels.companyRead : labels.ownerReadOnly) : undefined,
  }));
  return <PropertyTable rows={rows} locale={locale} scope="properties" showKind={showKind} returnTo={returnTo} />;
}
