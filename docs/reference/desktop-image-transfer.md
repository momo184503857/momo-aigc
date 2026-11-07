# 桌面图片传输与存储管理

仅 Electron 使用这套实现。普通网页继续使用 `src/services/` 的服务与原后端；不要把桌面构建产物部署为网站。

## 用户设置与流向

个人设置 → 存储管理。桌面仅使用本地存储，已移除云端后端、切换入口与 OSS 配置查询。旧 `settings.json` 中的云端偏好不再生效。

| 存储方式 | 参考图 | 结果图 | 任务记录 |
| --- | --- | --- | --- |
| 本地 | 保存本机，再由渠道上传接口换取渠道 URL | 桌面直接从渠道下载并保存本机 | 本机 JSON，按站点与账号隔离 |

账号和模型目录仍使用原业务接口，桌面 Key 只发给选中的上游。不修改用户在网站选择的调用方式。网站原有任务和文件保留，不自动迁移到桌面任务库。桌面的提示词库和模板图库均在本机读写；旧桌面云端任务记录保留，远程结果图不会自动转成本地图。

日常生图没有 OSS 回退：原生请求与渲染器均拦截 `*.aliyuncs.com`，业务服务器的 OSS 上传/配置、图片代理、画布图片处理入口也被本地壳阻止。若渠道自身把文件返回到阿里云 OSS 域名，也会被这一严格模式阻止。用户主动执行的云端资料导入有独立的只读下载入口，详见下文。

## 从云端导入资料

个人设置 → 存储管理 → 从云端导入，可分别选择提示词库、模板图库、生图记录。提示词与模板默认勾选，生图记录默认不勾选；只读取当前登录账号的云端资料，不删除或修改云端内容。导入完成后直接在本地库使用，提示词的新增、编辑、收藏及删除也都留在本机。

`electron/cloud-library.cjs` 在主进程执行导入。先使用临时传入的站点登录凭证请求 `/api/me`，验证与目标本地账号一致，再读取 `/api/prompts` 和分页 `/api/templates`。保留提示词正文、结构化 segments、标签、收藏、排序和时间；模板原图下载后交给通用 `saveImage` 内容去重，并将图片地址、object key 和标签 id 改为本地引用。模板原图相同但云端条目不同，保留两条模板记录、共用一份图片。提示词和模板的已导入源 id 保存在各自记录中，重复导入跳过，不覆盖本机编辑；删除本地条目后重新导入可恢复。

该模块只发 GET。登录凭证仅发给固定站点 API，不写入迁移记录，也不发送到图片域名。图片仅允许本站 `/api/files/`、当前配置的 OSS host，或 bucket/object key 一致的历史 OSS 对象；重定向逐跳复查，图片限制 20MB。它不放开渲染器或普通图片传输的 OSS 禁止规则，也不提供任意云端 URL 下载 IPC。

勾选生图记录后，以 50 条/页读取 `/api/generations`，并读取 `/api/tasks/:id` 的完整参数，避免迁移列表里截断为 500 字的提示词。生图记录逐页处理，每次列表请求间隔至少 2.1 秒；遇到 429 按 Retry-After 等待，等待可停止。归档已完成及失败记录，进行中的记录跳过，结束后可再次导入。保留任务号、原始时间、提示词、结构化参数、备注与历史消耗，分配独立本地 id；关联模板 id 映射到已导入的本地模板。

参考图、补充素材与结果图经同一去重存储保存为本机 URL，也支持旧记录内嵌的 base64 参考图和原账号旧 OSS bucket。404/410 图片记录为失效，保留历史及其他可用图片；网络等临时错误将该记录列为失败，可再次导入。归档记录不设本地到期时间，也不标记为本地执行任务，不会轮询上游、重新生图或再次扣费。本地列表按原始创建时间排序，重复导入按源记录 id 跳过，不覆盖本地备注。

界面显示进度、导入/跳过/失败数量和失败原因，可停止导入。逐条校验并原子提交，部分失败保留已完成条目，再次执行仅重试尚未完成的条目。应用退出后不会自动继续联网，重新打开后手动导入即可继续。更换本机存储目录前必须等待导入结束；本地提示词与模板随整个目录一起迁移。

生图记录导入结束后，由主进程通过限定 IPC 通知桌面界面，按当前账号清理列表缓存并重新读取全局任务面板及已缓存的“我的资产”页面；关闭或离开导入设置页也能收到通知。部分完成或停止导入时，已写入的记录同样刷新。任务面板标题栏提供“刷新”按钮，主动重新读取记录；已有列表请求尚未结束时，会等待旧请求后再读一次，避免误用迁移前的响应。以上刷新入口仅加入桌面构建，网页版保持原样。

## 目录、去重与迁移

默认保留旧地址 `%APPDATA%\EasyAI\image-storage`，开发版使用 `%APPDATA%\EasyAI-Dev\image-storage`。目录包含：`images/` 图片、账号 JSON 任务/模板、`profile/` 登录与 Key、浏览器本机数据和 Chromium 缓存、`temp/` 临时文件、`logs/` 日志、`crash-dumps/` 崩溃文件。旧版 `downloads/` 中已有文件保留；新生成的副本与手动下载改用下述独立目录。

首次升级在 Electron 初始化 session 前将旧 AppData 的浏览器资料完整复制、校验到 `profile/`，保留登录、Key 和本机页面状态。服务端已有的项目、账号等业务记录仍由原接口管理。原 AppData 保留小型 `storage-location.json` 定位文件、独立下载配置与实例锁；定位文件必须留在固定地址，以便重装后找到自选目录。

图片按站点/账号隔离，使用 SHA-256 内容寻址。同一内容跨任务、用途、文件名和应用重启复用一份文件；旧 UUID 文件也参与索引，复用时不复制。图片本地 URL 保持相对路径，迁移磁盘位置不影响历史任务。已存在的旧重复文件不做破坏性清理。图片响应使用 `no-store`，避免在 Chromium 磁盘缓存中再保存同一份原图。

「更改位置并迁移」打开原生文件夹选择器，只接受空目录。任务全部完成后才能迁移；不能选择原目录的父/子目录、根盘、目录联接或安装目录。选择成功后暂停新写入并重启。`storage-location.cjs` 在 session 打开之前枚举源文件，逐文件复制、校验大小与 SHA-256，全部通过后原子更新目录定位，再仅删除已校验的源文件。中断可重试；失败时保留原目录并显示原因。目标文件冲突不覆盖，原文件清理失败保留到下次启动重试。新目录磁盘不可用时停止启动，不会悄悄新建空图库。

NSIS 明确设置 `deleteAppDataOnUninstall: false`。默认目录及自选目录均在程序安装目录之外，正常卸载保留这些数据；重新安装使用原定位文件。用户主动删除存储目录或手动指定卸载器 `--delete-app-data` 不属于正常卸载保留流程。

## 独立下载文件夹

个人设置 → 下载文件夹。默认取 Electron `app.getPath('downloads')` 的 Windows 下载目录，不再将该路径指向内部存储。选择新的文件夹后立即生效，不需要重启，不移动已有下载，也不会随存储管理迁移。配置与待重试副本保存在原 AppData 的 `download-settings.json`。

`electron/downloads.cjs` 统一处理副本、另存为和图片右键菜单。原生任务库先保存完成状态，再通知下载模块；结果按任务号与图片序号命名，直接复制原文件字节，保持格式与画质。重复通知复用相同内容的同名文件，不覆盖用户已有内容；下载副本是真实拷贝，编辑副本不会修改内部原图。参考图、模板和云端导入的旧记录不触发新生成副本。复制失败不会把已完成生图标记为失败，也不会重新请求上游；待复制条目在重启时重试，设置中也可更换目录并重试。

手动下载继续走 Chromium DownloadItem，`will-download` 只设置 `setSaveDialogOptions` 的默认文件路径，不调用 `setSavePath`，因此每次显示另存为窗口；图片、画布导出 Blob 与 ZIP 使用相同规则。图片原生右键菜单的“下载图片”使用原始 `srcURL`，同样走另存为窗口。取消不创建文件，目标文件存在时由原生窗口确认覆盖。

批量下载例外：结果页和任务面板一次选中多张时，渲染层把图片字节交给主进程的 `saveDownloads`，由 `downloads.saveFiles` 直接写入当前下载文件夹，不逐张弹另存为窗口；同名同内容视为已下载，同名不同内容追加序号，单批最多 200 张、单张 50MB。网页版仍逐张触发浏览器下载。

## 模块边界

- `electron/renderer/imageTransfer.ts`：存储后端接口 `ImageStorageBackend` 及唯一本地实现。上层只交付文件或请求归档结果。
- `electron/storage-location.cjs`：目录定位、旧资料迁入、校验迁移与失败恢复；主进程在 ready 前设置 Electron 全部数据路径。
- `electron/renderer/channels/imageTransfer.ts`：渠道图片接口 `ChannelImageTransfer`，负责 `prepareReferences` 与 `download`。当前注册 `toapis`。
- `electron/renderer/channels/toapisModels.ts`：模型请求体差异。GPT 使用 `reference_images`、顶层分辨率；Gemini 使用 `image_urls`、`metadata.resolution`。GPT-2.5 普通版使用 high，VIP/official 使用 max。
- `electron/renderer/taskImageTransfer.ts`：结果归档入口，先调用渠道下载适配器，再交给当前存储后端，最后写完成状态。任务编排不操作图片字节。
- `electron/desktop-storage.cjs`：主进程文件存储、JSON 任务库和原生网络传输。图片按魔数确定扩展名，路径由程序生成；没有向渲染器暴露任意文件读写能力。
- `electron/preload.cjs` 与 `renderer/bridge.ts`：限定的 IPC 契约；主进程校验主窗口/主框架/页面源。跨源重定向不携带渠道 Key。
- `electron/vite.config.mts`：仅桌面构建替换图片、任务和设置模块；构建检查每个替换模块都实际进入产物。`npm run build` 仍产生原网页版。

画布裁剪、扩边、标注与纯色抠图也在桌面渲染器本地处理，保存时复用 `imageTransfer`，避免在本地模式中隐式请求服务端转存 OSS。

## 新增渠道

1. 实现 `ChannelImageTransfer`：在 `prepareReferences` 中按渠道协议上传本地文件；在 `download` 中处理渠道专有下载、鉴权或临时链接规则。下载上下文含可选的 Base URL、Key 和模型，只在内存中传递，不写任务文件；ToAPIs 公共结果下载不会携带 Key。
2. 通过 `registerChannelImageTransfer(code, adapter)` 注册，渠道任务适配器用相同 code 进行参考图准备和结果归档。
3. 模型级参数放入该渠道自己的模型契约模块，避免把模型分支写入本地存储模块。
4. 为上传字段、格式/大小/张数限制、下载鉴权及本地流向补充隔离测试。不得为测试自动调用付费生图。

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
