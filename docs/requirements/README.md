# 业务域需求文档

每个稳定的业务域一个文件，记录其目标、流程、默认值、业务规则、边界与验收标准。

## 文档清单

| 业务域 | 文件 | 状态 |
|------|------|------|
| 用户自带 Key / 取消积分 | [`byok.md`](./byok.md) | 现行。管理员只配目录；用户本地 Key；浏览器直连 |
| 产品总览 PRD | [`prd.md`](./prd.md) | v1.0（Key/计费部分已过时，见 `byok.md`） |
| 积分与 Key 计费体系 | [`billing.md`](./billing.md) | 历史 / 已废止（2026-11-02），原文保留 |
| 固定渠道与多 Key 轮换 | [`fixed-channels.md`](./fixed-channels.md) | 历史 / 已废止（2026-11-02），原文保留 |
| 多渠道 AI 接入 | [`ai-provider.md`](./ai-provider.md) | 历史 / 已废止（2026-11-02），原文保留 |
| 后台用户消耗统计 | [`admin-consumption.md`](./admin-consumption.md) | 已实现·隔离接口与本地浏览器已验证 |
| AI 买家秀 | [`buyer-show.md`](./buyer-show.md) | 素材库已实现·已验证 / 制作买家秀 待验证 |
| AI 画布 | [`canvas.md`](./canvas.md) | 文字 AI 已实现·已验证 / 其余节点继承既有实现 |
| AI 设计（Lovart 式画布 + Agent） | [`design-canvas.md`](./design-canvas.md) | 已实现·本地隔离环境已验证 / 未部署 |
| 生图图片保留与自动清理 | [`image-retention.md`](./image-retention.md) | 已实现·15 天保留与复用延期·模板永久保护 |

## 新建业务域

1. 在本目录新建 `<domain>.md`，包含：概述、角色与权限、数据模型、业务流程、默认值、业务规则与边界、验收标准、「需求变更记录」段。
2. 在上方清单加一行。
3. 在 [`../records/changelog.md`](../records/changelog.md) 追加一条带日期的变更记录。
