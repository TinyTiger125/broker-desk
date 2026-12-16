# TASK-053 / 客户运营管理

## 任务名称
BD-1215-OPS，单人管理多机构。

- 当前 WorkId: `BD-1215-OPS-PM03`
- 状态: In Review
- 项目负责人: Lainey（项目治理、写集控制、整合与证据收口）
- 产品负责人: 仅负责产品取舍与最终裁决
- 角色约束: 体验设计、前端工程、后端/数据、测试和独立技术验收由指定的 `gpt-5.6-luna` / `xhigh` 角色完成；PM03 仅做独立复核、既有写集整合、治理证据和最终收口，不派生代理，不改业务代码，不发布。

## Neo 当前裁决（2026-12-16）

- Neo 明确允许 TASK-053 新版账户运营进入正式发布候选，范围限定为单运营者；与 TASK-052 封闭测试入口收起共同准备。
- 三项已知并发问题按本轮单运营者决定延期，不在本候选中改业务或测试；该裁决不把底层并发门禁或完整产品验收改写为通过。
- 本阶段仅准备代码候选、核对 GitHub/Vercel 发布落点并等待交付指令；不夹带其他任务、无关文件、数据库执行或远端写入。

## 2026-12-16 · BD-1215-OPS-PM03 · 本地整合收口

- 仅在指定隔离工作树操作，绝对路径不入库；保留原有未提交半成品、团队最后改动和未跟踪 `scripts/test-platform-account-errors.mjs`，未切换分支、未回滚、未推送。
- 本轮未修改业务代码；整合范围按当前实际写集包含既有治理、账户数据/操作实现、迁移、验证脚本和账户 UI 合同修正。`test-platform-account-errors.mjs` 已作为已确认交付纳入整合，但不把静态合同等同于真实发送或生产行为。
- 当前门禁：`node scripts/test-platform-account-ui.mjs`、`npm run test:production-security`、`npm run test:workflow-rules`、`npm run test:invitation-submit`、`git diff --check` 均 PASS；`npm run build` 完成，prebuild、TypeScript、Next production build 和 postbuild 通过，保留 4 条既有动态文件系统 tracing warning；未运行 CI。
- QA3 历史本地浏览器证据确认合成数据下的试用开户/刷新重开、冻结确认取消/刷新不变、并发过期写入拒绝且草稿保留，`passed=4 failed=0 pageErrors=0 externalRequests=0`。本岗未重做 QA3，也未向 `127.0.0.1:3253` 提交请求。
- 本地试用结论：限定为上述合成数据核心路径、当前静态门和本地构建，**通过**；TASK-053 完整产品验收仍是 `In Review`，不升为 `Ready/Done`。正式发布结论：**NO-GO**；真实认证、生产数据库、真实邀请、云端写入、外联、付费调用、CI 和完整 Preview/Production 验收均未证明。
- 内部交接清单和本轮总结记录模型预检、隐私 URL 拒绝、避免旧组件/脆弱文案断言、独立复验和 QA 进程边界；历史交付记录不属于代码发布写集。

## 本轮退回与允许整改

- `BD-1215-OPS-REV01` 的独立技术验收报告已判定 `NO-GO`；本轮项目经理接受退回，不把静态检查、旧日志或既有半成品包装为通过。
- 当前仍保持 `In Progress`。不得改为 `In Review`、`Ready` 或 `Done`，直到实际 UI、用户可见错误处理和剩余权限/持久化证据闭合。
- 后续 UI 工程师可仅修正 `scripts/check-invitation-submit-contract.mjs`，使检查绑定当前 live 账户入口，并保持原有安全标准；不得通过重新挂载旧组件规避问题。
- 后续整改岗可修改 `src/app/platform/accounts/` 内专用提交处理、`src/app/actions.ts` 的账户片段及本卡既有业务写集，并补充/修改 `tests/`；必须保持本卡范围，不触碰真实账号、真实客户、真实邀请、云端或付费调用。
- 后续仍须在不占用 `127.0.0.1:3253` 的隔离服务中取得实际浏览器证据；本轮项目经理只做治理同步和治理门验证，不操作该服务。

## 背景和用户结果
平台运营者按状态定位机构，查看成员与服务历史，完成开户、续期、调席位和备注。

## 本次范围
统计联动、紧凑目录、待处理提醒、详情抽屉、分类与平台私有备注、真实登录时间来源、活动与成员名册。仅本地一轮。

## 依赖关系
TASK-052 本地 e87337a。

## 接管基线与实际落盘范围

- 工作树: 指定隔离工作树（绝对路径不入库）
- 分支/HEAD: `bd-1215-accounts-local` / `e87337a882768059a697424e3da1e2abc1f683bd`（短 SHA `e87337a`）。该提交是 `f2c0019` 的后代；本次不切换分支、不回滚、不推送。
- 当前工作树含未提交半成品，属于接管前既有改动，必须原样保留。实际文件范围为：
  - 任务/治理：`BACKLOG.md`、本卡、`docs/operations/CURRENT_WORKING_CONTEXT.md`；
  - 数据与服务半成品：`src/app/actions.ts`、`src/lib/data.ts`、`src/lib/data.memory.ts`、`src/lib/data.postgres.ts`、`src/lib/platform-operations.ts`、`db/migrations/20261215_001_platform_operations.sql`；
  - 验证/权限半成品：`scripts/test-platform-account-database.mjs`、`scripts/test-disclosure-browser.mjs`、`scripts/provision-postgres-runtime-roles.mjs`。
- 当前脏差异没有 `src/app/platform/accounts/` 或 `src/components/platform-account*` 的 TASK-053 增量。账户页和现有账户管理组件来自基线/依赖任务，不能据此宣称本卡前端已完成。
- 现有私有日志显示：`127.0.0.1:3253` 为独立的 100 机构临时库/浏览器服务，必须保留且本次不向其提交请求。日志同时记录 `typecheck` 失败：`QaBusinessDataCounts` 缺少必需的 `operations` 属性；这只是接管阻塞证据，不是本次修复或通过证据。

## 交付合同（接管阶段）

- 用户结果：平台运营者在平台管理员权限下按状态找到机构，查看成员、服务历史和真实登录来源，完成分类、私有备注、开户/续期/席位变更，并在刷新/重开后保持一致。
- 当前基线与问题：TASK-052 已把平台账号入口统一到 `/platform/accounts`；本卡的脏差异只完成部分数据合同、私有操作表和服务端动作接线，前端详情/统计/分类/备注仍未形成可验收的闭环。
- 本轮投入：仅完成接管、范围登记、前后端合同和验收矩阵；不进入业务实现或运行验证。
- 必须具备：平台管理员/普通成员拒绝边界、租户隔离、私有备注不进入业务公开数据、登录来源不推断、三语/窄屏/键盘、统计筛选一致、持久化重开、审计和月末续期证据。
- 明确不做：部署、迁移真实库、真实账号/客户数据、真实邀请、收款、自动通知、外联、云端写入和付费调用。
- 停止条件：治理文件与私有交接清单完成；随后按“独立前端/独立后端 → 测试 → 独立技术验收 → 项目经理整合”顺序推进。未取得完整证据前保持 In Progress，不得标记 Done/Ready。

## 前后端衔接与短验收矩阵

| 范围 | 体验/前端责任 | 后端/数据责任 | 最低验收证据 | 当前登记 |
|---|---|---|---|---|
| 目录、统计、状态筛选 | 以机构名称/状态/席位/到期日组成紧凑目录，统计与筛选共用同一结果集 | `TenantAccountSummary` 与 `DirectoryRecord` 按同一机构 `id` 对齐，不能由客户端臆造统计 | 三语、窄屏、键盘；筛选结果与统计一致 | 未实施 |
| 详情抽屉、成员名册、服务历史 | 展示成员角色、邀请/绑定状态、历史时间线；失败状态可理解 | 返回稳定 `members`/`history`，仅返回必要字段；不泄露令牌、外部身份原值或私有字段 | 打开、关闭、刷新、重开及空态/错误态 | 未实施 |
| 分类与平台私有备注 | 表单提交 `customerKind`、`operationsNote`、`expectedUpdatedAt`，显示冲突/校验错误 | 仅允许四类 `standard/trial/internal/unclassified`；备注长度上限；平台管理员授权；乐观并发检查；私有表与业务公开数据隔离 | memory/Postgres 一致；越权、脏写、重开和审计检查 | 后端半成品，未验收 |
| 真实登录时间 | 只展示后端给出的 `lastLoginAt` 或明确未知，不用成员更新时间替代 | 仅在受控 Auth 来源存在且可读时返回 `last_sign_in_at`；缺失即 `null`，不推断 | 有来源/无来源/未绑定三种合成机构 | 未验证 |
| 开户、续期、席位变更 | 与现有生命周期表单合并，保留确认和安全返回 | 与现有平台账号写函数同事务；私有操作写入与生命周期写入不可形成半成功状态 | 创建、更新、冲突、权限拒绝、审计和刷新重开 | 未验证 |
| 权限、租户隔离、月末续期 | 前端不隐藏代替授权；错误信息不泄露数据 | 平台管理员可读写，普通成员拒绝；机构员工权限边界保持；日期按既有服务期规则 | 隔离数据库负向矩阵及月末边界 | 未验证 |

前后端固定接点：

1. `listPlatformDirectory(actorId)` 的 `id` 必须与既有账户摘要同源对齐；不得在浏览器端重算登录、成员或历史事实。
2. 操作表单字段只能通过服务端 `readOperations` 校验；`expectedUpdatedAt` 用于阻止覆盖他人更新。
3. `lastLoginAt` 只能来自明确 Auth 字段；没有来源时保持 `null` 并显示未知，不回退到 membership 更新时间。
4. 既有邀请/外部绑定状态继续复用现有合同；本卡不扩展邀请能力，不触碰真实发送链路。
5. PostgreSQL 私有函数只授予 `brokerdesk_runtime`；memory 适配器必须具备同等拒绝、并发和重开语义。

## 交接顺序与职责

1. 独立体验设计与前端工程：冻结目录/抽屉/表单状态、三语、窄屏和键盘交互，并只修改批准的前端写集。
2. 独立后端/数据岗：完成数据模型、适配器、迁移合同、权限、审计和并发边界；修复既有类型阻塞，但不得借机扩展业务范围。
3. 测试岗：在实现角色退出后，按本矩阵执行本地合成数据、权限拒绝、刷新重开和错误恢复；不使用真实账号/客户数据。
4. 独立技术验收：只挑战当前候选的实现与证据，不新增产品范围；未通过则退回对应责任岗，不能由测试自行改业务代码。
5. Lainey 项目经理：控制写集、顺序、整合候选、证据和最终交接；产品负责人只作产品裁决。

本轮项目经理不创建代理、不启动下一阶段、不实施业务、不运行业务测试、不提交代码。后续任何超出本轮治理写集的文件变更必须由对应指定岗位在本卡授权边界内执行并登记。

## 预计涉及的模块
平台账户、数据适配、平台授权与本地迁移、三语和验证。

## 严格写集
`src/app/platform/accounts/`、`src/app/actions.ts` 账户操作、`src/components/platform-account*`、`src/lib/platform-operations.ts`、`src/lib/data.ts`、`src/lib/data.memory.ts`、`src/lib/data.postgres.ts`、`db/migrations/20261215_001_platform_operations.sql`、`scripts/check-invitation-submit-contract.mjs`、`scripts/test-platform-account*`、`scripts/test-disclosure-browser.mjs`、`scripts/provision-postgres-runtime-roles.mjs`、`tests/` 及 TASK-053 登记和交接文件。

本轮项目经理实际写集仅为 `BACKLOG.md` 的 TASK-053 登记、本卡、`docs/operations/CURRENT_WORKING_CONTEXT.md` 和内部交接清单；上述业务/测试写集只登记为后续指定岗位的授权边界，不代表本轮已修改或已验收。

## 风险和注意事项
仅平台管理员，普通成员拒绝。保留机构自身员工权限边界。无登录来源不推断，未分类机构待确认。避免混入业务数据、令牌和私有备注。

## 验收标准
三语及窄屏、统计和筛选一致、重开持久化、权限拒绝、审计和月末续期验证，完成即停。

## 明确不做什么
不部署、不修改真实数据、不发送真实邀请、不做收款与自动通知、不设测试特权。

## 验证命令
npm run typecheck、npm run test:production-security、npm run test:workflow-rules、node scripts/check-platform-subscription-contract.mjs、隔离数据库及浏览器检查、git diff --check。

## 当前状态
本地退回整改治理中。现有业务半成品和首次独立技术验收的 `NO-GO` 保留，`127.0.0.1:3253` 及其独立临时库保持运行但本轮不操作；没有部署、云端写入、真实账号、真实客户数据、真实邀请或付费调用。项目经理本轮只验证 `npm run test:workflow-rules` 和 `git diff --check`，不自行判定业务通过。
