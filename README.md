# momo-aigc（简单ai）

面向电商与内容创作场景的全栈 AI 生图与视频创作平台。前端基于 Vue 3 + TypeScript + Tailwind CSS，后端基于 Express + SQLite，开箱即用、零外部云依赖，支持多模型渠道路由、平台积分 / BYOK 双模式、独立超级管理员后台，以及本机磁盘 / 阿里云 OSS 存储一键切换。

## 核心功能

### 创作工作台
- **多形态生图**：首页推荐、快速生图（细节图 / 面料图 / 平铺图 / 3D 图 / 换装 / 换背景等）、自由生图（支持 `@图片` 引用与多参考图）、AI 摄影（可配置场景与元素）。
- **视频工作室**：支持文生视频、图生视频、首尾帧与多素材全能参考，已接入通义万相、可灵（Kling）、MiniMax 视频与 Seedance 等协议，并支持按用户粒度控制生图与生视频权限。
- **批量效率工具**：批量换姿势、批量换衣服、批量换脸、表格批量生图（支持 Excel 导入与结果 ZIP 打包下载）、图片去红。
- **高级创作**：AI 买家秀（批量与单图）、AI 画布（基于 Vue Flow 的节点工作流）、生图智能体（基于 Konva 的无限设计画布 + Agent 编排）。
- **资产管理**：生图记录与分级缩略图浏览、模板图库、提示词库、结果原图对比与下载。

### 多模型接入与计费
- **多协议适配**：内置 `toapis`、`openai_image`（含 GPT Image 2.6）、`volcengine_image`、`openai_compat`、`volcengine`、`minimax_image` 及多视频适配器。
- **灵活计费与调用模式**：支持平台 Key 池 + 逻辑模型优先级路由 + 积分扣费与失败自动退款，同时兼容用户自带 Key（BYOK）本地直连 / 服务器中转模式。

### 独立管理后台（`/admin.html`）
- **用户与权限管理**：用户启停、积分充值与调账、生图 / 生视频 / 指定模型权限开关、管理员备注与分页检索。
- **模型与内容配置**：服务商 / Key 池管理、逻辑模型售价与路由优先级、功能提示词与 AI 摄影配置热更新、存储模式切换与连接测试。
- **可观测与运维**：生图日志、用户消耗统计与图表分析、图片自动保留与清理策略配置。

### 存储双模式
- **直接传（默认）**：图片保存在本机 `server/data/uploads/`（经 `/api/files/` 与 `/api/thumbnails/` 提供访问），无需任何对象存储即可跑通。
- **阿里云 OSS（可选）**：管理后台随时切换，支持浏览器直传 Bucket；结果图支持服务端直接下载上传，或选配带共享密钥校验的阿里云 FC Worker 流式转存（详见 `docs/reference/oss-result-import-worker.md`）。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | Vue 3 + TypeScript + Vite + Tailwind CSS + Reka UI + Pinia + Vue Router + Vue Flow + Konva + ECharts |
| 后端 | Express + TypeScript + better-sqlite3（SQLite WAL）+ Sharp + JWT + Nodemailer |
| 存储 | 本机磁盘（默认）/ 阿里云 OSS（后台可切换） |

## 快速开始

环境要求：**Node.js 20.9+**（`better-sqlite3` 与 `sharp` 含原生模块，Windows 需 VS Build Tools，Linux 需 `build-essential`）。

```bash
git clone https://github.com/momo184503857/momo-aigc.git
cd momo-aigc
npm install

cp .env.example .env
# 至少修改 .env 中的 JWT_SECRET（推荐同时配置 ENCRYPTION_KEY）

npm run dev:server      # 后端：Express，端口 3000（tsx 热重载）
npm run dev             # 前端：Vite，端口 5273（/api 自动代理到 3000）
```

- 用户端地址：`http://localhost:5273`
- 管理后台地址：`http://localhost:5273/admin.html`
- 默认管理员账号：`admin` / `admin123`（首次登录后请立即修改密码）

### 品牌与环境变量定制

项目支持通过 `.env` 自由定制站点名称与域名，无需改动源码：

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `JWT_SECRET` | JWT 签名密钥（生产环境务必设为随机强密钥） | `change-me-to-a-random-string` |
| `ENCRYPTION_KEY` | 用户个人 Key 加密主密钥（64 位 hex，留空则从 `JWT_SECRET` 派生） | 空 |
| `PORT` | 后端监听端口 | `3000` |
| `BRAND_NAME` | 后端品牌名（用于验证码邮件与设计 Agent） | `简单ai` |
| `VITE_BRAND_NAME` | 前端站点标题与导航品牌名（构建期注入） | `简单ai` |
| `VITE_BRAND_DOMAIN` | 前端展示域名（可选） | 空 |
| `VITE_SITE_URL` | 前端 `og:url` 元信息地址（可选） | 空 |
| `OSS_*` | 阿里云 OSS 与可选 FC Worker 配置（也可在管理后台配置） | 空（默认本机直接传） |
| `SMTP_*` | 邮箱验证码发信配置（留空则开发降级打印到服务端控制台） | 空 |

更多变量说明见 `.env.example`，Linux 生产部署请参考 [docs/reference/deployment.md](docs/reference/deployment.md)。

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动前端开发服务器（Vite，5273） |
| `npm run dev:server` | 启动后端开发服务器（Express，3000） |
| `npm run build` | 前端类型检查 + 生产构建（输出至 `dist/`） |
| `npm run build:server` | 编译后端 TypeScript（输出至 `server/dist/`） |
| `npm run start:server` | 运行编译后的后端服务 |
| `npm run check` | 前后端全量 TypeScript 类型检查 |
| `npm run test:ui` | 设计系统静态与主题对比度校验 |
| `npm run test:fc-worker` | FC Worker 鉴权 / SSRF 与 OSS 直传兜底测试 |

## 目录结构

```text
src/               前端源码（views / admin / components / modules / stores / services / composables）
server/src/        后端源码（routes / providers / db / middleware / utils / configs）
workers/           可选的阿里云 FC 结果转存 Worker（含共享密钥鉴权与 SSRF 防护）
ops/               可选的本地监控与 Nginx / systemd 配置模板
docs/              需求、设计、架构、API 与部署文档
scripts/           自动化测试、校验与辅助脚本
```

## 开源许可

本项目采用 [MIT License](LICENSE) 开源许可。
