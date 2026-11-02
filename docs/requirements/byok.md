# 用户自带 Key / 取消积分（byok）

状态：草稿实现，现行规格。生图改为浏览器直连；平台不再为新任务持 Key 代发，也不再预扣积分。

旧「平台 Key 池 + 积分预扣」已废止。那些文档保留作历史，状态见文末清单。不要按它们实现新功能。

## 现行模型

管理员只配置目录。用户 Key 只在自己的浏览器里。生图由浏览器直连上游。服务器可以保存没有密钥的渠道壳。跨域以 [`docs/reference/byok-cors.md`](../reference/byok-cors.md) 的实测为准。

| 谁 | 做什么 | 不做什么 |
|---|---|---|
| 管理员 | 维护渠道与模型目录：名称、用户可见名、Base URL、协议、上游模型名、能力（分辨率 / 比例等） | 不保存、不查看、不轮换用户的 API Key；不为新任务预扣或退还积分 |
| 用户 | 在「个人设置」把 Key 存到本机；选择目录或自建渠道后提交生图 | 不把 Key 发给本站 |
| 浏览器 | 用本地 Key 调用上游：ToAPIs 提交 / 轮询 / 参考图上传，或同步调用 OpenAI 兼容生图；结果图先落到本站存储，再写入作品 | Key 只出现在发往上游的 `Authorization` |
| 服务器 | 下发不含 Key 的目录；登记任务进度与作品；可保存自建渠道壳（名称、Base URL、协议、模型别名） | 不代持 Key 调上游，不写新任务的扣费流水 |

浏览器直连目前只覆盖协议 `toapis` 与 `openai_image`。其它协议不能作为新的生图直连渠道。

## 已落地

- 用户在「个人设置」保存 API Key，只写入浏览器 `localStorage`（`momo.byok.v1`）。同一把 Key 按渠道引用分开存放：平台目录渠道是 `platform:<服务商 id>`，自建渠道是 `mine:<渠道 id>`。
- 本站请求体顶层若带 `key` / `apiKey` / `api_key` / `authorization` / `secret` / `access_token` / `x-api-key`，服务端直接 400，不入库、不写进业务日志。
- 生图目录（`GET /api/models/catalog?kind=image`）下发 `baseUrl`、协议、上游模型名和 `channelRef`，`pricing` 为 `null`，不含 Key。
- 自建渠道只存名称、Base URL、协议、模型别名（`user_channels` / `user_channel_models`，无密钥列），接口为 `/api/my/channels`。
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
