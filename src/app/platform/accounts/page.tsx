import {
  createTenantAccountAction,
  setCalendarModuleStateAction,
  sendPlatformTenantMemberInvitationAction,
  updateTenantAccountLifecycleAction,
} from "@/app/actions";
import { AntFormSelect } from "@/components/native-form-select";
import { EntryInput, SubmitControl } from "@/components/entry-controls";
import { Alert, Card } from "antd";
import { PlatformAccountOperations } from "@/components/platform-account-operations";
import type { PlatformAccountCalendarModule, PlatformAccountMember, PlatformAccountRecord } from "@/components/platform-account-query";
import { listPlatformDirectory, listPlatformTenantAccounts, type TenantStatus } from "@/lib/data";
import { getCalendarModuleDisableSummary, getCalendarModuleState } from "@/lib/calendar/module-state";
import { getLocale, type Locale } from "@/lib/locale";
import { PlatformSessionError, requirePlatformOwnerSession } from "@/lib/platform-session";
import { customerKinds } from "@/lib/platform-operations";
import { deriveTenantServiceState, getTenantServiceStatusLabel, getTokyoCalendarDate } from "@/lib/tenant-service";

export const dynamic = "force-dynamic";

type PlatformAccountsPageProps = {
  searchParams?: Promise<{
    flash?: string;
    customerKind?: string;
    accountStatus?: string;
    serviceStatus?: string;
    memberStatus?: string;
    seatStatus?: string;
    quickFilter?: string;
    sort?: string;
    page?: string;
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
  tenant_update_conflict: {
    tone: "error",
    ja: "別の更新が先に保存されました。最新の一覧を開き直してから、必要な変更を入力し直してください。",
    zh: "其他更新已先保存。请重新打开最新列表，再重新输入需要保存的变更。",
    ko: "다른 변경 사항이 먼저 저장되었습니다. 최신 목록을 다시 연 다음 필요한 변경을 다시 입력해 주세요.",
  },
  tenant_validation_failed: {
    tone: "error",
    ja: "入力内容を確認してください。種別・状態・日付・席数の値を正しく入力してから再試行してください。",
    zh: "请检查输入内容，确认类型、状态、日期和席位数正确后重试。",
    ko: "입력 내용을 확인하세요. 유형·상태·날짜·좌석 수를 올바르게 입력한 뒤 다시 시도해 주세요.",
  },
  tenant_create_required: {
    tone: "error",
    ja: "アカウント名と初期オーナーのメールアドレスを入力してください。",
    zh: "请输入账户名称和初始负责人邮箱。",
    ko: "계정 이름과 초기 책임자 이메일을 입력해 주세요.",
  },
  tenant_service_dates_invalid: {
    tone: "error",
    ja: "サービス開始日と終了日を確認してください。終了日は開始日より前にできません。",
    zh: "请检查服务开始和结束日期，结束日期不能早于开始日期。",
    ko: "서비스 시작일과 종료일을 확인하세요. 종료일은 시작일보다 빠를 수 없습니다.",
  },
  tenant_seat_limit: {
    tone: "error",
    ja: "購入席数を確認してください。現在使用中の席数より少なくできません。",
    zh: "请检查购买席位数，不能低于当前已使用席位数。",
    ko: "구매 좌석 수를 확인하세요. 현재 사용 중인 좌석 수보다 적게 설정할 수 없습니다.",
  },
  tenant_duplicate: {
    tone: "error",
    ja: "同じアカウント情報の処理が重複しました。既存のアカウント一覧を確認し、必要なら既存アカウントから再試行してください。",
    zh: "检测到重复开户请求。请先确认现有账户列表，必要时从现有账户继续操作。",
    ko: "중복 계정 처리 요청입니다. 기존 계정 목록을 확인하고 필요하면 기존 계정에서 다시 시도해 주세요.",
  },
  tenant_not_found: {
    tone: "error",
    ja: "対象アカウントが見つかりません。一覧を更新してから再試行してください。",
    zh: "找不到目标账户。请刷新列表后重试。",
    ko: "대상 계정을 찾을 수 없습니다. 목록을 새로 고친 뒤 다시 시도해 주세요.",
  },
} as const;

const PLATFORM_ACCOUNT_FLASH_TONE_CLASSES = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-rose-200 bg-rose-50 text-rose-900",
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
    title: locale === "zh" ? "机构与账号" : locale === "ko" ? "기관 및 계정" : "プラットフォームアカウント管理",
    subtitle:
      locale === "zh"
        ? "这里开通、冻结、取消地产经纪人或公司组织账户，并控制购买席位数。普通登录用户不能自助注册。"
        : locale === "ko"
          ? "여기에서 개인 중개인 또는 회사 조직 계정을 개설, 중지, 해지하고 구매 좌석 수를 관리합니다. 일반 사용자는 셀프 가입할 수 없습니다."
          : "ここで個人仲介担当者または会社組織のアカウントを開通・停止・解約し、購入席数を管理します。通常ユーザーのセルフサインアップは許可しません。",
    forbidden: locale === "zh" ? "需要平台管理员权限。" : locale === "ko" ? "플랫폼 관리자 권한이 필요합니다." : "プラットフォーム管理者権限が必要です。",
    create: locale === "zh" ? "开通新账户" : locale === "ko" ? "새 계정 개설" : "アカウントの新規作成",
    tenantName: locale === "zh" ? "账户/组织名" : locale === "ko" ? "계정/조직명" : "アカウント/組織名",
    slug: locale === "zh" ? "登录标识（选填）" : locale === "ko" ? "로그인 식별자 slug, 선택" : "識別 slug、任意",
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
    customerKind: locale === "zh" ? "客户类型" : locale === "ko" ? "고객 유형" : "顧客種別",
    standard: locale === "zh" ? "正式" : locale === "ko" ? "정식" : "正式",
    trial: locale === "zh" ? "试用" : locale === "ko" ? "체험" : "試用",
    internal: locale === "zh" ? "内部" : locale === "ko" ? "내부" : "内部",
    unclassified: locale === "zh" ? "待分类" : locale === "ko" ? "미분류" : "未分類",
    operationsNote: locale === "zh" ? "平台私有备注" : locale === "ko" ? "플랫폼 비공개 메모" : "プラットフォーム非公開メモ",
  };
}

async function readCalendarModuleForAccount(tenantId: string): Promise<PlatformAccountCalendarModule> {
  const unavailable: PlatformAccountCalendarModule = {
    tenantId,
    module: "calendar",
    enabled: false,
    version: 0,
    updatedAt: "",
    updatedBy: null,
    disableSummary: null,
    readStatus: "unavailable",
  };
  try {
    const [state, summary] = await Promise.all([
      getCalendarModuleState(tenantId),
      getCalendarModuleDisableSummary(tenantId),
    ]);
    return {
      tenantId: state.tenantId,
      module: "calendar",
      enabled: state.enabled,
      version: state.version,
      updatedAt: state.updatedAt,
      updatedBy: state.updatedBy,
      disableSummary: {
        activeAppointmentCount: summary.activeAppointmentCount,
        pendingResultCount: summary.pendingResultCount,
        scheduledReminderCount: summary.scheduledReminderCount,
      },
      readStatus: "ready",
    };
  } catch {
    return unavailable;
  }
}

export default async function PlatformAccountsPage({ searchParams }: PlatformAccountsPageProps) {
  const locale = await getLocale();
  const params = searchParams ? await searchParams : undefined;
  const ui = copy(locale);
  const flashMessage = resolvePlatformAccountFlash(params?.flash, locale);


  let session;
  try {
    session = await requirePlatformOwnerSession();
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

  const [accounts, directory] = await Promise.all([
    listPlatformTenantAccounts(),
    listPlatformDirectory(session.user.id),
  ]);
  const calendarModules = await Promise.all(accounts.map((account) => readCalendarModuleForAccount(account.id)));
  const calendarModuleByTenantId = new Map(calendarModules.map((module) => [module.tenantId, module]));
  const directoryById = new Map(directory.map((record) => [record.id, record]));
  const platformAccounts: PlatformAccountRecord[] = accounts.map((account) => {
    const serviceState = deriveTenantServiceState(account);
    const directoryRecord = directoryById.get(account.id);
    const fallbackMembers: PlatformAccountMember[] = account.ownerMembers.map((member) => ({
      id: member.id,
      name: member.user.name,
      email: member.user.email,
      role: member.role,
      status: member.status,
      invitationStatus: member.invitationStatus,
      invitationDeliveryState: member.invitationDeliveryState ?? "ready",
      isBoundToExternalAuth: member.isBoundToExternalAuth,
      invitationExpiresAt: member.invitationExpiresAt?.toISOString() ?? null,
      lastLoginAt: null,
    }));
    const members: PlatformAccountMember[] = directoryRecord?.members ?? fallbackMembers;
    const ownerMembers = members.filter((member) => member.role === "tenant_owner");
    const recentLoginAt = members
      .filter((member) => member.status === "active" && member.lastLoginAt)
      .map((member) => member.lastLoginAt as string)
      .sort()
      .at(-1) ?? null;
    return {
      id: account.id,
      name: account.name,
      slug: account.slug,
      accountType: account.accountType,
      status: account.status,
      customerKind: directoryRecord?.customerKind ?? (account.status === "trial" ? "trial" : "unclassified"),
      operationsNote: directoryRecord?.operationsNote ?? "",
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
      members,
      ownerMembers: ownerMembers.length > 0 ? ownerMembers : members,
      history: directoryRecord?.history ?? [],
      recentLoginAt,
      calendarModule: calendarModuleByTenantId.get(account.id) ?? {
        tenantId: account.id,
        module: "calendar",
        enabled: false,
        version: 0,
        updatedAt: "",
        updatedBy: null,
        disableSummary: null,
        readStatus: "unavailable",
      },
    };
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 basis-[18rem] text-2xl font-bold tracking-tight text-slate-950">{ui.title}</h1>

        <details className="group w-full shrink-0 lg:contents">
          <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0046ad]">
            <span aria-hidden="true" className="group-open:rotate-45">＋</span>
            {ui.create}
          </summary>
          <div className="mt-3 w-full min-w-0 flex-none rounded-lg border border-slate-200 bg-white px-4 py-4">
            <form action={createTenantAccountAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <EntryInput name="name" required placeholder={ui.tenantName} aria-label={ui.tenantName} />
              <EntryInput name="slug" placeholder={ui.slug} aria-label={ui.slug} />
              <AntFormSelect name="accountType" defaultValue="company" aria-label={ui.accountType} options={[{ value: "individual", label: ui.individual }, { value: "company", label: ui.company }]} />
              <label className="grid gap-1 text-sm font-semibold text-slate-700">
                <span>{ui.customerKind}</span>
                <AntFormSelect
                  name="customerKind"
                  defaultValue="trial"
                  aria-label={ui.customerKind}
                  options={customerKinds.map((kind) => ({ value: kind, label: ui[kind] }))}
                />
              </label>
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
              <label className="grid gap-1 text-sm font-semibold text-slate-700 sm:col-span-2 lg:col-span-4">
                <span>{ui.operationsNote}</span>
                <textarea name="operationsNote" rows={2} maxLength={1000} className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]" />
              </label>
              <SubmitControl type="submit" className="sm:col-span-2 lg:col-span-2">{ui.submitCreate}</SubmitControl>
            </form>
          </div>
        </details>
      </div>

      {flashMessage ? (
        <Alert
          type={flashMessage.tone === "error" ? "error" : flashMessage.tone}
          showIcon
          role={flashMessage.tone === "error" ? "alert" : "status"}
          aria-live={flashMessage.tone === "error" ? "assertive" : "polite"}
          title={flashMessage.message}
        />
      ) : null}

      <PlatformAccountOperations
        accounts={platformAccounts}
        locale={locale}
        today={getTokyoCalendarDate()}
        initialFilters={{
          customerKind: params?.customerKind,
          accountStatus: params?.accountStatus,
          serviceStatus: params?.serviceStatus,
          memberStatus: params?.memberStatus,
          seatStatus: params?.seatStatus,
          quickFilter: params?.quickFilter,
          sort: params?.sort,
          page: params?.page,
        }}
        updateAction={updateTenantAccountLifecycleAction}
        sendInvitationAction={sendPlatformTenantMemberInvitationAction}
        calendarModuleAction={setCalendarModuleStateAction}
      />
    </div>
  );
}
