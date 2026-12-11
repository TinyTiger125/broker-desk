import {
  createTenantAccountAction,
  sendPlatformTenantMemberInvitationAction,
  updateTenantAccountLifecycleAction,
} from "@/app/actions";
import { AntFormSelect } from "@/components/native-form-select";
import { EntryInput, SubmitControl } from "@/components/entry-controls";
import { Alert, Button, Card, Tag } from "antd";
import { InvitationSubmitButton } from "@/components/invitation-submit-button";
import { listPlatformTenantAccounts, type TenantAccountSummary, type TenantInvitationStatus, type TenantStatus } from "@/lib/data";
import { getLocale, type Locale } from "@/lib/locale";
import { INVITATION_DELIVERY_STATE_LABELS } from "@/lib/member-management-copy";
import { PlatformSessionError, requirePlatformOwnerSession } from "@/lib/platform-session";
import { deriveTenantServiceState, getTenantServiceStatusLabel, type TenantServiceStatus } from "@/lib/tenant-service";

export const dynamic = "force-dynamic";

type PlatformAccountsPageProps = {
  searchParams?: Promise<{
    flash?: string;
  }>;
};

const tenantStatuses: TenantStatus[] = ["trial", "active", "pending_activation", "suspended", "cancelled"];

const statusLabels: Record<TenantStatus, Record<Locale, string>> = {
  trial: { ja: "試用中", zh: "试用", ko: "체험" },
  active: { ja: "利用中", zh: "启用", ko: "활성" },
  pending_activation: { ja: "利用開始待ち", zh: "待激活", ko: "활성화 대기" },
  suspended: { ja: "利用停止中", zh: "冻结", ko: "중지" },
  cancelled: { ja: "解約済み", zh: "取消", ko: "취소" },
};

const invitationLabels: Record<TenantInvitationStatus, Record<Locale, string>> = {
  not_sent: { ja: "未送信", zh: "未发送", ko: "미발송" },
  pending: { ja: "招待中", zh: "邀请中", ko: "초대 중" },
  accepted: { ja: "ログイン済み", zh: "已登录", ko: "로그인 완료" },
  revoked: { ja: "取消済み", zh: "已撤销", ko: "취소됨" },
  expired: { ja: "期限切れ", zh: "已过期", ko: "만료됨" },
  failed: { ja: "送信失敗", zh: "发送失败", ko: "전송 실패" },
};

const PLATFORM_ACCOUNT_FLASH_COPY = {
  tenant_created: {
    tone: "success",
    ja: "アカウントを作成しました。",
    zh: "账户已创建。",
    ko: "계정이 생성되었습니다.",
  },
  tenant_updated: {
    tone: "success",
    ja: "アカウントの契約情報を更新しました。",
    zh: "账户订阅信息已更新。",
    ko: "계정 구독 정보가 업데이트되었습니다.",
  },
  invitation_sent: {
    tone: "success",
    ja: "外部認証サービスが招待作成を受け付けました。受信箱への到達は確認されていません。",
    zh: "远端身份服务已受理邀请创建请求，尚未确认收件箱到达。",
    ko: "원격 인증 서비스가 초대 생성 요청을 접수했습니다. 받은편지함 도착은 확인되지 않았습니다.",
  },
  invitation_failed: {
    tone: "error",
    ja: "招待を送信できませんでした。既存のアカウントから再試行してください。",
    zh: "邀请发送失败。请从现有账户重试。",
    ko: "초대를 전송하지 못했습니다. 기존 계정에서 다시 시도해 주세요.",
  },
  invitation_delivery_uncertain: {
    tone: "warning",
    ja: "アカウントは作成済みです。外部認証サービスが招待作成を受け付けた可能性がありますが、結果と受信箱への到達を確認できませんでした。むやみに再送せず、外部認証サービスと既存アカウントの招待状態を先に確認してください。",
    zh: "账户已存在；远端身份服务可能已受理邀请创建，但结果和收件箱到达未能确认。请勿盲目重发，先核对远端身份服务与现有账户的邀请状态。",
    ko: "계정은 이미 존재합니다. 원격 인증 서비스가 초대 생성을 접수했을 수 있지만 결과와 받은편지함 도착을 확인하지 못했습니다. 무작정 다시 보내지 말고 원격 인증 서비스와 기존 계정의 초대 상태를 먼저 확인해 주세요.",
  },
  invitation_delivery_in_progress: {
    tone: "warning",
    ja: "別の招待送信が進行中です。完了するまで再送せず、状態を更新してください。",
    zh: "另一个邀请发送请求正在处理中。请等待状态更新，不要重复发送。",
    ko: "다른 초대 발송이 진행 중입니다. 상태가 갱신될 때까지 다시 보내지 마세요.",
  },
  tenant_created_invitation_failed: {
    tone: "warning",
    ja: "アカウントは作成済みですが、初期オーナーへの招待送信に失敗しました。アカウントを重複作成せず、既存のアカウントから招待を再送してください。",
    zh: "账户已创建，但初始负责人邀请发送失败。请勿重复创建账户，请从现有账户重试邀请。",
    ko: "계정은 생성되었지만 초기 책임자 초대 전송에 실패했습니다. 계정을 중복 생성하지 말고 기존 계정에서 초대를 다시 시도해 주세요.",
  },
} as const;

const PLATFORM_ACCOUNT_FLASH_TONE_CLASSES = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-rose-200 bg-rose-50 text-rose-900",
} as const;

const INVITATION_DELIVERY_RECOVERY_COPY = {
  ja: "外部認証サービスの状態を確認し、必要なら外部認証サービスの招待を手動で取り消してからローカル記録を停止してください。",
  zh: "请先核对远端身份服务；必要时手动撤销远端邀请，再停止本地记录。",
  ko: "먼저 원격 인증 서비스 상태를 확인하고 필요하면 원격 초대를 수동 취소한 뒤 로컬 기록을 중지하세요.",
} as const;

const INVITATION_DELIVERY_IN_PROGRESS_COPY = {
  ja: "完了を待ってください。長時間変わらない場合は外部認証サービスを確認し、ローカル記録を停止してください（外部認証サービスの招待は自動取消されません）。",
  zh: "请先等待完成；若长时间不变，请核对远端身份服务后停止本地记录（不会自动撤销远端邀请）。",
  ko: "완료될 때까지 기다리세요. 오래 변하지 않으면 원격 인증 서비스를 확인한 뒤 로컬 기록을 중지하세요(원격 초대는 자동 취소되지 않음).",
} as const;

type PlatformAccountFlashToken = keyof typeof PLATFORM_ACCOUNT_FLASH_COPY;

function resolvePlatformAccountFlash(token: string | undefined, locale: Locale) {
  if (!token || !Object.prototype.hasOwnProperty.call(PLATFORM_ACCOUNT_FLASH_COPY, token)) {
    return null;
  }
  const entry = PLATFORM_ACCOUNT_FLASH_COPY[token as PlatformAccountFlashToken];
  return {
    message: entry[locale],
    tone: entry.tone,
    className: PLATFORM_ACCOUNT_FLASH_TONE_CLASSES[entry.tone],
  };
}

function copy(locale: Locale) {
  return {
    title: locale === "zh" ? "平台账户生命周期" : locale === "ko" ? "플랫폼 계정 라이프사이클" : "プラットフォームアカウント管理",
    closedBeta: locale === "zh" ? "公测账号" : locale === "ko" ? "클로즈드 베타 계정" : "クローズドベータアカウント",
    subtitle:
      locale === "zh"
        ? "这里开通、冻结、取消地产经纪人或公司组织账户，并控制购买席位数。普通登录用户不能自助注册。"
        : locale === "ko"
          ? "여기에서 개인 중개인 또는 회사 조직 계정을 개설, 중지, 해지하고 구매 좌석 수를 관리합니다. 일반 사용자는 셀프 가입할 수 없습니다."
          : "ここで個人仲介担当者または会社組織のアカウントを開通・停止・解約し、購入席数を管理します。通常ユーザーのセルフサインアップは許可しません。",
    forbidden: locale === "zh" ? "需要平台管理员权限。" : locale === "ko" ? "플랫폼 관리자 권한이 필요합니다." : "プラットフォーム管理者権限が必要です。",
    create: locale === "zh" ? "开通新账户" : locale === "ko" ? "새 계정 개설" : "アカウントの新規作成",
    tenantName: locale === "zh" ? "账户/组织名" : locale === "ko" ? "계정/조직명" : "アカウント/組織名",
    slug: locale === "zh" ? "登录标识 slug，可空" : locale === "ko" ? "로그인 식별자 slug, 선택" : "識別 slug、任意",
    accountType: locale === "zh" ? "账户类型" : locale === "ko" ? "계정 유형" : "アカウント種別",
    individual: locale === "zh" ? "个人经纪人" : locale === "ko" ? "개인 중개인" : "個人仲介担当者",
    company: locale === "zh" ? "公司/组织" : locale === "ko" ? "회사/조직" : "会社/組織",
    status: locale === "zh" ? "状态" : locale === "ko" ? "상태" : "状態",
    purchasedSeats: locale === "zh" ? "购买席位" : locale === "ko" ? "구매 좌석" : "購入席数",
    ownerName: locale === "zh" ? "初始负责人姓名" : locale === "ko" ? "초기 책임자 이름" : "初期オーナー氏名",
    ownerEmail: locale === "zh" ? "初始负责人邮箱" : locale === "ko" ? "초기 책임자 이메일" : "初期オーナーメール",
    submitCreate: locale === "zh" ? "开通账户" : locale === "ko" ? "계정 개설" : "アカウントを作成",
    accounts: locale === "zh" ? "已售账户" : locale === "ko" ? "판매 계정" : "販売済みアカウント",
    seats: locale === "zh" ? "席位" : locale === "ko" ? "좌석" : "席数",
    used: locale === "zh" ? "已用" : locale === "ko" ? "사용" : "使用中",
    invited: locale === "zh" ? "邀请中" : locale === "ko" ? "초대 중" : "招待中",
    available: locale === "zh" ? "剩余" : locale === "ko" ? "잔여" : "残",
    suspendedSeats: locale === "zh" ? "暂停成员" : locale === "ko" ? "중지 멤버" : "停止メンバー",
    serviceStart: locale === "zh" ? "服务开始" : locale === "ko" ? "서비스 시작" : "サービス開始",
    serviceEnd: locale === "zh" ? "服务结束" : locale === "ko" ? "서비스 종료" : "サービス終了",
    remaining: locale === "zh" ? "剩余天数" : locale === "ko" ? "남은 일수" : "残日数",
    owner: locale === "zh" ? "负责人" : locale === "ko" ? "책임자" : "オーナー",
    bound: locale === "zh" ? "已绑定" : locale === "ko" ? "연동됨" : "外部ID連携済み",
    unbound: locale === "zh" ? "未绑定" : locale === "ko" ? "미연동" : "外部ID未連携",
    sendInvite: locale === "zh" ? "发送邀请" : locale === "ko" ? "초대 보내기" : "招待送信",
    sendingInvite: locale === "zh" ? "发送中…" : locale === "ko" ? "전송 중…" : "送信中…",
    update: locale === "zh" ? "保存生命周期" : locale === "ko" ? "라이프사이클 저장" : "契約状態を保存",
  };
}

function statusTone(status: TenantServiceStatus) {
  if (status === "active") return "green";
  if (status === "expiring" || status === "pending" || status === "suspended") return "gold";
  if (status === "expired" || status === "cancelled") return "red";
  return "default";
}

function seatTone(account: TenantAccountSummary) {
  if (account.availableSeatCount < 0) return "text-rose-700";
  if (account.availableSeatCount === 0) return "text-amber-700";
  return "text-emerald-700";
}

function invitationTone(status: TenantInvitationStatus) {
  if (status === "accepted") return "green";
  if (status === "pending") return "blue";
  if (status === "failed" || status === "expired") return "red";
  if (status === "revoked") return "default";
  return "gold";
}

export default async function PlatformAccountsPage({ searchParams }: PlatformAccountsPageProps) {
  const locale = await getLocale();
  const params = searchParams ? await searchParams : undefined;
  const ui = copy(locale);
  const flashMessage = resolvePlatformAccountFlash(params?.flash, locale);

  let platformUserName = "";
  try {
    const session = await requirePlatformOwnerSession();
    platformUserName = session.user.name;
  } catch (error) {
    if (error instanceof PlatformSessionError) {
      return (
        <Card className="mx-auto max-w-3xl">
          <Alert type="error" showIcon title={ui.title} description={ui.forbidden} />
        </Card>
      );
    }
    throw error;
  }

  const accounts = await listPlatformTenantAccounts();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">PlatformOwner / {platformUserName}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{ui.title}</h1>
          <p className="mt-1 max-w-4xl text-sm text-slate-600">{ui.subtitle}</p>
        </div>
        <Button href="/platform/closed-beta">{ui.closedBeta}</Button>
      </header>

      {flashMessage ? (
        <Alert
          type={flashMessage.tone === "error" ? "error" : flashMessage.tone}
          showIcon
          role={flashMessage.tone === "error" ? "alert" : "status"}
          aria-live={flashMessage.tone === "error" ? "assertive" : "polite"}
          title={flashMessage.message}
        />
      ) : null}

      <Card title={ui.create}>
        <form action={createTenantAccountAction} className="grid gap-3 lg:grid-cols-6">
          <EntryInput name="name" required placeholder={ui.tenantName} aria-label={ui.tenantName} />
          <EntryInput name="slug" placeholder={ui.slug} aria-label={ui.slug} />
          <AntFormSelect name="accountType" defaultValue="company" aria-label={ui.accountType} options={[{ value: "individual", label: ui.individual }, { value: "company", label: ui.company }]} />
          <AntFormSelect name="status" defaultValue="trial" aria-label={ui.status} options={tenantStatuses.map((status) => ({ value: status, label: statusLabels[status][locale] }))} />
          <EntryInput
            name="purchasedSeatCount"
            type="number"
            min={1}
            step={1}
            defaultValue={1}
            aria-label={ui.purchasedSeats}
          />
          <EntryInput name="serviceStartAt" type="date" aria-label={ui.serviceStart} />
          <EntryInput name="serviceEndAt" type="date" aria-label={ui.serviceEnd} />
          <EntryInput name="ownerName" placeholder={ui.ownerName} aria-label={ui.ownerName} />
          <EntryInput name="ownerEmail" required type="email" placeholder={ui.ownerEmail} aria-label={ui.ownerEmail} />
          <SubmitControl type="submit" className="lg:col-span-2">{ui.submitCreate}</SubmitControl>
        </form>
      </Card>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="hidden grid-cols-[1.5fr_0.8fr_1fr_1fr_1.5fr] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-black uppercase tracking-wider text-slate-500 lg:grid">
          <span>{ui.accounts}</span>
          <span>{ui.accountType}</span>
          <span>{ui.status}</span>
          <span>{ui.seats}</span>
          <span>{ui.update}</span>
        </div>
        <div className="divide-y divide-slate-100">
          {accounts.map((account) => (
            <div key={account.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[1.5fr_0.8fr_1fr_1fr_1.5fr] lg:items-center">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">{account.name}</p>
                <p className="truncate text-xs text-slate-500">{account.slug} / {account.id}</p>
                <div className="mt-2 space-y-1">
                  {account.ownerMembers.map((owner) => (
                    <div key={owner.id} className="min-w-0 rounded-md bg-slate-50 px-2 py-1">
                      <p className="truncate text-xs font-bold text-slate-700">{ui.owner}: {owner.user.email}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Tag color={invitationTone(owner.invitationStatus)}>
                          {invitationLabels[owner.invitationStatus][locale]}
                        </Tag>
                        <Tag color={owner.isBoundToExternalAuth ? "green" : "default"}>
                          {owner.isBoundToExternalAuth ? ui.bound : ui.unbound}
                        </Tag>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="lg:hidden text-xs font-semibold text-slate-500">{ui.accountType}</div>
              <span className="text-sm font-semibold text-slate-700">
                {account.accountType === "company" ? ui.company : ui.individual}
              </span>
              <div className="lg:hidden text-xs font-semibold text-slate-500">{ui.status}</div>
              <div className="space-y-2">
                <Tag color={statusTone(deriveTenantServiceState(account).status)}>
                  {getTenantServiceStatusLabel(deriveTenantServiceState(account).status, locale)}
                </Tag>
                <p className="text-xs leading-5 text-slate-500">{ui.serviceStart}: {account.serviceStartAt ?? "-"}<br />{ui.serviceEnd}: {account.serviceEndAt ?? "-"}<br />{ui.remaining}: {deriveTenantServiceState(account).remainingDays == null ? "-" : Math.max(0, deriveTenantServiceState(account).remainingDays!)}</p>
              </div>
              <div className="lg:hidden text-xs font-semibold text-slate-500">{ui.seats}</div>
              <div className="text-xs font-semibold text-slate-600">
                <p>{ui.used} {account.usedSeatCount} / {account.purchasedSeatCount}</p>
                <p>{ui.invited} {account.invitedSeatCount}</p>
                <p>{ui.suspendedSeats} {account.suspendedSeatCount}</p>
                <p className={seatTone(account)}>{ui.available} {account.availableSeatCount}</p>
              </div>
              <div className="space-y-2">
                <div className="lg:hidden text-xs font-semibold text-slate-500">{ui.update}</div>
                <form action={updateTenantAccountLifecycleAction} className="grid gap-2 sm:grid-cols-2">
                  <input type="hidden" name="tenantId" value={account.id} />
                  <AntFormSelect name="status" defaultValue={account.status} aria-label={ui.status} options={tenantStatuses.map((status) => ({ value: status, label: statusLabels[status][locale] }))} />
                  <EntryInput
                    name="purchasedSeatCount"
                    type="number"
                    min={1}
                    step={1}
                    defaultValue={account.purchasedSeatCount}
                    aria-label={ui.purchasedSeats}
                  />
                  <EntryInput name="serviceStartAt" type="date" defaultValue={account.serviceStartAt} aria-label={ui.serviceStart} />
                  <EntryInput name="serviceEndAt" type="date" defaultValue={account.serviceEndAt} aria-label={ui.serviceEnd} />
                  <SubmitControl type="submit">{ui.update}</SubmitControl>
                </form>
                {account.ownerMembers.map((owner) => (
                  <div key={owner.id} className="flex flex-col items-end gap-1">
                    <div className="flex items-center justify-end gap-2">
                      <Tag color={owner.invitationDeliveryState === "unknown" ? "gold" : owner.invitationDeliveryState === "sending" ? "blue" : "default"}>
                        {INVITATION_DELIVERY_STATE_LABELS[owner.invitationDeliveryState ?? "ready"][locale]}
                      </Tag>
                      {owner.invitationDeliveryState === "sending" || owner.invitationDeliveryState === "unknown" ? null : (
                        <form action={sendPlatformTenantMemberInvitationAction}>
                          <input type="hidden" name="tenantId" value={account.id} />
                          <input type="hidden" name="membershipId" value={owner.id} />
                          <InvitationSubmitButton label={ui.sendInvite} pendingLabel={ui.sendingInvite} className="rounded-lg px-3 py-2 text-xs font-bold disabled:cursor-wait disabled:opacity-60" />
                        </form>
                      )}
                    </div>
                    {owner.invitationDeliveryState === "unknown" ? <span className="max-w-xs text-right text-[11px] font-semibold text-amber-800">{INVITATION_DELIVERY_RECOVERY_COPY[locale]}</span> : owner.invitationDeliveryState === "sending" ? <span className="max-w-xs text-right text-[11px] font-semibold text-blue-800">{INVITATION_DELIVERY_IN_PROGRESS_COPY[locale]}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
