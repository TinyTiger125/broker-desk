# Broker Desk 当前工作交接

> 本文件是唯一活动交接和进度入口，不重复产品、架构或历史正文。
> Last updated: 2026-12-16.

## 2026-12-16 · BD-1216-REL-OPS01 · 正式发布候选预检

- Neo 当前裁决：仅准备 TASK-052 封闭测试入口收起与 TASK-053 新版账户运营的单运营者发布候选；不夹带其他任务、无关文件或数据库执行。
- 候选来源为 `f2c0019`，目标产品树取 `3c37d06` 的完整代码、测试和迁移字节；不包含制度收口提交 `6d3f297`。本阶段不向 GitHub、Vercel、正式库或 `127.0.0.1:3253` 写入。
- 三项已知并发问题按单运营者裁决延期；本条不把现有独立验收的 `NO-GO` 改写成产品整体通过，也不替数据库岗执行迁移。
- 当前工作只包括临时隔离候选、业务 diff、格式/工作流/必要构建预检和发布落点核对；远端写入须等待后续交付指令。

## 2026-12-16 · TASK-053 · BD-1215-OPS · PM03 本地整合收口

- WorkId：`BD-1215-OPS-PM03`。工作树为指定隔离工作树（绝对路径不入库），分支 `bd-1215-accounts-local`；基线仍为 `f2c0019` 的后代。原有未提交业务/测试改动全部保留，当前任务状态为 `In Review`。
- 本轮只做独立复核、治理更新和本地整合；不派生代理、不改业务代码、不切换分支、不回滚、不推送、不部署、不外联、不写云端/正式数据库、不使用真实账号/客户数据、不发送真实邀请、不付费调用。
- 当前复核结果：账户 UI、`npm run test:production-security`、`npm run test:workflow-rules`、`npm run test:invitation-submit`、`git diff --check` 均 PASS；本地 `npm run build` 完成并通过 postbuild，保留 4 条既有动态文件系统 tracing warning；未宣称最终 SHA 已跑 CI。
- QA3 既有证据仍是本地合成浏览器证据：试用开户并刷新重开、冻结取消、并发过期写入拒绝且草稿保留均通过；报告为 `passed=4 failed=0 pageErrors=0 externalRequests=0`。本轮不重做 QA3，不向 `127.0.0.1:3253` 提交任何请求，现有服务保留。
- 本地试用仅对上述核心合成路径、静态门和构建结果判定通过；完整 TASK-053 仍不宣称 Ready/Done。正式发布保持 `NO-GO`，真实认证/正式库/真实邀请/CI/完整 Preview 或 Production 运行验收仍未取得。
- 101/124 与两条道路属于 BD-1212 独立读取路径证据，不是 TASK-053 账户运营验收：历史 101 是 124 个明确原文值中的历史评分基线；道路行身份、正式 schema/合并和完整道路字段仍有未验边界。本轮不修改、不重算、不将其写成当前账户任务结果。
- 本轮收口后按实际当前写集创建单一本地 scoped commit；历史交付记录不属于代码发布写集。产品负责人此前的完整验收 `NO-GO` 仍保留，Neo 当前裁决仅允许本轮形成单运营者发布候选。

## 2026-12-15 · TASK-053 · BD-1215-OPS · PM02B 退回治理收口

- WorkId：`BD-1215-OPS-PM02B`。当前工作树为指定隔离工作树（绝对路径不入库），分支 `bd-1215-accounts-local`，HEAD `e87337a`，确认是 `f2c0019` 的后代。
- `BD-1215-OPS-REV01` 已判 `NO-GO`，退回实现/测试/治理收口。本轮只同步治理：既有未提交半成品全部保留，不回滚、不切换分支、不提交、不推送、不部署、不写云端/真实数据。
- 本轮项目经理实际写集仅为 `BACKLOG.md` 的 TASK-053 登记、本文、`docs/tasks/TASK-053.md` 和内部交接清单；不修改业务代码、迁移、检查合同或测试。
- `127.0.0.1:3253` 及其 100 机构独立临时库保持原样，本轮不提交任何请求。后续 UI 工程师可修正 live-route 邀请合同，整改岗可修正账户提交处理、账户 Action 片段及原有写集/测试；这些是后续授权，不是本轮成果。
- 剩余门禁包括实际隔离浏览器矩阵、东京时区登录时间、三语历史事件文案、冲突/校验错误反馈，以及权限、重开、月末和 memory/Postgres 一致性证据。当前状态严格保持 `In Progress`，不得标记 `Ready` 或 `Done`。
- 本轮只运行 `npm run test:workflow-rules` 与 `git diff --check`；其结果只证明治理文件/差异格式，不证明业务通过。详见 [TASK-053](../tasks/TASK-053.md) 与内部交接清单。

## 2026-12-15 · TASK-052 · BD-1215-ACCOUNTS

TASK-051 已于 12 月 14 日发布，正式提交 f2c0019。当前 [TASK-052](../tasks/TASK-052.md) 仅本地合并账号管理入口，分支 bd-1215-accounts-local。已验证账号页、旧路由、权限及历史数据兼容性，具体写集和证据见任务卡。待独立复核及 Neo 发布决定，未变更线上。下方为历史记录。

## 2026-12-13 · TASK-051 · BD-1213-SECURE

本地候选来自 d71f7a1，分支 bd-1213-security-admin。交付范围与证据见 [TASK-051](../tasks/TASK-051.md)。本地隔离库和合成身份验证，未发布、未写正式库。下方为历史记录。

## 2026-10-05 本地视觉统一回合交接

- 基线：`e5b8ad3318869f40259af34f6ae652969e20b94a`，分支 `codex/tokyo-main-integration-20261005`，与 `origin/main` 一致；既有 `AGENTS.md` 未提交改动保持不动。
- 本轮只做现有视觉系统内的局部统一：`src/app/globals.css`、`src/app/import-center/page.tsx`、`src/app/output-center/page.tsx`、`src/components/input-extraction-review.tsx`、`src/components/page-flash-banner.tsx`。导入页新增选择→保存确认→确认→完了步骤轨道；核对/输出状态徽标、主操作、flash/保存反馈改用既有 `--bd-*` token；业务动作、数据、权限、AI/API、数据库与生产配置未改。
- 最终浏览器证据：`/tmp/broker-desk-ui-flow-kZqQPX/report.json` 及同目录截图；重启本地 Next 后 `/`、`/import-center`、案件、客户、物件、`/output-center`、成员页通过，导入映射恢复、重复提交、真实临时 PostgreSQL 计数和案件核对保存/重开通过。
- 工程门：`git diff --check`、lint（仅既有 `guarantee-g1-slice1/client.tsx` 两条 warning）、typecheck、`npm run build`（含 prebuild/postbuild）通过；`npm run verify:public-beta` 已在临时 PostgreSQL 下通过至 `test:guarantee-template-publication`，随后因缺少明确的 `TASK038_PUBLICATION_DATABASE_URL` 停止。没有猜测该外部/专用数据库地址，也没有用本地 mock 冒充该门禁。
- 当前状态：代码已完成本地提交，等待独立只读审查；在审查与专用数据库门禁补齐前不 push、不部署、不改 Vercel alias、不做迁移、不发送邮件。下一步是独立审查本轮 5 个源码文件和截图，再由项目经理决定是否进入正常发布流程。

## 2026-10-03 版本台账治理收口

- 唯一版本、部署与迁移 manifest 已建立于 RELEASE_VERSION_LEDGER.md，本节只保留交接指针，不复制其正文。
- 当前 selected candidate 的应用基线是 detached worktree commit 9bc001b20c397bf054dc5fb23561c41d821d85f5；本轮治理提交可位于其上。既有未提交 AGENTS.md 规则块保持原样，不属于本轮写集。
- GitHub PR #16 合并 SHA 701a8bdbdc86073f60cd07cfdfd79da73925295d 已核实为 18-file invitation delivery hotfix，但 Tokyo Production 当前 production_migrations_required；它是 DEPLOYED_NOT_ACCEPTED，不是已验证发布。
- 上一 Tokyo Production 0f18d6ccc1b4c2fc921ae05f0978de6b7ac0c3b5 / dpl_BqYgpSjbArxFDUSxskzngSXpNQBK 只记录为 PREVIOUSLY_VERIFIED_NOT_RECHECKED；本轮未执行 Production migration、APPONLY 回退、部署或远端写入。
- 台账校验器为 scripts/check-release-version-ledger.mjs；本轮只运行定向台账检查、diff check 与状态核对，不重复无关旧测试。

## 2026-09-30 单入口工作流更新

- 当前统一候选：`broker-desk-recovery-delivery-20260922`，分支 `fix/tokyo-production-build-command`；本轮复核起点是 `eadc87dd8a49fa95446c80c55a14be42e6a1938a`，其后已有本地提交 `8f63f46`，本轮修复仍只在该候选内收口。它与旧 `broker-desk-web-dev` worktree（`task040-property-page-integrated`，HEAD `481a22b786d476740aa31b23ba706bb80b3bd672`）是同一仓库的独立 worktree，双方互不为祖先；本次不删除、重置、迁移、合并或覆盖任一工作树的未提交改动。
- 版本、部署与验收必须分层记录：本地候选是当前 recovery HEAD `eadc87d`（含既有未提交改动）；远端 GitHub `main` 是 PR #15 合并提交 `0f18d6c`（[PR #15](https://github.com/TinyTiger125/broker-desk/pull/15)），该 SHA 不在当前本地 refs 中，本次未 fetch。PR #14/#15 的最终 checks 在 PR 页面显示通过，用户提供的远端调查另记录当前无开放 PR；Actions 详情页本次未作为独立状态源使用（[Actions run](https://github.com/TinyTiger125/broker-desk/actions/runs/36025234296)）。用户提供的 Vercel 记录称 `broker-desk-staging` 的 `main=0f18d6c` 部署为 `READY` 且 target=`production`（[部署记录](https://vercel.com/neos-projects-d66edfc8/broker-desk-staging/99Ftasajqnt3ghCdWR18vPeY69mg)）；该直接页面本次无法独立打开，故只记为外部来源声明，不能替代运行验收。V1 客户验收仍未完成；部署 Ready、target=production、PR/CI 通过都不等于产品验收通过。
- PR #14 的合并说明报告 Tokyo migration 48 已应用并完成 ledger/checksum/RPC/permission/audit/RLS readback，同时恢复 main 自动部署（[PR #14](https://github.com/TinyTiger125/broker-desk/pull/14)）；这是 PR/外部回执，本次没有执行云端 migration 或 readback。PR #15 页面可复核 `eadc87d` 为该 PR head、合并后 main 为 `0f18d6c` 及 checks passed；本地仍不把这些外部证据写成客户验收证据。
- 统一路由与连续性边界见 [`PROJECT_WORKFLOW_SINGLE_ENTRY_20260930.md`](PROJECT_WORKFLOW_SINGLE_ENTRY_20260930.md)。波比是当前用户主聊天入口（`source_thread_id=01a0f081-541d-76ef-b07c-bb5430058015`），负责愿景、功能、视觉反馈和产品取舍；旧正式产品经理会话 `01a0c40b-2576-7d00-b433-dd0199565da3` 当前 `notLoaded`、未恢复，只作历史决策来源，不派工、不唤醒、不要求用户转发；当前任务内项目经理负责 workId、专业角色、集成、证据与阻塞回报。
- 当前 `.codex/config.toml` 已声明主任务和默认子agent为 `gpt-5.6-luna` + `xhigh`；本次不改配置。桌面持久元数据已核实当前任务实际为 Luna/xhigh；子agent继承仍不以配置替代平台实际证据。
- 历史产品经理/项目经理会话、已完成或中断的 Luna 项目经理子agent只作为可复查资料，不宣称记忆恢复；设计、实现、独立审查/测试的长期会话ID未核实，按角色合同和源文档重新派工。
- 已登记一个仅演练的 `UI-REHEARSAL-20260930-01`：针对导航候选尚未取得的窄视口运行证据；不创建任务、不派agent、不开发，结果只能按 Local/Preview/Production 证据层级记录。

## 2026-09-30 V1 输入流程收敛与 V2 路线图

### 当前生效的产品范围决定

- V1 收敛为基础输入流程：在留卡、驾照等本人确认资料的基础 OCR/字段提取，以及 Excel 结构化导入用于补填基础信息；Excel 不走 OCR。
- V1 必须打通的用户结果是：上传原件 → 形成候选字段 → 用户核对、修改、确认或不采用 → 保存/追加到案件 → 重新打开仍可见同一状态 → 能进入现有案件整理和保证申请书 readiness/preview 流程。不能把候选值静默当作已确认事实。
- V1 不扩展为通用海量文书 OCR、多源任意文档理解、外部客户证件试验或“重说”自动填写；不新增证件敏感字段，姓名、生日、地址等只使用现有案件字段目录和已有 `applicant.*` 合同。
- 用户已给出 V2 探索方向：“重说”在本记录按“重要事項説明書”理解，未来可能需要多源资料结构化输入、关联到房产/案件、来源/冲突/缺失和人工确认。但目前不推断租赁还是买卖、具体模板/字段、供应商或实施日期；不启动 V2 开发或法规研究。

### 代码现状核对（本地静态证据，不等于运行验收）

| 链路 | 已有实现 | 未验证或明确缺口 |
|---|---|---|
| 身份资料上传/重试 | `identity-import-queue.ts` 私有原件先保存、哈希幂等、租户范围、最多 6 个文件/60MB；`identity-import-processor.ts` 从已保存附件处理，失败可沿用同一 job 重试 | 尚未用合成样本取得 Preview/浏览器的重开一致性、权限和真实 OCR 运行证据 |
| 在留卡/驾照 | `identity-document-extractor.ts` 已按现有 `applicant.*` 字段提取姓名、生日、现住所及在留/驾照已有字段，并保留 `suggested`、来源页和置信度；支持本地 Swift OCR、生产远程 reader、非生产 OpenAI Responses 分支 | OCR 供应商/配置是否可用未在本次核实；不把代码分支写成已接通的生产能力；来源 UI 仍主要显示来源页/range，非完整图像证据 |
| Excel | `input-file-extractor.ts` 按指纹识别 3 类既有 Excel 模板并按单元格/范围提取；未知表格进入 `excel-import-processor.ts` 的结构化行导入，`import-mapping.ts` 提供列别名、必填项校验和手工映射；本轮已补齐稳定日期/空值规范化、同文件完全重复行区分及疑似重复提示 | 不做 Excel OCR；同名同所在地只是疑似身份信号，不再自动丢弃不同内容的行；同文件完全相同行才可分类跳过，原始行/原因保留；没有显式覆盖模式或通用日期业务语义，浏览器运行行为仍需验收 |
| 候选复核/确认 | `input-extraction-review.tsx` 支持正常读取候选、低置信/空值待处理、编辑、接受、不采用；`saveExtractionReviewAction` 只把接受/编辑值物化为确认数据，支持追加/合并历史、源附件关联和审计 | 现有 UI 对正常读取项采用“最终确认时批量采纳”语义；需在首批验收中确认用户可理解，且不得把静态实现写成已通过的运行体验 |
| 后续流程 | 已确认数据进入 `guarantee-application.ts` readiness；未确认候选由 `guarantee-download-gate.ts` 阻止最终下载 | 现有下游接线存在，但身份/Excel 首批从保存到重新打开、案件整理、申请书预览的完整运行证据未取得 |

### V1 有限验收顺序（不新建实施任务、不开发）

1. 用合成/脱敏在留卡和驾照样本分别验证上传、原件留存、分类、候选字段、空值/低置信提示、编辑、接受和不采用；只核对现有字段，不增加新的证件字段。
2. 用受控 Excel 样本验证：已知模板识别、普通表头列映射、必填缺失、空值、日期显示/保存；同文件完全相同行可报告并跳过，同名同地址但内容不同的行必须报告疑似重复并保留/新增，不覆盖原有数据；是否增加显式覆盖模式另需产品决定。
3. 关闭并重新打开同一导入记录，确认 job、候选状态、原始附件和审计/来源仍一致；再验证确认值进入案件、能继续现有整理和保证申请书 readiness/preview。此项目前仅有代码依据，未声称已测试。
4. 证据按 Local → Preview 分层记录；不上传真实证件、不调用外部 OCR、不做 Production 验收。只有上述链路在合成资料、权限和失败恢复证据齐全后，才讨论 V1 是否可接受。

### V2 仅作路线图记录

- 重要事項説明書自动填写属于 V2 探索，不进入当前 V1 验收。未来最小问题定义是多源资料结构化输入、房产/案件关联、每字段来源、冲突/缺失显式化和人工确认后再写入。
- V2 尚未决定租赁/买卖范围、具体官方模板与字段、OCR/模型供应商、法规研究范围或日期；不得以 V1 的身份 OCR/Excel 代码推断 V2 已有能力，也不得为 V2 过度设计 V1。

## 2026-09-30 本轮本地修复切片：V1 Excel 基础导入

- WorkId：`V1-IMPORT-ROW-20260930`。目标只覆盖结构化 Excel 行导入的稳定值边界、重复保护和结果可解释性；没有改在留卡/驾照 OCR、PDF、权限模型或数据库 schema。
- 修改文件：`src/lib/import-row-policy.ts`、`src/lib/excel-import-processor.ts`、`src/lib/import-mapping.ts`、`src/app/actions.ts`、`src/app/import-center/page.tsx`，以及定向检查 `scripts/check-v1-import-row-policy.mjs`。既有未提交业务改动和未跟踪证据未清理、未覆盖。
- 前后行为：Excel 行现在通过 `worksheetToRows` 和统一值规范化处理，日期稳定为 `YYYY-MM-DD`，空单元格为空字符串，换行/多余空白不会改变映射；属性导入对文件内完全相同的重复行报告 `import_row_exact_duplicate` 并跳过，对同名同所在地但内容不同的行报告 `import_row_suspected_duplicate`，保留原始行并新增、不覆盖原有数据。未来是否允许显式覆盖仍是独立产品决定，本轮不默认覆盖。
- 已通过：`node scripts/check-v1-import-row-policy.mjs`、`node scripts/test-import-mapping-form.mjs`、`npm run test:import-review-decisions`、`npm run test:import-failure-recovery`、`npm run test:import-center-object-actions`、`npm run lint`（仅既有 2 个 warning）、`npm run build`（含 prebuild/postbuild）。
- 第一切片当时未通过/未取得：直接 `npm run typecheck` 被现有 `.next/types/cache-life.d 2.ts` 与 `.next/types/routes.d 2.ts` 的重复生成文件阻断；当时未删除或覆盖 `.next`。该历史状态已在本轮通过可恢复隔离生成目录重新验证；第一切片本身没有浏览器、Preview、真实数据库、真实证件、外部 OCR/API 或 Production 证据。
- 下一步仍需独立切片：用合成 Excel 与在留卡/驾照样本做本地或受控 Preview 的上传、复核编辑/确认、不采用、刷新重开和进入案件/保证申请书流程；PDF 偏移、窄视口导航、邀请/删除权限不并入本切片。

## 2026-09-30 本轮复核：重复身份策略与工程门

- `8f63f46` 的同名同地址唯一键策略已确认过窄：当前 `Property` 模型没有房号/单位或来源业务身份字段，不能证明同名同地址就是同一物件。本轮改为同文件完全相同行使用 `import_row_exact_duplicate` 分类并保留原始行；同名同地址但内容不同使用 `import_row_suspected_duplicate` 警告，原始行/原因写入导入记录并在结果页可展开查看，仍新增且不覆盖既有数据。
- 复核写集：`src/lib/import-row-policy.ts`、`src/lib/import-mapping.ts`、`src/app/actions.ts`、`src/app/import-center/page.tsx`、`src/lib/identity-document-extractor.ts`、`scripts/check-v1-import-row-policy.mjs`。未修改数据库 schema、RLS、权限配置或现有非本轮脏文件。
- 本轮工程门：针对性 Excel/复核/失败恢复/导入中心检查通过；在可恢复改名 `/tmp/broker-desk-next-before-isolated-20260930` 后，`npm run typecheck` 通过，随后干净 `npm run build` 通过，`npm run lint` 仅保留既有 2 个 warning。原 `.next` 未删除，必要时可恢复。
- 浏览器证据状态：本轮已启动本地 demo 并打开 `/import-center?locale=zh&object=property#source-upload`；合成 Excel 已生成于 `/tmp/broker-desk-synthetic-v1-import.xlsx`。上传动作被浏览器工具中断，尚未取得“选择文件→映射→保存→刷新/重开”的有效浏览器证据，不得写成通过。身份仅取得本地 mock OCR 解析证据，尚未取得真实图片、浏览器保存/重开、Preview 或生产 OCR 证据；禁止外部收费 OCR/API。

## 当前任务

- `TASK-047` 当前为 `Product Accepted / Integrated / Production Not Released`：固定 Preview 已完成真实 Work Center 验收，R2 合成回归任务 `SR-N85D` 已通过正常产品路径建立并保留；P2 为 readOnly 实跑、独立审查 Agent 无返回、资料上传证据未验证。仅聚合现有任务、跟进、案件草稿与资料记录，不新增数据库 schema，不实现邮箱客户端、AI 邮件或外部日历同步。

- `TASK-046` 当前为 `Done / Fixed Staging Integrated / Production Not Released`：以固定 Staging `8a2f6b2` 为隔离基线，已移除 3,219 行固定不可达旧普通输出、退役打印路由和确认孤儿实现；完整工程门与独立复核通过（P0/P1=0），并以普通快进方式合入固定 Staging。保证申请书、数据模型、数据库、Production 与用户未跟踪文件保持冻结。

- `TASK-045` 当前为 `In Review / Production Not Released`：OCR/直接上传原件的对象绑定、基础分类、对象详情查看下载与既有可见范围复用已通过本地工程门，等待固定 Staging 运行验收；不做文件夹、标签、全文检索、批量 Excel 自动分发或人物/物件 OCR 建档重写。

- `PM-HANDOFF-001` 接管验证已通过；下一阶段项目经理已正式接管。
- `TASK-016 / MIG-004` 已完成：已建立术语唯一规范来源并迁移相关活动文档，不修改业务代码或实际界面文案。
- `TASK-015 / MIG-005` 已完成：已建立技术项目经理、实现 Agent、独立审查 Agent 三类最小 Playbook，并通过独立只读审查。
- `TASK-017 / MIG-006` 已完成：已清理 `.cursor` 活动规则、建立薄适配入口并处理高风险 Skill 指针。
- `TASK-018 / MIG-007` 已完成：A→独立审查→B→独立审查、本地浏览器/数据行为门禁及从 A 案件到申请书下载的端到端验收均已通过。治理迁移阶段结束，`main` 已成为唯一正式开发基线。
- `TASK-020 实施 C+ 案件总览` 继续为 `Blocked`。TASK-023 已提供锚点/滚动/键盘的正式证据，但隔离模板下载确认、最终下载前案件级确认、数据修改后的确认失效和其他本卡输出闭环仍由 TASK-020 自身验收；`TASK-019` 外部演示环境仍独立保持 Ready，完成前不得开放产品隧道。
- `UI-GOV-001 / TASK-021` 已 Done。`Broker Desk 页面与交互规范 V1` 仍仅作为候选执行基线；页面迁移矩阵已收口 P0 页面类型、唯一主要任务、重复组件、公共组件候选、业务依赖、迁移顺序、当前截图/录屏证据和不可改变的业务能力。`/cases/new` 已按“无资料直接创建”从 P0 调整为 P1，不与资料导入 Wizard 混同。本轮未修改 `src/`、数据库、配置、公共资产或 `.cursor`，未开始全站换皮、批量 CSS 或逐页布局实施；后续页面迁移继续按独立批准任务执行。
- `TASK-022 / UI-GOV-002A 最小视觉基础` 已 Done；其基础组件已被 TASK-023 正式案件页参考实现使用。非导航开发预览路由已随 TASK-023 收口移除；TASK-024 另行承担 Layout System 的目标图和后续试点门禁。
- `TASK-023 / UI-GOV-003` 已 Done：Checkpoint A/B/C 完成；两个开发预览路由移除，正式案件页手动滚动/hash、原生锚点 Enter、点击及前进后退的可回放浏览器证据通过。隔离模板下载确认及数据修改后的确认失效已按产品决定归回 `TASK-020`；`TASK-020` 仍 `Blocked`，不启动 UI-GOV-002B。
- `TASK-024 / UI-GOV-002B` 已 `Done`：阶段 A 目标图、阶段 C 申请人 Responsive Form 试点、运行闭环最小修复和独立只读审查均已完成。正式 Chrome 响应式、同一 Server Action 的六位拒绝/不同七位写入与恢复、Kotoeri 组合输入第一次 Enter 不提交三项门禁为 `3/3`。产品裁决明确不要求整页刷新、不把 768px 输入框级测量写成已完成，并保留服务端证据的非连续时间边界。脱敏证据、QA patch、提交元数据和脱敏日志已归档于 `docs/operations/evidence/TASK-024/2026-08-16/`；临时 QA worktree 和本地分支已清理，原始截图已删除，正式产品未合并 QA 调用器。下一步不启动 UI-GOV-002B 后续页面迁移。
- 矩阵 V2 已冻结为 Approved baseline：34 个业务/后台页面族、2 个 Auth Shell 页面族、1 个退役路由、4 个系统状态入口；两个申请书预览路径合并为一个页面族，Workspace Selector 独立登记。API/QA、历史入口和删除候选独立登记，不计入正式页面数量。规范批准不等于页面迁移完成。
- `TASK-025` 当前为 `Done`：Checkpoint A、B、C、页面级 D 和独立只读审查已完成。W1 当前只交付案件、主体、物件三个可靠对象类型；待归属资料入口、列表、数量和状态徽章因缺少具体对象归属权威而冻结，不代表资料为零或页面已完成。分页、长列表滚动、浏览器返回、触发链接焦点、原生链接键盘行为、1440/768/390 响应式、三类入口和 `type=inbox` 诚实不可用状态已取得证据。完整归档执行/恢复、第二租户合法身份和跨租户隔离本轮未重新验证，作为共享平台/业务回归缺口记录，不构成本卡页面验收证据。`targetEntity`、案件 `sourceImportJobIds` 和导入处理状态不足以证明具体主体/物件归属；未来恢复需独立产品和数据决策。当前正式角色模型下所有角色均包含 `record.read`，已登录但无该权限的页面门禁为 `N/A`，不创建虚构角色。列表不建立独立 selected 状态，分页使用 URL 的 `page`，浏览器返回恢复触发链接焦点，一级导航继续返回对象选择器并重置列表上下文。状态契约不授权新建业务完成算法，不显示或推导输出资格。typecheck/build 因本地重复 `@types` 目录的依赖环境错误未通过，未涉及 `src/`；lint、workflow rules 和 diff check 通过。TASK-020 继续 Blocked，输出中心和最终预览/下载延期为独立输出产品专题，首页最后处理。
- `TASK-026` 当前为 `Blocked`：已创建 `TASK025 QA A` 和 `TASK025 QA B` 两个专用非生产租户并发送 Clerk 开发邀请。QA A 已实际进入对应工作区并通过正常路径创建 7 条 `TASK025-scroll-A-*` 合成案件，案件列表已形成第 2 页；QA B 的独立工作区证据尚未取得，归档/恢复和跨租户隔离仍未验证。任务仍只覆盖两个专用测试租户、合法 Clerk 身份、现有角色、同一对象类型至少 7 条合成记录、正常路径归档/恢复、跨租户隔离和脱敏交接；不得修改业务代码、数据库结构、生产数据、认证规则、权限模型或租户隔离。TASK-025 页面级 Checkpoint D 不再依赖 TASK-026；TASK-026 继续作为共享平台 QA 和后续任务的独立前提。
- `TASK-027` 已按页面迁移层面标记为 `Done`，代码提交为 `a81a857`，目标结构、静态验证和独立审查完成。Checkpoint A 的真实登录运行审计仍受共享登录/工作区环境限制，不被表述为真实 UX 通过；响应式、键盘、筛选、分页、滚动和焦点进入 List Report 批次运行回归，不再阻塞本任务。未跟踪文件 `src/app/clients/page 2.tsx` 所有者不明，本轮不删除、不修改、不提交，后续提交必须显式排除。第二账号、邀请、工作区成员、第二租户、跨租户和平台所有者流程继续作为共享平台回归项。
- `TASK-028` 已按页面迁移层面标记为 `Done`：Checkpoint A/B/C 及产品负责人有限通过的 Checkpoint D-Lite 已完成。目标结构与交互规格见 `docs/operations/TASK-028_W2_TARGET_STRUCTURE_2026-08-17.md`，结构/响应式证据归档于 `docs/operations/evidence/TASK-028/2026-08-17/checkpoint-d-lite-report.md`。原生链接及可聚焦语义已核对；真实 Tab、Enter 和浏览器返回焦点尚未取得合格运行证据，统一进入全产品迁移后的批次回归。本任务不宣称完整键盘可访问性、真实上传/OCR/保存、422/503 恢复或完整导入闭环通过。实现依据任务 payload、`sourceType` 和处理结果判断路径，不得按 `job`/`xlsxJob` 名称单独分流；TASK-020、输出产品专题、认证、权限、租户和数据库边界继续冻结。
- `TASK-029` 已按页面结构迁移层面标记为 `Done`：`/parties` 已收敛为纯 List Report，只显示主体名称、显式类型、显式角色、联系方式和生命周期；缺少显式类型/角色显示“未设置”；已移除兼容推断、完成度、案件数量、关联筛选、`focus`、右侧详情、输出/附件/案件动作和 CSV 控件。主体名称为主要维护入口，关系图与归档/恢复为次级操作；页面标题、桌面列标题、手机行内标签和空态操作层级已修正。静态检查和独立只读审查通过。D-Lite 不宣称通过：本地 3002 可监听但 `/parties` 因 `pg-connection-string` 解析 `fs` 及 Node 模块浏览器打包错误返回 500；`npm run build` 通过，服务已停止，未继续认证/租户/依赖排查。1440/768/390、横向溢出、Tab/Enter/返回焦点、真实空态/筛选/分页/归档、完整无障碍、权限/租户和 CSV 回归进入批次验证。`/api/hub/export?scope=parties` 未修改；如需恢复主体导出另立任务。`src/app/clients/page 2.tsx` 继续排除，不自动启动下一矩阵任务。
- `TASK-030` 已按页面结构迁移层面标记为 `Done`：W6-C `/properties` 已完成全量 lifecycle 空态事实修正、纯 List Report、area 事实链、区域/エリア术语、费用 null/零值、listing price 非正数、active/archived lifecycle 和完整 ARIA table 结构；实现严格限于批准文件，固定趋势、完整度、关系、活动、随机封面、focus/侧栏、输出和 CSV 继续冻结。静态检查和独立只读审查通过。一次 D-Lite 运行探测因 `npm run dev -- --port 3002` 返回 `listen EPERM` 未能启动服务；1440/768/390、键盘/焦点、空态视觉、横向溢出、完整无障碍、权限/租户和 CSV 下载均为 `UNVERIFIED`，统一进入全产品迁移后的批次回归，不继续认证或环境排查。
- `TASK-031 / W7-A` 已按“物件创建/编辑 Responsive Form 页面结构迁移完成”标记 `Done`：共享字段、业务分组、服务端校验、保存/取消、错误结构、PostgreSQL 租户作用域适配完成，独立代码审查无 P0/P1。售价留空使用兼容 `0`，显式 `0` 拒绝，管理费/修缮费真实 `0` 保留；创建审计 `targetType` 为 `property`。1440/768/390 真实表现、横向溢出、真实 Kotoeri、Tab/Enter/错误摘要与字段焦点、浏览器返回上下文、PostgreSQL 真实读写、权限/租户隔离和完整无障碍统一进入全产品批次回归；IME 仅有代码机制证据。页头返回列表是页面级导航，底部取消是放弃编辑，当前不构成阻塞；批次视觉回归检查操作层级。页面与 Server Action 的 `returnTo` 白名单重复实现登记为维护风险，本任务不重构。D-Lite 仅探测一次本地服务并因 `listen EPERM` 未启动；TASK-020、输出专题、`/templates` W3、其他 W7/W8 页面和 `src/app/clients/page 2.tsx` 继续冻结/排除。下一项建议建立 W7-B，仅先审计 `/clients/new` 与 `/clients/[id]/edit`，保留客户阶段、用途、温度和跟进语义，不复制物件字段模型。
- `TASK-032 / W7-B` 已按“客户创建/编辑 Responsive Form 页面结构迁移完成”标记为 `Done`：Checkpoint C 有限实现、成功反馈边界最小修正和新一轮独立只读复审均完成；复审为 `PASS`，无 P0/P1。`/clients/[id]/page.tsx` 仅在现有 `flashMap` 增加 `client_created` 日/中/韩三语映射，不构成 Object Page 迁移。`returnTo` 已严格排除 `/import-center`，`not_applied/none/not_required` 保留准确业务文案；五组 Responsive Form、单一保存、模板调用移除、预算/日期校验、错误摘要、输入保留和快速创建兼容已实现。一次 D-Lite 探测因本地 3002 `listen EPERM` 未启动服务，运行项为 `UNVERIFIED`；1440/768/390、横向溢出、真实 PostgreSQL、权限/租户、响应式、键盘/IME、焦点、浏览器返回和完整无障碍统一进入全产品迁移后的批次回归。不启动第二轮视觉优化，不触碰 `/clients` 其他代码或 `src/app/clients/page 2.tsx`。
- `TASK-033 / W7-C` 已按页面结构迁移口径标记 `Done`。Checkpoint A/B/C 已完成；`/parties/new` 为零表单 System State，不调用 `createPartyProfileAction`；`/parties/[id]/edit` 仅维护姓名/公司名、电话/邮箱/LINE、显式类型和单一角色，主体备注、状态、客户备注和未知 notes 行全部原样保留。类型/角色缺失保持“未设置”；日中韩类型/角色行按类别规范化为至多一条当前语言行；不写入默认 individual/applicant/active，不修改客户 purpose、区域、阶段、温度、预算、贷款、合同、AML、跟进或其他客户字段。移除 `inferPurposeFromPartyRole`、关系提示、完成度工作台、`ObjectWorkbenchShell`、sticky 保存栏和主体主流程 `FormDraftAssist`；编辑保留既有更新审计，W7-C 不宣称正式主体创建审计闭环；严格 returnTo 仅允许 parties 列表或 organize-center party 来源，其余回退 `/parties`；顶部增加共享事实安静说明。专项脚本、typecheck、lint、build、workflow rules、diff check 和独立只读审查通过；D-Lite 单次服务探测因 `listen EPERM` 未启动，浏览器、真实保存、权限/租户、1440/768/390、横向溢出、键盘/IME/焦点和完整无障碍均为 `UNVERIFIED`，进入全产品批次回归。TASK-020、输出专题和 `src/app/clients/page 2.tsx` 继续冻结/排除；不自动启动下一页面。
- `TASK-034 / W11-CORE` 第一批已按页面结构迁移口径标记 `Done`：`/clients/[id]` Object Page、`/service-requests` Worklist、`/audit-log` 只读 List Report 完成；`/contracts` 完成只读 Worklist，合同状态、金额、批量更新和导出因报价/客户阶段推导及空选择语义冻结。客户详情保留持久化阶段/用途/温度、跟进/报价/任务和编辑入口，移除推导阶段建议、路径徽章和重复工作流动作；服务请求移除预算比例、完成率、FormDraftAssist、随机证据、模板/导入入口、focus 和意向区域伪物件关系；审计记录保留真实日志筛选/导出/权限并改为窄屏行式结构。其基线为 `b9599c031ec9282ae3bf7e9890710711afb97cce`，不得重新审查或优化。矩阵 V2 已将 `/parties/new` 修正为 System State，并删除 `/properties/new` 主流程辅助填写描述；旧 UI-GOV-001 主体/物件建议已标记为历史并被 TASK-029–033 替代。
- `TASK-034 / W11-CORE` 第二批已完成有限实现、独立只读审查和行政收口，任务整体按页面结构迁移口径保持 `Done`：`/cases/new` 为单次提交 Responsive Form，移除 FormDraftAssist 和并列创建入口；`/workspace` 保持唯一 Workspace Selector/System State且未改选择/权限逻辑；`/board` 保留持久化 `Client.stage` 七阶段 Kanban 与现有 PATCH，仅改为 390 单列、768 双列和桌面多列；`/relationship-tree` 改为只显示显式案件主体/物件、来源导入任务、明确附件和直接合同关系的 Relationship Explorer，移除字符串推断、默认首项、focus、伪状态和输出节点。第二批专项脚本、typecheck、lint、build、workflow rules、diff check 和独立审查通过；未启动服务，1440/768/390、横向溢出、键盘/焦点、真实权限/租户和完整动作行为统一标记 `UNVERIFIED` 并进入批次回归。输出/模板/报价专题、TASK-020 未完成部分和 `src/app/clients/page 2.tsx` 继续排除/冻结；本批完成后不自动进入下一矩阵批次。
- `TASK-035 / W12` 已按页面结构迁移口径标记 `Done`：`/settings/members` 收敛为 Member Management/Settings Worklist，保留成员/邀请/角色/停用 Action 与权限守卫并移除硬宽表格；`/platform/accounts` 收敛为 Platform Administration List Report，移除模板越界入口，保留平台账户/席位/生命周期/邀请和拒绝 System State；`/settings/ai-experience` 收敛为 Settings Form/Review Queue，移除四格数量 KPI 与修正记录聚合，保留候选整理、状态筛选和启用/不使用；首页收敛为 Product Entry Page，只保留资料录入、信息整理、真实案件/导入待处理项和搜索，移除输出/合同聚合、对象推断、focus、伪完成状态和重复入口墙。独立只读审查 `PASS`、无 P0/P1；专项脚本、typecheck、lint、build、workflow rules 和 diff check 通过。成员停用显式前端确认仍为既有 P2 能力缺口，未宣称运行通过；真实浏览器、响应式、键盘、权限/租户和完整 Action 行为统一进入 [`UNIFIED_LAYOUT_BATCH_REGRESSION_CHECKLIST_2026-08-18.md`](UNIFIED_LAYOUT_BATCH_REGRESSION_CHECKLIST_2026-08-18.md)。TASK-020、输出/报价/模板专题、`src/app/clients/page 2.tsx` 继续排除/冻结；不自动进入下一任务。
- `TASK-036` 已完成一次统一运行回归但保持 `Blocked`：正常启动因 `listen EPERM` 失败后仅对同一命令提升一次并成功；既有 Clerk Development 会话与请求租户不匹配，22 路由无白屏/构建错误/横向溢出但多数业务页面只能记为 `UNVERIFIED`。当前口径固定为：Layout System 结构迁移 `Done`、响应式路由冒烟 `Pass`、真实业务运行验收 `Blocked`、输出专题未开始。57 张截图、22 路由冒烟、三宽度测量和键盘返回证据永久有效；恢复只需一个现有 Clerk Development 身份对一个非生产工作区的 `active membership`，不需要第二账号/第二租户，之后只补差额，不重跑全量截图。独立审查 `PASS`、无 P0/P1。证据报告为 [`TASK-036_LAYOUT_REGRESSION_2026-08-18.md`](TASK-036_LAYOUT_REGRESSION_2026-08-18.md)，截图索引为 [`evidence/TASK-036/2026-08-18/README.md`](evidence/TASK-036/2026-08-18/README.md)；不继续端口、Clerk、双账号或第二租户排查。
- TASK-036 恢复预检已停止：当前既有 Chrome Development 会话访问 `/workspace` 显示没有可访问工作区，未确认 active membership；当前浏览器未暴露可安全核对的第二既有身份，因此未提出切换请求，也未切换账号。未执行任何差额回归，不重复既有截图或 22 路由冒烟；TASK-036 继续 `Blocked`。
- 产品决定：TASK-036 剩余真实业务回归延期至服务器端预发布、Preview 或受控内部环境；本地不再继续账号/工作区测试。预发布必须绑定明确 Git SHA、单内部测试身份、单非生产 active workspace、非真实客户资料和可回滚路径；不要求第二账号/第二租户。恢复后只补既定差额，TASK-036 在独立审查和无 Layout System P0/P1 前保持 `Blocked`，输出专题继续冻结。
- `TASK-037 / G1-SLICE-0` 已 Done：五套现有平台蒙板的静态配置、资产、入口、调用关系、租户/权限门、版本指纹和回退要求已形成证据包。运行边界固定为 `UNVERIFIED — Clerk active membership environment unavailable`；HTTP 404 仅证明 Clerk 身份保护拦截，未进入蒙板或 PDF 逻辑，不得写成蒙板/预览/输出失败。当前无可重复 PDF 样本不阻断 TASK-038 技术设计或本次纯代码合并，但仍是 Production 部署前硬门。证据包为 [`GUARANTEE_APPLICATION_G1_SLICE_0_EVIDENCE_2026-08-19.md`](../product/GUARANTEE_APPLICATION_G1_SLICE_0_EVIDENCE_2026-08-19.md)。
- `TASK-038 / G1-SLICE-1` 当前为 `Done / Product Accepted and Integrated / Production Not Released`；产品实现和 Staging 验收完成并已合入 main，TASK-037 旧模板实际 PDF 回归仍是 Production 前硬门。
- `TASK-039 / W8` 当前为 `Foundation Accepted and Integrated / Visibility Follow-up Pending`；经营主体与成员基础阶段验收完成，案件、人物、物件可见范围、资料共享、递归授权、离职接管和停付费保留/删除继续后续阶段。
- `TASK-040 / W9` 当前为 `In Progress`；W9.1、案件/人物/物件页面、Global Visibility Surfaces 与 W9.3 Relations / Attachments / Outputs / PDF Source Permissions 均已 Product Accepted / Integrated。PR #6 merge `09d003100c82f64788b475514265dd56790567b4` 已进入 main；本次 migration 仅进入代码主线，Production ledger 与待执行范围仍 UNVERIFIED。普通输出生成入口仍为后续独立产品缺口；Production 部署、Production migration、备份恢复、容量/下载成本、法律留存、TASK-037 旧模板 PDF 回归继续作为 Production 前门。
- TASK-038、TASK-039 及后续产品的统一交付顺序固定为：本地设计与实现 → 本地自动检查 → 形成可追溯代码版本 → 部署 Vercel Staging → 独立 Agent 真实产品验收 → 失败则回本地修正 → 产生新版本并重新部署 → 产品验收通过 → 获得明确授权后才允许合并 → Production 发布另行授权。产品代码只在本地工作区和 Git 仓库修改；Vercel 只用于运行和验收；每次 Staging 记录分支与准确版本；构建、部署 Ready、自动测试通过均不等于产品验收通过；Staging 验收通过不自动授权合并，合并也不自动授权 Production 发布。
- 实现前基线只读核对：`UI_GOV_002B_LAYOUT_FLOORPLAN_MATRIX_2026-08-15.md` 是由 V2 取代的历史兼容入口；`BROKER_DESK_LAYOUT_SYSTEM_V1.md` 是 2026-08-16 Layout System Approved baseline 并指向 V2。二者均已纳入当前 Git 历史；当前不修改、不删除、不把其视为未提交现场。
- B 锚点证据已覆盖实际滚动容器、动态偏移、IntersectionObserver/ResizeObserver、scroll-margin-top、hash push/popstate、手动滚动、返回顶部、property→contract→back→forward 和带 hash 刷新；390px overview 无横向溢出且首个字段进入首屏，quick 有窄屏“下一项任务”入口。完整外部权限、租户和下载证据前停止，不启动 UI-GOV-002B。
- C+ 案件总览设计基线已获产品负责人批准；中文字段/章节标签已接入 149 项中日对照，官方表单原始日文标题保持不变。`TASK-020` 不修改生产认证、租户隔离、数据库或 TASK-005～008；韩文字段完整对照源缺失，不能宣称三语言通过。
- 不补建独立的 `PM-HANDOFF-001` 任务卡：`AGENTS.md` 要求实施任务使用指定任务卡，但没有要求只读接管单独建卡；本文件、`BACKLOG.md` 和 `TASK-014` 已提供足够交接证据。

## 已完成迁移证据

- `MIG-001 / TASK-012`：实现 `ee1850e`，审查收尾 `2cb8f45`。
- `MIG-002 / TASK-013`：实现 `3d4d345`，审查收尾 `baad0b9`。
- `MIG-003 / TASK-014`：实现 `5066a61`，审查收尾 `f81ef84`。
- 上述任务均为 `Done`，且没有业务代码、数据库、页面行为或用户可见文字修改。

## Git事实

- 正式仓库：`/Users/laineyzhu/Documents/独立开发项目/房产专家/broker-desk-web-dev`
- 当前执行候选：`broker-desk-recovery-delivery-20260922`；Branch: `fix/tokyo-production-build-command`；本轮复核起点 `eadc87dd`，前一切片提交 `8f63f46`，当前精确 HEAD 以 `git status`/提交记录为准；这不是远端 `main` 的同义词，也不抹除当前工作树的既有脏改动。
- 本地只读 refs 显示 `origin/main=7a283d4`、`origin/fix/tokyo-production-build-command=eadc87d`；本地没有 `0f18d6c`，本次未 fetch。远端 main 的 `0f18d6c` 仅由 GitHub PR #15 合并记录核实。
- 部署层单独记录：用户提供的 Vercel `broker-desk-staging` 记录声明 `main=0f18d6c`、`READY`、target=`production`；本次直接打开该 Vercel URL 返回内部错误，故未作实时独立复核。该部署事实仍不等于 V1 客户验收完成。
- Tokyo migration 48 的“已应用”来自 PR #14 合并说明；本地没有执行生产 migration、云端 readback 或部署操作。
- TASK-024 正式收口提交：`bf88506e9e671ba712c635c8a436aa57b57cbfa4`；本轮只补充其持久审计证据和历史状态措辞，不改变任务、业务代码或产品状态。
- 治理恢复分支：`recovery/mig-007-checkpoint-a` 已安全 fast-forward 合入 `main`，不再作为正式开发入口。
- `safety/wip-mixed-worktree-20260812`：`61bce515e4ad44a6c32da551377dbf427d8bd946`；仅作混合 WIP 隔离证据，保持不变。
- A/B 收口提交后工作区保持干净；运行 Next 开发服务生成的规则块不得保留在 `AGENTS.md`。
- MIG-007 最终事实：显式设置非生产 demo 身份和 `DATA_DRIVER=memory` 后，开发服务可监听，公开 `/api/health/data`、受保护 `/import-center`、`/organize-center` 和设置页均可由浏览器访问。A 已验证资料确认/修正/不采用、追加到既有案件、新建案件、工作台保存刷新持久化、普通运营角色的管理员权限拒绝，以及资料处理失败后的恢复链路。B 已验证租户模板安装持久化、输出中心选择 A 案件、申请书预览和 PDF 下载；预览/下载渲染内容一致。资料处理器本身返回过 `422`，不代表真实 OCR 或外部附件存储成功。`npm start` 的 `/`、`/sign-in`、`/api/health/data`、`/organize-center` 仍返回 503；首个明确阻断为边缘限流启用标志和策略 ID 缺失，生产数据发布批准、附件存储和文档读取配置也未满足。以上外部演示门禁已转入 TASK-019，不能把本地基线通过当作隧道可开放。
- WIP 产品去向：TASK-003 资料确认/合并和 TASK-004 前台模板使用已纳入当前 `main` 基线；TASK-005 官方模板 draft/publish、TASK-006 返回路径、TASK-007 视觉诊断、TASK-008 生命周期继续候选/隔离。矩阵见 `docs/operations/MIG-007_PRODUCT_RECOVERY_MATRIX_2026-08-13.md`。
- 朋友测试目标补充：当前目录有 167 个字段，其中 149 个案件事实字段；设置页已有 8 个主分类、分枝、搜索和必填/选填控制，但完整“专业分类”展示不属于 A/B，不能在 MIG-007 结束时伪称已完成。

## 状态判断与风险

- `TASK-002` 保持 `In Review`：任务卡明确要求未决片段继续为 `Needs Review`，没有新业务证据可改为 Done。
- `TASK-010` 保持 `Blocked`：仍依赖 TASK-005、TASK-007、TASK-009，并缺少真实环境、权限、恢复和双设备证据。
- `.cursor` 的旧活动规则和旧权威顺序已由 TASK-017 清理；旧 CLAUDE 内容、旧输出路由和两份日语术语字典仍按既有边界保留或另行处理，当前术语选择只以 `docs/operations/PRODUCT_TERMINOLOGY_CANONICAL.md` 为准。治理阶段已结束，不新增 MIG-008。

## MIG-004结果

- 产品已确认五组用户可见术语；已按 `docs/tasks/TASK-016.md` 完成迁移，当前唯一规范来源为 `docs/operations/PRODUCT_TERMINOLOGY_CANONICAL.md`。
- 2026-07-14 字典、旧 handoff 和 CSV 只保留历史证据，不升格为当前权威；活动工作流和风格指南不得另立冲突词表。
- 未执行术语批量回填、代码修改或实际界面文案修改；独立只读审查已通过。
- `TASK-015 / MIG-005` 已完成：三类 Playbook 为 `docs/agents/TECHNICAL_PM.md`、`docs/agents/IMPLEMENTATION_AGENT.md`、`docs/agents/INDEPENDENT_REVIEW_AGENT.md`；包含建设性反对、证据分层、最小验证、停止条件、Agent 生命周期和交接要求。
- `PRODUCT_TERMINOLOGY_CANONICAL.md` 的 `docs/operations/` 目录归属问题已登记在 `TASK-017` 的明确排除项中，本轮不移动、不重命名、不返工。

## MIG-006结果

- `.cursor` 现在只通过一个带 Cursor 元数据的薄入口路由到 `AGENTS.md`、当前上下文、`TASK-017` 和按角色匹配的三类 Playbook。
- 已处理旧 `CLAUDE.md wins`/权威顺序、重复规则正文、失效规则引用和高风险 Skill；低风险按需 Skill 未做完整重构。
- `PRODUCT_TERMINOLOGY_CANONICAL.md` 的目录归属本轮未迁移；MIG-007 已完成批准范围内的产品代码恢复和基线收口。
- 真实 Cursor 加载行为无法由本地检查证明，已明确记录为“需要人工验证”，未伪称通过。

## 开发恢复检查表

- 治理入口：静态检查通过；`.cursor/rules/00-governance-entry.mdc` 是唯一活动规则入口，治理迁移阶段已结束。
- 权威路由：入口指向 `AGENTS.md`、当前上下文、TASK-017 和三类角色 Playbook；旧 CLAUDE/wins/权威顺序已清除。
- Skill 风险：6 个高风险 Skill 已降为薄指针，6 个低风险 Skill 保持未修改。
- 范围安全：MIG-006 本身未产生业务代码差异；MIG-007 A 保留已审查的 TASK-003 资料确认/合并交互，B 只修改申请书 PDF 预览转换、输出中心失败反馈和模板预览失败反馈；未修改数据库、safety/WIP、TASK-005～008、149 项分类或术语目录。最终基线已 fast-forward 合入 `main`；治理记录更新仅涉及 TASK-018、TASK-019、恢复矩阵、BACKLOG 和本交接。
- 验证：`git diff --check`、`npm run test:workflow-rules`、引用扫描和独立审查均通过。
- 未验证项：真实 Cursor 加载顺序/UI 行为需要人工验证；TASK-019 负责的真实 Clerk、外部服务、隧道行为和关闭演练尚未开始。
- Git：MIG-001 至 MIG-007 的收口提交可由 Git 历史复查；最终工作区保持干净，`main` 为唯一正式开发基线。
- TASK-024 最终证据：三项门禁 `3/3`；脱敏副本已持久归档，原始含测试身份的录屏/截图仅限本地审查。独立审查已完成并退出，产品裁决已写入任务卡；TASK-020 仍独立 `Blocked`。

## 2026-08-25 当前状态覆盖

- 旧候选 `28b021782051eb2375a5a2f0e8da82094520e04e` 已标记 `Superseded / Not Mergeable`；其后仅治理与 CI 收口提交进入 main，精确提交以 GitHub 记录为准。
- TASK-038 为 `Done / Product Accepted and Integrated / Production Not Released`；不再扩大产品范围，Production 未部署。
- TASK-039 为 `Foundation Accepted and Integrated / Visibility Follow-up Pending`；案件、人物、物件可见范围及后续资料授权继续未完成。
- 平台候选已合入 main；`vercel.json` 保持 `git.deploymentEnabled.main=false`，不得部署 Production 或执行 Production migration。
- Main CI 固定不执行认证浏览器回归，也不读取人工 Clerk Cookie；该步骤必须明确记录 `SKIPPED / AUTH TEST ENVIRONMENT NOT CONFIGURED`，不阻断普通代码集成。build、lint、typecheck、公开健康检查和无需登录的确定性回归仍为必跑门。真实 A/B 浏览器回归只在受控 Staging 或明确授权的手工发布检查中执行，Production 发布前不得用 `SKIPPED` 替代有效认证证据。

## 当前禁止事项

- 不新增 MIG-008；后续只建立和执行普通业务任务。不得修改、合并或删除 safety/WIP；不得通过关闭认证、限流、同源检查或租户隔离来解决 TASK-019 的 503。
- 不把 WIP 整体合入，不单独提取会破坏完整用户流程的 hunk；不把生产 503、外部数据库失败或真实隧道行为伪称为通过。
- TASK-003 的 A 和 TASK-004 前台流程 B 本地运行门禁已通过；不得把 B 扩展到 TASK-005～008。真实 OCR、生产认证、外部服务、生产数据库、双租户真实浏览器隔离和隧道仍由 TASK-019 验证；在这些检查前不得开放隧道。149 项专业分类、TASK-005～008 不得顺手迁入。

## 2026-08-28 订阅台账当前状态

- `TASK-042` 已随 PR #10 正常合并收口：固定 Staging `1e668bf97575381097ad9187352b57127e3daeff` 进入 main merge `f2955701003f90b0b6cf1c331edfd5e943d53967`；PR CI 与合并后 main CI 均通过，GitHub 未记录 merge SHA deployment，Production migration 未执行。
- 当前唯一实施任务为 [`TASK-043`](../tasks/TASK-043.md)：客户订阅台账、席位、服务有效期、30 天提醒、到期业务拦截、审计与 platform owner 入口同源。隔离工作树为 `/private/tmp/broker-desk-platform-subscriptions-20260828`，分支 `task043-platform-subscription-ledger`，基线为 `f295570`。
- 当前测试 Clerk 身份直接访问 `/platform/accounts` 被真实 `requirePlatformOwnerSession` 拒绝；后续只允许既有 bootstrap 或持久化 active `platform_owner` membership，不根据邮箱或环境猜测身份。
- Production deployment、Production migration、支付、发票、邮件与套餐扩建继续禁止；独立代码审查 GO 前不得执行非生产 migration。
- TASK-043 实现 Agent 已完成授权写集内本地实现，当前进入独立只读审查交接；本地确定性合同覆盖 Tokyo 日期边界、席位/邀请释放与容量、商业更新审计和会话/入口合同。数据库、migration、Staging、真实三身份浏览器与 Production 均未操作。

## Agent状态

- TASK-043 实现 Agent 完成后必须退出，再启动 1 个独立审查 Agent；不得并行修改同一写集。当前下一步仅为独立只读审查，不得先执行 migration 或部署。

## 2026-11-02 TASK-048 最终发布状态

- `TASK-048` 已通过本轮 Release gate：独立审查 R16 为代码 GO；生产 001–006 已由获授权操作应用，postflight 核对 ledger 62 条、6 条迁移 checksum 精确匹配、claims 表 enabled + FORCE RLS、runtime 仅 SELECT/INSERT/UPDATE 且无 DELETE、authenticated 无 SELECT/INSERT/UPDATE。
- 代码 readiness 已把 005 runtime ACL 与 006 authenticated ACL 纳入 `ensureSchema()` 必需集合；回归证明 ledger 停在 004 会拒绝，完整到 006 才接受。应用回退保留 claims 扩展表与 migration ledger；rollback 003/001 对 UUID/非空数据 fail-closed，删表不属于常规回退。
- 本次最终候选仍以基线 `81901825877b3c1ec7e32b68cfb1b8717ca47832` 为父提交；发布提交只允许从该基线快进到 GitHub `main`，不得 force push 或部署 Vercel。临时 packet/evidence、真实证件/PDF、私有 fixture 与密钥均不在 Git 写集内。
- 最终门：定向 readiness、production-security、typecheck、lint、`npx next build --webpack`、`git diff --check` 通过；默认 `npm run build` 的 Turbopack 仅受本机 EPERM 子进程/端口绑定限制，webpack production build 成功。

## 2026-11-11 BD-20261111-003-TASK-CARD / TASK-049 治理登记

- `TASK-049` 已按 `TASK-048` 结构登记为 `Ready`，基线为 `b4b12e0a247c6a5f29e8f8241d5fa75e800271d0`，候选工作树为 `/private/tmp/bd-ui-execution-20261111`，治理分支为 `task049-report1111-responsive-ui`。本步只修改本卡、`BACKLOG.md` 与本文件，不修改 `src/`，不运行应用写操作。
- `report1111.pdf` 九页反馈已逐页登记。用户已明确：截图是桌面浏览器窗口缩窄，不是移动设备；验收覆盖约 600–700、768、1024、1440 CSS px，必要时 125% 缩放，并验证恢复常规宽度。
- 产品裁决冻结为 UI/导航/文案/返回上下文：合并账户与工作区设置入口，核对 p2 四个候选名称的目标页语义并保持 ja/zh/ko 一致，去掉输入页冗余可见标题，明确整理列表关联与可恢复归档，顶部/底部数量分页呼应，从输入进入整理后返回原对象选择；不改 DB、识别、字段、权限或生产行为。
- 严格实施写集已写入 TASK-049：仅 `src/components/app-nav.tsx`、`src/app/import-center/page.tsx`、`src/app/organize-center/page.tsx`、`src/components/organize-center-object-browser.tsx`；如需新增或越界文件，先停下扩卡。实施与独立浏览器验收必须顺序进行，未有运行态证据不得标记 Done。
- 本隔离目录由 canonical repository 的 Git worktree 管理，`git rev-parse --git-common-dir` 指向 canonical `.git`；不触碰脏的 `broker-desk-web-dev` 工作树，不推送、不部署。此前 `BD-20261111-002-UI-EXECUTION` 因缺少任务卡而暂停，现以 TASK-049 作为授权边界。
- 本步验证范围为治理 diff、`git diff --check`、工作树与同仓库 worktree 事实；业务工程门、真实浏览器和权限/数据回归属于后续实施/独立验收，当前均未宣称通过。

## 2026-11-02 BD-20261102-053 组织中心行语义收口

- 隔离候选 `/Users/laineyzhu/Documents/独立开发项目/房产专家/bd-feedback-20261102-049` 已完成 `BD-20261102-053-ORGANIZE-ROW-A11Y-FIX`，本地提交 `e3ba9e2`，未 push、未部署、未写生产。
- 组织中心共享记录行改为单一原生 `<a href>` 语义目标；外层行保留整行鼠标增强导航，归档操作和失败告警带 `data-list-row-ignore`，不再触发记录导航；悬停采用中性底色，键盘焦点采用独立蓝色焦点标记。返回 URL、滚动恢复、焦点恢复、Enter/Space 与其他列表页行内链接规则保持不变。
- 通过：反馈表单/列表契约、反馈补救 UI 契约、归档返回流程、列表返回状态、layout-system 组合门、typecheck、lint（仅既有 2 条 warning）、`npx next build --webpack`、`git diff --check`。本轮未取得浏览器运行证据：本地服务未启动且桌面控制受锁屏限制，不能将静态门禁写成浏览器通过。
- 下一步：交独立审查/产品浏览器验收；如需窄视口或运行态证据，应在可控本地服务与桌面环境恢复后另行取得。

## 2026-11-02 BD-20261102-054 组织中心行修正复核回合

- 独立复审提出的两项回归已在同一隔离候选修复，本地提交 `bbff2bd`：原生记录链接的 Enter 不再由脚本阻止或强制 `location.assign`，修饰键 Enter/Space 保持浏览器语义；只有普通 Space 使用自定义激活。返回状态由正常原生点击路径记录，修饰点击不覆盖。
- `data-list-row-ignore` 已从整个右侧更新时间/操作容器收窄到实际归档控件子树；更新时间、空白行区域继续支持整行鼠标导航，归档按钮、提示和失败告警保持隔离。
- 通过：事件级列表返回契约（修饰 Enter、普通 Enter/Space、原生点击、时间戳/空白行、归档控件）、反馈表单/列表契约、反馈补救 UI、归档返回流程、layout-system 组合门、typecheck、lint（仅既有 2 条 warning）、`npx next build --webpack`、`git diff --check`。未取得浏览器运行证据，仍需在可控服务/桌面环境恢复后验收。

## 2026-11-02 BD-20261102-055 物件表单分区收口

- 同一隔离候选完成 `BD-20261102-055-PROPERTY-SECTIONS`，本地提交 `40810d5`，未 push、未部署、未写生产。
- 共享 `PropertyResponsiveForm` 的基本信息、价格/费用/面积、补充信息三组现在都有可见且键盘可达的折叠按钮，默认全部展开；内容使用 `hidden` 保持字段挂载和受控值，折叠不会删除或阻止提交字段。新建、编辑及案件内嵌物件表单均复用同一实现。
- 错误状态、错误摘要字段链接及资料候选“定位字段”都会先展开目标分区，再聚焦和滚动到字段。
- 通过：物件表单契约（含三分区、默认展开、aria 状态、字段挂载、错误/候选定位和内嵌入口）、布局组合门、webpack build、typecheck、lint（仅既有 2 条 warning）、`git diff --check`。统一录入/统一资料测试中仍有两项与本轮无关的既有基线契约失败，未修改其范围；无浏览器运行证据。

## 2026-11-12 BD-20261112-001-GATES / TASK-049 实施门禁复核

- 当前隔离 worktree 为 `/private/tmp/bd-ui-execution-20261111`，分支 `task049-report1111-responsive-ui`，HEAD `eae0bd3`；前序实现提交仅修改 TASK-049 原定五个源文件，未推送、未部署，当前门禁回合开始时工作树干净。
- 产品复核未接受初版：`src/components/app-nav.tsx` 的窄/宽响应式分支仍各有齿轮与账号两个触发入口，违反单一设置入口；`scripts/check-header-popover-contract.mjs` 的“四个 HeaderPopover”硬编码是过时测试合同，必须按单入口目标做最小修订；独立桌面浏览器验收尚未执行。
- `TASK-049` 已改为 `In Progress`，补齐 workflow-rules 所需六个固定标题，并将严格写集扩为原五个源文件加 `scripts/check-header-popover-contract.mjs`；该脚本只可修订过时的弹层数量假设，其他测试脚本、DB、识别、字段、权限、生产数据均不在范围。
- 已核对前序工程结果：归档返回/按钮、HeaderPopover、导航一致性、输入对象动作定向契约通过；typecheck、lint（既有 2 warnings）、webpack build、`git diff --check` 通过。`test:workflow-rules` 的原失败来自 TASK-049 固定标题缺失；`test:layout-system` 的残留失败来自旧 `buildListHref(...,"")` 静态匹配，需在后续实现/合同修订中重新验证。真实浏览器证据仍为缺失。
- 下一步：治理提交后，按 collaboration.spawn_agent 创建一名 `gpt-5.6-luna`、`xhigh`、`fork_turns none` 的实现角色，只修复单入口与允许的合同脚本，完成本地测试并提交；随后再决定是否需要独立验收 agent。当前不发布、不部署、不推送。

## 2026-11-12 BD-20261112-003-CONTRACT / TASK-049 inline focus 合同登记

- 当前隔离 worktree 为 `/private/tmp/bd-ui-execution-20261111`，分支 `task049-report1111-responsive-ui`，HEAD `f4520a8`；单入口代码修订已提交，工程大门已通过，未推送、未部署。
- `npm run test:inline-select-focus` 的失败不是代码断言失败，而是 `scripts/check-inline-select-focus-contract.mjs` 仍固定要求三个 LanguageSwitcher/ActorSwitcher 挂载；实际合并两断点只有两个 live mount。
- TASK-049 严格写集已扩为允许该脚本的最小合同修订及 synthetic fixtures：改为验证每个 live mount 的可达、focus 与 actor availability，不删除这些覆盖；本回合不修改脚本本身、不修改 `src`。
- TASK-049 / BACKLOG 状态同步为 `In Review`；独立桌面浏览器验收仍未完成，合同修订后必须继续验证常规/窄/恢复宽度、菜单焦点和无溢出。

## 2026-11-12 BD-20261112-006-REVIEW-FIX-CARD / TASK-049 独立审查 NO-GO 登记

- 实际当前 HEAD 为 `217d8af`（派工消息所述 `f4520a8` 之后已存在 inline-focus 合同提交），分支仍为 `task049-report1111-responsive-ui`，工作树在本治理修改前干净。
- 独立审查 NO-GO 的 p2 原因已裁决：报告候选 `出力文書管理` 过宽，`/templates` 实际仅为模板库；精准文案为 `出力文書テンプレート管理`、zh“输出文书模板管理”、ko“출력 문서 템플릿 관리”，不扩大页面功能。
- 另一项 NO-GO 为 `scripts/check-layout-system-contract.mjs` 仍固定旧的 `buildListHref(selectedType, "", lifecycleFilter)`；实际调用带 `page=1` 与安全 `returnTo`，TASK-049 现授权该脚本做最小合同修订，并保留 lifecycle、页码重置和 returnTo 检查。
- TASK-049 / BACKLOG 保持 `In Review`；独立桌面浏览器验收仍未执行。当前治理不修改业务或测试代码、不创建 agent、不推送/部署。

## 2026-11-12 BD-20261112-007-ARCHIVE-LIFECYCLE-CARD / TASK-049 归档生命周期边界治理

- 当前隔离 worktree 为 `/private/tmp/bd-ui-execution-20261111`，分支 `task049-report1111-responsive-ui`，实际 HEAD 为 `162ab1aba64207242cf2d9b15c759147e5d9eb28`；治理登记前工作树干净，未推送、未部署、未访问或修改生产数据。
- 独立浏览器验收记录了归档确认后错误页（请求编号 `2517333276`）。静态复核 `162ab1a` 确认根因范围是案件生命周期动作仍错误复用 `requireWritableCase` 的 W93 源可读门；修复新增 `requireWritableCaseForLifecycle`，保留 `requireTenantSession({ permission: "record.archive" })`、`rejectForbiddenRecordInput`、`resolveCaseVisibilityForContext`、`resolution.canWrite`、既有 `setRecordLifecycleWithAudit`、审计/原子写入和安全返回。一般案件写入的 `requireWritableCase` 仍调用 `assertCaseSourcesReadable`。
- 本回合批准的窄写集扩为：`src/app/actions.ts`、`scripts/check-archive-failure-contract.mjs`、`scripts/check-archive-atomic-contract.mjs`；仅覆盖生命周期专用授权、错误回归 fixture 与既有原子 guard 合同，不改变权限授予、租户隔离、DB、字段、识别或数据持久化语义。
- 已执行并通过：`npm run test:archive-failure`、`npm run test:archive-atomic-contract`、`npm run test:workflow-rules`、`git diff --check`。其中 runtime fixture 证明有 `canWrite` 但源不可 W93 读取的案件仍可归档并安全返回，合同同时证明普通案件写入仍保留 W93 检查。
- `TASK-049` 与 `BACKLOG.md` 保持 `In Review`。待独立桌面浏览器复验确认错误页消失，并回归 `record.archive`、跨租户/不可写/禁止字段、审计原子性、安全返回及全量响应式导航矩阵；在该证据完成前不得标记 `Done`，不启动发布或部署。

## 2026-11-12 BD-20261112-010-TASK049-ACCEPTANCE-REGISTER / TASK-049 本地功能验收收口

- 独立最终审查基于隔离 worktree `/private/tmp/bd-ui-execution-20261111`、分支 `task049-report1111-responsive-ui`、HEAD `ba711bb`；报告工作树干净，14 个变更文件均落在 TASK-049 最终业务/合同写集或三个治理文件内。
- 本地功能验收 GO：同一桌面浏览器在 600/640/700/768/1024/1440 CSS px 缩窄并恢复常规宽度均通过；账户/工作区单入口、菜单垂直可达、既有权限、ja/zh/ko 文案、输入对象选择、整理关联、返回上下文、上下数量/分页均通过。
- 归档生命周期回归通过：归档→筛选→恢复→新标签/刷新流程通过，归档确认后错误页不再出现；真实服务端 POST/GET 均返回 200。前序 `162ab1a` 的生命周期专用可写边界、`record.archive`、租户/`canWrite`、禁止字段、审计/原子写入和安全返回约束均纳入复验范围。
- `TASK-049` 与 `BACKLOG.md` 现登记为 `Done`。本次 Done 仅表示本地 demo+memory 功能验收完成，不等于线上发布授权，不等于真实 PostgreSQL 或 Production 验收；未 push、未 deploy、未访问或修改 Production 数据。
- 剩余风险/门禁：如需线上发布，必须另行取得明确发布授权并在受控环境补充真实 PostgreSQL、Production 数据安全、部署与回滚证据；本卡不自动开启任何后续云端操作。

## 2026-11-12 BD-20261112-012-PROD-BUILD-REMEDIATION / TASK-049 自动构建合同回归

- `a78f8f1` 已按 Neo 授权推送 `main`；Vercel 自动触发 `broker-desk-staging` 与 `broker-desk-tokyo-validation` 两个 target=`production` 部署，均报告 build failure。失败日志定位到 `npm run build` 的 `prebuild` 阶段：`scripts/check-platform-subscription-contract.mjs:35` 固定要求四个 `data-platform-admin-group`。
- 根因已独立核对为过时静态合同，不是权限或产品入口缺失：`src/components/app-nav.tsx` 在 TASK-049 合并账户/工作区设置后实际有三个 live 平台组（移动合并设置弹层、桌面侧栏、桌面合并设置弹层）；每组均受 `platformLinks.length > 0` 守卫，`platformLinks` 仍只由唯一 `getPlatformOwnerSession()` 结果派生；平台目标页仍保留 `requirePlatformOwnerSession()`。
- 本回合仅批准扩写 `scripts/check-platform-subscription-contract.mjs`。允许把旧四组计数/fixture 同步为三个 live 组，并继续验证平台会话唯一性、`hasPlatformAccess`、组可见性守卫、ja/zh/ko 文案、稳定链接/标题和目标页服务端权限；不得修改 `src`、恢复重复 UI、放宽权限或改变数据库/识别/字段。
- `TASK-049` 状态从本地 Done 重新置为 `In Review`，直到修复角色完成合同更新、`npm run build`（非仅 webpack）、相关平台订阅/导航合同与 workflow/diff 检查通过，并对 staging 与 Tokyo 两个自动部署得到成功结果。修复完成前不再次推送。

## 2026-11-12 BD-20261112-017-RELEASE-EVIDENCE-REGISTER / TASK-049 发布证据与生产写入边界

- GitHub `main` 已为 `104f00af142839443d7cfaa9beec0b4d1759adf5`；CI run `43130265960` success。`broker-desk-staging` 与 `broker-desk-tokyo-validation` 对该 commit 的 GitHub Vercel statuses 均 success；staging Vercel API 为 `READY` 且 SHA `104f00a`。Tokyo Vercel API 在当前连接返回 404，未将该 404 误判为失败或用它替代 GitHub status。
- 正式域名 `https://project-6q8up.vercel.app/` 的独立浏览器只读 smoke 已到达：platform owner 会话可读 `/platform/accounts`、`/platform/templates`、`/import-center`、`/organize-center`；640/1024/1440 CSS px 无溢出且单一设置入口；ja/zh/ko 文案正确，恢复 ja 通过。以上是只读界面证据，不是写入、持久化、回滚或真实客户数据证据。
- （截至 `BD-20261112-017` 登记时的历史状态）生产归档写入链路未执行，状态为 `UNVERIFIED`：platform owner 会话对合成案件 `TEST-SYNTHETIC-BrokerDesk-20261008v` 无归档按钮且无 `record.archive` 权限，无法证明真实 PostgreSQL 归档/恢复持久化、审计或线上写入。未访问/修改生产数据，未执行 migration。
- （截至 `BD-20261112-017` 登记时的历史状态）`TASK-049` 保持 `In Review`，本轮不登记全量 GO/Done；正式发布结论仍受真实 PostgreSQL 归档/恢复写入证据或产品经理明确裁决阻断。

## 2026-11-12 BD-20261112-022-TASK049-PROD-QA-CLOSEOUT / TASK-049 生产合成案件验收收口

- 根 agent 使用获授权业务测试账号在正式域名完成目标案件 `closed_beta_demo_case_cf01bc0bb8a9f96f_complete`（`【合成上手】確認済みの合成案件`）的原生 Chrome 归档/恢复验收：精确行点击、精确标题确认框、`record_archived` 成功 flash、活动数量 `4→3`；另一标签刷新归档列表仍显示目标及“復元”，归档数量 `1→2`；恢复后 `record_restored`，归档数量回 `1`；新标签活动列表重新显示目标与 `ABCDマンション`，数量为 `4`，目标详情 ID/标题准确。
- QA 过程中误归档 `ABCDマンション`，随后以原生 UI 恢复并确认 `record_restored`；归档数量 `2→1`，活动列表重新显示 `ABCDマンション`。关闭时未观察到残留记录状态偏差，事件作为临时 QA 状态变化登记。
- 与本地完整响应式矩阵、`104f00a` CI/两个 Vercel commit statuses success、staging READY 和正式域名只读 smoke 合并后，TASK-049 产品用户结果与生产合成生命周期路径达到关闭条件，状态更新为 `Done`。
- 关闭边界：本次生产证据是跨标签/刷新后的用户可见持久结果，不是直接 DB 查询或审计表 readback；未覆盖所有租户角色的生产写入矩阵，Tokyo Vercel API 详情仍为当前连接 404。上述风险不得外推为全角色或回滚演练证明，但不阻止本卡关闭。

## 2026-12-20 · TASK-056 · BD-CAL-MODULE-RC4 · 本地发布候选收口

- 正式 GitHub `main` 已只读核对为 `a971af48e4f464791ce775bdcc8210c00ae203bb`；候选从该 SHA 的全新隔离分支开始，仅吸收 M 的 R2/R3.1/R4.1 业务、迁移、合同检查和本记录，不吸收演示/种子/私有资料。
- 正式 alias 与上轮发布证据按 `project-6q8up.vercel.app` 核对；Vercel 项目名称与数据库项目名称分属不同服务，不能互相替代。本岗位只制作本地候选，不执行远端绑定核验、推送、部署或正式库动作。
- 当前状态：`In Progress`。workflow、typecheck、lint、日历业务/隔离 PostgreSQL 合同检查、build 和 diff check 均已通过；lint 保留 4 条既有 warning，build 保留 4 条既有 Turbopack 动态文件访问 warning。独立双机构复核与发布岗交付仍是正式发布前置。
