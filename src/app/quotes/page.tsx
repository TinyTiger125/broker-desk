import { Fragment } from "react";
import { Button, Card, Tag } from "antd";
import { RecordTable } from "@/components/record-table";
import Link from "next/link";
import { formatCurrency, formatDate } from "@/lib/format";
import { listQuotationsForContext } from "@/lib/data";
import { getLocale } from "@/lib/locale";
import { getQuoteStatusLabel } from "@/lib/options";
import { requireTenantSession } from "@/lib/tenant-session";
import { createRequestContext } from "@/lib/visibility-resolver";

export const dynamic = "force-dynamic";

const texts = {
  ja: {
    title: "提案一覧",
    desc: "顧客ごとに提案バージョンを管理し、再利用と比較を高速化します。",
    create: "+ 新規提案",
    colTitle: "タイトル",
    colClient: "顧客",
    colProperty: "物件",
    colInitial: "初期費用",
    colMonthly: "月次支出",
    colStatus: "ステータス",
    colCreatedAt: "作成日",
    colAction: "アクション",
    unlinked: "未連携",
    detail: "詳細",
    empty: "提案はまだありません。",
  },
  zh: {
    title: "提案列表",
    desc: "按客户管理提案版本，快速复用与对比。",
    create: "+ 新建提案",
    colTitle: "标题",
    colClient: "客户",
    colProperty: "物件",
    colInitial: "初期费用",
    colMonthly: "月度支出",
    colStatus: "状态",
    colCreatedAt: "创建日",
    colAction: "操作",
    unlinked: "未关联",
    detail: "详情",
    empty: "暂无提案。",
  },
  ko: {
    title: "제안 목록",
    desc: "고객별 제안 버전을 관리하고 재사용/비교를 빠르게 수행합니다.",
    create: "+ 새 제안",
    colTitle: "제목",
    colClient: "고객",
    colProperty: "매물",
    colInitial: "초기 비용",
    colMonthly: "월 지출",
    colStatus: "상태",
    colCreatedAt: "작성일",
    colAction: "작업",
    unlinked: "미연결",
    detail: "상세",
    empty: "아직 제안이 없습니다.",
  },
} as const;

export default async function QuoteListPage() {
  const [locale, session] = await Promise.all([
    getLocale(),
    requireTenantSession({ permission: "record.read" }),
  ]);
  const text = texts[locale];
  const quoteStatusLabel = getQuoteStatusLabel(locale);
  const quotes = await listQuotationsForContext({ context: createRequestContext(session) });

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">{text.title}</h1>
          <p className="mt-1 text-sm text-slate-600">{text.desc}</p>
        </div>
        <Button href="/quotes/new" type="primary">
          {text.create}
        </Button>
      </header>

      <Card styles={{body:{padding:0}}}>
        <RecordTable headings={[text.colTitle, text.colClient, text.colProperty, text.colInitial, text.colMonthly, text.colStatus, text.colCreatedAt, text.colAction]} rows={quotes.map((quote) => ({key:quote.id,cells:[<Fragment key="cell-0">{quote.quoteTitle}</Fragment>, <Fragment key="cell-1">{quote.client.name}</Fragment>, <Fragment key="cell-2">{quote.property?.name ?? text.unlinked}</Fragment>, <Fragment key="cell-3">{formatCurrency(quote.totalInitialCost, locale)}</Fragment>, <Fragment key="cell-4">{formatCurrency(quote.monthlyTotalCost, locale)}</Fragment>, <Fragment key="cell-5"><Tag>
                    {quoteStatusLabel[quote.status]}
                  </Tag></Fragment>, <Fragment key="cell-6">{formatDate(quote.createdAt, locale)}</Fragment>, <Fragment key="cell-7"><Link href={`/quotes/${quote.id}`} className="text-sm text-blue-700 hover:underline">
                    {text.detail}
                  </Link></Fragment>]}))} empty={text.empty}/>
      </Card>
    </div>
  );
}
