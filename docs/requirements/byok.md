# 用户自带 Key / 取消积分（byok）

> 2026-11-07：网页恢复平台积分制，当前规则见 [platform-points.md](./platform-points.md)。本文正文保留历史背景；Windows 继续使用本机 Key，网页不再采用下述 BYOK 规则。

状态：草稿实现，现行规格。生图改为浏览器直连；平台不再为新任务持 Key 代发，也不再预扣积分。

旧「平台 Key 池 + 积分预扣」已废止。那些文档保留作历史，状态见文末清单。不要按它们实现新功能。

## 现行模型

管理员只配置目录。用户 Key 只在自己的浏览器里。生图由浏览器直连上游。服务器可以保存没有密钥的渠道壳。跨域以 [`docs/reference/byok-cors.md`](../reference/byok-cors.md) 的实测为准。

| 谁 | 做什么 | 不做什么 |
|---|---|---|
| 管理员 | 维护渠道与模型目录：名称、用户可见名、Base URL、协议、上游模型名、能力（分辨率 / 比例等） | 不保存、不查看、不轮换用户的 API Key；不为新任务预扣或退还积分 |
| 用户 | 在「个人设置」把 ToAPIs Key 存到本机；在生图表单选择已填写 Key 的平台 ToAPIs 渠道后提交 | 不把 Key 发给本站；当前不能使用其他协议或自建渠道 |
| 浏览器 | 用本地 Key 调用上游：ToAPIs 提交 / 轮询 / 参考图上传，或同步调用 OpenAI 兼容生图；结果图先落到本站存储，再写入作品 | Key 只出现在发往上游的 `Authorization` |
| 服务器 | 下发不含 Key 的目录；登记任务进度与作品；可保存自建渠道壳（名称、Base URL、协议、模型别名） | 不代持 Key 调上游，不写新任务的扣费流水 |

浏览器直连协议仍是 `toapis` 与 `openai_image`，但 **2026-11-02 起用户侧暂时只开放平台 ToAPIs**。目录、个人设置、生图渠道选择和 `POST /api/generations` 都不接受其他协议或自建渠道（`mine-model:`）。管理端仍可维护完整目录。自建渠道接口 `/api/my/channels` 对用户返回 403。放开时再改回。

## 余额与渠道

- 主侧栏左下角、设置入口上方，以及个人设置的 API Key 区上方，展示 ToAPIs 余额。浏览器用本地 Key 请求 `GET {Base URL}/v1/balance`（中国大陆入口 `https://toapis.cn`，失败再试 `https://toapis.com`）。`Authorization` 只发往 ToAPIs。界面只显示人民币：`remain_credits × 35 / 1000`，不显示积分数字。没填 Key 时侧栏不占位；查询失败、无限额度或未返回金额只留一个符号。说明放在问号悬停里。Key 不发到本服务器。生图参数区有「配置 Key」，进入 `/#/settings` 的 API Key 分区。
- 生图表单参数区增加「渠道」。选项只包含已经在本机保存了 Key 的平台 ToAPIs。没填 Key 的渠道不出现。选中的 `keyRef`（`platform:<服务商 id>`）随提交传到 `clientGeneration`，用该渠道的 Key 和 Base URL 直连。选择记在 `localStorage` 的 `momo.byok.channel`，里面没有 Key。

## 渠道 × 模型价格（管理端）

管理员在「模型配置 → 渠道价格」为每个目录渠道 × 每个生图逻辑模型填写各分辨率的 **ToAPIs 积分**。存在 `channel_model_prices`。留空表示未设置，不是 0。人民币不入库，界面按 1000 积分 = 35 元换算到分（3 积分显示 ¥0.11，5 积分显示 ¥0.18）。启动时一次性标记 `seed_toapis_credit_prices_v2` 把平台 ToAPIs 的六个生图逻辑模型覆盖为：image2 `gpt-image-2` 3/4/5，image2.5 `gpt-image-2.5` 4.5/6/7.5，banana pro `gemini-3-pro-image-preview` 8/10/12，banana 2 `gemini-3.1-flash-image-preview` 5/6/8，banana 2.1 `gemini-nano-banana-2.1` 3/4/6，banana 2.1 vip `gemini-nano-banana-2.1-vip` 4/6/10（顺序均为 1K/2K/4K）。不写 `gpt_web`，不改其他渠道。标记完成后管理员再改不会被启动覆盖。用户选模型和清晰度时，有单元格才显示人民币（如 `标准 1K · ¥0.11`），不显示积分。`GET /v1/pricing` 需要用户 Key，且返回的是该 Key 的美元价，不在服务端代查。

## 已落地

- 用户在「个人设置」保存 API Key，只写入浏览器 `localStorage`（`momo.byok.v1`）。同一把 Key 按渠道引用分开存放：平台目录渠道是 `platform:<服务商 id>`，自建渠道是 `mine:<渠道 id>`。
- 本站请求体顶层若带 `key` / `apiKey` / `api_key` / `authorization` / `secret` / `access_token` / `x-api-key`，服务端直接 400，不入库、不写进业务日志。
- 生图目录（`GET /api/models/catalog?kind=image`）下发 `baseUrl`、协议、上游模型名和 `channelRef`，不含 Key。`pricing` 是平台 ToAPIs 已填写的分档积分（分辨率 → 每张积分）；没有单元格，或该模型没有平台 ToAPIs 路由时为 `null`。用户目录的路由目前只含平台 ToAPIs。
- 自建渠道表仍可保存名称、Base URL、协议、模型别名（无密钥列），但用户接口 `/api/my/channels` 暂返回 403，目录也不再并入自建路由。
- `POST /api/generations` 只建浏览器直连任务：要求 `channelRef`，`points_cost` 固定为 0，不查余额、不写扣费流水、不调用平台 Key。未带可直连渠道时，提示去个人设置填写本地 Key。
- 浏览器随后调用 `client-progress` / `client-fail` / `client-complete` 回写状态。完成前结果图必须已经在本站存储。结果图若因跨域下载失败，客户端改走 `POST /api/oss/import-result`（只传图片 URL，不传 Key）。
- 管理端加减积分、Key 池写入、渠道测试、调试 chat 返回 410。渠道列表不再回传 Key 明文。

接口字段见 [`docs/reference/api-spec.md`](../reference/api-spec.md) 的「用户自带 Key（byok）· 现行」。

## CORS

2026-11-02 对 ToAPIs 的探测见 [`docs/reference/byok-cors.md`](../reference/byok-cors.md)。结论：生图 API 与参考图上传预检允许浏览器跨域，因此按浏览器直连实现。结果图 CDN 未用真实任务验证；客户端先自己下载，失败再经本站导入。两步都失败时，任务文案说明是跨域，不会把 Key 发给本服务器。

若上游将来关掉 `Access-Control-Allow-Origin`，需要另案改回服务端代发或由用户浏览器放行。当前实测不需要，本文不把该备选写成已实现。

## 明确不在本文范围

管理端界面上残留的 Key 池表格、积分列，以及文字 / 画布路径是否仍读取库内旧平台 Key，留给模块 C，不要在本文展开，也不要据此把那些路径写成已经直连。

不要在本文件展开旧计费方案。

## 历史文档（已废止，保留原文）

| 文档 | 状态 |
|---|---|
| [`fixed-channels.md`](./fixed-channels.md) | 历史。平台共用渠道 + Key 池轮换 + 积分单轨 |
| [`billing.md`](./billing.md) | 历史。积分预扣、失败退款、Key 池计费 |
| [`ai-provider.md`](./ai-provider.md) | 历史。多渠道接入；其中的用户自建渠道与平台代发均已废止 |
| [`../design/fixed-channels-tech.md`](../design/fixed-channels-tech.md) | 历史技术方案 |
| [`../records/decision-log.md`](../records/decision-log.md) | 2026-11-02 之前的积分 / Key 池决策保留，并已标历史 |
