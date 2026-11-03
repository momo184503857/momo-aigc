# 简单ai

品牌域名：[example.com](https://example.com)。

面向电商与内容创作场景的 Web 生图站。前端 Vue 3，后端 Express + SQLite。生图由浏览器持有用户自己的 API Key 并直连上游；管理员只配置模型目录。

## 功能特性

- **多形态生图**：首页、快速生图、自由生图、AI 摄影
- **商品素材**：细节图 / 面料图 / 平铺图 / 3D 图，支持模板库快捷选取与补充图片
- **批量工具**：批量换姿势、换衣服、换脸、表格批量生图、图片去红
- **买家秀**、提示词库、模板图库、生图记录
- **画布与智能体**：AI画布、生图智能体
- **管理后台**：用户管理、模型目录（渠道名称、Base URL、协议、上游模型名）、UI 组件库。平台不保存用户 API Key
- **固定提示词**：快速生图的 9 个功能、AI摄影的 5 类元素及各模型提示词，使用 2026-11-03 从生产环境采集的配置，统一维护在 `server/src/configs/generationPrompts.ts`。修改后重新构建网站和桌面版；表单直接使用代码配置，旧客户端的只读接口也返回同一份内容，不读取数据库中的提示词
- **用户自带 Key**：Key 只在浏览器本地。用户侧当前只开放平台 ToAPIs 直连。跨域实测见 `docs/reference/byok-cors.md`
- **不再预扣积分**：新任务不查余额、不写扣费流水。费用由用户自己的上游账户承担。旧的平台 Key 池与积分预扣已废止，说明见 `docs/requirements/byok.md`
- **存储双模式**：默认「直接传」——图片存本机磁盘、参考图直传 AI 渠道（ToAPIs 官方上传接口 / OpenAI 兼容与火山走 base64），零云存储依赖；可在管理后台一键切换为阿里云 OSS（浏览器直传 bucket + 结果转存 Worker），不向前端暴露上游 URL

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | Vue 3 + TypeScript + Vite + Tailwind CSS + Pinia + Vue Router |
| 后端 | Express + TypeScript + better-sqlite3（SQLite WAL）+ JWT |
| 存储 | 本机磁盘（默认，直接传）/ 阿里云 OSS（管理后台可切换） |
| AI 适配 | toapis / openai_image / volcengine_image / openai_compat / volcengine |

## 快速开始

环境要求：Node.js 20.9+；`better-sqlite3` 含原生模块，Windows 需 VS Build Tools，Ubuntu 需 `build-essential`。

```bash
git clone https://github.com/momo184503857/momo-aigc.git
cd momo-aigc
npm install

cp .env.example .env    # 改 JWT_SECRET 即可跑通（无需配置对象存储）

npm run dev:server      # 后端：Express，端口 3000，热重载
npm run dev             # 前端：Vite，端口 5273，/api 代理到 3000
```

后端必须在运行，前端才能正常工作（Vite 将 `/api` 代理至 `http://localhost:3000`）。

默认管理员账号 `admin / admin123`（登录后请立即修改）。

### 图片存储说明

开箱默认「直接传」模式：上传图片保存在 `server/data/uploads/`（由 `/api/files/` 提供访问），提交生图时参考图直传 AI 渠道——**无需阿里云 OSS、无需 CORS 配置**。

如需改用阿里云 OSS：管理后台 → 配置 → 存储，切换为 OSS 并填写 Bucket 与 AccessKey（支持「测试连接」，密钥存数据库不进代码仓库；亦可用 `.env` 中 `OSS_*` 变量兜底）。切换即时生效，历史图片 URL 不受影响。

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 前端开发服务器（Vite，5273） |
| `npm run dev:server` | 后端开发服务器（Express，3000，tsx 热重载） |
| `npm run build` | 前端类型检查 + 生产构建 |
| `npm run build:server` | 编译后端 TypeScript |
| `npm run check` | 前后端全量类型检查 |
| `npm run electron:install` | 只安装 Windows 壳的 Electron 依赖（见下文） |
| `npm run electron:dev` | 用 Electron 打开正在跑的 Vite |
| `npm run electron:start` | 用 Electron 打开已构建的 `dist` |
| `npm run electron:pack:win` | 构建前端并打 Windows 安装包 / 便携版 |
| `npm run test:electron-shell` | 壳的本地静态服务、`/api` 代理与 Windows 版本清单（不需要 Electron） |
| `npm run test:desktop-release` | 版本清单契约；网站入口与壳的解析必须一致 |

## 目录结构

```
src/             前端源码（views / components / stores / services / composables）
server/src/      后端源码（routes / providers / db / middleware / utils）
electron/        Windows 壳（只加载现有网页，不含桌面产品功能）
docs/            文档（产品需求 / 技术方案 / API 参考 / 数据库结构）
scripts/         运维与校验脚本
```

## 文档

主要文档位于 `docs/`：现行生图与 Key 模型（`requirements/byok.md`）、产品需求（`requirements/prd.md`）、UI 设计规范（`ui/ui-design-guidelines.md`）、API 参考（`reference/api-spec.md`）、数据库结构（`reference/database-schema.md`）。平台 Key 池与积分预扣（`requirements/fixed-channels.md`、`requirements/billing.md`）已标为历史。

## Windows 桌面壳

Windows 版只是现有网页的 Electron 壳。界面、路由、接口、BYOK（Key 只在渲染进程的 `localStorage`）都与网站相同，没有另一套桌面设置或 Key 存储，也不包含已删除的旧 Windows 客户端（本地订阅、自动更新安装等）。

网站「个人设置 → 桌面版」提供 Windows 安装包下载；还没放上安装包时显示「即将提供」。已发布后，登录页也会多一个下载链接。打包后的 Windows 壳若发现站点清单里的版本比自己新，会提示一次，并打开下载链接。不在后台自动下载或安装。发布步骤见 `docs/reference/windows-desktop.md`。

选择打进安装包的是 `npm run build` 产出的 `dist`，而不是直接打开 https://example.com 。这样断网时仍能打开界面，Key 留在本应用自己的本地存储里。壳在固定地址 `http://127.0.0.1:47273` 提供这些静态文件，并把页面原来的相对路径 `/api`、`/docs`、`/releases` 反向代理到 `https://example.com`。代理只改主机名，不改路径、方法或正文。渲染进程关闭 Node 集成（`nodeIntegration: false`，`contextIsolation` 与 `sandbox` 打开）；`electron/preload.cjs` 不暴露任何 API。请求头里的 `Electron/` 和壳名称会被去掉，让浏览器直连上游时更接近普通 Chrome。本地服务只接受本机页面自己的 `Origin`，其它网站不能拿这个端口当代理。

开发模式不走这层代理，直接打开 Vite（默认 `http://127.0.0.1:5273`，由 Vite 把 `/api` 转到本机后端）。因此 `electron:dev` 与浏览器开发页共用一份本地存储；安装包 / `electron:start` 的存储在 `127.0.0.1:47273`，和网站、和 Vite 都不是同一份，需要在壳里单独填写 Key。

### 仅壳需要的安装

日常网页开发仍是仓库根目录的 `npm install`，不会下载 Electron。要跑壳或打 Windows 包时再执行：

```bash
npm run electron:install
```

这会在 `electron/` 安装 `electron` 和 `electron-builder`，并下载 Electron 运行时。打包命令本身会先跑 `npm run build`。请在 Windows 上执行 `npm run electron:pack:win`，产物是 NSIS 安装包和 portable，都在 `electron/release/`。安装包未签名，图标是 Electron 默认图标。网站提供的是 NSIS 安装包，不是便携版。在 Linux 上交叉打包时，NSIS 需要 wine，缺 wine 的话整条脚本会在安装包那一步失败；portable 目标本身可以单独打（在 `electron/` 里执行 `npx electron-builder --win portable --x64`）。云端 Linux 环境打不出要发给用户的安装包。

若实际部署地址与品牌域名不同，先执行 `npm run build`，再执行 `npm --prefix electron run pack:win -- --config.extraMetadata.apiOrigin=https://your-deployment.example`。这个地址会写入安装包的元数据，安装后无需用户配置环境变量；打包前应确认该地址的登录接口可达。运行时 `EASYAI_API_ORIGIN` 优先于包内地址，未指定任何地址时才使用 `https://example.com`。这里仅更改 API、文档和下载请求的代理上游；版本检查的清单地址仍由 `EASYAI_DESKTOP_MANIFEST_URL` 单独控制。

| 命令 | 说明 |
|------|------|
| `npm run electron:dev` | 另开终端先跑 `npm run dev`（要接口再加 `npm run dev:server`） |
| `npm run electron:start` | 先有 `dist`（`npm run build`）。API 默认 `https://example.com` |
| `npm run electron:pack:win` | 根目录构建前端，再打 Windows x64 安装包和便携版 |
| `npm run test:electron-shell` | 不启动 Electron，检查静态文件、API 代理和 Windows 版本清单 |
| `npm run test:desktop-release` | 版本清单契约，以及网站入口与壳的解析一致 |

可选环境变量（没有设置界面）：

- `ELECTRON_RENDERER_URL`：开发模式要打开的地址，默认 `http://127.0.0.1:5273`
- `EASYAI_API_ORIGIN`：覆盖包内配置的壳代理上游源；未设置包内地址时默认 `https://example.com`。指到本机后端时可设 `http://127.0.0.1:3000`。版本检查不跟这个变量走，默认仍读 `https://example.com/releases/desktop-windows.json`
- `EASYAI_DESKTOP_MANIFEST_URL`：改版本清单地址。只用于联调
- `EASYAI_DESKTOP_UPDATE`：`0` 关闭更新提醒；`1` 在未打包的 Windows 壳上也检查。默认只有安装包里的 Windows 壳才提醒
- `EASYAI_SHELL_PORT`：默认 `47273`。改端口会换成另一份 `localStorage`（已保存的 Key 不会跟着走）

## 许可

本项目暂未附加开源许可证（LICENSE），代码保留所有权利。如需引用或合作请先联系作者。
