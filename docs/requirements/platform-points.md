# 网页平台积分制（2026-11-07）

用户已确认：仅网页恢复平台积分；Windows 保留用户本机 Key 与本地生图。1 积分＝1 元，金额两位小数。管理员人工充值，在线支付不在本次范围。文字 AI 暂时免费。

## 计费与数据

网页统一使用 `ai_logical_models.sale_pricing[resolution]`（积分／张）；保留现有售价。`channel_model_prices` 是 Windows 的上游报价，`cost_pricing` 是内部成本，均不用于网页扣费。

提交校验能力、售价和渠道后，在同一事务内创建每张任务、预扣积分并写 generation 流水。余额不足返回 402，无任务和扣款。失败退原价一次，任务净费用归零；完成后不退款。渠道切换、改价不影响原扣费。平台任务 `client_direct=0,user_relay=0`，按现有后台优先级路由；后台持续推进任务。

网页目录 `GET /api/models/catalog?kind=image&billing=points` 无渠道和 Key；旧无 billing 参数目录保留 Windows 合约。所有服务器生图提交都走积分，不能通过请求参数或旧账号偏好绕过。Windows 的提交被本地服务拦截，不创建平台任务。

管理员积分调整 `POST /api/admin/users/:id/points`：正数充值，负数扣减，余额不能为负；必须为两位小数并记录操作人。累计充值只算 admin_recharge。余额清零使用 balance_reset 流水，不计消费／充值；旧账本和任务保留。

## 本地测试入口

`npm run dev:points-sandbox` 启动独立 SQLite、独立图片目录和本机模拟上游，不消耗付费额度。按用户后续要求，2026-11-07 已从雨云只读复制 34 个用户及原密码哈希到这个本地测试库；未复制用户 Key 或平台 Key。

- 网页：`http://127.0.0.1:5273`；后台：`http://127.0.0.1:5273/admin.html#/users`。
- 当前使用线上原账号密码登录，包括 `admin`。线上管理员密码与之前测试用的 `admin123` 不同，当前以线上原密码为准。原测试账号和模拟记录已完整备份，避免与复制的用户 ID 混淆。
- 用户余额为复制时快照，未执行清零；可先在后台充值，再到网页生图。提示词带 `[fail]` 可验证退款。重启后保留用户、沙盒数据和修改过的售价，不再自动增加测试账号。
- 数据与日志仅在忽略目录 `.ui-test-output/points-sandbox/`；不影响 `server/data/momo.db`。若端口已被占用，先停止原本地服务。

## 本地验收与命令

构建：`npm run check`、`npm run build`、`npm run build:server`、`npm run build:desktop`。
回归：`npm run test:points`、`node scripts/acceptance-model-routing.mjs`、`npm run test:user-relay-sweep`、`npm run test:desktop-storage`、`npm run test:ui`。
浏览器专项：`PLAYWRIGHT_MODULE=/已安装/playwright npm run test:points:browser`；桌面构建完成后运行 `PLAYWRIGHT_MODULE=/已安装/playwright node scripts/test-points-desktop-browser.cjs`。
macOS 若临时目录经过 `/var` 符号链接，桌面存储测试使用无符号链接的实际 TMPDIR；无需修改存储安全校验。

UI 遵循现有 Vue/TypeScript、shadcn-vue 与公共设计系统；优先复用现有组件和 useUiFeedback，不新增依赖。

## 一次性余额清零

**不在服务启动时运行。不自动部署、不自动清零本地业务库或线上库。** 用户本次要求先在本地测试。

1. `npm run points:reset -- --db /绝对路径/momo.db`，默认只读预览。
2. 使用已实现维护检查的新版本服务，或停止写入进程；先开启维护标记：
   `sqlite3 /绝对路径/momo.db "INSERT INTO system_config(key,value) VALUES('points_billing_maintenance','1') ON CONFLICT(key) DO UPDATE SET value='1';"`
3. 等待所有旧任务结束。运行 `npm run points:reset -- --db /绝对路径/momo.db --apply`；自动备份并在一个事务内为所有非零余额（含管理员）写反向流水、清零、写幂等标记。任务未结束时拒绝执行。
4. 核对流水和余额后解除维护：
   `sqlite3 /绝对路径/momo.db "DELETE FROM system_config WHERE key='points_billing_maintenance';"`

重复执行只预览，不会清除后续充值。出现异常时保留维护状态，先排查；不要覆盖已发生新消费的账本来回滚。

## 验收边界

独立测试数据库与模拟上游覆盖扣退费、并发、路由、后台推进、重启、清零幂等、文字调用与 Windows 隔离。模拟测试不代表真实付费上游或生产验收。生产部署、线上余额清零和真实付费验收均等待用户本地验收后的另行指示。

## 2026-11-07 本地验证结果

- 类型检查、网页构建、服务端构建、桌面构建通过；保留原有 chunk 大小／静态与动态重复导入警告。
- 独立数据库计费集成、渠道路由、用户消耗统计和原中转后台轮询通过。
- 清零脚本实际执行测试通过：只读预览、备份原余额、单次调账、重复执行保留后续充值。
- 网页浏览器专项通过：320／768／1024／1440px，积分流水、预计消耗、402 提示、后台充值、Key 保存和售价编辑。
- 桌面构建浏览器专项通过：保留本机 Key、渠道和原人民币报价，不读取平台余额；原生存储相关测试 50 项通过（macOS 使用无符号链接的 TMPDIR）。这不是 Windows 实机验收。
- 本地沙盒端到端通过：真实页面登录和提交、关闭页面后由后台完成、模拟失败自动退款；未进行真实付费上游调用。
- 所有真实业务库和生产环境均未改动，余额清零脚本未用于这些数据库。专项验收产生的模拟任务和流水随后已随旧测试库备份；复制线上用户后不再沿用这些模拟记录。
