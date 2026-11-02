# 用户自带 Key / 取消积分（byok）

状态：草稿实现。生图改为浏览器直连；平台不再为新任务持 Key 代发，也不再预扣积分。

## 已落地

- 用户在「个人设置」保存 API Key，只写入浏览器 `localStorage`（`momo.byok.v1`）。
- 本站请求体会丢掉顶层 `key` / `apiKey` / `authorization` 等字段；服务端遇到这些字段直接 400，不入库。
- 生图：目录下发 `baseUrl`、协议、上游模型名（不含 Key）→ 浏览器提交并轮询 ToAPIs，或同步调用 OpenAI 兼容生图 → 结果图先落到本站存储，再写入作品记录。
- 自建渠道只存名称、Base URL、协议、模型别名（`user_channels` / `user_channel_models`，无密钥列）。
- `POST /api/generations` 不再查余额、不写扣费流水、不调用平台 Key。
- 未配置本地 Key 时，提交会提示去个人设置填写。

## 明确留给后续 agent 的边界

见该改动的草稿 PR 正文模块 C / D。不要在本文件展开旧计费方案。
