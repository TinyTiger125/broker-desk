# TASK-051 / 租户资料分级保护与平台账户管理

## 任务名称
BD-1213-SECURE，本地候选。

- 状态: In Review

## 背景和用户结果
共享记录不应扩大原件和隐私接收范围。机构增多后运营人员需要查找账号并安全管理状态和服务期。

## 本次范围
独立原件授权、客户分级、审计和日志脱敏、隔离自动验收、平台管理目录。一个本地迭代。

## 依赖关系
从正式版本 d71f7a1 创建已关联工作树。采用合成数据和本地数据库。

## 预计涉及的模块
客户、可见性、文件、授权数据、日志、平台账户、多身份验收。

## 严格写集
平台界面子任务仅限 src/app/platform/accounts/、src/app/platform/closed-beta/page.tsx、src/components/platform-account*、src/components/closed-beta* 和 scripts/test-platform-account*。
其余仅限 src/lib/ 中数据和权限适配器、附件及日志处理，src/app/ 和 src/components/ 中关联的客户共享、隐私、附件和审计入口，db/migrations/ 的独立授权迁移，scripts/ 的本次契约、回归和本地权限初始化，.github/workflows/ci.yml，package.json 和任务登记文档。

## 风险和注意事项
权限与数据高风险。默认拒绝，撤销后复查。保留旧工作区。

## 验收标准
隔离验证两机构三个身份、授权撤销、敏感数据、日志和账号检索、状态、操作入口，记录测试限制。

## 明确不做什么
不发布或写线上数据，不发真实邀请，不调用付费模型。

## 验证命令
npm run typecheck，npm run lint，npm run build，权限和浏览器专项，git diff --check。

## 当前状态
本地验收候选，未提交、未发布。BD-1213-SECURE-UI 接收平台账号管理部分，产品经理补齐服务标签和封测页、确认与分屏验收。权限及数据库由产品经理实施。

- PostgreSQL 临时库 72 个迁移，基础 21 表及授权表检查，两个机构三个身份的浏览器回归通过。验证客户摘要、联系方式、敏感资料、原件、跨机构、撤销和停用恢复，42 条审计事件未见测试敏感标记。
- 平台账号 36 个机构样例。验证权限边界、筛选、搜索、分页、席位服务日期持久化、冻结二次确认取消及三语页面。无真实邀请。
- typecheck、构建含 prebuild 和 postbuild、lint（仅原有四条警告）、git diff --check 通过。测试脚本在干净工作树运行 node scripts/test-disclosure-browser.mjs，依赖本地 PostgreSQL、Chromium，macOS 使用 Chrome。
- 交付前仍需验证正式环境迁移角色、外部身份链路和远端 CI。未变更 Vercel 自动发布策略。本轮没有授权云端操作。

产品经理裁决 BD-1213-SECURE-REVIEW。接受本地合成身份权限与构建证据，机构管理页交 Neo 试用。未验收外部认证、远端 CI 或生产部署。权限改动保留在独立工作树，暂不发布。

## 2026-12-13 上线授权

Neo 授权对本次安全改造和机构账号管理进行外部身份、数据库权限迁移与远端 CI 验证，三项通过后发布同一候选。仅新增授权表、策略、清理触发器和对应迁移记录。正式服务仍由 GitHub main 自动更新。
