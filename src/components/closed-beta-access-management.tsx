"use client";

import { useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Tag } from "antd";
import { FocusDialog } from "@/components/case-association-draft";
import { ClosedBetaRecoveryForm } from "@/components/closed-beta-recovery-form";
import { Button } from "@/components/ui-foundation";
import { ListReportShell, StateSurface } from "@/components/layout-system";
import type { Locale } from "@/lib/locale";
import type { TenantStatus } from "@/lib/data.memory";
import type { TenantServiceStatus } from "@/lib/tenant-service";
import { getPlatformAccountPage, type PlatformAccountFilters, type PlatformAccountRecord, type PlatformAccountSeatFilter, type PlatformAccountSort } from "@/components/platform-account-query";

type ServerAction = (formData: FormData) => void | Promise<void>;

export type ClosedBetaAccessRecord = {
  account: PlatformAccountRecord;
  audit: Array<{ id: string; action: string; message: string; createdAt: string }>;
};

type ClosedBetaAccessManagementProps = {
  serviceStatusLabels: Record<TenantServiceStatus,string>;
  summaries: ClosedBetaAccessRecord[];
  locale: Locale;
  updateAction: ServerAction;
};

const accountStatuses: TenantStatus[] = ["trial", "active", "pending_activation", "suspended", "cancelled"];
const serviceStatuses: TenantServiceStatus[] = ["pending", "active", "expiring", "expired", "suspended", "cancelled"];
const PAGE_SIZE = 8;

const copy: Record<Locale, {
  reportLabel: string;
  search: string;
  searchPlaceholder: string;
  accountStatus: string;
  serviceStatus: string;
  seatStatus: string;
  sort: string;
  all: string;
  available: string;
  full: string;
  name: string;
  serviceEndSoon: string;
  recentlyUpdated: string;
  resultCount: (count: number) => string;
  pageCount: (page: number, total: number) => string;
  previous: string;
  next: string;
  clear: string;
  open: string;
  close: string;
  accountType: string;
  company: string;
  individual: string;
  service: string;
  remaining: string;
  seats: string;
  used: string;
  invitation: string;
  bound: string;
  unbound: string;
  extend: string;
  revoke: string;
  confirmRevoke: string;
  confirmShorten: string;
  audit: string;
  noAudit: string;
  noMatches: string;
  noOwner: string;
  accountStatusLabels: Record<TenantStatus, string>;
}> = {
  zh: {
    reportLabel: "封闭测试账户目录",
    search: "搜索测试机构或账号",
    searchPlaceholder: "机构名、账号 ID、测试者姓名或邮箱",
    accountStatus: "账户状态",
    serviceStatus: "服务期",
    seatStatus: "席位",
    sort: "排序",
    all: "全部",
    available: "有剩余席位",
    full: "已满",
    name: "机构名",
    serviceEndSoon: "到期日由近到远",
    recentlyUpdated: "最近更新",
    resultCount: (count) => `${count} 个结果`,
    pageCount: (page, total) => `第 ${page} / ${total} 页`,
    previous: "上一页",
    next: "下一页",
    clear: "清除筛选",
    open: "查看详情",
    close: "关闭详情",
    accountType: "账户类型",
    company: "公司/组织",
    individual: "个人经纪人",
    service: "服务期",
    remaining: "剩余天数",
    seats: "席位",
    used: "已用",
    invitation: "邀请状态",
    bound: "已绑定外部身份",
    unbound: "尚未绑定外部身份",
    extend: "延长到",
    revoke: "撤销访问",
    confirmRevoke: "确定要撤销该测试账户的访问吗？此操作会改变访问状态。",
    confirmShorten: "新的结束日早于当前结束日，确定要缩短测试访问期吗？",
    audit: "最近审计",
    noAudit: "暂无审计记录。",
    noMatches: "没有符合当前筛选的测试账户。",
    noOwner: "暂无测试者负责人",
    accountStatusLabels: { trial: "试用", active: "启用", pending_activation: "待激活", suspended: "冻结", cancelled: "取消" },
  },
  ja: {
    reportLabel: "クローズドベータ一覧",
    search: "テスト組織・アカウントを検索",
    searchPlaceholder: "組織名、アカウント ID、氏名またはメール",
    accountStatus: "アカウント状態",
    serviceStatus: "サービス状態",
    seatStatus: "席数",
    sort: "並び順",
    all: "すべて",
    available: "空きあり",
    full: "空きなし",
    name: "組織名",
    serviceEndSoon: "終了日が近い順",
    recentlyUpdated: "更新が新しい順",
    resultCount: (count) => `${count} 件`,
    pageCount: (page, total) => `${page} / ${total} ページ`,
    previous: "前へ",
    next: "次へ",
    clear: "条件をクリア",
    open: "詳細を開く",
    close: "詳細を閉じる",
    accountType: "アカウント種別",
    company: "会社・組織",
    individual: "個人仲介担当者",
    service: "サービス期間",
    remaining: "残日数",
    seats: "席数",
    used: "使用中",
    invitation: "招待状態",
    bound: "外部 ID 連携済み",
    unbound: "外部 ID 未連携",
    extend: "延長先",
    revoke: "アクセスを取消",
    confirmRevoke: "このテストアカウントのアクセスを取り消しますか。状態が変更されます。",
    confirmShorten: "新しい終了日が現在より前です。テスト利用期間を短縮しますか。",
    audit: "最近の監査",
    noAudit: "監査記録はありません。",
    noMatches: "条件に一致するテストアカウントはありません。",
    noOwner: "テスターオーナーなし",
    accountStatusLabels: { trial: "試用中", active: "利用中", pending_activation: "利用開始待ち", suspended: "停止中", cancelled: "解約済み" },
  },
  ko: {
    reportLabel: "클로즈드 베타 목록",
    search: "테스트 조직·계정 검색",
    searchPlaceholder: "조직명, 계정 ID, 이름 또는 이메일",
    accountStatus: "계정 상태",
    serviceStatus: "서비스 상태",
    seatStatus: "좌석",
    sort: "정렬",
    all: "전체",
    available: "잔여 있음",
    full: "잔여 없음",
    name: "조직명",
    serviceEndSoon: "종료일 임박 순",
    recentlyUpdated: "최근 업데이트 순",
    resultCount: (count) => `${count}개`,
    pageCount: (page, total) => `${page} / ${total}페이지`,
    previous: "이전",
    next: "다음",
    clear: "필터 지우기",
    open: "상세 보기",
    close: "상세 닫기",
    accountType: "계정 유형",
    company: "회사·조직",
    individual: "개인 중개인",
    service: "서비스 기간",
    remaining: "남은 일수",
    seats: "좌석",
    used: "사용",
    invitation: "초대 상태",
    bound: "외부 ID 연결됨",
    unbound: "외부 ID 미연결",
    extend: "연장일",
    revoke: "접근 취소",
    confirmRevoke: "이 테스트 계정의 접근을 취소할까요? 접근 상태가 변경됩니다.",
    confirmShorten: "새 종료일이 현재보다 빠릅니다. 테스트 이용 기간을 줄일까요?",
    audit: "최근 감사",
    noAudit: "감사 기록이 없습니다.",
    noMatches: "현재 필터와 일치하는 테스트 계정이 없습니다.",
    noOwner: "테스터 책임자 없음",
    accountStatusLabels: { trial: "체험", active: "활성", pending_activation: "활성화 대기", suspended: "중지", cancelled: "해지" },
  },
};

function controlClass(): string {
  return "min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]";
}

function statusTone(status: TenantServiceStatus): string {
  if (status === "active") return "green";
  if (status === "expiring" || status === "pending" || status === "suspended") return "gold";
  return "red";
}

export function ClosedBetaAccessManagement({ summaries, locale, serviceStatusLabels, updateAction }: ClosedBetaAccessManagementProps) {
  const text = copy[locale];
  const [query, setQuery] = useState("");
  const [accountStatus, setAccountStatus] = useState<PlatformAccountFilters["accountStatus"]>("all");
  const [serviceStatus, setServiceStatus] = useState<PlatformAccountFilters["serviceStatus"]>("all");
  const [seatStatus, setSeatStatus] = useState<PlatformAccountSeatFilter>("all");
  const [sort, setSort] = useState<PlatformAccountSort>("updated_desc");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const accounts = useMemo(() => summaries.map((summary) => summary.account), [summaries]);
  const filters = useMemo<PlatformAccountFilters>(() => ({ query, accountStatus, serviceStatus, seatStatus, sort, page, pageSize: PAGE_SIZE }), [accountStatus, page, query, seatStatus, serviceStatus, sort]);
  const visible = useMemo(() => getPlatformAccountPage(accounts, filters), [accounts, filters]);
  const selected = selectedId ? summaries.find((summary) => summary.account.id === selectedId) ?? null : null;

  function openDetails(event: MouseEvent<HTMLButtonElement>, accountId: string) {
    returnFocusRef.current = event.currentTarget;
    setSelectedId(accountId);
  }

  function resetFilters() {
    setQuery("");
    setAccountStatus("all");
    setServiceStatus("all");
    setSeatStatus("all");
    setSort("updated_desc");
    setPage(1);
  }

  function handleExtendSubmit(event: FormEvent<HTMLFormElement>) {
    if (!selected?.account.serviceEndAt) return;
    const nextEnd = String(new FormData(event.currentTarget).get("serviceEndAt") ?? "");
    if (nextEnd && nextEnd < selected.account.serviceEndAt && !window.confirm(text.confirmShorten)) event.preventDefault();
  }

  return (
    <>
      <ListReportShell
        aria-label={text.reportLabel}
        filters={(
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-[minmax(14rem,2fr)_repeat(4,minmax(8rem,1fr))_auto]">
            <label className="col-span-2 grid gap-1 text-xs font-bold text-slate-600 xl:col-span-1"><span>{text.search}</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder={text.searchPlaceholder} className={controlClass()} /></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.accountStatus}</span><select value={accountStatus} onChange={(event) => { setAccountStatus(event.target.value as PlatformAccountFilters["accountStatus"]); setPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{accountStatuses.map((status) => <option key={status} value={status}>{text.accountStatusLabels[status]}</option>)}</select></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.serviceStatus}</span><select value={serviceStatus} onChange={(event) => { setServiceStatus(event.target.value as PlatformAccountFilters["serviceStatus"]); setPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{serviceStatuses.map((status) => <option key={status} value={status}>{serviceStatusLabels[status]}</option>)}</select></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.seatStatus}</span><select value={seatStatus} onChange={(event) => { setSeatStatus(event.target.value as PlatformAccountSeatFilter); setPage(1); }} className={controlClass()}><option value="all">{text.all}</option><option value="available">{text.available}</option><option value="full">{text.full}</option></select></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.sort}</span><select value={sort} onChange={(event) => { setSort(event.target.value as PlatformAccountSort); setPage(1); }} className={controlClass()}><option value="updated_desc">{text.recentlyUpdated}</option><option value="name_asc">{text.name}</option><option value="service_end_asc">{text.serviceEndSoon}</option></select></label>
            <div className="flex items-end"><Button type="button" tone="quiet" onClick={resetFilters}>{text.clear}</Button></div>
          </div>
        )}
        summary={<div className="text-sm font-semibold text-slate-700">{text.resultCount(visible.matches.length)}</div>}
        pagination={(
          <div className="flex w-full flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-500">{text.pageCount(visible.page, visible.pageCount)}</span><div className="flex gap-2"><Button type="button" tone="quiet" controlSize="compact" disabled={visible.page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{text.previous}</Button><Button type="button" tone="quiet" controlSize="compact" disabled={visible.page >= visible.pageCount} onClick={() => setPage((current) => Math.min(visible.pageCount, current + 1))}>{text.next}</Button></div></div>
        )}
        results={(
          <div className="divide-y divide-slate-100">
            {visible.items.map((account) => {
              const owner = account.ownerMembers[0];
              return (
                <article key={account.id} className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(16rem,1.6fr)_minmax(10rem,1fr)_minmax(10rem,0.9fr)_auto] lg:items-center lg:px-5">
                  <div className="min-w-0"><button type="button" aria-expanded={selectedId === account.id} onClick={(event) => openDetails(event, account.id)} className="min-w-0 max-w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]"><span className="block truncate text-sm font-black text-slate-950 hover:text-[#0046ad]">{account.name}</span><span className="mt-1 block truncate text-xs font-semibold text-slate-500">{owner?.email ?? text.noOwner}</span></button></div>
                  <div className="flex flex-wrap items-center gap-2"><Tag color={statusTone(account.serviceStatus)}>{serviceStatusLabels[account.serviceStatus]}</Tag><span className="text-xs font-bold text-slate-600">{account.accountType === "company" ? text.company : text.individual}</span></div>
                  <div className="text-xs font-semibold leading-5 text-slate-600"><p>{text.service}: {account.serviceEndAt ?? "-"}</p><p>{text.remaining}: {account.remainingDays == null ? "-" : Math.max(0, account.remainingDays)}</p><p>{text.seats}: {account.usedSeatCount} / {account.purchasedSeatCount}</p></div>
                  <div className="flex justify-start lg:justify-end"><Button type="button" tone="quiet" controlSize="compact" onClick={(event) => openDetails(event, account.id)}>{text.open}</Button></div>
                </article>
              );
            })}
            {visible.items.length === 0 ? <StateSurface title={text.noMatches} /> : null}
          </div>
        )}
      />

      {selected ? (
        <FocusDialog title={selected.account.name} closeLabel={text.close} returnFocusRef={returnFocusRef} onClose={() => setSelectedId(null)}>
          <div className="space-y-5">
            <section className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <div><p className="text-xs font-bold text-slate-500">{text.serviceStatus}</p><Tag color={statusTone(selected.account.serviceStatus)}>{serviceStatusLabels[selected.account.serviceStatus]}</Tag></div>
              <div><p className="text-xs font-bold text-slate-500">{text.accountType}</p><p className="mt-1 font-black text-slate-900">{selected.account.accountType === "company" ? text.company : text.individual}</p></div>
              <div><p className="text-xs font-bold text-slate-500">{text.service}</p><p className="mt-1 font-semibold text-slate-800">{selected.account.serviceStartAt ?? "-"} → {selected.account.serviceEndAt ?? "-"}</p></div>
              <div><p className="text-xs font-bold text-slate-500">{text.seats}</p><p className="mt-1 font-black text-slate-800">{text.used} {selected.account.usedSeatCount} / {selected.account.purchasedSeatCount}</p></div>
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-black text-slate-950">{text.invitation}</h3>
              {selected.account.ownerMembers.length === 0 ? <p className="text-sm text-slate-600">{text.noOwner}</p> : null}
              {selected.account.ownerMembers.map((owner) => <div key={owner.id} className="rounded-lg border border-slate-200 p-3"><p className="text-sm font-black text-slate-900">{owner.name}</p><p className="break-all text-xs font-semibold text-slate-600">{owner.email}</p><div className="mt-2 flex flex-wrap gap-1"><Tag color={owner.invitationStatus === "accepted" ? "green" : owner.invitationStatus === "failed" ? "red" : "gold"}>{owner.invitationStatus}</Tag><Tag color={owner.isBoundToExternalAuth ? "green" : "default"}>{owner.isBoundToExternalAuth ? text.bound : text.unbound}</Tag></div></div>)}
            </section>

            <section className="space-y-3 border-t border-slate-200 pt-4">
              <form action={updateAction} onSubmit={handleExtendSubmit} className="flex flex-wrap items-end gap-2"><input type="hidden" name="tenantId" value={selected.account.id} /><input type="hidden" name="operation" value="extend" /><input type="hidden" name="serviceStartAt" value={selected.account.serviceStartAt ?? ""} /><label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.extend}</span><input name="serviceEndAt" type="date" required defaultValue={selected.account.serviceEndAt ?? ""} className={controlClass()} /></label><Button type="submit" tone="primary">{text.extend}</Button></form>
              <form action={updateAction} onSubmit={(event) => { if (!window.confirm(text.confirmRevoke)) event.preventDefault(); }}><input type="hidden" name="tenantId" value={selected.account.id} /><input type="hidden" name="operation" value="revoke" /><input type="hidden" name="serviceStartAt" value={selected.account.serviceStartAt ?? ""} /><input type="hidden" name="serviceEndAt" value={selected.account.serviceEndAt ?? ""} /><Button type="submit" tone="danger">{text.revoke}</Button></form>
              {selected.account.ownerMembers[0] && selected.account.ownerMembers[0].status === "invited" && (selected.account.ownerMembers[0].invitationStatus === "failed" || selected.account.ownerMembers[0].invitationStatus === "not_sent") ? <ClosedBetaRecoveryForm locale={locale} tenantId={selected.account.id} membershipId={selected.account.ownerMembers[0].id} /> : null}
            </section>

            <section className="border-t border-slate-200 pt-4"><h3 className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">{text.audit}</h3>{selected.audit.length === 0 ? <p className="mt-2 text-xs text-slate-500">{text.noAudit}</p> : <ul className="mt-2 space-y-2">{selected.audit.map((entry) => <li key={entry.id} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600"><span className="font-bold text-slate-800">{entry.action}</span><span>{new Date(entry.createdAt).toLocaleString(locale === "ja" ? "ja-JP" : locale === "ko" ? "ko-KR" : "zh-CN", { timeZone: "Asia/Tokyo", dateStyle: "medium" })}</span><span>{entry.message}</span></li>)}</ul>}</section>
          </div>
        </FocusDialog>
      ) : null}
    </>
  );
}
