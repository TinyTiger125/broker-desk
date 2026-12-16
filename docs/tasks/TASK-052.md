# TASK-052 / 平台账号管理单一入口

## 任务名称
BD-1215-ACCOUNTS，移除独立封测入口。

- 状态: In Review

## Neo 当前裁决（2026-12-16）

- Neo 授权将 TASK-052 封闭测试入口收起纳入正式发布候选，并与 TASK-053 新版账户运营一起按单运营者范围准备。
- 本阶段只生成代码发布候选和核对发布落点；不夹带其他任务或无关文件，不执行远端写入。已知三项并发问题按单运营者决定延期，不在本候选中修改。
- 当前候选不等于已发布；正式写入须待发布落点和最终交付指令再次核对。

## 背景和用户结果
运营者从一个目录管理已有机构、试用与正式账号。旧封测书签跳转到同一目录。

## 本次范围
只保留账户管理页面，退役封测表单和专用写操作。普通开户、续期、邀请、停用和权限保持。旧数据及邀请接收仍兼容。

## 依赖关系
TASK-051 已经上线。主线 f2c0019，隔离工作树 bd-1215-accounts-local，由官方仓库本地缓存建立。

## 预计涉及的模块
平台账户页面、导航、退役路由和回归检查。

## 严格写集
修改 src/app/platform/accounts/page.tsx、src/app/platform/closed-beta/page.tsx、src/components/app-route-title.tsx、scripts/test-platform-account-ui.mjs、scripts/test-closed-beta-access.mjs、scripts/test-closed-beta-invite-fragment.mjs、scripts/test-closed-beta-demo-data.mjs（仅为兼容验证修复相对导入）、docs/tasks/TASK-052.md、BACKLOG.md 和 docs/operations/CURRENT_WORKING_CONTEXT.md。
删除仅用于旧入口的 src/app/platform/closed-beta/actions.ts、src/components/platform-account-navigation.tsx、src/components/closed-beta-access-management.tsx、src/components/closed-beta-tester-form.tsx 和 src/components/closed-beta-recovery-form.tsx。

## 风险和注意事项
不绕开平台权限。旧链接不得透传查询参数或触发写操作。保留既有数据、测试夹具与邀请接收逻辑。

## 验收标准
本地合成机构，三语无旧入口，旧地址回到账户管理，非管理员不可见目录。复核账户操作、邀请、既有封测数据兼容性后停止。

## 明确不做什么
不部署、不触碰正式数据、不创建线上账号、不新增分类、数据库或通用测试特权。

## 验证命令
npm run typecheck、npm run test:production-security、npm run test:workflow-rules、node scripts/test-closed-beta-access.mjs、node scripts/test-closed-beta-invite-fragment.mjs、npm run test:closed-beta-demo-data、git diff --check。

## 当前状态
本地验证通过，尚未远端写入。普通开户在 36 家合成机构基础上新增第 37 家，刷新可检索，原机构续期刷新保持。日语 390、中文 1440、韩语 1180 像素下旧链接跳转和键盘展开正常，普通成员被拒绝。旧封测数据、邀请路径、安全检查、类型和改动页 Lint 通过。旧测试修正相对路径及已过期的合成服务期。没有发送真实邀请或操作线上账号；本条不代表正式发布完成。
