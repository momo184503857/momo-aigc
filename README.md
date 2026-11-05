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
| `npm run electron:start` | 用 Electron 打开已构建的 `electron/dist` |
| `npm run electron:pack:win` | 构建前端并打 Windows 安装版，输出到仓库同级 `momoaigc-installers/` |
| `npm run test:electron-shell` | 壳的本地静态服务、`/api` 代理与 Windows 版本清单（不需要 Electron） |
| `npm run test:desktop-release` | 版本清单契约；网站入口与壳的解析必须一致 |

## 目录结构

```
src/             前端源码（views / components / stores / services / composables）
server/src/      后端源码（routes / providers / db / middleware / utils）
electron/        Windows 桌面壳及专用图片传输模块
docs/            文档（产品需求 / 技术方案 / API 参考 / 数据库结构）
scripts/         运维与校验脚本
```

## 文档

主要文档位于 `docs/`：现行生图与 Key 模型（`requirements/byok.md`）、产品需求（`requirements/prd.md`）、UI 设计规范（`ui/ui-design-guidelines.md`）、API 参考（`reference/api-spec.md`）、数据库结构（`reference/database-schema.md`）。平台 Key 池与积分预扣（`requirements/fixed-channels.md`、`requirements/billing.md`）已标为历史。

## Windows 桌面版

Windows 版复用网页界面与账号/模型接口。桌面只使用本地存储，「个人设置 → 存储管理」可查看目录、选择新文件夹并迁移数据。默认沿用 `%APPDATA%\EasyAI\image-storage`，卸载时保留；Key 仍只保存在桌面自己的 localStorage。

参考图直接上传到渠道，结果直接下载到电脑，全程不使用 OSS。图片、任务记录、浏览器数据及缓存放在存储目录，图片按内容去重；任务完成后可迁移目录，重启时校验全部数据再切换位置。普通网站不受影响。架构与新增渠道说明见 [桌面图片传输](docs/reference/desktop-image-transfer.md)。

「个人设置 → 下载文件夹」独立设置生成图片的自动副本位置，默认 Windows“下载”文件夹。每次生成完成复制原图，不覆盖已有同名文件；复制失败保留待重试列表。点击页面下载或右键图片选择“下载图片”会弹出另存为窗口，默认使用该文件夹。更改下载位置立即生效，不迁移旧下载，也不改变内部存储位置。

桌面构建通过 `electron/vite.config.mts` 替换图片传输与设置模块；普通网页源码与服务端流程不变。桌面产物是 `electron/dist`，网站产物仍是 `dist`，二者不能混用。

「个人设置 → 存储管理 → 从云端导入」可选择提示词库、模板图库和生图记录。默认勾选提示词和模板，生图记录默认不勾选；生图记录带完整参数与可用的参考图、结果图，按原始时间保存在本机。重复导入自动跳过，不覆盖本地修改，云端原资料保留。

```bash
npm run electron:install
npm run dev:desktop       # 桌面 Vite：5274，另开终端运行 electron:dev
npm run electron:dev
npm run build:desktop     # 构建桌面专用产物
npm run electron:start
```

开发窗口使用 `http://127.0.0.1:47274`，页面由 Vite 5274 热更新，账号接口默认连接本机后端 3000；图片文件由桌面本机服务提供。开发配置独立保存在 `%APPDATA%/EasyAI-Dev`，可与安装版同时运行。

在 Windows 打包：

```bash
npm --prefix electron run pack:win -- --config.extraMetadata.apiOrigin=http://<server-ip> --config.extraMetadata.desktopManifestUrl=http://<server-ip>/releases/desktop-windows.json
```

命令会先构建桌面前端，只生成 NSIS 安装版，输出到仓库同级 `momoaigc-installers/`，安装包不进入 Git 工作目录。当前包未签名。发布下载链接与版本提醒的步骤见 [Windows 发布](docs/reference/windows-desktop.md)。

固定 loopback 地址为 `http://127.0.0.1:47273`。账号、模型、文档与版本清单接口代理到包内配置的站点；图片可由本机文件服务直接提供。Node 集成关闭，contextIsolation 与 sandbox 开启，预加载只暴露限定的图片/任务操作，主进程验证调用者。存储目录在 Electron userData 下的 `image-storage/`，设置里可打开文件夹。

可选环境变量：`ELECTRON_RENDERER_URL`（开发默认 5274）、`EASYAI_API_ORIGIN`、`EASYAI_DESKTOP_MANIFEST_URL`、`EASYAI_DESKTOP_UPDATE`、`EASYAI_SHELL_PORT`。更换 shell 端口会换一份 Key localStorage。未配置 API/清单地址时仍回退品牌域名，实际发布应显式写入部署地址。


## 许可

本项目暂未附加开源许可证（LICENSE），代码保留所有权利。如需引用或合作请先联系作者。
