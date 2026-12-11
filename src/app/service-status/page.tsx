import { getLocale, type Locale } from "@/lib/locale";
import { requireTenantReadOnlySession, TenantSessionError } from "@/lib/tenant-session";
import { getTenantServiceStatusLabel, isTenantServiceOperational } from "@/lib/tenant-service";
import { Alert, Button, Card, Statistic } from "antd";

export const dynamic = "force-dynamic";

function copy(locale: Locale) {
  return locale === "zh"
    ? { title: "服务状态", denied: "无法读取该工作区的服务信息。", retained: "登录与既有数据仍会保留；服务恢复前，业务操作和新增邀请不可用。", start: "开始日期", end: "结束日期", remaining: "剩余天数", days: "天", back: "选择其他工作区", open: "进入工作台" }
    : locale === "ko"
      ? { title: "서비스 상태", denied: "이 워크스페이스의 서비스 정보를 읽을 수 없습니다.", retained: "로그인과 기존 데이터는 유지됩니다. 서비스가 복구될 때까지 업무 작업과 새 초대는 사용할 수 없습니다.", start: "시작일", end: "종료일", remaining: "남은 일수", days: "일", back: "다른 워크스페이스 선택", open: "업무 화면 열기" }
      : { title: "サービス状態", denied: "このワークスペースのサービス情報を読み取れません。", retained: "ログインと既存データは保持されます。サービス再開までは業務操作と新規招待を利用できません。", start: "開始日", end: "終了日", remaining: "残日数", days: "日", back: "別のワークスペースを選択", open: "業務画面を開く" };
}

export default async function ServiceStatusPage({ searchParams }: { searchParams?: Promise<{ tenantId?: string }> }) {
  const [locale, params] = await Promise.all([getLocale(), searchParams ?? Promise.resolve<{ tenantId?: string }>({})]);
  const text = copy(locale);
  let session: Awaited<ReturnType<typeof requireTenantReadOnlySession>> | null = null;
  try {
    session = await requireTenantReadOnlySession({ requestedTenantId: params.tenantId });
  } catch (error) {
    if (!(error instanceof TenantSessionError)) throw error;
  }
  if (!session) {
    return <main className="mx-auto max-w-3xl"><Card variant="borderless" className="bd-antd-surface"><Alert type="error" showIcon title={text.title} description={text.denied} action={<Button href="/workspace">{text.back}</Button>} /></Card></main>;
  }
  const state = session.serviceState;
  const operational = isTenantServiceOperational(state);
  return (
      <main className="mx-auto max-w-3xl space-y-6">
        <Card variant="borderless" className="bd-antd-surface" styles={{ body: { padding: 24 } }}>
        <header>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">Broker Desk</p>
          <h1 className="mt-1 text-3xl font-bold text-slate-950">{text.title}</h1>
          <p className="mt-2 text-lg font-bold text-slate-900">{session.tenant.name}</p>
        </header>
        <Alert className="mt-6" type={operational ? "success" : "warning"} showIcon title={<span className="font-black">{getTenantServiceStatusLabel(state.status, locale)}</span>} description={!operational ? text.retained : undefined} />
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <Statistic title={text.start} value={state.serviceStartAt ?? "-"} />
          <Statistic title={text.end} value={state.serviceEndAt ?? "-"} />
          <Statistic title={text.remaining} value={state.remainingDays == null ? "-" : Math.max(0, state.remainingDays)} suffix={state.remainingDays == null ? undefined : text.days} />
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button href="/workspace" size="large">{text.back}</Button>
          {operational ? <Button href="/" type="primary" size="large">{text.open}</Button> : null}
        </div>
        </Card>
      </main>
  );
}
