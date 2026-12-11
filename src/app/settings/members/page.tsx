import Link from "next/link";
import { redirect } from "next/navigation";
import {
  inviteTenantMemberAction,
  revokeTenantMemberInvitationAction,
  sendTenantMemberInvitationAction,
  updateTenantMemberRoleAction,
  updateTenantMemberStatusAction,
} from "@/app/actions";
import { PageFrame, PageHeader, StateSurface, WorklistShell } from "@/components/layout-system";
import { InvitationSubmitButton } from "@/components/invitation-submit-button";
import { listTenantMembersForAuthenticatedTenant, type TenantCapabilityPreset } from "@/lib/data";
import { getLocale, type Locale } from "@/lib/locale";
import {
  getMemberManagementCopy,
  getMemberManagementFlash,
  INVITATION_DELIVERY_STATE_LABELS,
  INVITATION_STATUS_LABELS,
  MEMBER_CAPABILITY_DESCRIPTIONS,
  MEMBER_CAPABILITY_LABELS,
  MEMBER_CAPABILITY_PRESETS,
  MEMBERSHIP_STATUS_LABELS,
} from "@/lib/member-management-copy";
import { capabilityHasTenantPermission } from "@/lib/tenant-permissions";
import { getTenantCapability, requireTenantReadOnlySession, TenantSessionError } from "@/lib/tenant-session";
import { countTenantSeatUsage, getTenantServiceStatusLabel, isTenantServiceOperational } from "@/lib/tenant-service";
import { Alert, Button, Card, Input, Statistic, Tag } from "antd";
import { NativeFormSelect } from "@/components/native-form-select";

export const dynamic = "force-dynamic";

type MembersPageProps = { searchParams?: Promise<{ flash?: string }> };

function capabilityForMember(member: { capability?: TenantCapabilityPreset }): TenantCapabilityPreset {
  return member.capability ?? "ordinary_member";
}

function isActiveCompanyOwner(member: { status: string; role: string; capability?: TenantCapabilityPreset }) {
  return member.status === "active" && member.role === "tenant_owner" && member.capability === "company_owner";
}

function CapabilityGuide({ locale, title }: { locale: Locale; title: string }) {
  return (
    <section aria-labelledby="member-capability-guide" className="border-t border-slate-200 pt-4">
      <h3 id="member-capability-guide" className="text-sm font-bold text-slate-900">{title}</h3>
      <dl className="mt-3 grid gap-3 lg:grid-cols-3">
        {MEMBER_CAPABILITY_PRESETS.map((preset) => (
          <div key={preset} className="min-w-0 border-l-2 border-blue-200 pl-3">
            <dt className="text-sm font-bold text-slate-900">{MEMBER_CAPABILITY_LABELS[preset][locale]}</dt>
            <dd className="mt-1 break-words text-xs leading-5 text-slate-600">{MEMBER_CAPABILITY_DESCRIPTIONS[preset][locale]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function TenantMembersPage({ searchParams }: MembersPageProps) {
  const localePromise = getLocale();
  let session;
  try {
    session = await requireTenantReadOnlySession();
  } catch (error) {
    if (error instanceof TenantSessionError && error.code === "tenant_selection_required") redirect("/workspace");
    throw error;
  }

  const locale = await localePromise;
  const ui = getMemberManagementCopy(locale);
  const currentCapability = getTenantCapability(session.membership);
  const subscriptionOperational = isTenantServiceOperational(session.serviceState);
  const canManageMembers = capabilityHasTenantPermission(currentCapability, "member.invite");

  if (!canManageMembers) {
    return (
      <PageFrame className="space-y-6">
        <PageHeader title={ui.title} description={ui.subtitle} />
        <StateSurface
          tone="permission"
          title={ui.noPermissionTitle}
          description={ui.noPermission}
          action={<Link href="/" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800">{ui.backToWorkspace}</Link>}
        />
      </PageFrame>
    );
  }

  const params = searchParams ? await searchParams : undefined;
  const feedback = getMemberManagementFlash(locale, params?.flash);
  const failedFeedbackKeys = new Set(["member_invitation_failed", "invitation_failed", "last_owner_protected"]);
  const feedbackFailed = params?.flash ? failedFeedbackKeys.has(params.flash) : false;
  const neutralFeedbackKeys = new Set(["member_invited_pending", "invitation_pending", "invitation_delivery_uncertain", "invitation_delivery_in_progress"]);
  const feedbackPending = params?.flash ? neutralFeedbackKeys.has(params.flash) : false;
  let members: Awaited<ReturnType<typeof listTenantMembersForAuthenticatedTenant>> = [];
  let membersLoadFailed = false;
  try {
    members = await listTenantMembersForAuthenticatedTenant({ tenantId: session.tenant.id, externalAuthSubject: session.user.externalAuthSubject });
  } catch {
    membersLoadFailed = true;
  }

  const canInvite = subscriptionOperational && capabilityHasTenantPermission(currentCapability, "member.invite");
  const canUpdateRole = subscriptionOperational && capabilityHasTenantPermission(currentCapability, "member.update_role");
  const canRemove = subscriptionOperational && capabilityHasTenantPermission(currentCapability, "member.remove");
  const activeOwnerCount = members.filter(isActiveCompanyOwner).length;
  const isCurrentMember = (member: (typeof members)[number]) => member.id === session.membership.id || member.user.id === session.user.id;
  const currentPreset = capabilityForMember(session.membership);
  const usedSeatCount = countTenantSeatUsage(members);

  const invitePanel = (
    <section aria-labelledby="member-invite-title" className="space-y-4">
      <div>
        <h2 id="member-invite-title" className="text-base font-bold text-slate-900">{ui.invite}</h2>
        <p className="mt-1 break-words text-sm leading-6 text-slate-600">{ui.inviteDescription}</p>
      </div>
      {canInvite ? (
        <form action={inviteTenantMemberAction} className="grid gap-3 md:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_220px_auto] 2xl:items-end">
          <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700"><span>{ui.name}</span><Input size="large" name="name" /></label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700"><span>{ui.email}</span><Input size="large" name="email" type="email" required /></label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
            <span>{ui.role}</span>
            <NativeFormSelect name="capabilityPreset" defaultValue="ordinary_member" options={MEMBER_CAPABILITY_PRESETS.map((preset) => ({ value: preset, label: MEMBER_CAPABILITY_LABELS[preset][locale] }))} className="w-full" />
          </label>
          <Button type="primary" size="large" htmlType="submit">{ui.invite}</Button>
        </form>
      ) : <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{subscriptionOperational ? ui.noPermission : ui.serviceBlocked}</p>}
      <CapabilityGuide locale={locale} title={ui.permissionGuide} />
    </section>
  );

  const memberItems = members.length > 0 ? (
    <section aria-labelledby="member-list-title">
      <h2 id="member-list-title" className="sr-only">{ui.memberList}</h2>
      <div className="hidden grid-cols-[minmax(0,1.25fr)_minmax(16rem,1.25fr)_minmax(0,1fr)_minmax(15rem,1.1fr)] gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-500 lg:grid">
        <span>{ui.name}</span><span>{ui.role}</span><span>{ui.status}</span><span>{ui.actions}</span>
      </div>
      <div className="divide-y divide-slate-200">
        {members.map((member) => {
          const preset = capabilityForMember(member);
          const deliveryState = member.invitationDeliveryState ?? "ready";
          const deliveryBlocked = deliveryState === "sending" || deliveryState === "unknown";
          return (
            <article key={member.id} className="grid min-w-0 gap-4 px-4 py-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(16rem,1.25fr)_minmax(0,1fr)_minmax(15rem,1.1fr)] lg:items-start lg:px-5">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-bold text-slate-900">{member.user.name}{isCurrentMember(member) ? <span className="ml-2 inline-flex rounded-full bg-blue-100 px-2 py-1 text-[11px] font-bold text-blue-800">{ui.current}</span> : null}</h3>
                <p className="mt-1 break-all text-xs leading-5 text-slate-500">{member.user.email}</p>
              </div>

              <div className="min-w-0">
                <div className="mb-2 text-xs font-semibold text-slate-500 lg:hidden">{ui.role}</div>
                {member.status === "removed" ? (
                  <div><span className="text-sm font-semibold text-slate-700">{MEMBER_CAPABILITY_LABELS[preset][locale]}</span><p className="mt-1 break-words text-xs leading-5 text-slate-500">{MEMBER_CAPABILITY_DESCRIPTIONS[preset][locale]}</p></div>
                ) : isCurrentMember(member) && isActiveCompanyOwner(member) && activeOwnerCount <= 1 ? (
                  <div className="space-y-1"><span className="block text-sm font-semibold text-slate-700">{MEMBER_CAPABILITY_LABELS.company_owner[locale]}</span><span className="block break-words text-xs leading-5 text-amber-700">{ui.soleOwnerLocked}</span></div>
                ) : (
                  <form action={updateTenantMemberRoleAction} className="flex min-w-0 flex-wrap items-center gap-2">
                    <input type="hidden" name="membershipId" value={member.id} />
                    <NativeFormSelect name="capabilityPreset" aria-label={`${ui.role}: ${member.user.name}`} defaultValue={preset} disabled={!canUpdateRole} options={MEMBER_CAPABILITY_PRESETS.map((optionPreset) => ({ value: optionPreset, label: MEMBER_CAPABILITY_LABELS[optionPreset][locale] }))} className="min-w-0 max-w-full flex-1" />
                    {isCurrentMember(member) && isActiveCompanyOwner(member) && activeOwnerCount > 1 ? (
                      <label className="flex min-h-11 basis-full items-start gap-2 break-words text-xs leading-5 text-amber-700"><input type="checkbox" name="confirmSelfDemotion" value="true" required className="mt-1 h-5 w-5 shrink-0" /><span>{ui.confirmSelfDemotion}</span></label>
                    ) : null}
                    {canUpdateRole ? <button aria-label={`${ui.saveRole}: ${member.user.name} (${member.user.email})`} type="submit" className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700">{ui.saveRole}</button> : null}
                  </form>
                )}
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-bold">
                <span className="basis-full text-xs font-semibold text-slate-500 lg:hidden">{ui.status}</span>
                <Tag color={member.status === "active" ? "success" : member.status === "invited" ? "warning" : member.status === "removed" ? "error" : undefined}>{ui.membershipStatus}: {MEMBERSHIP_STATUS_LABELS[member.status][locale]}</Tag>
                <Tag color={member.invitationStatus === "accepted" ? "success" : member.invitationStatus === "pending" ? "processing" : member.invitationStatus === "failed" || member.invitationStatus === "expired" ? "error" : undefined}>{ui.invitationStatus}: {INVITATION_STATUS_LABELS[member.invitationStatus][locale]}</Tag>
                <Tag color={deliveryState === "unknown" ? "warning" : deliveryState === "sending" ? "processing" : deliveryState === "provider_accepted" ? "success" : undefined}>{ui.invitationDeliveryState}: {INVITATION_DELIVERY_STATE_LABELS[deliveryState][locale]}</Tag>
                {deliveryState === "unknown" ? <span className="basis-full break-words text-xs font-semibold text-amber-800">{ui.invitationDeliveryRecovery}</span> : deliveryState === "sending" ? <span className="basis-full break-words text-xs font-semibold text-blue-800">{ui.invitationDeliveryInProgressRecovery}</span> : null}
                <Tag color={member.user.externalAuthSubject ? "success" : undefined}>{member.user.externalAuthSubject ? ui.bound : ui.unbound}</Tag>
              </div>

              <div className="flex min-w-0 flex-wrap gap-2">
                <span className="basis-full text-xs font-semibold text-slate-500 lg:hidden">{ui.actions}</span>
                {canInvite && member.status === "invited" && !deliveryBlocked ? <form action={sendTenantMemberInvitationAction}><input type="hidden" name="membershipId" value={member.id} /><InvitationSubmitButton ariaLabel={`${ui.sendInvite}: ${member.user.name} (${member.user.email})`} label={ui.sendInvite} pendingLabel={ui.sendingInvite} className="min-h-11 rounded-lg px-3 py-2 text-sm font-bold disabled:cursor-wait disabled:opacity-60" /></form> : null}
                {canRemove && member.status === "invited" ? <form action={revokeTenantMemberInvitationAction}><input type="hidden" name="membershipId" value={member.id} /><button type="submit" aria-label={`${ui.revokeInvite}: ${member.user.name} (${member.user.email})`} className="min-h-11 rounded-lg border border-rose-200 px-3 py-2 text-sm font-bold text-rose-700">{ui.revokeInvite}</button></form> : null}
                {canRemove && member.status === "active" && member.id !== session.membership.id ? <form action={updateTenantMemberStatusAction}><input type="hidden" name="membershipId" value={member.id} /><input type="hidden" name="status" value="removed" /><button type="submit" aria-label={`${ui.remove}: ${member.user.name} (${member.user.email})`} className="min-h-11 rounded-lg border border-rose-200 px-3 py-2 text-sm font-bold text-rose-700">{ui.remove}</button></form> : null}
                {canRemove && (member.status === "active" || member.status === "suspended") ? (
                  <form action={updateTenantMemberStatusAction}><input type="hidden" name="membershipId" value={member.id} /><input type="hidden" name="status" value={member.status === "active" ? "suspended" : "active"} /><button type="submit" aria-label={`${member.status === "active" ? ui.suspend : ui.reactivate}: ${member.user.name} (${member.user.email})`} disabled={member.id === session.membership.id && member.status === "active"} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">{member.status === "active" ? ui.suspend : ui.reactivate}</button></form>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  ) : undefined;

  const state = membersLoadFailed ? (
    <StateSurface tone="error" title={ui.memberLoadErrorTitle} description={ui.memberLoadErrorDescription} action={<Link href="/settings/members" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-slate-950 px-4 py-2 text-sm font-bold text-white">{ui.retry}</Link>} />
  ) : members.length === 0 ? <StateSurface tone="empty" title={ui.emptyTitle} description={ui.emptyDescription} /> : undefined;

  return (
    <PageFrame className="space-y-6">
      <PageHeader title={ui.title} description={ui.subtitle}>
        <div className="max-w-xl border-l-2 border-blue-300 pl-3 text-left"><div className="text-sm font-bold text-slate-900">{MEMBER_CAPABILITY_LABELS[currentPreset][locale]}</div><p className="mt-1 break-words text-xs leading-5 text-slate-600">{MEMBER_CAPABILITY_DESCRIPTIONS[currentPreset][locale]}</p></div>
      </PageHeader>
      <Card variant="borderless" className="bd-antd-surface" aria-label={ui.subscriptionSummary} styles={{ body: { padding: 16 } }}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Statistic title={ui.subscriptionSummary} value={getTenantServiceStatusLabel(session.serviceState.status, locale)} />
          <Statistic title={ui.purchasedSeats} value={`${usedSeatCount} / ${session.tenant.purchasedSeatCount}`} suffix={`(${Math.max(0, session.tenant.purchasedSeatCount - usedSeatCount)} ${locale === "zh" ? "剩余" : locale === "ko" ? "남음" : "残"})`} />
          <Statistic title={ui.servicePeriod} value={`${session.tenant.serviceStartAt ?? "-"} — ${session.tenant.serviceEndAt ?? "-"}`} />
        </div>
      </Card>
      {feedback ? <Alert className="bd-antd-feedback" role={feedbackFailed ? "alert" : "status"} aria-live={feedbackFailed ? "assertive" : "polite"} type={feedbackFailed ? "error" : feedbackPending ? "warning" : "success"} showIcon title={feedback} /> : null}
      <WorklistShell aria-label={ui.memberList} controls={invitePanel} summary={!membersLoadFailed ? <p className="text-sm font-bold text-slate-700">{ui.memberCount(members.length)}</p> : undefined} items={memberItems} state={state} />
    </PageFrame>
  );
}
