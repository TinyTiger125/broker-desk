"use client";

import Link from "next/link";
import type { HTMLAttributes } from "react";
import { Button, Card, Col, Row, Space, Statistic, Table, Tag, Typography, type TableColumnsType } from "antd";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import type { Locale } from "@/lib/locale";
import type { OrganizeCenterBrowserItem } from "@/components/organize-center-object-browser";

function withReturnTo(href: string, listHref: string) {
  return `${href}${href.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(listHref)}`;
}

export function CaseDesktopList({ items, filteredTotal, page, pageCount, copy, locale, listHref }: {
  items: OrganizeCenterBrowserItem[];
  filteredTotal: number;
  page: number;
  pageCount: number;
  copy: Record<string, string>;
  locale: Locale;
  listHref: string;
}) {
  const rows = items.filter((item) => item.type === "case");
  const openLabel = locale === "zh" ? "打开" : locale === "ko" ? "열기" : "開く";
  const columns: TableColumnsType<OrganizeCenterBrowserItem> = [
    {
      title: copy.case,
      key: "case",
      width: "32%",
      render: (_, item) => {
        const href = withReturnTo(item.href, listHref);
        return <Space orientation="vertical" size={0} style={{ display: "flex", minWidth: 0 }}>
          <Link href={href} data-list-row-anchor data-list-return-trigger={`case:${item.id}`}><Typography.Text strong ellipsis={{ tooltip: item.title }}>{item.title}</Typography.Text></Link>
          <Typography.Text type="secondary">{item.subtitle || copy.noRelation}</Typography.Text>
          {item.visibilityLabel ? <Typography.Text type="secondary">{item.visibilityLabel}</Typography.Text> : null}
        </Space>;
      },
    },
    {
      title: copy.relationCase,
      key: "relation",
      render: (_, item) => item.relatedObjects?.length
        ? item.relatedObjects.map((related) => `${related.label}: ${related.value}`).join(" / ")
        : item.relation || copy.noRelation,
    },
    {
      title: copy.lifecycle,
      key: "lifecycle",
      render: (_, item) => <Tag color={item.lifecycleStatus === "archived" ? "default" : "blue"}>{item.lifecycleStatus === "archived" ? copy.archivedRecords : copy.activeRecords}</Tag>,
    },
    { title: copy.taskUpdated, dataIndex: "updatedLabel", key: "updatedLabel", render: (value: string) => <Typography.Text type="secondary">{value || copy.noDate}</Typography.Text> },
    {
      title: copy.actions,
      key: "actions",
      align: "right",
      render: (_, item) => {
        const href = withReturnTo(item.href, listHref);
        return <Space size="small">
          <Button type="link" href={href} data-list-return-trigger={`case:${item.id}`}>{openLabel}</Button>
          {item.canArchive ? <ArchiveRecordButton tableLink compact tone="quiet" entityType="case" entityId={item.id} recordLabel={item.title} status={item.lifecycleStatus} locale={locale} returnTo={listHref} returnStateScope="organize" returnFocusKey={`case:${item.id}`} /> : null}
        </Space>;
      },
    },
  ];

  return <section className="hidden lg:block" data-testid="organize-case-desktop-list" data-case-list-variant="ant">
    <Space orientation="vertical" size="large" style={{ display: "flex" }}>
      <Row gutter={[16, 16]}>
        <Col span={8}><Card size="small"><Statistic title={copy.case} value={filteredTotal} /></Card></Col>
        <Col span={8}><Card size="small"><Statistic title={copy.pageOf} value={`${page} / ${pageCount}`} /></Card></Col>
        <Col span={8}><Card size="small"><Statistic title={copy.lifecycle} value={rows.filter((item) => item.lifecycleStatus === "active").length} /></Card></Col>
      </Row>
      <Card title={copy.case} styles={{ body: { padding: 0 } }}>
        <Table<OrganizeCenterBrowserItem> rowKey={(item) => `case:${item.id}`} columns={columns} dataSource={rows} pagination={false} size="middle" tableLayout="fixed" onRow={(item) => ({ "data-list-row-link": withReturnTo(item.href, listHref), "data-list-row-return-trigger": `case:${item.id}` } as HTMLAttributes<HTMLTableRowElement>)} />
      </Card>
    </Space>
  </section>;
}
