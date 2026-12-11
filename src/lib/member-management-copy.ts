import type { TenantCapabilityPreset, TenantInvitationDeliveryState, TenantInvitationStatus, TenantMembershipStatus } from "@/lib/data";
import type { Locale } from "@/lib/locale";

export const MEMBER_CAPABILITY_PRESETS = ["company_owner", "company_form_admin", "ordinary_member"] as const satisfies readonly TenantCapabilityPreset[];

export const MEMBER_CAPABILITY_LABELS: Record<TenantCapabilityPreset, Record<Locale, string>> = {
  company_owner: { ja: "会社の責任者", zh: "公司负责人", ko: "회사 책임자" },
  company_form_admin: { ja: "書式管理者", zh: "公司表格管理员", ko: "회사 양식 관리자" },
  ordinary_member: { ja: "一般メンバー", zh: "普通成员", ko: "일반 멤버" },
};

export const MEMBER_CAPABILITY_DESCRIPTIONS: Record<TenantCapabilityPreset, Record<Locale, string>> = {
  company_owner: {
    ja: "会社設定、メンバー、会社テンプレートを管理し、操作履歴を確認できます。案件・資料の閲覧・更新と出力は、それぞれの資料に実際に付与された権限に従います。この役割だけで他のメンバーの非公開資料にアクセスできるわけではありません。",
    zh: "可管理公司设置、成员和公司模板，并查看操作记录。每份案件和资料的查看、更新及输出，均以该资料实际授予的权限为准；该身份本身不会自动获得其他成员的私有资料访问权。",
    ko: "회사 설정, 멤버, 회사 템플릿을 관리하고 작업 기록을 확인할 수 있습니다. 각 안건과 자료의 열람·수정 및 출력은 해당 자료에 실제로 부여된 권한을 따릅니다. 이 역할만으로 다른 멤버의 비공개 자료에 자동으로 접근할 수는 없습니다.",
  },
  company_form_admin: {
    ja: "案件・資料に関する業務と出力、会社テンプレートの管理、操作履歴の確認を行えます。各案件・資料の閲覧・更新と出力は、それぞれの資料に実際に付与された権限に従います。この役割だけで他のメンバーの非公開資料にはアクセスできず、メンバー管理もできません。",
    zh: "可处理案件与资料相关工作及输出，并管理公司模板、查看操作记录。每份案件和资料的查看、更新及输出，均以该资料实际授予的权限为准；该身份本身不会自动获得其他成员的私有资料访问权，也不能管理成员。",
    ko: "안건·자료 관련 업무와 출력, 회사 템플릿 관리, 작업 기록 확인을 수행할 수 있습니다. 각 안건과 자료의 열람·수정 및 출력은 해당 자료에 실제로 부여된 권한을 따릅니다. 이 역할만으로 다른 멤버의 비공개 자료에 자동으로 접근할 수 없으며 멤버 관리도 할 수 없습니다.",
  },
  ordinary_member: {
    ja: "案件・資料の入力や更新、出力の作成を行えます。各案件・資料の閲覧・更新と出力は、それぞれの資料に実際に付与された権限に従います。メンバー管理や会社全体の管理はできません。",
    zh: "可录入和更新案件与资料，并制作输出。每份案件和资料的查看、更新及输出，均以该资料实际授予的权限为准；不能管理成员或执行公司级管理。",
    ko: "안건과 자료를 입력·수정하고 출력을 만들 수 있습니다. 각 안건과 자료의 열람·수정 및 출력은 해당 자료에 실제로 부여된 권한을 따릅니다. 멤버 관리나 회사 전체 관리는 할 수 없습니다.",
  },
};

export const MEMBERSHIP_STATUS_LABELS: Record<TenantMembershipStatus, Record<Locale, string>> = {
  active: { ja: "所属中", zh: "已加入", ko: "소속 중" },
  invited: { ja: "参加待ち", zh: "待加入", ko: "소속 대기" },
  suspended: { ja: "利用停止中", zh: "成员关系已暂停", ko: "이용 중지" },
  removed: { ja: "メンバー登録解除済み", zh: "成员关系已解除", ko: "멤버 등록 해제" },
};

export const INVITATION_STATUS_LABELS: Record<TenantInvitationStatus, Record<Locale, string>> = {
  not_sent: { ja: "未送信", zh: "未发送", ko: "미발송" },
  pending: { ja: "承諾待ち", zh: "待接受", ko: "수락 대기" },
  accepted: { ja: "承諾済み", zh: "已接受", ko: "수락됨" },
  revoked: { ja: "取消済み", zh: "已撤销", ko: "취소됨" },
  expired: { ja: "期限切れ", zh: "已过期", ko: "만료됨" },
  failed: { ja: "送信失敗", zh: "发送失败", ko: "전송 실패" },
};

export const INVITATION_DELIVERY_STATE_LABELS: Record<TenantInvitationDeliveryState, Record<Locale, string>> = {
  ready: { ja: "送信可能", zh: "可发送", ko: "발송 가능" },
  sending: { ja: "送信中", zh: "发送中", ko: "발송 중" },
  unknown: { ja: "送信結果の確認が必要", zh: "发送结果待确认", ko: "발송 결과 확인 필요" },
  provider_accepted: { ja: "認証サービス受付済み（到達未確認）", zh: "身份认证服务已受理（未确认收件）", ko: "인증 서비스 접수됨 (수신 미확인)" },
};

export function getMemberManagementCopy(locale: Locale) {
  return {
    title: locale === "zh" ? "公司成员与权限" : locale === "ko" ? "회사 멤버와 권한" : "メンバー・権限管理",
    subscriptionSummary: locale === "zh" ? "订阅摘要" : locale === "ko" ? "구독 요약" : "契約概要",
    purchasedSeats: locale === "zh" ? "总席位" : locale === "ko" ? "전체 좌석" : "契約ユーザー数",
    servicePeriod: locale === "zh" ? "服务期间" : locale === "ko" ? "서비스 기간" : "利用期間",
    serviceBlocked: locale === "zh" ? "当前服务状态只允许查看摘要和成员；业务操作与成员变更已暂停。" : locale === "ko" ? "현재 서비스 상태에서는 요약과 멤버만 볼 수 있으며 업무 작업과 멤버 변경은 중지됩니다." : "現在のサービス状態では概要とメンバーのみ閲覧でき、業務操作とメンバー変更は停止されています。",
    subtitle:
      locale === "zh"
        ? "查看成员和邀请状态，并按权限进行管理。"
        : locale === "ko"
          ? "멤버와 초대 상태를 확인하고 권한에 따라 관리합니다."
          : "メンバーと招待の状態を確認し、権限に応じて管理します。",
    invite: locale === "zh" ? "添加成员" : locale === "ko" ? "멤버 추가" : "メンバー追加",
    inviteDescription:
      locale === "zh"
        ? "选择权限范围后发送邀请。对方明确接受前不会成为公司成员。"
        : locale === "ko"
          ? "권한 범위를 선택해 초대합니다. 상대가 명시적으로 수락하기 전에는 회사 멤버가 되지 않습니다."
          : "付与する権限を選び、招待を送信してください。招待された方が承諾すると、会社のメンバーとして登録されます。",
    permissionGuide: locale === "zh" ? "权限范围说明" : locale === "ko" ? "권한 범위 안내" : "権限範囲の説明",
    name: locale === "zh" ? "姓名" : locale === "ko" ? "이름" : "氏名",
    email: locale === "zh" ? "邮箱" : locale === "ko" ? "이메일" : "メールアドレス",
    role: locale === "zh" ? "权限范围" : locale === "ko" ? "권한 범위" : "権限範囲",
    status: locale === "zh" ? "状态" : locale === "ko" ? "상태" : "状態",
    membershipStatus: locale === "zh" ? "成员关系状态" : locale === "ko" ? "소속 상태" : "メンバーの状態",
    invitationStatus: locale === "zh" ? "邀请状态" : locale === "ko" ? "초대 상태" : "招待の状態",
    invitationDeliveryState: locale === "zh" ? "发送状态" : locale === "ko" ? "발송 상태" : "送信状況",
    invitationDeliveryRecovery: locale === "zh"
        ? "请先在身份认证服务核对邀请；必要时手动撤销服务侧邀请，再停止本地记录并重新邀请。"
      : locale === "ko"
        ? "먼저 인증 서비스에서 초대 상태를 확인하세요. 필요하면 서비스 측 초대를 수동 취소한 뒤 로컬 기록을 중지하고 다시 초대하세요."
        : "先に認証サービスで招待状態を確認してください。必要ならサービス側の招待を手動で取り消してから、ローカル記録を停止し再招待してください。",
    invitationDeliveryInProgressRecovery: locale === "zh"
      ? "请先等待发送完成；若长时间不变，核对身份认证服务后停止本地记录（不会自动撤销服务侧邀请）。"
      : locale === "ko"
        ? "발송이 완료될 때까지 기다리세요. 오래 변하지 않으면 인증 서비스를 확인한 뒤 로컬 기록을 중지하세요(서비스 측 초대는 자동 취소되지 않음)."
        : "送信完了を待ってください。長時間変わらない場合は認証サービスを確認してからローカル記録を停止してください（サービス側の招待は自動取消されません）。",
    actions: locale === "zh" ? "操作" : locale === "ko" ? "작업" : "操作",
    saveRole: locale === "zh" ? "保存权限" : locale === "ko" ? "권한 저장" : "権限を保存",
    suspend: locale === "zh" ? "停用" : locale === "ko" ? "중지" : "停止",
    reactivate: locale === "zh" ? "恢复" : locale === "ko" ? "재활성화" : "利用を再開",
    sendInvite: locale === "zh" ? "发送邀请" : locale === "ko" ? "초대 보내기" : "招待を送信",
    sendingInvite: locale === "zh" ? "发送中…" : locale === "ko" ? "전송 중…" : "送信中…",
    revokeInvite: locale === "zh" ? "撤销邀请" : locale === "ko" ? "초대 취소" : "招待を取り消す",
    remove: locale === "zh" ? "移除成员" : locale === "ko" ? "멤버 제거" : "メンバーを削除",
    soleOwnerLocked:
      locale === "zh"
        ? "请先指定另一名公司负责人，才能修改自己的负责人权限。"
        : locale === "ko"
          ? "다른 회사 책임자를 먼저 지정해야 자신의 책임자 권한을 변경할 수 있습니다."
          : "先に別の会社責任者を指定してから、自分の責任者権限を変更してください。",
    confirmSelfDemotion:
      locale === "zh"
        ? "我确认已指定另一名公司负责人，并要降低自己的负责人权限"
        : locale === "ko"
          ? "다른 회사 책임자를 지정했으며 내 책임자 권한을 낮추는 것을 확인합니다"
          : "別の会社責任者を指定し、自分の責任者権限を下げることを確認します",
    bound: locale === "zh" ? "已绑定登录" : locale === "ko" ? "로그인 연동됨" : "ログイン連携済み",
    unbound: locale === "zh" ? "未绑定登录" : locale === "ko" ? "로그인 미연동" : "ログイン未連携",
    current: locale === "zh" ? "当前用户" : locale === "ko" ? "현재 사용자" : "現在のユーザー",
    noPermissionTitle: locale === "zh" ? "无法管理公司成员" : locale === "ko" ? "회사 멤버를 관리할 수 없습니다" : "会社メンバーを管理できません",
    noPermission:
      locale === "zh"
        ? "当前成员没有公司成员管理权限。请返回工作台，或联系公司负责人。"
        : locale === "ko"
          ? "현재 멤버에게는 회사 멤버 관리 권한이 없습니다. 워크스페이스로 돌아가거나 회사 책임자에게 문의하세요."
          : "現在のメンバーには会社メンバー管理権限がありません。ワークスペースに戻るか、会社の責任者にご確認ください。",
    backToWorkspace: locale === "zh" ? "返回工作台" : locale === "ko" ? "워크스페이스로 돌아가기" : "ワークスペースに戻る",
    localOnly:
      locale === "zh"
        ? "邀请发送后保持邀请中；受邀者使用匹配邮箱明确接受后，才会成为公司成员。"
        : locale === "ko"
          ? "초대 후에는 초대 중 상태로 유지됩니다. 초대받은 이메일로 명시적으로 수락해야 회사 멤버가 됩니다."
          : "招待先のメールアドレスで招待を承諾すると、会社のメンバーとして登録されます。それまでは招待中の状態が続きます。",
    memberList: locale === "zh" ? "成员列表" : locale === "ko" ? "멤버 목록" : "メンバー一覧",
    memberCount: (count: number) =>
      locale === "zh" ? `${count} 名成员` : locale === "ko" ? `멤버 ${count}명` : `${count}名のメンバー`,
    emptyTitle: locale === "zh" ? "当前没有成员" : locale === "ko" ? "현재 멤버가 없습니다" : "現在メンバーはいません",
    emptyDescription:
      locale === "zh"
        ? "可使用上方表单邀请第一名成员。"
        : locale === "ko"
          ? "위 양식에서 첫 멤버를 초대할 수 있습니다."
          : "上のフォームから最初のメンバーを招待できます。",
    memberLoadErrorTitle: locale === "zh" ? "暂时无法读取成员" : locale === "ko" ? "멤버를 읽을 수 없습니다" : "メンバーを読み取れません",
    memberLoadErrorDescription:
      locale === "zh"
        ? "当前公司的成员信息读取失败。请重试；权限和成员关系未被修改。"
        : locale === "ko"
          ? "현재 회사의 멤버 정보를 읽지 못했습니다. 다시 시도해 주세요. 권한과 멤버 관계는 변경되지 않았습니다."
          : "現在の会社のメンバー情報を読み取れませんでした。もう一度お試しください。権限とメンバー関係は変更されていません。",
    retry: locale === "zh" ? "重新读取" : locale === "ko" ? "다시 읽기" : "再読み込み",
  };
}

export function getMemberManagementFlash(locale: Locale, flash?: string) {
  const messages: Record<string, Record<Locale, string>> = {
    member_invited: {
      ja: "認証サービスが招待の作成を受け付けました。メールの到達は未確認です。招待された方が承諾するまで、メンバーとしては有効になりません。",
      zh: "身份认证服务已受理邀请创建请求；对方接受前仍处于邀请中，收件箱到达未确认。",
      ko: "인증 서비스가 초대 생성 요청을 접수했습니다. 수락 전에는 초대 중 상태이며 받은편지함 도착은 확인되지 않았습니다.",
    },
    member_invited_pending: {
      ja: "招待を作成しました。送信設定を確認し、招待された方に招待先のメールアドレスで承諾するよう案内してください。",
      zh: "已创建邀请，当前处于邀请中；请确认发送设置并让对方使用受邀邮箱接受。",
      ko: "초대를 만들었습니다. 발송 설정을 확인한 뒤 초대받은 이메일로 수락해 주세요.",
    },
    member_invitation_failed: {
      ja: "メンバーは招待中のまま保存されましたが、招待メールの送信に失敗しました。",
      zh: "成员已保留在邀请中，但邀请邮件发送失败；请检查设置后重试。",
      ko: "멤버는 초대 중으로 보존되었지만 초대 이메일 발송에 실패했습니다. 설정을 확인하고 다시 시도해 주세요.",
    },
    invitation_sent: {
      ja: "認証サービスが招待の作成を受け付けました。今回再送したメールの到達は未確認です。",
      zh: "身份认证服务已受理邀请创建请求；本次重试的收件箱到达未确认。",
      ko: "인증 서비스가 초대 생성 요청을 접수했습니다. 이번 재시도의 받은편지함 도착은 확인되지 않았습니다.",
    },
    invitation_pending: { ja: "招待は送信待ちとして保持されています。", zh: "邀请已保留为待发送状态。", ko: "초대가 발송 대기 상태로 유지되었습니다." },
    invitation_failed: { ja: "招待の再送信に失敗しました。", zh: "重新发送邀请失败。", ko: "초대 재전송에 실패했습니다." },
    invitation_delivery_uncertain: {
      ja: "認証サービスが招待作成を受け付けた可能性がありますが、結果を確定できませんでした。受信箱への到達は未確認です。むやみに再送せず、認証サービスと現在の招待状態を先に確認してください。",
      zh: "身份认证服务可能已受理邀请创建，但结果未能确认；收件箱到达未确认。请勿盲目重发，先核对身份认证服务与当前邀请状态。",
      ko: "인증 서비스가 초대 생성을 접수했을 수 있지만 결과를 확정하지 못했습니다. 받은편지함 도착은 확인되지 않았습니다. 무작정 다시 보내지 말고 인증 서비스와 현재 초대 상태를 확인하세요.",
    },
    invitation_delivery_in_progress: {
      ja: "別の送信処理が進行中です。完了するまで再送せず、状態を更新してください。",
      zh: "另一个发送请求正在处理中。请等待状态更新，不要重复发送。",
      ko: "다른 발송 처리가 진행 중입니다. 상태가 갱신될 때까지 다시 보내지 마세요.",
    },
    invitation_revoked: {
      ja: "ローカルの招待記録を停止しました。これは認証サービス側の招待を取り消したことを意味しません。作成済みの可能性がある場合は認証サービスを確認し、必要なら手動で取り消してください。",
      zh: "已停止本地邀请记录，但这不代表已撤销身份认证服务的邀请。如服务可能已受理，请先核对并按需手动撤销。",
      ko: "로컬 초대 기록을 중지했습니다. 인증 서비스의 초대가 취소되었다는 뜻은 아닙니다. 생성되었을 수 있다면 인증 서비스를 확인하고 필요할 때 수동으로 취소하세요.",
    },
    member_role_updated: { ja: "メンバーの権限を更新しました。", zh: "已更新成员权限。", ko: "멤버 권한을 업데이트했습니다." },
    member_suspended: { ja: "メンバーの利用を停止しました。", zh: "已暂停成员。", ko: "멤버를 중지했습니다." },
    member_reactivated: { ja: "メンバーの利用を再開しました。", zh: "已恢复成员。", ko: "멤버를 복원했습니다." },
    member_removed: { ja: "メンバーを削除しました。", zh: "已移除成员。", ko: "멤버를 제거했습니다." },
    last_owner_protected: {
      ja: "利用中の会社責任者が1人しかいないため、権限の変更や利用停止はできません。先に別の会社責任者を指定してください。",
      zh: "最后一名有效公司负责人不能降级或停用。请先指定另一名公司负责人。",
      ko: "마지막 유효 회사 책임자는 권한을 낮추거나 중지할 수 없습니다. 먼저 다른 회사 책임자를 지정하세요.",
    },
  };
  return flash ? messages[flash]?.[locale] : undefined;
}
