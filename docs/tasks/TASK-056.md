# TASK-056 / BD-CAL-MODULE v1.0：按机构启停业务日历

## 任务名称

按机构启停业务日历并准备本地发布候选。

## 背景和用户结果

平台运营者需要按机构停用或重新启用业务日历。停用必须同步消失或拒绝所有日历入口和服务端路径，且不得泄露预约、客户、物件、案件或历史明细；重新启用后必须恢复原历史资料、关联、事件和审计可读性。

## 本次范围

- 状态表、服务端模块守卫、平台运营者账户管理开关、首页/导航/客户/物件/案件入口联动。
- 唯一日历迁移、R2/R3.1/R4.1 业务变更及必要日历合同检查。
- 从正式 main 基线生成本地候选并执行工程门禁。

## 明确不做什么

- 不执行迁移，不写迁移登记，不推送，不部署，不访问正式库、真实凭据或真实客户资料。
- 不纳入演示启动器、合成种子、试用数据、临时脚本、私有证据或凭据。
- 不修改测试规则、权限规则、旧表结构、模型配置或其他工作树。

## 依赖关系

- 正式 GitHub `main` 基线：`a971af48e4f464791ce775bdcc8210c00ae203bb`。
- M `bd-calendar-module` / `1924dd4` 及已授权未提交 R2/R3.1/R4.1 工作集。
- 独立双机构复核、技术复核、迁移登记/ACL/备份回滚核验和发布岗交付是正式发布前置。

## 验收标准

- 候选只包含授权业务源、唯一迁移、必要合同检查和脱敏登记。
- `npm run test:workflow-rules`、`npm run typecheck`、`npm run lint`、`npm run build`、两个日历合同检查和 `git diff --check` 的实际结果逐项记录。
- 任何失败或未覆盖项原样登记，不把静态门禁替代 A/B 独立复核，不标记 Ready/Done。

## 预计涉及的模块

机构模块状态、日历服务/API、平台账户管理、首页/导航、客户/物件/案件详情入口、memory/PostgreSQL 适配、日历迁移和合同检查。

## 风险和注意事项

新状态表的 RLS/ACL 不能放宽既有权限；停用摘要只能返回聚合数量；历史记录不得删除或重写；当前没有外发提醒发送器的证据，不能把 `reminder_minutes` 写成投递通过。

## 验证命令

```text
npm run test:workflow-rules
npm run typecheck
npm run lint
npm run build
node scripts/test-calendar-module-contract.mjs
node scripts/test-calendar-module-postgres.mjs
git diff --check
```

## 当前状态

- 状态: In Progress
- 本轮 workId：`BD-CAL-MODULE-RC4`
- 负责人：RC4 发布候选构建与版本核对工程师；直接汇报 Tiffany；禁下派
- 正式基线：GitHub `main` / `a971af48e4f464791ce775bdcc8210c00ae203bb`
- 候选来源：M `bd-calendar-module` / `1924dd4` 及本轮已授权的完整业务变更；不把 M 工作树当作候选 SHA

## RC4 工程门禁结果

- `npm run test:workflow-rules`：PASS。
- `npm run typecheck`：PASS。
- `npm run lint`：PASS，0 errors、4 warnings；warning 来自既有图片/未使用参数规则，不是本轮日历改动。
- `node scripts/test-calendar-module-contract.mjs`：PASS。
- `node scripts/test-calendar-module-postgres.mjs`：PASS；仅使用本机新隔离 PostgreSQL，未连接试用库或正式库。
- `npm run build`：PASS；首次受本机编译权限影响停滞，最小提权重跑后编译、TypeScript、静态页面生成和 postbuild 均通过；保留 4 条既有 Turbopack 动态文件访问 warning。
- `git diff --check`：PASS。
- 以上工程门禁不替代 A/B 独立双机构复核、正式迁移 ledger/ACL/备份回滚核验或发布后验收。

## 目标与验收边界

候选必须保持机构级日历启停、停用后所有页面入口和服务端接口拒绝、重新启用后历史预约/关联/事件/审计可恢复，以及平台运营者权限边界。A/B 双机构独立复核、技术复核、迁移登记/ACL/备份回滚核验和发布岗位确认仍是正式发布前置；本记录不把静态构建通过写成业务验收通过。

## 候选写集

- 纳入：日历模块业务源文件、`20261219_001_calendar_module_enablement.sql`、日历合同检查、必要任务登记文件。
- 排除：演示启动器、合成种子、试用数据、临时脚本、私有证据、凭据、无关改动和旧工作树内容。
- 迁移只保留本次唯一授权对象；不执行迁移、不写迁移登记、不改旧表结构、不导入测试数据。

## 本地门禁

按任务卡运行 workflow、typecheck、lint、build、日历合同检查和 `git diff --check`。失败、超时或未覆盖项原样记录；不得改检查器、权限规则或测试标准来获得通过。

## 发布边界

仅生成独立本地候选 SHA。禁止 push、部署、正式库写入、试用库写入、服务启停和真实客户/凭据访问。TASK-056 在独立双机构复核和正式发布岗位交付前保持 `In Progress`。
