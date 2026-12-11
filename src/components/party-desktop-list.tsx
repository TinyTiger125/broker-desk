"use client";

import Link from "next/link";
import type { HTMLAttributes } from "react";
import {
  Button,
  Card,
  Col,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableColumnsType } from "antd";
import { ArchiveRecordButton } from "@/components/archive-record-button";
import type { HubPartyItem } from "@/lib/hub";
import type { Locale } from "@/lib/locale";
import type { LifecycleStatus } from "@/lib/record-lifecycle";

export type OrganizePartyDesktopObject = {
  id: string;
  title: string;
  subtitle: string;
  relation: string;
  relationLabel: string;
  updatedLabel: string;
  href: string;
  lifecycleStatus: LifecycleStatus;
  visibilityLabel?: string;
  canArchive: boolean;
};

type OrganizeCopy = Record<string, string>;

function withReturnTo(href: string, listHref: string) {
  return `${href}${href.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(listHref)}`;
}

function lifecycleTag(status: LifecycleStatus, activeLabel: string, archivedLabel: string) {
  return <Tag color={status === "archived" ? "default" : "blue"}>{status === "archived" ? archivedLabel : activeLabel}</Tag>;
}

function pagePrefix(locale: Locale) {
  return locale === "zh" ? "本页 · " : locale === "ko" ? "현재 페이지 · " : "このページ · ";
}

export function OrganizePartyDesktopList({
  items,
  filteredTotal,
  page,
  pageCount,
  copy,
  locale,
  listHref,
}: {
  items: OrganizePartyDesktopObject[];
  filteredTotal: number;
  page: number;
  pageCount: number;
  copy: OrganizeCopy;
  locale: Locale;
  listHref: string;
}) {
  const openLabel = locale === "zh" ? "打开" : locale === "ko" ? "열기" : "開く";
  const activeCount = items.filter((item) => item.lifecycleStatus === "active").length;
  const archivedCount = items.length - activeCount;
  const columns: TableColumnsType<OrganizePartyDesktopObject> = [
    {
      title: copy.party,
      key: "party",
      width: "32%",
      render: (_, item) => {
        const href = withReturnTo(item.href, listHref);
        return (
          <Space orientation="vertical" size={0} style={{ display: "flex", minWidth: 0 }}>
            <Link href={href} data-list-row-anchor data-list-return-trigger={`party:${item.id}`}>
              <Typography.Text strong ellipsis={{ tooltip: item.title }}>{item.title}</Typography.Text>
            </Link>
            <Typography.Text type="secondary">{item.subtitle}</Typography.Text>
            {item.visibilityLabel ? <Typography.Text type="secondary">{item.visibilityLabel}</Typography.Text> : null}
          </Space>
        );
      },
    },
    {
      title: copy.relationParty,
      key: "relation",
      render: (_, item) => item.relation || copy.noRelation,
    },
    {
      title: copy.lifecycle,
      key: "lifecycle",
      render: (_, item) => lifecycleTag(item.lifecycleStatus, copy.activeRecords, copy.archivedRecords),
    },
    {
      title: copy.taskUpdated,
      dataIndex: "updatedLabel",
      key: "updatedLabel",
      render: (value: string) => <Typography.Text type="secondary">{value === copy.noDate ? "—" : value}</Typography.Text>,
    },
    {
      title: copy.actions,
      key: "actions",
      align: "right",
      render: (_, item) => {
        const href = withReturnTo(item.href, listHref);
        return (
          <Space size="small" align="center">
            <Button type="link" href={href} data-list-return-trigger={`party:${item.id}`}>{openLabel}</Button>
            {item.canArchive ? (
              <ArchiveRecordButton
                tableLink
                entityType="party"
                entityId={item.id}
                recordLabel={item.title}
                status={item.lifecycleStatus}
                locale={locale}
                returnTo={listHref}
                returnStateScope="organize"
                returnFocusKey={`party:${item.id}`}
                compact
                tone="quiet"
              />
            ) : null}
          </Space>
        );
      },
    },
  ];

  return (
    <section className="hidden lg:block" data-testid="organize-party-desktop-list" data-party-list-variant="ant">
      <Space orientation="vertical" size="large" style={{ display: "flex" }}>
        <Row gutter={[16, 16]}>
          <Col span={6}><Card size="small"><Statistic title={copy.party} value={filteredTotal} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={`${pagePrefix(locale)}${copy.activeRecords}`} value={activeCount} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={`${pagePrefix(locale)}${copy.archivedRecords}`} value={archivedCount} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={copy.pageOf} value={`${page} / ${pageCount}`} /></Card></Col>
        </Row>
        <Card
          title={copy.party}
          extra={<Typography.Text type="secondary">{copy.pageStatus} {filteredTotal}</Typography.Text>}
          styles={{ body: { padding: 0 } }}
        >
          <Table<OrganizePartyDesktopObject>
            rowKey={(item) => `party:${item.id}`}
            columns={columns}
            dataSource={items}
            pagination={false}
            size="middle"
            tableLayout="fixed"
            onRow={(item) => ({
              "data-list-row-link": withReturnTo(item.href, listHref),
              "data-list-row-return-trigger": `party:${item.id}`,
            } as HTMLAttributes<HTMLTableRowElement>)}
          />
        </Card>
      </Space>
    </section>
  );
}

type PartyLabels = {
  name: string;
  contact: string;
  type: string;
  role: string;
  status: string;
  actions: string;
  corporate: string;
  individual: string;
  active: string;
  archived: string;
  results: string;
  total: string;
  currentPage: string;
  pendingReview: string;
  relationTree: string;
  open: string;
  noValue: string;
  companyRead: string;
  ownerReadOnly: string;
};

export function PartiesDesktopList({
  records,
  total,
  page,
  pageCount,
  labels,
  locale,
  returnTo,
}: {
  records: HubPartyItem[];
  total: number;
  page: number;
  pageCount: number;
  labels: PartyLabels;
  locale: Locale;
  returnTo: string;
}) {
  const activeCount = records.filter((record) => record.status === "active").length;
  const archivedCount = records.length - activeCount;
  const columns: TableColumnsType<HubPartyItem> = [
    {
      title: labels.name,
      key: "name",
      width: "25%",
      render: (_, record) => (
        <Space orientation="vertical" size={0} style={{ display: "flex", minWidth: 0 }}>
          <Link href={`/parties/${encodeURIComponent(record.id)}/edit?returnTo=${encodeURIComponent(returnTo)}`} data-list-return-trigger={`party:${record.id}`}>
            <Typography.Text strong ellipsis={{ tooltip: record.name }}>{record.name}</Typography.Text>
          </Link>
          {record.pendingIdentityReview ? <Typography.Text type="warning">{labels.pendingReview}</Typography.Text> : null}
          {record.readOnly ? <Typography.Text type="secondary">{record.readOnlyReason === "company_read" ? labels.companyRead : labels.ownerReadOnly}</Typography.Text> : null}
        </Space>
      ),
    },
    {
      title: labels.contact,
      key: "contact",
      render: (_, record) => [record.phone, record.email].filter(Boolean).join(" / ") || labels.noValue,
    },
    {
      title: labels.type,
      key: "type",
      render: (_, record) => record.explicitPartyType === "corporate" ? labels.corporate : record.explicitPartyType === "individual" ? labels.individual : labels.noValue,
    },
    {
      title: labels.role,
      key: "role",
      render: (_, record) => record.explicitRoles.join(" / ") || labels.noValue,
    },
    {
      title: labels.status,
      key: "status",
      render: (_, record) => lifecycleTag(record.status, labels.active, labels.archived),
    },
    {
      title: labels.actions,
      key: "actions",
      width: locale === "ja" ? 320 : 260,
      align: "right",
      render: (_, record) => (
        <Space size="small" align="center">
          {record.canWrite ? <Button type="link" href={`/relationship-tree?type=party&id=${encodeURIComponent(record.id)}`} data-list-return-trigger={`party:${record.id}:relationship`}>{labels.relationTree}</Button> : null}
          <Button type="link" href={`/parties/${encodeURIComponent(record.id)}/edit?returnTo=${encodeURIComponent(returnTo)}`} data-list-return-trigger={`party:${record.id}`}>{labels.open}</Button>
          {record.canArchive ? (
            <ArchiveRecordButton
              tableLink
                entityType="party"
              entityId={record.id}
              recordLabel={record.name}
              status={record.status}
              locale={locale}
              returnTo={returnTo}
              returnStateScope="parties"
              returnFocusKey={`party:${record.id}`}
              compact
              tone="quiet"
            />
          ) : null}
        </Space>
      ),
    },
  ];

  return (
    <section className="hidden lg:block" data-testid="parties-desktop-list" data-party-list-variant="ant">
      <Space orientation="vertical" size="large" style={{ display: "flex" }}>
        <Row gutter={[16, 16]}>
          <Col span={6}><Card size="small"><Statistic title={labels.results} value={total} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={`${pagePrefix(locale)}${labels.active}`} value={activeCount} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={`${pagePrefix(locale)}${labels.archived}`} value={archivedCount} /></Card></Col>
          <Col span={6}><Card size="small"><Statistic title={labels.currentPage} value={`${page} / ${pageCount}`} /></Card></Col>
        </Row>
        <Card title={labels.results} styles={{ body: { padding: 0 } }}>
          <Table<HubPartyItem> rowKey={(record) => `party:${record.id}`} columns={columns} dataSource={records} pagination={false} size="middle" tableLayout="fixed" />
        </Card>
      </Space>
    </section>
  );
}
