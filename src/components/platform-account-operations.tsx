"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from "react";
import { Tag } from "antd";
import type { PlatformAccountUpdateActionState } from "@/app/actions";
import { FocusDialog } from "@/components/case-association-draft";
import { InvitationSubmitButton } from "@/components/invitation-submit-button";
import { Button } from "@/components/ui-foundation";
import { ListReportShell, StateSurface } from "@/components/layout-system";
import type { TenantMembershipStatus, TenantStatus } from "@/lib/data.memory";
import type { Locale } from "@/lib/locale";
import type { CustomerKind } from "@/lib/platform-operations";
import type { TenantServiceStatus } from "@/lib/tenant-service";
import {
  getPlatformAccountPage,
  getPlatformAccountQuickCounts,
  type PlatformAccountFilters,
  type PlatformAccountCalendarModule,
  type PlatformAccountMember,
  type PlatformAccountQuickFilter,
  type PlatformAccountRecord,
  type PlatformAccountSeatFilter,
  type PlatformAccountSort,
} from "@/components/platform-account-query";

type ServerAction = (formData: FormData) => void | Promise<void>;
type UpdateServerAction = (previousState: PlatformAccountUpdateActionState, formData: FormData) => Promise<PlatformAccountUpdateActionState>;
type CalendarModuleActionInput = {
  tenantId: string;
  action: "enable" | "disable";
  expectedVersion: number;
};
type CalendarModuleActionResponse =
  | {
      ok: true;
      state: Pick<PlatformAccountCalendarModule, "tenantId" | "module" | "enabled" | "version" | "updatedAt" | "updatedBy">;
      summary?: PlatformAccountCalendarModule["disableSummary"];
    }
  | { ok: false; code: "calendar_module_forbidden" | "calendar_module_not_found" | "calendar_module_conflict" | "calendar_module_invalid" | "calendar_module_unavailable"; error: string };
type CalendarModuleAction = (input: CalendarModuleActionInput) => Promise<CalendarModuleActionResponse>;
type InitialFilters = Partial<Record<keyof PlatformAccountFilters, string>>;

const noHydrationSubscription = () => () => {};
const clientInteractiveSnapshot = () => true;
const serverInteractiveSnapshot = () => false;

type Props = {
  accounts: PlatformAccountRecord[];
  locale: Locale;
  today: string;
  initialFilters?: InitialFilters;
  updateAction: UpdateServerAction;
  sendInvitationAction: ServerAction;
  calendarModuleAction: CalendarModuleAction;
};

const PAGE_SIZE = 20;
const customerKinds: CustomerKind[] = ["standard", "trial", "internal", "unclassified"];
const accountStatuses: TenantStatus[] = ["trial", "active", "pending_activation", "suspended", "cancelled"];
const serviceStatuses: TenantServiceStatus[] = ["pending", "active", "expiring", "expired", "suspended", "cancelled"];
const memberStatuses: TenantMembershipStatus[] = ["active", "invited", "suspended", "removed"];
const quickFilters: PlatformAccountQuickFilter[] = ["all", "service", "trial", "expiring_7", "expired", "today", "pending_owner"];
const sorts: PlatformAccountSort[] = ["updated_desc", "name_asc", "service_end_asc", "service_end_desc", "seat_usage_desc"];

const copy = {
  zh: {
    report: "客户运营目录", search: "检索在册成员", searchPlaceholder: "姓名、邮箱、机构、机构编号或登录标识",
    customerKind: "客户类型", accountStatus: "账号状态", serviceStatus: "服务状态", memberStatus: "成员状态", seatStatus: "席位", sort: "排序", all: "全部", moreFilters: "更多筛选", lessFilters: "收起筛选",
    availableSeats: "有剩余席位", fullSeats: "席位已满", nameAsc: "机构名 A–Z", serviceEndSoon: "到期日由近到远", serviceEndLate: "到期日由远到近", seatUsage: "席位使用率由高到低", recentlyUpdated: "最近更新",
    resultCount: (count: number) => count + " 家匹配", total: "全部机构", service: "服务中", trial: "试用中", expiring7: "7天内到期", expired: "已过期", dueToday: "今日到期", pendingOwner: "待激活负责人",
    allDetail: "包含内部与待分类", serviceDetail: "正式 + 试用；未过期（含临近到期）", trialDetail: "试用客户且服务未过期", expiring7Detail: "正式 + 试用；含今天", expiredDetail: "正式 + 试用",
    dueTodayReminder: (count: number) => "今日到期 " + count + " 家", pendingOwnerReminder: (count: number) => "待激活负责人 " + count + " 家",
    pageCount: (page: number, total: number) => "第 " + page + " / " + total + " 页", previous: "上一页", next: "下一页", clear: "清除筛选", open: "查看详情", loadingDetails: "加载中…", close: "关闭详情", detail: "机构详情",
    accountId: "机构编号", slug: "登录标识", accountType: "账号形态", individual: "个人经纪人", company: "公司/组织", servicePeriod: "服务期", serviceStart: "开始", serviceEnd: "结束", remaining: "剩余天数", noServicePeriod: "未设期限", notSet: "未设置", updatedAt: "最近更新（东京）", tokyoTime: "东京时间",
    seats: "席位", used: "已用", invited: "邀请中", suspended: "已暂停", available: "剩余", seatAvailable: "可用", seatFull: "已满", owner: "负责人", noOwner: "暂无负责人", members: "成员名册", recentLogin: "最近登录（东京）",
    operationsNote: "平台私有备注", noNote: "未填写", noLoginData: "无可用登录来源", bound: "已绑定外部身份", unbound: "尚未绑定外部身份", resendInvite: "重发邀请", sendingInvite: "发送中…", noMatches: "没有符合当前筛选的机构。",
    accountAndService: "账号与服务", save: "保存变更", renewal: "续期", renewalHint: "从东京日期的今天、原到期日、服务开始日中最晚者起算；月末按目标月份截短。",
    calendar: "业务日历", calendarEnabled: "启用", calendarDisabled: "停用", calendarUnavailable: "状态暂不可用", disableCalendar: "停用业务日历", enableCalendar: "启用业务日历", calendarStatusHint: "按机构控制日历入口和服务；预约、关联、历史与审计记录会保留。", calendarDisableTitle: "确认停用业务日历", calendarDisableImpact: "停用后，该机构首页和导航中的日历入口，以及客户、物件、案件详情里的日历入口会隐藏；客户、物件、案件等其他业务仍可继续使用。日历读取、写入、AI 与提醒处理会被服务端拒绝。记录不会删除，重新启用后仍可见。", activeAppointments: "未完成预约", pendingResults: "待登记结果", scheduledReminders: "已计划提醒", calendarCancel: "取消", calendarConfirmDisable: "确认停用", calendarConfirmEnable: "确认启用", calendarEnableSuccess: "业务日历已启用。", calendarDisableSuccess: "业务日历已停用；既有记录已保留。", calendarActionFailed: "业务日历状态未更新。请刷新后重试。", calendarConflict: "业务日历状态已被其他操作更新。请刷新后重试。", calendarUnavailableHint: "未能确认当前状态，已禁止变更，避免把故障当作默认启用。",
    monthChoice: (months: number) => "加 " + months + " 个月", preview: "预览", renewalPreview: (date: string) => "续期后服务结束日：" + date,
    lifecycleWarning: "冻结或注销会改变账号可用性；下调席位不得低于当前已用席位。提交前请确认。",
    confirmLifecycle: (status: string) => "确定将账号状态改为“" + status + "”吗？这会改变机构的可用性。", history: "最近服务记录", noHistory: "暂无可显示的服务记录。",
    roleOwner: "负责人", roleMember: "成员",
    customerKindLabels: { standard: "正式", trial: "试用", internal: "内部", unclassified: "待分类" },
    accountStatusLabels: { trial: "试用", active: "启用", pending_activation: "待激活", suspended: "冻结", cancelled: "注销" },
    serviceStatusLabels: { pending: "待开始", active: "服务中", expiring: "临近到期", expired: "已过期", suspended: "已暂停", cancelled: "已注销" },
    memberStatusLabels: { active: "在用", invited: "待激活", suspended: "已暂停", removed: "已移除" },
    invitationLabels: { not_sent: "未发送", pending: "邀请中", accepted: "已接受邀请", revoked: "已撤销", expired: "已过期", failed: "发送失败" },
    deliveryLabels: { ready: "可操作", sending: "处理中", unknown: "结果未知", provider_accepted: "远端已受理" },
    sameAsCustomerKind: "同客户类型", unknownStatus: "未知状态", unknownInvitation: "未知邀请状态", unknownDelivery: "未知投递状态",
    roleLabels: { tenant_owner: "负责人", company_owner: "公司负责人", manager: "管理者", broker: "经纪人", reviewer: "复核员", data_operator: "资料操作员", tenant_admin: "成员", ordinary_member: "成员" },
    detailSections: { overview: "基本信息", members: "成员", service: "续期与席位", history: "服务记录" },
    historyActionLabels: { tenant_account_created: "创建账户", tenant_subscription_updated: "更新服务与席位", tenant_operations_updated: "更新运营信息" }, unknownHistoryAction: "服务记录",
    mutationErrors: { tenant_update_conflict: "其他更新已先保存。当前草稿仍保留；请复制提示，确认后重新加载最新数据，再重新输入需要保存的变更。", tenant_validation_failed: "请检查当前输入。当前草稿仍保留；修正后可以再次保存。", tenant_create_required: "请补全账户创建必填项。", tenant_service_dates_invalid: "请检查服务开始和结束日期。当前草稿仍保留；结束日期不能早于开始日期。", tenant_seat_limit: "请检查购买席位数。当前草稿仍保留；不能低于当前已用席位。", tenant_duplicate: "检测到重复处理。当前草稿仍保留；请先确认现有账户，再决定是否重试。", tenant_not_found: "找不到目标账户。当前草稿仍保留；请确认后重新加载最新数据。" }, copyPrompt: "复制提示", copied: "已复制", copyFailed: "复制失败，请手动复制提示。", reloadLatest: "确认后重新加载最新数据", reloadConfirm: "将放弃当前抽屉草稿并重新读取最新账户数据。确定继续吗？", saving: "保存中…",
  },
  ja: {
    report: "顧客運用一覧", search: "在籍メンバーを検索", searchPlaceholder: "氏名、メール、組織名、組織 ID または slug",
    customerKind: "顧客種別", accountStatus: "アカウント状態", serviceStatus: "サービス状態", memberStatus: "メンバー状態", seatStatus: "席数", sort: "並び順", all: "すべて", moreFilters: "その他の条件", lessFilters: "条件を閉じる",
    availableSeats: "空きあり", fullSeats: "空きなし", nameAsc: "組織名順", serviceEndSoon: "終了日が近い順", serviceEndLate: "終了日が遠い順", seatUsage: "席数使用率が高い順", recentlyUpdated: "更新が新しい順",
    resultCount: (count: number) => count + " 件", total: "全組織", service: "利用中", trial: "試用中", expiring7: "7日以内に終了", expired: "期間終了", dueToday: "本日終了", pendingOwner: "オーナー有効化待ち",
    allDetail: "内部・未分類を含む", serviceDetail: "正式 + 試用；期間内（終了間近を含む）", trialDetail: "試用顧客かつ期間内", expiring7Detail: "正式 + 試用；本日を含む", expiredDetail: "正式 + 試用",
    dueTodayReminder: (count: number) => "本日終了 " + count + " 件", pendingOwnerReminder: (count: number) => "オーナー有効化待ち " + count + " 件",
    pageCount: (page: number, total: number) => page + " / " + total + " ページ", previous: "前へ", next: "次へ", clear: "条件をクリア", open: "詳細を開く", loadingDetails: "読み込み中…", close: "詳細を閉じる", detail: "組織詳細",
    accountId: "組織 ID", slug: "slug", accountType: "アカウント形態", individual: "個人仲介担当者", company: "会社・組織", servicePeriod: "サービス期間", serviceStart: "開始", serviceEnd: "終了", remaining: "残日数", noServicePeriod: "期間未設定", notSet: "未設定", updatedAt: "最終更新（東京）", tokyoTime: "東京時間",
    seats: "席数", used: "使用中", invited: "招待中", suspended: "停止中", available: "残り", seatAvailable: "空き", seatFull: "満席", owner: "オーナー", noOwner: "オーナーなし", members: "メンバー名簿", recentLogin: "最終ログイン（東京）",
    operationsNote: "プラットフォーム非公開メモ", noNote: "未入力", noLoginData: "利用可能なログイン情報なし", bound: "外部 ID 連携済み", unbound: "外部 ID 未連携", resendInvite: "招待を再送", sendingInvite: "送信中…", noMatches: "条件に一致する組織はありません。",
    accountAndService: "アカウントとサービス", save: "変更を保存", renewal: "更新", renewalHint: "東京の日付で、今日・元の終了日・開始日のうち最も遅い日を基準にします。月末は対象月に合わせて短縮します。",
    calendar: "業務カレンダー", calendarEnabled: "有効", calendarDisabled: "停止", calendarUnavailable: "状態を確認できません", disableCalendar: "業務カレンダーを停止", enableCalendar: "業務カレンダーを再開", calendarStatusHint: "組織単位でカレンダーの入口とサービスを制御します。予定・関連・履歴・監査記録は保持されます。", calendarDisableTitle: "業務カレンダーを停止しますか", calendarDisableImpact: "停止すると、この組織のホームとナビゲーションにあるカレンダー入口、および顧客・物件・案件の詳細にあるカレンダー入口が隠れます。顧客・物件・案件など、その他の業務は引き続き利用できます。カレンダーの読取・書込・AI・通知処理はサーバーで拒否されます。記録は削除されず、再開後に表示できます。", activeAppointments: "未完了の予定", pendingResults: "未入力の結果", scheduledReminders: "予定済み通知", calendarCancel: "キャンセル", calendarConfirmDisable: "停止を確定", calendarConfirmEnable: "再開を確定", calendarEnableSuccess: "業務カレンダーを再開しました。", calendarDisableSuccess: "業務カレンダーを停止しました。既存の記録は保持されています。", calendarActionFailed: "業務カレンダーの状態を更新できませんでした。再読み込みして再試行してください。", calendarConflict: "業務カレンダーの状態が別の操作で更新されました。再読み込みして再試行してください。", calendarUnavailableHint: "現在の状態を確認できないため、誤って有効化しないよう変更を停止しています。",
    monthChoice: (months: number) => months + "か月延長", preview: "プレビュー", renewalPreview: (date: string) => "更新後の終了日：" + date,
    lifecycleWarning: "停止または解約は利用可否を変更します。席数は使用中の数を下回れません。送信前に確認してください。",
    confirmLifecycle: (status: string) => "アカウント状態を「" + status + "」に変更しますか。組織の利用可否が変わります。", history: "最近のサービス記録", noHistory: "表示できるサービス記録はありません。",
    roleOwner: "オーナー", roleMember: "メンバー",
    customerKindLabels: { standard: "正式", trial: "試用", internal: "内部", unclassified: "未分類" },
    accountStatusLabels: { trial: "試用中", active: "利用中", pending_activation: "利用開始待ち", suspended: "停止中", cancelled: "解約済み" },
    serviceStatusLabels: { pending: "開始前", active: "利用中", expiring: "終了間近", expired: "期間終了", suspended: "停止中", cancelled: "解約済み" },
    memberStatusLabels: { active: "利用中", invited: "有効化待ち", suspended: "停止中", removed: "削除済み" },
    invitationLabels: { not_sent: "未送信", pending: "招待中", accepted: "招待承認済み", revoked: "取消済み", expired: "期限切れ", failed: "送信失敗" },
    deliveryLabels: { ready: "操作可能", sending: "処理中", unknown: "結果不明", provider_accepted: "外部サービス受理済み" },
    sameAsCustomerKind: "顧客種別と同じ", unknownStatus: "不明な状態", unknownInvitation: "不明な招待状態", unknownDelivery: "不明な配信状態",
    roleLabels: { tenant_owner: "オーナー", company_owner: "会社の責任者", manager: "管理者", broker: "仲介担当者", reviewer: "確認担当者", data_operator: "データ担当者", tenant_admin: "メンバー", ordinary_member: "メンバー" },
    detailSections: { overview: "基本情報", members: "メンバー", service: "更新と席数", history: "サービス記録" },
    historyActionLabels: { tenant_account_created: "アカウント作成", tenant_subscription_updated: "サービス・席数更新", tenant_operations_updated: "運用情報更新" }, unknownHistoryAction: "サービス記録",
    mutationErrors: { tenant_update_conflict: "別の更新が先に保存されました。現在の下書きは保持されています。提示をコピーし、確認後に最新データを再読み込みしてから必要な変更を入力し直してください。", tenant_validation_failed: "入力内容を確認してください。現在の下書きは保持されています。修正して再保存できます。", tenant_create_required: "アカウント作成の必須項目を入力してください。", tenant_service_dates_invalid: "サービス開始日と終了日を確認してください。現在の下書きは保持されています。終了日は開始日より前にできません。", tenant_seat_limit: "購入席数を確認してください。現在の下書きは保持されています。使用中の席数より少なくできません。", tenant_duplicate: "重複した処理が検出されました。現在の下書きは保持されています。既存アカウントを確認してから再試行してください。", tenant_not_found: "対象アカウントが見つかりません。現在の下書きは保持されています。確認後に最新データを再読み込みしてください。" }, copyPrompt: "提示をコピー", copied: "コピーしました", copyFailed: "コピーできませんでした。提示を手動でコピーしてください。", reloadLatest: "確認して最新データを再読み込み", reloadConfirm: "現在の抽斗下書きを破棄して最新のアカウントデータを読み込みます。続行しますか。", saving: "保存中…",
  },
  ko: {
    report: "고객 운영 목록", search: "등록 멤버 검색", searchPlaceholder: "이름, 이메일, 기관명, 기관 ID 또는 slug",
    customerKind: "고객 유형", accountStatus: "계정 상태", serviceStatus: "서비스 상태", memberStatus: "멤버 상태", seatStatus: "좌석", sort: "정렬", all: "전체", moreFilters: "추가 필터", lessFilters: "필터 접기",
    availableSeats: "잔여 있음", fullSeats: "잔여 없음", nameAsc: "기관명 순", serviceEndSoon: "종료일 임박 순", serviceEndLate: "종료일 먼 순", seatUsage: "좌석 사용률 높은 순", recentlyUpdated: "최근 업데이트 순",
    resultCount: (count: number) => count + "개", total: "전체 기관", service: "서비스 중", trial: "체험 중", expiring7: "7일 이내 종료", expired: "기간 만료", dueToday: "오늘 종료", pendingOwner: "책임자 활성화 대기",
    allDetail: "내부·미분류 포함", serviceDetail: "정식 + 체험; 만료 전(종료 임박 포함)", trialDetail: "체험 고객이며 기간 내", expiring7Detail: "정식 + 체험; 오늘 포함", expiredDetail: "정식 + 체험",
    dueTodayReminder: (count: number) => "오늘 종료 " + count + "개", pendingOwnerReminder: (count: number) => "책임자 활성화 대기 " + count + "개",
    pageCount: (page: number, total: number) => page + " / " + total + "페이지", previous: "이전", next: "다음", clear: "필터 지우기", open: "상세 보기", loadingDetails: "로드 중…", close: "상세 닫기", detail: "기관 상세",
    accountId: "기관 ID", slug: "slug", accountType: "계정 형태", individual: "개인 중개인", company: "회사·조직", servicePeriod: "서비스 기간", serviceStart: "시작", serviceEnd: "종료", remaining: "남은 일수", noServicePeriod: "기간 미설정", notSet: "미설정", updatedAt: "최근 업데이트(도쿄)", tokyoTime: "도쿄 시간",
    seats: "좌석", used: "사용", invited: "초대 중", suspended: "중지", available: "잔여", seatAvailable: "잔여", seatFull: "가득 참", owner: "책임자", noOwner: "책임자 없음", members: "멤버 명부", recentLogin: "최근 로그인(도쿄)",
    operationsNote: "플랫폼 비공개 메모", noNote: "입력 없음", noLoginData: "사용 가능한 로그인 정보 없음", bound: "외부 ID 연결됨", unbound: "외부 ID 미연결", resendInvite: "초대 재전송", sendingInvite: "전송 중…", noMatches: "현재 필터와 일치하는 기관이 없습니다.",
    accountAndService: "계정 및 서비스", save: "변경 저장", renewal: "갱신", renewalHint: "도쿄 날짜 기준 오늘·기존 종료일·시작일 중 가장 늦은 날부터 계산합니다. 월말은 대상 월에 맞춰 줄입니다.",
    calendar: "업무 캘린더", calendarEnabled: "사용", calendarDisabled: "중지", calendarUnavailable: "상태를 확인할 수 없음", disableCalendar: "업무 캘린더 중지", enableCalendar: "업무 캘린더 다시 사용", calendarStatusHint: "기관 단위로 캘린더 진입점과 서비스를 제어합니다. 일정·연결·이력·감사 기록은 보존됩니다.", calendarDisableTitle: "업무 캘린더를 중지할까요", calendarDisableImpact: "중지하면 이 기관 홈과 내비게이션의 캘린더 진입점, 그리고 고객·매물·안건 상세의 캘린더 진입점이 숨겨집니다. 고객·매물·안건 등 다른 업무는 계속 사용할 수 있습니다. 캘린더 읽기·쓰기·AI·알림 처리는 서버에서 거부됩니다. 기록은 삭제되지 않으며 다시 사용하면 볼 수 있습니다.", activeAppointments: "미완료 일정", pendingResults: "미입력 결과", scheduledReminders: "예약된 알림", calendarCancel: "취소", calendarConfirmDisable: "중지 확정", calendarConfirmEnable: "다시 사용 확정", calendarEnableSuccess: "업무 캘린더를 다시 사용합니다.", calendarDisableSuccess: "업무 캘린더를 중지했습니다. 기존 기록은 보존됩니다.", calendarActionFailed: "업무 캘린더 상태를 업데이트하지 못했습니다. 새로 고친 뒤 다시 시도하세요.", calendarConflict: "업무 캘린더 상태가 다른 작업으로 먼저 바뀌었습니다. 새로 고친 뒤 다시 시도하세요.", calendarUnavailableHint: "현재 상태를 확인할 수 없어 기본 사용으로 처리하지 않고 변경을 막았습니다.",
    monthChoice: (months: number) => months + "개월 추가", preview: "미리 보기", renewalPreview: (date: string) => "갱신 후 종료일: " + date,
    lifecycleWarning: "중지 또는 해지는 사용 가능성을 바꿉니다. 좌석은 현재 사용 수보다 낮출 수 없습니다. 제출 전 확인하세요.",
    confirmLifecycle: (status: string) => "계정 상태를 '" + status + "'로 변경할까요? 기관 사용 가능성이 바뀝니다.", history: "최근 서비스 기록", noHistory: "표시할 서비스 기록이 없습니다.",
    roleOwner: "책임자", roleMember: "멤버",
    customerKindLabels: { standard: "정식", trial: "체험", internal: "내부", unclassified: "미분류" },
    accountStatusLabels: { trial: "체험", active: "활성", pending_activation: "활성화 대기", suspended: "중지", cancelled: "해지" },
    serviceStatusLabels: { pending: "시작 전", active: "서비스 중", expiring: "종료 임박", expired: "기간 만료", suspended: "중지됨", cancelled: "해지됨" },
    memberStatusLabels: { active: "사용 중", invited: "활성화 대기", suspended: "중지됨", removed: "삭제됨" },
    invitationLabels: { not_sent: "미발송", pending: "초대 중", accepted: "초대 수락됨", revoked: "취소됨", expired: "만료됨", failed: "전송 실패" },
    deliveryLabels: { ready: "작업 가능", sending: "처리 중", unknown: "결과 불명", provider_accepted: "외부 서비스 접수" },
    sameAsCustomerKind: "고객 유형과 동일", unknownStatus: "알 수 없는 상태", unknownInvitation: "알 수 없는 초대 상태", unknownDelivery: "알 수 없는 전송 상태",
    roleLabels: { tenant_owner: "책임자", company_owner: "회사 책임자", manager: "관리자", broker: "중개인", reviewer: "검토자", data_operator: "데이터 담당자", tenant_admin: "멤버", ordinary_member: "멤버" },
    detailSections: { overview: "기본 정보", members: "멤버", service: "갱신 및 좌석", history: "서비스 기록" },
    historyActionLabels: { tenant_account_created: "계정 생성", tenant_subscription_updated: "서비스·좌석 업데이트", tenant_operations_updated: "운영 정보 업데이트" }, unknownHistoryAction: "서비스 기록",
    mutationErrors: { tenant_update_conflict: "다른 변경 사항이 먼저 저장되었습니다. 현재 초안은 유지됩니다. 안내를 복사하고 확인한 뒤 최신 데이터를 다시 불러오고 필요한 변경을 다시 입력하세요.", tenant_validation_failed: "현재 입력을 확인하세요. 현재 초안은 유지되며 수정 후 다시 저장할 수 있습니다.", tenant_create_required: "계정 생성에 필요한 항목을 입력하세요.", tenant_service_dates_invalid: "서비스 시작일과 종료일을 확인하세요. 현재 초안은 유지됩니다. 종료일은 시작일보다 빠를 수 없습니다.", tenant_seat_limit: "구매 좌석 수를 확인하세요. 현재 초안은 유지됩니다. 사용 중인 좌석 수보다 낮출 수 없습니다.", tenant_duplicate: "중복 처리가 감지되었습니다. 현재 초안은 유지됩니다. 기존 계정을 확인한 후 다시 시도하세요.", tenant_not_found: "대상 계정을 찾을 수 없습니다. 현재 초안은 유지됩니다. 확인 후 최신 데이터를 다시 불러오세요." }, copyPrompt: "안내 복사", copied: "복사됨", copyFailed: "복사하지 못했습니다. 안내를 직접 복사하세요.", reloadLatest: "확인 후 최신 데이터 다시 불러오기", reloadConfirm: "현재 상세 창 초안을 버리고 최신 계정 데이터를 다시 불러옵니다. 계속할까요?", saving: "저장 중…",
  },
} as const;

function enumValue<T extends string>(value: string | undefined, values: readonly T[], fallback: T): T {
  return value && values.includes(value as T) ? value as T : fallback;
}

function pageValue(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function controlClass(): string {
  return "min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]";
}

function statusTone(status: TenantServiceStatus): string {
  if (status === "active") return "green";
  if (status === "expiring" || status === "pending") return "gold";
  if (status === "expired" || status === "cancelled") return "red";
  return "default";
}

function invitationTone(status: PlatformAccountMember["invitationStatus"]): string {
  if (status === "accepted") return "green";
  if (status === "pending") return "blue";
  if (status === "failed" || status === "expired") return "red";
  return "default";
}

function formatTokyoDateTime(value: string | null | undefined, locale: Locale): string {
  if (!value) return "—";
  const parsed = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  if (Number.isNaN(parsed.getTime())) return "—";
  const localeName = locale === "ja" ? "ja-JP" : locale === "ko" ? "ko-KR" : "zh-CN";
  return new Intl.DateTimeFormat(localeName, {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(parsed);
}

function buildSafeReturnTo(filters: PlatformAccountFilters): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string]> = [
    ["customerKind", filters.customerKind], ["accountStatus", filters.accountStatus], ["serviceStatus", filters.serviceStatus],
    ["memberStatus", filters.memberStatus], ["seatStatus", filters.seatStatus], ["quickFilter", filters.quickFilter],
    ["sort", filters.sort], ["page", String(filters.page)],
  ];
  entries.forEach(([key, value]) => {
    if (value !== "all" && value !== "updated_desc" && value !== "1") params.set(key, value);
  });
  const encoded = params.toString();
  return encoded ? "/platform/accounts?" + encoded : "/platform/accounts";
}

function addMonthsClamped(base: string, months: number): string {
  const parts = base.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  const targetMonthIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  return String(targetYear) + "-" + String(targetMonth + 1).padStart(2, "0") + "-" + String(targetDay).padStart(2, "0");
}

function roleLabel(role: string, text: { roleMember: string; roleLabels: Record<string, string> }): string {
  return text.roleLabels[role] ?? text.roleMember;
}

function safeLabel(labels: Record<string, string>, value: string | undefined, fallback: string): string {
  return (value && labels[value]) || fallback;
}

function accountStatusLabel(account: PlatformAccountRecord, text: { accountStatusLabels: Record<string, string>; unknownStatus: string }): string {
  const displayStatus = account.customerKind === "trial" && account.status === "trial" ? "active" : account.status;
  return safeLabel(text.accountStatusLabels, displayStatus, text.unknownStatus);
}

function servicePeriodLabel(account: PlatformAccountRecord, text: { noServicePeriod: string; notSet: string }): string {
  if (!account.serviceStartAt && !account.serviceEndAt) return text.noServicePeriod;
  return `${account.serviceStartAt ?? text.notSet} → ${account.serviceEndAt ?? text.notSet}`;
}

function seatSummary(account: PlatformAccountRecord, text: { seats: string; seatAvailable: string; seatFull: string }): string {
  const usage = `${account.usedSeatCount} / ${account.purchasedSeatCount}`;
  return account.availableSeatCount > 0 ? `${usage} · ${text.seatAvailable} ${account.availableSeatCount}` : `${usage} · ${text.seatFull}`;
}

function calendarModuleLabel(module: PlatformAccountCalendarModule, text: { calendarEnabled: string; calendarDisabled: string; calendarUnavailable: string }): string {
  if (module.readStatus !== "ready") return text.calendarUnavailable;
  return module.enabled ? text.calendarEnabled : text.calendarDisabled;
}

function calendarModuleTone(module: PlatformAccountCalendarModule): string {
  if (module.readStatus !== "ready") return "default";
  return module.enabled ? "green" : "red";
}

function CalendarModuleControl({ account, text, locale, calendarModuleAction }: {
  account: PlatformAccountRecord;
  text: PlatformAccountText;
  locale: Locale;
  calendarModuleAction: CalendarModuleAction;
}) {
  const [module, setModule] = useState(() => account.calendarModule);
  const [confirming, setConfirming] = useState<"enable" | "disable" | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const summary = module.disableSummary;
  const canDisable = module.readStatus === "ready" && Boolean(summary);

  async function commit(action: "enable" | "disable") {
    if (pending || module.readStatus !== "ready" || (action === "disable" && !summary)) return;
    setPending(true);
    setFeedback(null);
    try {
      const result = await calendarModuleAction({ tenantId: account.id, action, expectedVersion: module.version });
      if (!result.ok) {
        setFeedback({ tone: "error", message: result.code === "calendar_module_conflict" ? text.calendarConflict : result.error || text.calendarActionFailed });
        return;
      }
      setModule((current) => ({
        ...current,
        ...result.state,
        readStatus: "ready",
        disableSummary: result.summary
          ? {
              activeAppointmentCount: result.summary.activeAppointmentCount,
              pendingResultCount: result.summary.pendingResultCount,
              scheduledReminderCount: result.summary.scheduledReminderCount,
            }
          : current.disableSummary,
      }));
      setConfirming(null);
      setFeedback({ tone: "success", message: action === "disable" ? text.calendarDisableSuccess : text.calendarEnableSuccess });
    } catch {
      setFeedback({ tone: "error", message: text.calendarActionFailed });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-3 rounded-md border border-slate-200 bg-white p-3" aria-labelledby={`calendar-module-${account.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`calendar-module-${account.id}`} className="text-sm font-black text-slate-950">{text.calendar}</h3>
            <Tag color={calendarModuleTone(module)}>{calendarModuleLabel(module, text)}</Tag>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-600">{text.calendarStatusHint}</p>
        </div>
        {module.readStatus === "ready" ? (
          <Button
            type="button"
            tone={module.enabled ? "quiet" : "primary"}
            controlSize="compact"
            disabled={pending}
            onClick={() => {
              setFeedback(null);
              if (module.enabled) setConfirming("disable");
              else void commit("enable");
            }}
          >
            {module.enabled ? text.disableCalendar : text.enableCalendar}
          </Button>
        ) : null}
      </div>
      {module.readStatus !== "ready" ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-900" role="status">{text.calendarUnavailableHint}</p> : null}
      {feedback ? <p className={`rounded-md border px-3 py-2 text-xs font-semibold leading-5 ${feedback.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-900"}`} role={feedback.tone === "error" ? "alert" : "status"}>{feedback.message}</p> : null}
      {confirming ? (
        <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3" role="alertdialog" aria-modal="true" aria-labelledby={`calendar-module-confirm-${account.id}`}>
          <div>
            <h4 id={`calendar-module-confirm-${account.id}`} className="text-sm font-black text-amber-950">{confirming === "disable" ? text.calendarDisableTitle : text.calendar}</h4>
            <p className="mt-1 text-xs font-bold text-amber-900">{account.name}</p>
          </div>
          {confirming === "disable" ? (
            <>
              <p className="text-xs leading-5 text-amber-950">{text.calendarDisableImpact}</p>
              {summary ? <dl className="grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded border border-amber-200 bg-white/70 p-2"><dt className="font-semibold text-amber-800">{text.activeAppointments}</dt><dd className="mt-1 text-lg font-black tabular-nums text-amber-950">{summary.activeAppointmentCount}</dd></div>
                <div className="rounded border border-amber-200 bg-white/70 p-2"><dt className="font-semibold text-amber-800">{text.pendingResults}</dt><dd className="mt-1 text-lg font-black tabular-nums text-amber-950">{summary.pendingResultCount}</dd></div>
                <div className="rounded border border-amber-200 bg-white/70 p-2"><dt className="font-semibold text-amber-800">{text.scheduledReminders}</dt><dd className="mt-1 text-lg font-black tabular-nums text-amber-950">{summary.scheduledReminderCount}</dd></div>
              </dl> : null}
            {!canDisable ? <p className="text-xs font-bold text-rose-800">{text.calendarUnavailableHint}</p> : null}
          </>
        ) : <p className="text-xs leading-5 text-amber-950">{text.calendarStatusHint}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" tone="quiet" controlSize="compact" disabled={pending} onClick={() => setConfirming(null)}>{text.calendarCancel}</Button>
            <Button type="button" tone={confirming === "disable" ? "danger" : "primary"} controlSize="compact" disabled={pending || (confirming === "disable" && !canDisable)} onClick={() => void commit(confirming)}>{pending ? text.saving : confirming === "disable" ? text.calendarConfirmDisable : text.calendarConfirmEnable}</Button>
          </div>
        </div>
      ) : null}
      <p className="text-[11px] font-medium text-slate-500">{module.readStatus === "ready" && module.updatedAt ? `${text.updatedAt}: ${formatTokyoDateTime(module.updatedAt, locale)}` : text.calendarUnavailable}</p>
    </section>
  );
}

type DetailSection = "overview" | "members" | "service" | "history";

type PlatformAccountText = (typeof copy)[Locale];

type LifecycleDraft = {
  customerKind: CustomerKind;
  status: TenantStatus;
  purchasedSeatCount: string;
  serviceStartAt: string;
  serviceEndAt: string;
  operationsNote: string;
};

function lifecycleDraftFor(account: PlatformAccountRecord): LifecycleDraft {
  return {
    customerKind: account.customerKind,
    status: account.status,
    purchasedSeatCount: String(account.purchasedSeatCount),
    serviceStartAt: account.serviceStartAt ?? "",
    serviceEndAt: account.serviceEndAt ?? "",
    operationsNote: account.operationsNote,
  };
}

function PlatformAccountLifecycleForm({
  account,
  text,
  locale,
  today,
  returnTo,
  updateAction,
}: {
  account: PlatformAccountRecord;
  text: PlatformAccountText;
  locale: Locale;
  today: string;
  returnTo: string;
  updateAction: UpdateServerAction;
}) {
  const [draft, setDraft] = useState(() => lifecycleDraftFor(account));
  const [state, formAction, pending] = useActionState<PlatformAccountUpdateActionState, FormData>(updateAction, { status: "idle" });
  const [renewalMonths, setRenewalMonths] = useState<number | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const errorRef = useRef<HTMLDivElement>(null);
  const errorMessage = state.status === "error" ? text.mutationErrors[state.flash] : null;

  useEffect(() => {
    if (state.status !== "error") return;
    errorRef.current?.focus();
  }, [state]);

  function setDraftValue<K extends keyof LifecycleDraft>(field: K, value: LifecycleDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setRenewalMonths(null);
  }

  function applyRenewal(months: number) {
    const base = [today, draft.serviceStartAt, draft.serviceEndAt].filter(Boolean).sort().at(-1) ?? today;
    setDraftValue("serviceEndAt", addMonthsClamped(base, months));
    setRenewalMonths(months);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const nextSeats = Number(draft.purchasedSeatCount);
    const dangerous = draft.status !== account.status && (draft.status === "suspended" || draft.status === "cancelled");
    const reducingSeats = Number.isFinite(nextSeats) && nextSeats < account.purchasedSeatCount;
    if ((dangerous || reducingSeats) && !window.confirm(dangerous
      ? account.name + " · " + text.confirmLifecycle(text.accountStatusLabels[draft.status])
      : account.name + " · " + text.seats + " " + account.purchasedSeatCount + " → " + nextSeats)) {
      event.preventDefault();
    }
  }

  async function copyErrorPrompt() {
    if (!errorMessage) return;
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(errorMessage);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  function reloadLatest() {
    if (window.confirm(text.reloadConfirm)) window.location.reload();
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="space-y-4" aria-busy={pending || undefined}>
      <input type="hidden" name="tenantId" value={account.id} />
      <input type="hidden" name="expectedUpdatedAt" value={account.updatedAt} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {errorMessage ? (
        <div ref={errorRef} tabIndex={-1} role="alert" aria-live="assertive" className="space-y-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          <p className="font-semibold">{errorMessage}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" tone="quiet" controlSize="compact" onClick={copyErrorPrompt}>{text.copyPrompt}</Button>
            <Button type="button" tone="quiet" controlSize="compact" onClick={reloadLatest}>{text.reloadLatest}</Button>
            {copyStatus === "copied" ? <span className="text-xs font-bold text-emerald-700">{text.copied}</span> : null}
            {copyStatus === "failed" ? <span className="text-xs font-bold text-rose-800">{text.copyFailed}</span> : null}
          </div>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black text-slate-950">{text.accountAndService}</h3><span className="text-[11px] font-medium text-slate-500">{text.updatedAt}: {formatTokyoDateTime(account.updatedAt, locale)}</span></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.customerKind}</span><select name="customerKind" value={draft.customerKind} onChange={(event) => setDraftValue("customerKind", event.target.value as CustomerKind)} className={controlClass()}>{customerKinds.map((kind) => <option key={kind} value={kind}>{text.customerKindLabels[kind]}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.accountStatus}</span><select name="status" value={draft.status} onChange={(event) => setDraftValue("status", event.target.value as TenantStatus)} className={controlClass()}>{accountStatuses.map((status) => <option key={status} value={status}>{text.accountStatusLabels[status]}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.seats}</span><input name="purchasedSeatCount" type="number" min={Math.max(1, account.usedSeatCount)} step={1} value={draft.purchasedSeatCount} onChange={(event) => setDraftValue("purchasedSeatCount", event.target.value)} className={controlClass()} /></label>
        <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.serviceStart}</span><input name="serviceStartAt" type="date" value={draft.serviceStartAt} onChange={(event) => setDraftValue("serviceStartAt", event.target.value)} className={controlClass()} /></label>
        <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.serviceEnd}</span><input name="serviceEndAt" type="date" value={draft.serviceEndAt} onChange={(event) => setDraftValue("serviceEndAt", event.target.value)} className={controlClass()} /></label>
      </div>
      <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.operationsNote}</span><textarea name="operationsNote" rows={3} maxLength={1000} value={draft.operationsNote} onChange={(event) => setDraftValue("operationsNote", event.target.value)} className="min-h-20 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]" /></label>
      <section className="space-y-2 rounded-md border border-blue-100 bg-blue-50/60 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black text-slate-950">{text.renewal}</h3><span className="text-xs font-bold text-slate-600">{text.preview}: {draft.serviceEndAt || text.noServicePeriod}</span></div><p className="text-xs leading-5 text-slate-600">{text.renewalHint}</p><div className="flex flex-wrap gap-2">{[1, 3, 6, 12].map((months) => <button key={months} type="button" aria-pressed={renewalMonths === months} onClick={() => applyRenewal(months)} className="rounded-md border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-bold text-blue-900 hover:border-[#0046ad] aria-pressed:bg-[#0046ad] aria-pressed:text-white">{text.monthChoice(months)}</button>)}</div>{renewalMonths ? <p className="text-xs font-black text-blue-900">{text.renewalPreview(draft.serviceEndAt)}</p> : null}</section>
      <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-900">{text.lifecycleWarning}</p><div className="flex justify-end"><Button type="submit" tone="primary" disabled={pending}>{pending ? text.saving : text.save}</Button></div>
    </form>
  );
}

export function PlatformAccountOperations({ accounts, locale, today, initialFilters, updateAction, sendInvitationAction, calendarModuleAction }: Props) {
  const text = copy[locale];
  const [query, setQuery] = useState("");
  const [customerKind, setCustomerKind] = useState<PlatformAccountFilters["customerKind"]>(enumValue(initialFilters?.customerKind, ["all", ...customerKinds] as const, "all"));
  const [accountStatus, setAccountStatus] = useState<PlatformAccountFilters["accountStatus"]>(enumValue(initialFilters?.accountStatus, ["all", ...accountStatuses] as const, "all"));
  const [serviceStatus, setServiceStatus] = useState<PlatformAccountFilters["serviceStatus"]>(enumValue(initialFilters?.serviceStatus, ["all", ...serviceStatuses] as const, "all"));
  const [memberStatus, setMemberStatus] = useState<PlatformAccountFilters["memberStatus"]>(enumValue(initialFilters?.memberStatus, ["all", ...memberStatuses] as const, "all"));
  const [seatStatus, setSeatStatus] = useState<PlatformAccountSeatFilter>(enumValue(initialFilters?.seatStatus, ["all", "available", "full"] as const, "all"));
  const [quickFilter, setQuickFilter] = useState<PlatformAccountQuickFilter>(enumValue(initialFilters?.quickFilter, quickFilters, "all"));
  const [sort, setSort] = useState<PlatformAccountSort>(enumValue(initialFilters?.sort, sorts, "updated_desc"));
  const [page, setPage] = useState(() => pageValue(initialFilters?.page));
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(() => [initialFilters?.accountStatus, initialFilters?.serviceStatus, initialFilters?.memberStatus, initialFilters?.seatStatus].some((value) => value && value !== "all"));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailSection, setDetailSection] = useState<DetailSection>("service");
  const interactiveReady = useSyncExternalStore(noHydrationSubscription, clientInteractiveSnapshot, serverInteractiveSnapshot);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const filters = useMemo<PlatformAccountFilters>(() => ({
    query, customerKind, accountStatus, serviceStatus, memberStatus, seatStatus, quickFilter, sort, page, pageSize: PAGE_SIZE, today,
  }), [accountStatus, customerKind, memberStatus, page, query, quickFilter, seatStatus, serviceStatus, sort, today]);
  const visible = useMemo(() => getPlatformAccountPage(accounts, filters), [accounts, filters]);
  const selected = selectedId ? accounts.find((account) => account.id === selectedId) ?? null : null;
  const counts = useMemo(() => getPlatformAccountQuickCounts(accounts, today), [accounts, today]);
  const safeReturnTo = useMemo(() => buildSafeReturnTo({ ...filters, page: visible.page }), [filters, visible.page]);

  function goToPage(next: number) {
    setPage(Math.max(1, next));
  }

  function selectAccount(target: HTMLElement, accountId: string) {
    returnFocusRef.current = target;
    setDetailSection("service");
    setSelectedId(accountId);
  }

  function openDetails(event: MouseEvent<HTMLElement>, accountId: string) {
    if (!interactiveReady) return;
    selectAccount(event.currentTarget, accountId);
  }

  function isRowInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && Boolean(target.closest("button, a, input, select, textarea, [role=button], [contenteditable=true]"));
  }

  function hasTextSelection(): boolean {
    const selection = window.getSelection();
    return Boolean(selection && !selection.isCollapsed && selection.toString().trim());
  }

  function openDetailsFromRow(event: MouseEvent<HTMLTableRowElement>, accountId: string) {
    if (!interactiveReady || isRowInteractiveTarget(event.target) || hasTextSelection()) return;
    selectAccount(event.currentTarget, accountId);
  }

  function resetFilters() {
    setQuery(""); setCustomerKind("all"); setAccountStatus("all"); setServiceStatus("all"); setMemberStatus("all"); setSeatStatus("all"); setQuickFilter("all"); setSort("updated_desc"); setPage(1); setMoreFiltersOpen(false);
  }

  function selectQuickFilter(next: PlatformAccountQuickFilter) {
    setQuery(""); setCustomerKind("all"); setAccountStatus("all"); setServiceStatus("all"); setMemberStatus("all"); setSeatStatus("all"); setSort("updated_desc"); setQuickFilter(next); setPage(1);
  }

  const statCards: Array<{ key: PlatformAccountQuickFilter; label: string; count: number; detail: string }> = [
    { key: "all", label: text.total, count: counts.total, detail: text.allDetail },
    { key: "service", label: text.service, count: counts.service, detail: text.serviceDetail },
    { key: "trial", label: text.trial, count: counts.trial, detail: text.trialDetail },
    { key: "expiring_7", label: text.expiring7, count: counts.expiring7, detail: text.expiring7Detail },
    { key: "expired", label: text.expired, count: counts.expired, detail: text.expiredDetail },
  ];
  const detailTabs: Array<{ key: DetailSection; label: string }> = [
    { key: "overview", label: text.detailSections.overview },
    { key: "members", label: text.detailSections.members },
    { key: "service", label: text.detailSections.service },
    { key: "history", label: text.detailSections.history },
  ];

  return (
    <>
      <ListReportShell
        aria-label={text.report}
        className="overflow-visible"
        scope={<div className="grid gap-2 md:grid-cols-5">{statCards.map((card) => <button key={card.key} type="button" aria-pressed={quickFilter === card.key} data-quick-filter={card.key} onClick={() => selectQuickFilter(card.key)} className="group rounded-md border border-slate-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-[#0046ad] hover:shadow-md aria-pressed:border-[#0046ad] aria-pressed:bg-blue-50"><span className="block text-xs font-bold text-slate-500">{card.label}</span><strong className="mt-1 block text-2xl font-black tabular-nums text-slate-950">{card.count}</strong><span className="mt-1 block text-[11px] font-medium leading-4 text-slate-500">{card.detail}</span></button>)}</div>}
        filters={(
          <div className="space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-[16rem] flex-1 gap-1 text-xs font-bold text-slate-600"><span>{text.search}</span><input value={query} onChange={(event) => { setQuery(event.target.value); goToPage(1); }} placeholder={text.searchPlaceholder} className={controlClass()} /></label>
              <label className="grid min-w-[10rem] flex-1 gap-1 text-xs font-bold text-slate-600"><span>{text.customerKind}</span><select value={customerKind} onChange={(event) => { setCustomerKind(event.target.value as PlatformAccountFilters["customerKind"]); setQuickFilter("all"); goToPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{customerKinds.map((kind) => <option key={kind} value={kind}>{text.customerKindLabels[kind]}</option>)}</select></label>
              <label className="grid min-w-[10rem] flex-1 gap-1 text-xs font-bold text-slate-600"><span>{text.sort}</span><select value={sort} onChange={(event) => { setSort(event.target.value as PlatformAccountSort); goToPage(1); }} className={controlClass()}><option value="updated_desc">{text.recentlyUpdated}</option><option value="name_asc">{text.nameAsc}</option><option value="service_end_asc">{text.serviceEndSoon}</option><option value="service_end_desc">{text.serviceEndLate}</option><option value="seat_usage_desc">{text.seatUsage}</option></select></label>
              <Button type="button" tone="quiet" controlSize="compact" aria-expanded={moreFiltersOpen} aria-controls="platform-account-more-filters" onClick={() => setMoreFiltersOpen((open) => !open)}>{moreFiltersOpen ? text.lessFilters : text.moreFilters}</Button>
              <Button type="button" tone="quiet" controlSize="compact" onClick={resetFilters}>{text.clear}</Button>
            </div>
            {moreFiltersOpen ? <div id="platform-account-more-filters" className="grid gap-2 border-t border-slate-200 pt-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.accountStatus}</span><select value={accountStatus} onChange={(event) => { setAccountStatus(event.target.value as PlatformAccountFilters["accountStatus"]); setQuickFilter("all"); goToPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{accountStatuses.map((status) => <option key={status} value={status}>{text.accountStatusLabels[status]}</option>)}</select></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.serviceStatus}</span><select value={serviceStatus} onChange={(event) => { setServiceStatus(event.target.value as PlatformAccountFilters["serviceStatus"]); setQuickFilter("all"); goToPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{serviceStatuses.map((status) => <option key={status} value={status}>{text.serviceStatusLabels[status]}</option>)}</select></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.memberStatus}</span><select value={memberStatus} onChange={(event) => { setMemberStatus(event.target.value as PlatformAccountFilters["memberStatus"]); setQuickFilter("all"); goToPage(1); }} className={controlClass()}><option value="all">{text.all}</option>{memberStatuses.map((status) => <option key={status} value={status}>{text.memberStatusLabels[status]}</option>)}</select></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600"><span>{text.seatStatus}</span><select value={seatStatus} onChange={(event) => { setSeatStatus(event.target.value as PlatformAccountSeatFilter); setQuickFilter("all"); goToPage(1); }} className={controlClass()}><option value="all">{text.all}</option><option value="available">{text.availableSeats}</option><option value="full">{text.fullSeats}</option></select></label>
            </div> : null}
          </div>
        )}
        summary={<div className="flex flex-wrap items-center gap-2 text-xs text-slate-700"><button type="button" onClick={() => selectQuickFilter("today")} className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 font-bold text-amber-900 hover:border-amber-400" data-reminder="due-today">{text.dueTodayReminder(counts.dueToday)}</button><button type="button" onClick={() => selectQuickFilter("pending_owner")} className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 font-bold text-blue-900 hover:border-blue-400" data-reminder="pending-owner">{text.pendingOwnerReminder(counts.pendingOwner)}</button><span className="ml-auto text-slate-500" aria-live="polite">{text.resultCount(visible.matches.length)}</span></div>}
        results={(
          <div className="overflow-x-auto">
            <table className="min-w-[1120px] w-full border-collapse text-left">
              <thead className="bg-slate-50"><tr className="border-b border-slate-200 text-[11px] font-black text-slate-500"><th scope="col" className="px-4 py-2.5">{text.report}</th><th scope="col" className="px-3 py-2.5">{text.customerKind}</th><th scope="col" className="px-3 py-2.5">{text.accountStatus}</th><th scope="col" className="px-3 py-2.5">{text.serviceStatus}</th><th scope="col" className="px-3 py-2.5">{text.calendar}</th><th scope="col" className="px-3 py-2.5">{text.servicePeriod}</th><th scope="col" className="px-3 py-2.5">{text.seats}</th><th scope="col" className="px-3 py-2.5">{text.owner}</th><th scope="col" className="px-3 py-2.5">{text.recentLogin}</th><th scope="col" className="px-3 py-2.5 text-right">{text.open}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{visible.items.map((account) => {
                const owner = account.members.find((member) => member.role === "tenant_owner") ?? account.members[0];
                return <tr
                  key={account.id}
                  data-platform-account-row={account.id}
                  data-platform-account-interactive={interactiveReady ? "ready" : "loading"}
                  aria-busy={!interactiveReady}
                  onClick={(event) => openDetailsFromRow(event, account.id)}
                  className={`group ${interactiveReady ? "cursor-pointer" : "cursor-wait"} align-top outline-offset-[-2px] hover:bg-blue-50/40 focus-within:bg-blue-50/60 focus-within:outline focus-within:outline-2 focus-within:outline-[#0046ad]`}
                >
                  <td className="max-w-[18rem] px-4 py-3"><button type="button" aria-expanded={selectedId === account.id} disabled={!interactiveReady} onClick={(event) => openDetails(event, account.id)} className="block min-w-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0046ad]"><span className="block truncate text-sm font-black text-slate-950 hover:text-[#0046ad]">{account.name}</span><span className="mt-1 block truncate text-xs font-medium text-slate-500">{account.id}</span></button></td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-bold text-slate-700">{text.customerKindLabels[account.customerKind]}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-700">{accountStatusLabel(account, text)}</td>
                  <td className="whitespace-nowrap px-3 py-3"><Tag color={statusTone(account.serviceStatus)}>{account.serviceStatusLabel}</Tag></td>
                  <td className="whitespace-nowrap px-3 py-3"><Tag color={calendarModuleTone(account.calendarModule)}>{calendarModuleLabel(account.calendarModule, text)}</Tag></td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-600">{servicePeriodLabel(account, text)}{account.remainingDays != null ? <span className={account.remainingDays <= 7 ? "ml-2 font-black text-amber-700" : "ml-2 text-slate-500"}>{account.remainingDays}d</span> : null}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-bold tabular-nums"><span className={account.availableSeatCount === 0 ? "text-amber-700" : "text-emerald-700"}>{seatSummary(account, text)}</span></td>
                  <td className="max-w-[14rem] px-3 py-3 text-xs"><span className="block truncate font-bold text-slate-800">{owner?.name ?? text.noOwner}</span><span className="block truncate text-slate-500">{owner?.email ?? "—"}</span></td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-600">{account.recentLoginAt ? formatTokyoDateTime(account.recentLoginAt, locale) : text.noLoginData}</td>
                  <td className="px-3 py-3 text-right"><Button type="button" tone="quiet" controlSize="compact" className="min-w-[7rem]" disabled={!interactiveReady} onClick={(event) => openDetails(event, account.id)}>{interactiveReady ? text.open : text.loadingDetails}</Button></td>
                </tr>;
              })}</tbody>
            </table>
            {visible.items.length === 0 ? <StateSurface title={text.noMatches} /> : null}
          </div>
        )}
        pagination={<div className="flex w-full flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-500">{text.pageCount(visible.page, visible.pageCount)}</span><div className="flex gap-2"><Button type="button" tone="quiet" controlSize="compact" disabled={visible.page <= 1} onClick={() => goToPage(visible.page - 1)}>{text.previous}</Button><Button type="button" tone="quiet" controlSize="compact" disabled={visible.page >= visible.pageCount} onClick={() => goToPage(visible.page + 1)}>{text.next}</Button></div></div>}
      />

      {selected ? <FocusDialog title={selected.name + " · " + text.detail} closeLabel={text.close} returnFocusRef={returnFocusRef} onClose={() => setSelectedId(null)}>
        <div className="space-y-4">
          <nav aria-label={text.detail} role="tablist" className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
            {detailTabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={detailSection === tab.key} aria-controls={`platform-account-detail-${tab.key}`} onClick={() => setDetailSection(tab.key)} className="rounded-md px-3 py-2 text-xs font-black text-slate-600 hover:bg-blue-50 hover:text-[#0046ad] aria-selected:bg-blue-50 aria-selected:text-[#0046ad]">{tab.label}</button>)}
          </nav>
          <section id="platform-account-detail-overview" role="tabpanel" hidden={detailSection !== "overview"} className="grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
            <h3 className="sr-only">{text.detailSections.overview}</h3>
            <div><p className="text-[11px] font-black text-slate-500">{text.accountId}</p><p className="mt-1 break-all font-bold text-slate-900">{selected.id}</p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.slug}</p><p className="mt-1 break-all font-bold text-slate-900">{selected.slug || "—"}</p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.customerKind}</p><p className="mt-1 font-bold text-slate-900">{text.customerKindLabels[selected.customerKind]}</p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.accountType}</p><p className="mt-1 font-bold text-slate-900">{selected.accountType === "company" ? text.company : text.individual}</p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.serviceStatus}</p><p className="mt-1"><Tag color={statusTone(selected.serviceStatus)}>{selected.serviceStatusLabel}</Tag></p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.calendar}</p><p className="mt-1"><Tag color={calendarModuleTone(selected.calendarModule)}>{calendarModuleLabel(selected.calendarModule, text)}</Tag></p></div>
            <div><p className="text-[11px] font-black text-slate-500">{text.recentLogin}</p><p className="mt-1 font-bold text-slate-900">{selected.recentLoginAt ? formatTokyoDateTime(selected.recentLoginAt, locale) : text.noLoginData}</p></div>
          </section>
          <section id="platform-account-detail-members" role="tabpanel" hidden={detailSection !== "members"} className="space-y-2">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black text-slate-950">{text.members}</h3><span className="text-xs font-bold text-slate-500">{selected.members.length}</span></div>
            {selected.members.length === 0 ? <p className="text-sm text-slate-600">{text.noOwner}</p> : null}
            {selected.members.map((member) => <div key={member.id} className="rounded-md border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-black text-slate-900">{member.name || "—"} <span className="ml-1 text-[11px] font-bold text-slate-500">· {roleLabel(member.role, text)}</span></p><p className="break-all text-xs font-semibold text-slate-600">{member.email || "—"}</p></div><div className="flex flex-wrap justify-end gap-1"><Tag color={member.status === "active" ? "green" : member.status === "invited" ? "blue" : member.status === "suspended" ? "gold" : "default"}>{safeLabel(text.memberStatusLabels, member.status, text.unknownStatus)}</Tag><Tag color={invitationTone(member.invitationStatus)}>{safeLabel(text.invitationLabels, member.invitationStatus, text.unknownInvitation)}</Tag><Tag color={member.isBoundToExternalAuth ? "green" : "default"}>{member.isBoundToExternalAuth ? text.bound : text.unbound}</Tag></div></div><div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600"><span>{safeLabel(text.deliveryLabels, member.invitationDeliveryState, text.unknownDelivery)} · {text.recentLogin}: {member.lastLoginAt ? formatTokyoDateTime(member.lastLoginAt, locale) : text.noLoginData}</span>{member.status !== "removed" && !member.isBoundToExternalAuth && member.invitationDeliveryState !== "sending" && member.invitationDeliveryState !== "unknown" && member.invitationStatus !== "accepted" ? <form action={sendInvitationAction}><input type="hidden" name="tenantId" value={selected.id} /><input type="hidden" name="membershipId" value={member.id} /><input type="hidden" name="returnTo" value={safeReturnTo} /><InvitationSubmitButton label={text.resendInvite} pendingLabel={text.sendingInvite} className="rounded-md px-3 py-1.5 text-xs font-bold" /></form> : null}</div></div>)}
          </section>
          <section id="platform-account-detail-service" role="tabpanel" hidden={detailSection !== "service"}>
            <CalendarModuleControl
              key={`calendar-${selected.id}`}
              account={selected}
              text={text}
              locale={locale}
              calendarModuleAction={calendarModuleAction}
            />
            <div className="my-4 border-t border-slate-200" />
            <PlatformAccountLifecycleForm
              key={`lifecycle-${selected.id}`}
              account={selected}
              text={text}
              locale={locale}
              today={today}
              returnTo={safeReturnTo}
              updateAction={updateAction}
            />
          </section>
          <section id="platform-account-detail-history" role="tabpanel" hidden={detailSection !== "history"} className="space-y-2">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black text-slate-950">{text.history}</h3><span className="text-xs font-semibold text-slate-500">{text.tokyoTime}</span></div>
            {selected.history.length === 0 ? <p className="text-sm text-slate-600">{text.noHistory}</p> : <ol className="space-y-2">{selected.history.slice(0, 10).map((entry, index) => <li key={entry.at + "-" + entry.action + "-" + index} className="grid gap-1 rounded-md border border-slate-200 px-3 py-2 text-xs sm:grid-cols-[9rem_1fr_auto] sm:items-center"><time className="font-semibold text-slate-500">{formatTokyoDateTime(entry.at, locale)}</time><span className="font-bold text-slate-800">{safeLabel(text.historyActionLabels, entry.action, text.unknownHistoryAction)}</span><span className="text-slate-600">{entry.status ? safeLabel(text.accountStatusLabels, entry.status, text.unknownStatus) : text.notSet} · {entry.seats ? text.seats + " " + entry.seats : text.notSet} · {entry.end ?? text.notSet}</span></li>)}</ol>}
          </section>
        </div>
      </FocusDialog> : null}
    </>
  );
}
