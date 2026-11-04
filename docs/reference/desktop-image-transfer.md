# 桌面图片传输（1.0.3）

仅 Electron 使用这套实现。普通网页继续使用 `src/services/` 的服务与原后端；不要把桌面构建产物部署为网站。

## 用户设置与流向

个人设置 → API Key → 图片存储，默认「本地存储」。设置写入 Electron `userData/image-storage/settings.json`，重启保留；进行中的任务结束后才能切换。

| 模式 | 参考图 | 结果图 | 任务记录 |
| --- | --- | --- | --- |
| 本地 | 保存本机，再由渠道上传接口换取渠道 URL | 桌面直接从渠道下载并保存本机 | 本机 JSON，按站点与账号隔离 |
| 云端 | 浏览器直传 OSS，上游直接使用 OSS URL | 桌面下载渠道结果，再直传 OSS | 本机 JSON，图片 URL 指向 OSS |

账号和模型目录仍使用原业务接口，桌面 Key 只发给选中的上游。两种存储方式均直接调用渠道，不修改用户在网站选择的调用方式。网站原有任务和文件保留，不自动迁移到桌面任务库；桌面新任务按所选模式展示。旧版网站任务仍可在网页查看。

本地模式无 OSS 回退：原生请求与渲染器均拦截 `*.aliyuncs.com`，业务服务器的 OSS 上传、图片代理、画布图片处理入口也被本地壳阻止。历史云端图需切回云端模式使用；若渠道自身把文件返回到阿里云 OSS 域名，也会被这一严格模式阻止。云端模式要求业务服务器已启用 OSS。

## 模块边界

- `electron/renderer/imageTransfer.ts`：存储后端接口 `ImageStorageBackend`，本地/云端实现与存储设置。上层只交付文件或请求归档结果。
- `electron/renderer/channels/imageTransfer.ts`：渠道图片接口 `ChannelImageTransfer`，负责 `prepareReferences` 与 `download`。当前注册 `toapis`。
- `electron/renderer/channels/toapisModels.ts`：模型请求体差异。GPT 使用 `reference_images`、顶层分辨率；Gemini 使用 `image_urls`、`metadata.resolution`。GPT-2.5 普通版使用 high，VIP/official 使用 max。
- `electron/renderer/taskImageTransfer.ts`：结果归档入口，先调用渠道下载适配器，再交给当前存储后端，最后写完成状态。任务编排不操作图片字节。
- `electron/desktop-storage.cjs`：主进程文件存储、JSON 任务库和原生网络传输。图片按魔数确定扩展名，路径由程序生成；没有向渲染器暴露任意文件读写能力。
- `electron/preload.cjs` 与 `renderer/bridge.ts`：限定的 IPC 契约；主进程校验主窗口/主框架/页面源。跨源重定向不携带渠道 Key。
- `electron/vite.config.mts`：仅桌面构建替换图片、任务和设置模块；构建检查每个替换模块都实际进入产物。`npm run build` 仍产生原网页版。

画布裁剪、扩边、标注与纯色抠图也在桌面渲染器本地处理，保存时复用 `imageTransfer`，避免在本地模式中隐式请求服务端转存 OSS。

## 新增渠道

1. 实现 `ChannelImageTransfer`：在 `prepareReferences` 中按渠道协议上传本地文件或使用云端参考 URL；在 `download` 中处理渠道专有下载、鉴权或临时链接规则。下载上下文含可选的 Base URL、Key 和模型，只在内存中传递，不写任务文件；ToAPIs 公共结果下载不会携带 Key。
2. 通过 `registerChannelImageTransfer(code, adapter)` 注册，渠道任务适配器用相同 code 进行参考图准备和结果归档。
3. 模型级参数放入该渠道自己的模型契约模块，避免把模型分支写入本地/OSS 存储模块。
4. 为上传字段、格式/大小/张数限制、下载鉴权和本地/云端流向补充隔离测试。不得为测试自动调用付费生图。

ToAPIs 上传使用 multipart `POST /v1/uploads/images`，支持 JPEG/PNG/WebP/GIF，单图不超过 10MB，再把 `data.url` 用于生成。参考图顺序保留，同一提交内相同文件/地址只上传一次。普通 Gemini 3 Pro/3.1 Flash 限 6 张，GPT 与 VIP/official 等限 14 张。

依据：[图片上传](https://docs.toapis.com/docs/cn/api-reference/uploads/images)、[GPT-Image-2](https://docs.toapis.com/docs/cn/api-reference/images/gpt-image-2/generation)、[Gemini 3 Pro](https://docs.toapis.com/docs/cn/api-reference/images/gemini-3-pro-image/generation)、[模型文档目录](https://docs.toapis.com/llms.txt)。

## 构建与验证

```powershell
npm run test:desktop-storage
npm run test:electron-shell
npm run build:desktop
npm --prefix electron run pack:win -- --config.extraMetadata.apiOrigin=http://<server-ip> --config.extraMetadata.desktopManifestUrl=http://<server-ip>/releases/desktop-windows.json
```

只生成 NSIS 安装版，输出到仓库同级 `momoaigc-installers/`。`electron/dist` 是桌面专用产物，`dist` 是网站产物，二者不再互相复制。开发先开 `npm run dev:desktop`（5274），再开 `npm run electron:dev`；网页版 Vite 仍在 5273。

开发窗口通过 47274 的本机服务读取 Vite 页面与桌面图片，HMR 直连 5274；API 默认转发到本机后端 3000。开发使用独立的 `EasyAI-Dev` 用户配置目录，与安装版 47273 相互独立。
