import type { Metadata } from "next";
import { Alert, Card } from "antd";
import { getLocale, type Locale } from "@/lib/locale";
import { getTokyoCalendarDate, deriveTenantServiceState, getTenantServiceStatusLabel, type TenantServiceStatus } from "@/lib/tenant-service";
import { listClosedBetaAccessSummary } from "@/lib/closed-beta-access";
import { PlatformSessionError, requirePlatformOwnerSession } from "@/lib/platform-session";
import { updateClosedBetaAccessAction } from "@/app/platform/closed-beta/actions";
import { ClosedBetaTesterForm } from "@/components/closed-beta-tester-form";
import { ClosedBetaAccessManagement, type ClosedBetaAccessRecord } from "@/components/closed-beta-access-management";
import { PlatformAccountNavigation } from "@/components/platform-account-navigation";
import type { PlatformAccountRecord } from "@/components/platform-account-query";
import { isDemoAuthEnabled } from "@/lib/auth-mode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { referrer: "no-referrer" };

const copy: Record<Locale, {
  title: string;
  forbidden: string;
  createHeading: string;
  summaryHeading: string;
  noAccounts: string;
  service: string;
  invitation: string;
  identity: string;
  bound: string;
  unbound: string;
  extend: string;
  revoke: string;
  audit: string;
  noAudit: string;
}> = {
  zh: {
    title: "封闭测试账号",
    forbidden: "需要平台管理员权限。",
    createHeading: "添加测试者",
    summaryHeading: "测试者与访问",
    noAccounts: "还没有测试者。",
    service: "服务期",
    invitation: "邀请状态",
    identity: "身份绑定",
    bound: "已绑定外部身份",
    unbound: "尚未绑定",
    extend: "延长到",
    revoke: "撤销访问",
    audit: "最近审计",
    noAudit: "暂无审计记录。",
  },
  ja: {
    title: "クローズドテストアカウント",
    forbidden: "プラットフォーム管理者権限が必要です。",
    createHeading: "テスターを追加",
    summaryHeading: "テスターとアクセス",
    noAccounts: "テスターはまだいません。",
    service: "サービス期間",
    invitation: "招待状態",
    identity: "ID 連携",
    bound: "外部 ID 連携済み",
    unbound: "未連携",
    extend: "延長先",
    revoke: "アクセスを取消",
    audit: "最近の監査",
    noAudit: "監査記録はありません。",
  },
  ko: {
    title: "클로즈드 베타 계정",
    forbidden: "플랫폼 관리자 권한이 필요합니다.",
    createHeading: "테스터 추가",
    summaryHeading: "테스터 및 접근",
    noAccounts: "아직 테스터가 없습니다.",
    service: "서비스 기간",
    invitation: "초대 상태",
    identity: "ID 연결",
    bound: "외부 ID 연결됨",
    unbound: "연결되지 않음",
    extend: "연장일",
    revoke: "접근 취소",
    audit: "최근 감사",
    noAudit: "감사 기록이 없습니다.",
  },
};

export default async function ClosedBetaAccessPage() {
  const locale = await getLocale();
  const text = copy[locale];
  let session;
  try {
    session = await requirePlatformOwnerSession();
  } catch (error) {
    if (error instanceof PlatformSessionError) {
      return (
        <Card className="mx-auto max-w-3xl">
          <Alert type="error" showIcon title={text.title} description={text.forbidden} />
        </Card>
      );
    }
    throw error;
  }

  const summaries = await listClosedBetaAccessSummary(session.user.id);
  const today = getTokyoCalendarDate();
  const tenantServiceStatuses: TenantServiceStatus[] = ["pending", "active", "expiring", "expired", "suspended", "cancelled"];
  const serviceLabels = tenantServiceStatuses.reduce<Record<TenantServiceStatus, string>>((labels, status) => {
    labels[status] = getTenantServiceStatusLabel(status, locale);
    return labels;
  }, {} as Record<TenantServiceStatus, string>);
  const summaryRecords: ClosedBetaAccessRecord[] = summaries.map(({ account, audit }) => {
    const serviceState = deriveTenantServiceState(account);
    const record: PlatformAccountRecord = {
      id: account.id,
      name: account.name,
      slug: account.slug,
      accountType: account.accountType,
      status: account.status,
      purchasedSeatCount: account.purchasedSeatCount,
      activeSeatCount: account.activeSeatCount,
      invitedSeatCount: account.invitedSeatCount,
      suspendedSeatCount: account.suspendedSeatCount,
      usedSeatCount: account.usedSeatCount,
      availableSeatCount: account.availableSeatCount,
      serviceStartAt: account.serviceStartAt,
      serviceEndAt: account.serviceEndAt,
      updatedAt: account.updatedAt.toISOString(),
      serviceStatus: serviceState.status,
      serviceStatusLabel: getTenantServiceStatusLabel(serviceState.status, locale),
      remainingDays: serviceState.remainingDays,
      ownerMembers: account.ownerMembers.map((owner) => ({
        id: owner.id,
        name: owner.user.name,
        email: owner.user.email,
        status: owner.status,
        invitationStatus: owner.invitationStatus,
        invitationDeliveryState: owner.invitationDeliveryState ?? "ready",
        isBoundToExternalAuth: owner.isBoundToExternalAuth,
      })),
    };
    return {
      account: record,
      audit: audit.map((entry) => ({ id: entry.id, action: entry.action, message: entry.message, createdAt: entry.createdAt.toISOString() })),
    };
  });

  return (
    <main className="mx-auto max-w-7xl space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-950">{text.title}</h1>
        <PlatformAccountNavigation locale={locale} active="closed-beta" />
      </header>

      <details className="group rounded-lg open:bg-white open:border open:border-slate-200">
        <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0046ad]"><span aria-hidden="true" className="group-open:rotate-45">＋</span><span id="closed-beta-create-heading">{text.createHeading}</span></summary>
        <div className="border-t border-slate-200 px-4 py-4">
          <ClosedBetaTesterForm locale={locale} defaultServiceStartAt={today} demoMode={isDemoAuthEnabled()} />
        </div>
      </details>

      <section className="space-y-4" aria-labelledby="closed-beta-summary-heading">
        <h2 id="closed-beta-summary-heading" className="text-lg font-black text-slate-950">{text.summaryHeading}</h2>
        {summaryRecords.length === 0 ? <Alert type="info" showIcon title={text.noAccounts} /> : null}
        <ClosedBetaAccessManagement summaries={summaryRecords} locale={locale} serviceStatusLabels={serviceLabels} updateAction={updateClosedBetaAccessAction} />
      </section>
    </main>
  );
}
