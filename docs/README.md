# 项目文档

本目录按业务需求、功能设计、历史记录、技术参考和 UI 规范组织。

## 目录结构

```
docs/
├── README.md            本文件（总索引）
├── requirements/        业务域需求文档
│   └── README.md        业务域索引
├── design/              功能设计与技术方案
├── records/             历史记录（变更/决策/Bug）
│   ├── changelog.md
│   ├── decision-log.md
│   └── bug-fixes.md
├── ui/                  UI 设计规范（ui-design-guidelines.md）
└── reference/           技术参考（架构/API/数据库/部署等）
```

## 文档清单

### 业务域需求（`requirements/`）
| 业务域 | 文件 |
|------|------|
| 产品总览 PRD | `requirements/prd.md` |
| 平台积分计费 | `requirements/platform-points.md` |
| 用户自带 Key（BYOK） | `requirements/byok.md` |
| 多渠道模型路由 | `requirements/model-routing.md` |
| 逻辑模型路由优先级 | `requirements/logical-model-route-priority.md` |
| 图片保留与清理策略 | `requirements/image-retention.md` |
| AI 买家秀 | `requirements/buyer-show.md` |
| AI 画布 / 设计画布 | `requirements/canvas.md`、`requirements/design-canvas.md` |
| 历史方案归档 | `requirements/billing.md`、`requirements/fixed-channels.md`、`requirements/ai-provider.md` |

### 历史记录（`records/`）
| 类别 | 文件 |
|------|------|
| 变更记录 | `records/changelog.md` |
| 技术决策 | `records/decision-log.md` |
| Bug 修复 | `records/bug-fixes.md` |

### 技术参考（`reference/`）
| 类别 | 文件 |
|------|------|
| 自托管部署指南 | `reference/deployment.md` |
| 系统架构 | `reference/architecture.md` |
| API 接口 | `reference/api-spec.md` |
| 数据库 Schema | `reference/database-schema.md` |
| UI 设计规范 | `ui/ui-design-guidelines.md` |
| 故障黑匣子与本地监控 | `reference/incident-monitoring.md` |
| OSS 结果导入 Worker | `reference/oss-result-import-worker.md` |
| 浏览器直连 CORS 实测 | `reference/byok-cors.md` |
| 测试计划 | `reference/test-plan.md` |
