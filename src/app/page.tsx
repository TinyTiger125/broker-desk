import { HomeFollowupPreview } from "@/components/home-followup-preview";
import Link from "next/link";
import { changeTaskStatusAction } from "@/app/actions";
import { listBrokerageCasesForContext, getWorkCenterSnapshotForContext, seedClosedBetaDemoData } from "@/lib/data";
import { ClosedBetaDemoSeedError } from "@/lib/closed-beta-demo-fixture";
import { formatDate } from "@/lib/format";
import { listHubImportJobs } from "@/lib/hub";
import { buildHomeResumableWork } from "@/lib/home-resumable-work";
import { getLocale, type Locale } from "@/lib/locale";
import { getHomeTenantSelectionRecoveryPath } from "@/lib/tenant-recovery";
import { requireTenantSession, TenantSessionError } from "@/lib/tenant-session";
import { redirect } from "next/navigation";
import { createRequestContext } from "@/lib/visibility-resolver";
import { localizeDemoBrokerageCase } from "@/lib/demo-localization";
import { buildWorkCenterModel, type WorkCenterModel } from "@/lib/work-center";
import { WorkCenterTaskSubmitButton } from "@/components/work-center-task-action";
import { HomeModule, HomeModulePreferences } from "@/components/home-module-preferences";
import { Alert, Button, Card, Input } from "antd";
import { CalendarHomePanel } from "@/components/calendar-home-panel";
import { getCalendarModuleState } from "@/lib/calendar/module-state";

export const dynamic = "force-dynamic";

type HomePageProps = { searchParams?: Promise<{ q?: string }> };
type HomeCopy = Record<string, string>;

const copyByLocale: Record<Locale, HomeCopy> = {
  ja: {
    title: "ホーム", subtitle: "今日の優先事項、今後7日間の予定、確認待ちの案件をひとつの画面で確認します。", tenant: "ワークスペース", today: "今日の優先事項", agenda: "7日間の予定", waiting: "フォロー待ち", collapse: "閉じる", showMore: "もっと見る", weekly: "週次チェック", overdue: "期限超過", dueToday: "今日", nextSevenDays: "今後7日間", unscheduled: "日付未設定", noItems: "該当する項目はありません。", open: "開く", complete: "完了にする", completing: "更新中…", readOnly: "閲覧のみ", more: "表示できる件数に上限があります。続きは各一覧で確認してください。", recent: "保存済みの案件・資料", recentDesc: "途中から再開できる既存の案件と資料を表示します。", continueItem: "続ける", noRecent: "再開できる保存済み項目はありません。", emailSignal: "連絡記録", nextAction: "次の対応", noNextAction: "次の対応が未設定", stale: "しばらく更新されていません", limited: "一部のみ表示しています。", emptySubtitle: "既存データが追加されると、ここに表示されます。", searchPlaceholder: "案件、資料を検索", search: "検索", clear: "クリア", demoSeedRecovery: "初回データを準備できませんでした。ページを再読み込みしてください。",
  },
  zh: {
    title: "工作中枢", subtitle: "在一个页面查看今日重点、未来七日安排和等待跟进的项目。", tenant: "当前工作区", today: "今日重点", agenda: "七日议程", waiting: "等待跟进", collapse: "收起", showMore: "展开更多", weekly: "周度检查", overdue: "已逾期", dueToday: "今天", nextSevenDays: "未来七日", unscheduled: "未安排日期", noItems: "当前没有符合条件的项目。", open: "打开", complete: "标记完成", completing: "更新中…", readOnly: "仅可查看", more: "当前结果有数量上限，更多内容请到对应列表查看。", recent: "已保存的案件和资料", recentDesc: "显示可以从中断位置继续的既有案件和资料。", continueItem: "继续", noRecent: "当前没有可以继续的已保存项目。", emailSignal: "跟进记录", nextAction: "下一步", noNextAction: "尚未设置下一步", stale: "一段时间未更新", limited: "当前仅显示部分结果。", emptySubtitle: "有新的既有数据后，会显示在这里。", searchPlaceholder: "搜索案件、资料", search: "搜索", clear: "清除", demoSeedRecovery: "初始数据准备失败。请刷新页面重试。",
  },
  ko: {
    title: "업무 센터", subtitle: "오늘의 주요 업무, 향후 7일 일정, 후속 연락 대상을 한곳에서 확인합니다.", tenant: "현재 워크스페이스", today: "오늘의 주요 업무", agenda: "7일 일정", waiting: "후속 연락 대기", collapse: "접기", showMore: "더 보기", weekly: "주간 점검", overdue: "기한 초과", dueToday: "오늘", nextSevenDays: "향후 7일", unscheduled: "날짜 미정", noItems: "조건에 맞는 항목이 없습니다.", open: "열기", complete: "완료로 표시", completing: "업데이트 중…", readOnly: "보기만 가능", more: "표시 수에 제한이 있습니다. 나머지는 해당 목록에서 확인해 주세요.", recent: "저장된 안건과 자료", recentDesc: "중단한 지점부터 다시 시작할 수 있는 기존 안건과 자료를 표시합니다.", continueItem: "계속", noRecent: "다시 시작할 저장된 항목이 없습니다.", emailSignal: "후속 연락 기록", nextAction: "다음 조치", noNextAction: "다음 조치가 설정되지 않음", stale: "한동안 업데이트되지 않음", limited: "일부 결과만 표시합니다.", emptySubtitle: "기존 데이터가 추가되면 이곳에 표시됩니다.", searchPlaceholder: "안건, 자료 검색", search: "검색", clear: "지우기", demoSeedRecovery: "초기 데이터 준비에 실패했습니다. 페이지를 새로 고쳐 다시 시도하세요.",
  },
};

function dateLabel(value: Date | undefined, locale: Locale) { return value ? formatDate(value, locale) : "—"; }

function TaskRows({ model, copy, locale }: { model: WorkCenterModel; copy: HomeCopy; locale: Locale }) {
  const sections = [{ title: copy.overdue, items: model.overdueTasks }, { title: copy.dueToday, items: model.todayTasks }, { title: copy.nextSevenDays, items: model.upcomingTasks }, { title: copy.unscheduled, items: model.unscheduledTasks }].filter((section) => section.items.length > 0);
  if (sections.length === 0) return <p className="rounded-md bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-500">{copy.noItems}<span className="mt-1 block font-normal text-slate-400">{copy.emptySubtitle}</span></p>;
  const items = sections.flatMap((section) => section.items.map((item, index) => ({ ...item, sectionTitle: section.title, firstInSection: index === 0 })));
  return <HomeFollowupPreview expandLabel={copy.showMore} collapseLabel={copy.collapse}>{items.map(({ task, client, canWrite, sectionTitle, firstInSection }) => <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"> <div className="min-w-0">{firstInSection ? <h3 className="mb-1 text-sm font-black text-slate-700">{sectionTitle}</h3> : null}<Link href={`/clients/${encodeURIComponent(client.id)}#client-tasks`} className="font-bold text-slate-900 hover:text-[#002FA7] hover:underline">{task.title}</Link><p className="mt-1 text-xs font-semibold text-slate-500">{client.name} · {dateLabel(task.dueAt, locale)}</p></div>{canWrite ? <form action={changeTaskStatusAction} className="shrink-0"><input type="hidden" name="taskId" value={task.id} /><input type="hidden" name="clientId" value={client.id} /><input type="hidden" name="status" value="done" /><input type="hidden" name="previousStatus" value={task.status} /><input type="hidden" name="returnTo" value="/" /><WorkCenterTaskSubmitButton idleLabel={copy.complete} pendingLabel={copy.completing} /></form> : <span className="text-xs font-semibold text-slate-500">{copy.readOnly}</span>}</li>)}</HomeFollowupPreview>;
}

function WaitingRows({ model, copy, locale }: { model: WorkCenterModel; copy: HomeCopy; locale: Locale }) {
  const items = [...model.waitingClients, ...model.noNextActionClients, ...model.staleClients].filter((item, index, all) => all.findIndex((candidate) => candidate.client.id === item.client.id) === index).slice(0, 12);
  if (items.length === 0) return <p className="rounded-md bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-500">{copy.noItems}<span className="mt-1 block font-normal text-slate-400">{copy.emptySubtitle}</span></p>;
  return <HomeFollowupPreview expandLabel={copy.showMore} collapseLabel={copy.collapse}>{items.map(({ client }) => <li key={client.id} className="py-3 first:pt-0 last:pb-0"><Link href={`/clients/${encodeURIComponent(client.id)}#client-follow-ups`} className="group block cursor-pointer rounded-md py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002FA7]"><span className="block font-bold text-slate-900 group-hover:text-[#002FA7] group-hover:underline">{client.name}</span><span className="mt-1 block text-xs font-semibold text-slate-500 group-hover:text-[#002FA7]">{client.nextFollowUpAt ? `${copy.nextAction}: ${dateLabel(client.nextFollowUpAt, locale)}` : copy.noNextAction}{!client.lastContactedAt ? ` · ${copy.stale}` : ""}</span></Link></li>)}</HomeFollowupPreview>;
}

function WeeklyRows({ model, copy, locale }: { model: WorkCenterModel; copy: HomeCopy; locale: Locale }) {
  const days = model.days.filter((day) => day.tasks.length > 0 || day.followUps.length > 0);
  if (days.length === 0) return <p className="rounded-md bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-500">{copy.noItems}<span className="mt-1 block font-normal text-slate-400">{copy.emptySubtitle}</span></p>;
  return <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{days.map((day) => <li key={day.key} className="rounded-md border border-slate-200 bg-slate-50 p-3"><p className="text-sm font-black text-slate-800">{dateLabel(day.date, locale)}</p><p className="mt-1 text-xs font-semibold text-slate-500">{day.tasks.length} · {day.followUps.length}</p></li>)}</ul>;
}

function RecentWork({ copy, items }: { copy: HomeCopy; items: ReturnType<typeof buildHomeResumableWork> }) {
  if (items.length === 0) return <p className="mt-4 rounded-md bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-500">{copy.noRecent}</p>;
  return <ul className="mt-4 divide-y divide-slate-100">{items.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"><div className="min-w-0"><p className="truncate text-sm font-black text-slate-900">{item.title}</p><p className="mt-1 text-xs font-semibold text-slate-500">{item.reason}</p></div><Link href={item.href} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-sm font-black text-[#002FA7] hover:underline">{copy.continueItem}</Link></li>)}</ul>;
}

function CommunicationSignals({ model, copy, locale }: { model: WorkCenterModel; copy: HomeCopy; locale: Locale }) {
  const signals = model.communicationSignals.slice(0, 8);
  if (signals.length === 0) return <p className="text-sm font-semibold text-slate-500">{copy.noItems}</p>;
  return <ul className="divide-y divide-slate-100">{signals.map(({ followUp, client }) => <li key={followUp.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"><div className="min-w-0"><Link href={`/clients/${encodeURIComponent(client.id)}#client-follow-ups`} className="text-sm font-bold text-slate-900 hover:text-[#002FA7] hover:underline">{client.name}</Link><p className="mt-1 text-xs font-semibold text-slate-500">{copy.emailSignal} · {dateLabel(followUp.createdAt, locale)}</p><p className="mt-1 text-xs text-slate-600">{followUp.nextAction ?? copy.noNextAction}</p></div><Link href={`/clients/${encodeURIComponent(client.id)}#client-follow-ups`} className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-black text-[#002FA7] hover:underline">{copy.open}</Link></li>)}</ul>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [params, locale] = await Promise.all([searchParams ?? Promise.resolve(undefined), getLocale()]);
  let session;
  try { session = await requireTenantSession({ permission: "tenant.read" }); } catch (error) { if (error instanceof TenantSessionError) { const recoveryPath = getHomeTenantSelectionRecoveryPath(error.code); if (recoveryPath) redirect(recoveryPath); } throw error; }
  // The membership transition is already committed by invitation acceptance.
  // Ensure the closed-beta fixture at the first authenticated landing instead
  // so a transient seed failure can be retried by refreshing this page. A
  // recognized closed-beta failure is shown; an ordinary tenant's optional
  // probe is ignored so it cannot take down the normal work center.
  let demoSeedError = false;
  try {
    await seedClosedBetaDemoData({ tenantId: session.tenant.id, userId: session.user.id });
  } catch (error) {
    if (error instanceof ClosedBetaDemoSeedError) demoSeedError = true;
  }
  let calendarModuleStatus: "enabled" | "disabled" | "unavailable" = "unavailable";
  try {
    calendarModuleStatus = (await getCalendarModuleState(session.tenant.id)).enabled ? "enabled" : "disabled";
  } catch {
    calendarModuleStatus = "unavailable";
  }
  const copy = copyByLocale[locale];
  const searchQuery = params?.q?.trim() ?? "";
  const requestContext = createRequestContext(session);
  const [snapshot, visibleCases, importJobs] = await Promise.all([getWorkCenterSnapshotForContext({ context: requestContext }), listBrokerageCasesForContext({ context: requestContext, limit: 50 }), listHubImportJobs({ userId: session.user.id, tenantId: session.tenant.id }, locale)]);
  const model = buildWorkCenterModel(snapshot);
  const cases = visibleCases.flatMap((entry) => { if (!entry.brokerageCase) return []; const item = localizeDemoBrokerageCase(locale, entry.brokerageCase); return [{ id: item.id, title: item.caseTitle, status: item.status, updatedAt: item.updatedAt, sourceImportJobIds: item.sourceImportJobIds }]; });
  const recentItems = buildHomeResumableWork({ locale, query: searchQuery, cases, importJobs });
  const homeModuleLabels = locale === "zh"
    ? { today: "今日重点", waiting: "等待跟进", agenda: "七日议程", weekly: "周度检查", recent: "已保存的案件和资料" }
    : locale === "ko"
      ? { today: "오늘의 주요 업무", waiting: "후속 연락 대기", agenda: "7일 일정", weekly: "주간 점검", recent: "저장된 안건과 자료" }
      : { today: "今日の優先事項", waiting: "フォロー待ち", agenda: "7日間の予定", weekly: "週次チェック", recent: "保存済みの案件・資料" };
  const homeModuleUi = locale === "zh"
    ? { button: "调整主页显示", title: "主页模块", description: "可以隐藏不常用模块并调整顺序；导航始终保留，随时可以恢复默认。", hide: "隐藏", show: "显示", moveUp: "上移", moveDown: "下移", restore: "恢复默认", empty: "已隐藏全部主页模块，请从上方设置中恢复显示。" }
    : locale === "ko"
      ? { button: "홈 표시 조정", title: "홈 모듈", description: "자주 쓰지 않는 모듈을 숨기고 순서를 바꿀 수 있습니다. 내비게이션은 항상 남고 기본값으로 되돌릴 수 있습니다.", hide: "숨기기", show: "표시", moveUp: "위로", moveDown: "아래로", restore: "기본값 복원", empty: "홈 모듈을 모두 숨겼습니다. 위 설정에서 다시 표시하세요." }
      : { button: "ホーム表示を調整", title: "ホームの表示項目", description: "使わない項目を非表示にし、順番を変更できます。ナビゲーションは常に残り、いつでも初期状態に戻せます。", hide: "隠す", show: "表示", moveUp: "上へ", moveDown: "下へ", restore: "初期状態に戻す", empty: "ホームの表示項目をすべて隠しています。上の設定から表示を戻してください。" };
  const calendarUnavailableText = locale === "zh" ? "业务日历暂时不可用。当前未确认启用状态，因此不会显示入口。" : locale === "ko" ? "업무 캘린더를 일시적으로 사용할 수 없습니다. 사용 상태를 확인하지 못해 진입점을 표시하지 않습니다." : "業務カレンダーの状態を確認できないため、入口を表示していません。";
  const homeSubtitle = calendarModuleStatus === "enabled"
    ? copy.subtitle
    : locale === "zh"
      ? "在一个页面查看今日重点和等待跟进的项目。"
      : locale === "ko"
        ? "오늘의 주요 업무와 후속 연락 대상을 한곳에서 확인합니다."
        : "今日の優先事項と確認待ちの案件をひとつの画面で確認します。";
  const calendarPanel = calendarModuleStatus === "enabled"
    ? <CalendarHomePanel locale={locale} />
    : calendarModuleStatus === "unavailable"
      ? <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 text-sm font-semibold text-amber-900" role="status">{calendarUnavailableText}</div>
      : null;
  return <main className="bd-page bd-home-page space-y-6"><header className="bd-page-header px-6 py-6 sm:px-8"><div className="min-w-0"><p className="text-xs font-black text-[#002FA7]">{copy.tenant}: {session.tenant.name}</p><h1 className="mt-2 text-3xl font-black leading-tight tracking-normal text-slate-950 sm:text-4xl">{copy.title}</h1><p className="mt-3 max-w-3xl text-sm font-semibold leading-6 text-slate-600">{homeSubtitle}</p></div><form action="/" className="mt-5 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="sr-only" htmlFor="home-search">{copy.search}</label><Input id="home-search" name="q" size="large" defaultValue={searchQuery} placeholder={copy.searchPlaceholder} /><Button size="large" htmlType="submit">{copy.search}</Button>{searchQuery ? <Button href="/" size="large" className="sm:col-span-2">{copy.clear}</Button> : null}</form></header>{demoSeedError ? <Alert type="warning" showIcon title={copy.demoSeedRecovery} /> : null}{model.truncated || importJobs.length > 8 ? <Alert type="warning" showIcon title={model.truncated ? copy.more : copy.limited} /> : null}{calendarPanel}<HomeModulePreferences
          layoutId="home-module-layout"
          storageKey={`bd-home-preferences:${session.user.id}:${session.tenant.id}`}
          labels={homeModuleLabels}
          disabledIds={calendarModuleStatus === "enabled" ? [] : ["agenda"]}
          ui={homeModuleUi}
        ><HomeModule id="today"><Card variant="borderless" className="bd-antd-surface h-full" styles={{ body: { padding: 20 } }}><div><h2 id="work-center-today" className="text-xl font-black text-slate-950">{copy.today}</h2><p className="mt-1 text-sm font-semibold text-slate-600">{copy.overdue} · {copy.dueToday}</p></div><div className="mt-5 flex flex-1 flex-col"><TaskRows model={model} copy={copy} locale={locale} /></div></Card></HomeModule><HomeModule id="waiting"><Card variant="borderless" className="bd-antd-surface h-full" styles={{ body: { padding: 20 } }}><div><h2 id="work-center-waiting" className="text-xl font-black text-slate-950">{copy.waiting}</h2><p className="mt-1 text-sm font-semibold text-slate-600">{copy.nextAction}</p></div><div className="mt-5 flex flex-1 flex-col"><WaitingRows model={model} copy={copy} locale={locale} /></div></Card></HomeModule><HomeModule id="agenda"><Card variant="borderless" className="bd-antd-surface" styles={{ body: { padding: 20 } }}><h2 id="work-center-agenda" className="text-xl font-black text-slate-950">{copy.agenda}</h2><p className="mt-1 text-sm font-semibold text-slate-600">{copy.nextSevenDays}</p><div className="mt-5"><WeeklyRows model={model} copy={copy} locale={locale} /></div></Card></HomeModule><HomeModule id="weekly"><Card variant="borderless" className="bd-antd-surface" styles={{ body: { padding: 20 } }}><h2 id="work-center-weekly" className="text-xl font-black text-slate-950">{copy.weekly}</h2><p className="mt-1 text-sm font-semibold text-slate-600">{copy.emailSignal}</p><div className="mt-5"><CommunicationSignals model={model} copy={copy} locale={locale} /></div></Card></HomeModule><HomeModule id="recent"><Card variant="borderless" className="bd-antd-surface" styles={{ body: { padding: 20 } }}><h2 id="work-center-recent" className="text-xl font-black text-slate-950">{copy.recent}</h2><p className="mt-1 text-sm font-semibold leading-6 text-slate-600">{copy.recentDesc}</p><RecentWork copy={copy} items={recentItems} /></Card></HomeModule></HomeModulePreferences></main>;
}
