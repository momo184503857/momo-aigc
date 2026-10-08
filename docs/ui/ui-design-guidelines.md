# 公共 UI 设计规范 · 唯一现行规范

> 本文是本项目唯一现行 UI 规范。页面开发、公共组件扩展与旧页面迁移均以本文为准；业务方案不另行定义视觉标准。
> 新代码与已迁移页面遵循本文；旧组件仅作迁移兼容，不作为新开发依据。

## 1. 产品原则

业务正确 > 操作效率 > 信息清晰 > 装饰。图片、生成动作、状态优先于任务 ID 和技术元信息。
同一操作区仅一个最强主操作；危险动作文字与图标明确，并二次确认。异步动作显示 loading 并防重复提交。

## 2. 唯一视觉源与主题

新体系：`src/components/design-system/theme.css`。基础 Token → 语义 Token → 组件 Token。
视觉方向（2026-10-08 确认）：浅色图库风——以底色深浅分区、细描边，少用卡片外框与投影；图片优先于装饰。
主操作统一墨黑实底白字（`--primary` = `--ds-ink`，深色模式反转为浅底墨字）；同一操作区仍只有一个实底主操作。
品牌色 `--ds-brand` 只做点缀：导航当前项指示条与图标、生成按钮内的星标、数量角标脉冲点；不用作按钮实底、选中底色或大面积背景。浅色下为 `#EB6600`（白底 3.26:1，满足非文本 3:1），Logo 与深色模式使用品牌基准色 `#FF7A00`。
登录后用户可在橙、蓝、紫、玫红、青五套预设中选择主题色。主题替换 `--ds-brand`、`--accent`、`--accent-foreground`、`--ring`、`--ds-link`，不改变主操作墨黑、品牌 Logo、状态色或图表系列色。玫红为品红 `#DB2777`，不得与危险色 `#B42318` 相近。链接使用独立语义色 `--ds-link`。
浅色与深色模式均为正式规范。`DsThemeProvider` 控制局部主题与密度，不修改 document 根节点。
正式应用不再加载旧主题；唯一视觉源为公共主题。开发原型保留的旧组件不进入生产依赖图。

- 字体：Inter（西文与数字）+ 思源黑体 Noto Sans SC（中文，按 unicode-range 分片按需加载；系统已有苹方时优先苹方），由 `DsThemeProvider` 统一引入。正文 14px、辅助 12px、分组标题 16px、页面/表单标题 22px、首页大标题 30px。
- 间距：4/8/12/16/20/24/32px；布局可以 flex/grid，但视觉值由公共层定义。
- 圆角：基础与按钮、输入框 10px，图片 14px，卡片及大面板 18px，胶囊（参数、分段切换、标签）全圆角。控件：舒适 36px、紧凑 32px，主操作 44px。
- 表单控件：半透明填充底（`--ds-field`）+ 轻描边（`--ds-field-border`），在页面底与白底上都可辨识；聚焦时描边转为 `--ring` 并加 3px 光晕。控件以填充底而非深色描边标识，焦点状态保持 ≥3:1。
- 选中态：下拉选中项、分段切换选中项用浅填充或白底浮起 + 正文色，不用品牌实底；批量选中用墨黑双环。
- 阴影：仅两档——`--ds-shadow`（浮起的当前项、悬停卡片）与 `--ds-shadow-pop`（弹窗、菜单、浮动面板）。
- 背景、文字、边框、焦点、成功、警告、危险各自独立，不用橙色表达所有状态。
- 正文对比度 ≥4.5:1；大字与必要非文本控件 ≥3:1。
- 2026-09-25 登记的"亮橙底白字"例外已随墨黑主操作取消；不得再用品牌橙作文字或白字背景。
- 动效尊重 prefers-reduced-motion；状态不能仅靠颜色表达。

## 3. 组件职责与使用

从 `@/components/design-system` 或其明确子路径导入。所有新页面置于 DsThemeProvider 内。

| 层级 | 职责 |
|---|---|
| 基础组件 | 输入、选择、按钮、浮层、表格、导航、反馈和无障碍交互 |
| 公共组合 | 页面/分区/字段/上传/筛选/任务卡/图片卡/生成动作栏 |
| 业务页面 | 数据加载、业务校验、权限与组件组合 |

页面允许外层排列、宽度、位置；不允许覆盖内部颜色、圆角、字号、阴影、焦点样式。
缺少能力时先增加公共 variant、属性或插槽，并登记示例，禁止按页面名称建立皮肤。
公共展示组件不访问业务 API；上传组件仅发出文件选择事件，业务层校验并上传。

## 4. 接口约定

- `DsThemeProvider(mode, accent, density)`：light/dark、orange/blue/violet/rose/cyan、comfortable/compact；浮层必须使用 context 中 portalTarget。
- `Button(variant, size)`：default/outline/secondary/ghost/destructive/link；不要用 class 更换语义。
- `DsField(label, help, error, required)`：插槽提供 id/describedby/invalid，必须绑定到真实输入控件。
- `DsUpload(disabled,busy,error,accept)`：`select(File[])`；仅选择，不校验、不上传、不扣费。
- `DsTaskCard(title,status,progress,error)`：pending/running/done/failed/cancelled；retry/reuse 事件。
- `DsImageCard(src,title,loading)`：内部受控预览；actions 插槽用于业务动作。
- `DsActionBar(label,busy,disabled,reason)`：submit 事件；busy/disabled 时不可提交。
- `DsToolbar(modelValue,selectedCount)`：update:modelValue/search/reset，业务层决定筛选行为。
- `DsPage(title,description)`：actions/filters/default/footer 插槽；外层控制滚动归属。
- `DsComposer(title,description,crumb)`：创作表单外壳；crumb/title/default/footer 插槽。头部 + 滚动表单区 + 底部固定操作区（放 `DsParameterPanel`）。
- `DsComposerSection(title,hint,meta,optional)`：创作表单分区；actions/default 插槽。hint 为标题旁的说明提示，meta 为计数等次要信息。
- `DsWorkbench(label)`：composer/default 插槽；左侧表单定宽（`--ds-composer-width`），右侧为页面自带结果区，<1024px 上下排列。
- `DsSection(title,description)`：default/footer；不内置业务数据。
- `DsLinkedPanel(title,anchorOffset,anchorLabel)`：常驻关联气泡面板；default/actions/footer 插槽。顶部尖角指向来源控件，anchorOffset 是来源中心相对面板左侧的像素偏移，并自动限制在面板边界内；不含悬浮、传送或业务请求。
- `DsNotice(title,description,error)`、`DsStatus(status)`、`DsNode(title,status)`：纯展示。

Reka 组件保留受控 v-model、键盘和焦点契约；浮层不得直接挂到 body。通知通过主题 context 的 toastId 隔离，不能串到旧 FeedbackHost。

## 5. 组件展厅与验收

管理员菜单「UI 组件库」：`/admin/ui-components`，独立入口 `admin.html#/ui-components`。
组件清单：`src/components/design-system/registry.json`；基础族和公共组合必须有真实实例。
展厅支持搜索、分类、明暗/密度/适用状态切换；低层子组件在组合场景中展示。
展厅仅模拟业务，不提供主题在线保存，不访问付费服务。

每次新增：补类型、清单、示例、交互测试，运行 `npm run check:ui`、`npm run test:ui`、`npm run build`。
静态规则是可执行最低门槛，不替代代码评审与无障碍/视觉验收。
浏览器回归按需运行 `npm run test:ui:browser`、`npm run test:ui:phase-two`；覆盖明暗/密度、320/768/1024/1440px、键盘焦点、Escape、文件选择与主要业务交互。模拟接口验证不能当作真实生图或计费验收。

## 6. 迁移边界

正式应用页面及公共组件不得从旧库导入，不允许旧 Token、兼容皮肤或存量基线豁免。开发原型按用户要求不迁移，其专用依赖仅供开发使用。
仅按用户确认的范围迁移现存页面，不依据已删除的配套计划恢复功能；功能范围以当前业务需求为准。
不得改变接口、计费、权限、轮询、上传和业务逻辑。开发原型不属于正式页面迁移范围。
正式代码只保留一套公共入口，旧兼容主题已移除；仅保留开发原型实际引用的旧组件，不得被正式代码或生产构建引用，也不得复制形成第二套正式体系。

## 用户端导航（2026-10-08 更新）

- 左侧导航轨宽 76px，无卡片外框：图标 + 12px 以内小字。顺序为首页、快速生图、自由生图、我的作品、更多（悬浮子菜单：AI摄影、买家秀、批量工具、AI设计、AI画布、提示词库），其下为「任务」入口；底部为剩余积分与设置菜单。
- 当前项白底浮起，左侧 3px 品牌色指示条，图标为品牌色；悬停为浅填充。
- 「任务」入口：有待完成任务时显示品牌色脉冲点、状态文字与墨黑计数角标；无任务时只显示图标与名称。创作页宽屏下结果画布常驻，点击入口回到最新结果。
- 设置菜单提供深浅色模式与主题色切换；深浅色和密度保持设备级，主题色绑定账号并与管理后台共享。使用帮助、账户与退出功能保留在设置菜单；用户端不提供管理后台入口。
- 「我的作品」页顶部为胶囊分段导航（生图记录 / 模板图库）。

## 创作工作台与结果画布（2026-10-08）

- 快速生图、自由生图、AI 摄影在宽屏（≥1024px）采用「左侧表单 + 右侧结果画布」：表单默认 440px，可拖动分隔手柄或方向键在 380–720px 间调整（按设备记住）；画布至少保留 440px。
- 结果画布即全局任务列表，保留「简洁版 / 专业版」两种视图、筛选与批量操作、懒加载；画布模式不可收起、无遮罩。窄屏与其他页面沿用浮动/并排任务面板。
- 表单头部：小字面包屑 + 22px 标题 + 一行说明。快速生图的标题即功能切换器（下拉按分组列出功能），不再常驻功能列表。
- 表单分区以留白分组，不加卡片外框；上传格为浅填充、名称与「必填 · 点击或拖入」写在格内，上传后图片铺满。
- 简洁版：按提交批次分组，组标题为「功能 · 时间 · 比例 · 分辨率」；宽容器内各批次横向流式排布，结果图 3:4 竖幅裁切，生成中显示流光占位，悬停出现毛玻璃操作条。
- 专业版：白底行卡；左侧 148px 结果图，右侧依次为状态与时间、两行提示词、参考图与参数胶囊、备注，底部一行操作（复用参数为浅填充，下载、详情为文字按钮，删除为独立图标）。

### 创作页公共组件（2026-10-08）

- 所有「填表 → 生成」类页面统一使用 `DsComposer` + `DsComposerSection`：快速生图、自由生图、AI 摄影、批量换衣服 / 换姿势 / 换脸、批量表格、买家秀制作。页面不得自建标题行、分区卡片、底部操作栏或吸底参数区样式。
- 结果进入全局任务列表的页面登记在 `src/configs/navigation.ts` 的 `studioPaths`，宽屏右侧自动出现结果画布；页面只渲染 `DsComposer`。
- 结果在页内逐行展示的页面（买家秀制作、批量表格）使用 `DsWorkbench`：左侧 `DsComposer`，右侧为页面表格（批量表格上传前显示列格式说明）。买家秀「任务历史 / 素材库」沿用滚动页，三者顶部使用同一胶囊分段导航。
- 头部：快速生图标题为功能切换器；批量页标题与说明取自 `src/configs/toolbox.ts`，面包屑为「← 批量工具」（批量表格校对阶段为「← 返回上传」）。
- 分区：上传区说明放在分区 hint，数量放 meta（如「3 / 100」）；可选项标「可选」。补充提示词等折叠项、批量摘要放在表单区内，底部操作区只放参数与主操作（及进度、下载等 after 内容）。
- `DsParameterPanel` 在 `DsComposer` 底部使用默认 `inset` 放置；`dock` 放置已无页面使用，仅为兼容保留。

## 首页（2026-10-08）

- 30px 大标题 + 一行说明；场景按分组展示为图片卡（4:3 封面 + 名称 + 两行说明），悬停封面轻微放大并出现箭头。
- 封面取该用户该功能最近一次生成结果；无记录时显示主题色渐变底与线性图标。官方示例封面如需后台配置，按「工具入口卡片」同样方式扩展。
- 「最近生成」为 3:4 竖幅缩略图网格。

## 工具入口卡片（2026-09-25）

- `DsToolCard(title, description, imageUrl, disabled)` 为公共工具入口卡，分为 4:3 介绍图、名称与进入按钮、描述三个部分。进入按钮为名称行右侧的小按钮，不含箭头；后台 actions 插槽仍位于描述下方。图片居中裁切；无图或加载失败显示“无图片介绍”，不折叠图片区。
- 默认操作发出 `enter` 事件；后台可通过 `actions` 插槽替换为图片配置操作。组件不访问业务 API；展厅包含有图、无图、禁用状态。
- 后台“内容与素材 → 工具介绍图”（独立入口 `/admin.html#/toolbox`）可上传、清空、保存四个批量工具的介绍图。上传复用 `ossApi`，兼容 direct 与 OSS；上传完成后需点击保存才发布到工具箱。清空仅解除图片配置，不删除存储文件。
- 图片地址按工具分别保存在 `system_config` 的 `toolbox_image_<toolId>`，无需数据库迁移。公开接口只返回这四个介绍图字段；写入接口要求管理员权限。用户端重新进入工具箱时读取配置。
- 接口隔离回归：`npx tsx scripts/test-toolbox-config.ts`，使用临时数据库与独立测试 JWT，不改业务数据。

- 生成参数区 `DsParameterPanel` 默认（`reasonDisplay="tooltip"`，历史命名）在按钮不可用时把 `reason` 直接写在按钮上（如「还需上传：模特图、衣服图」），浅填充底、带提示图标，触屏与键盘同样可见；可用时按钮显示「星标 + 文案 · 价格」。页面不再在 `after` 插槽重复渲染禁用原因。提交进度、下载等非禁用说明仍可使用 `after` 插槽。


## 页面顶部区域（2026-09-25）

- 公共 `DsScrollPage` 默认不显示页级标题/说明区（`showHeading=false`），页面不再为此保留高度或分隔线。需要演示完整外壳时可显式开启。
- 返回、新建等必要入口使用 `actions` 插槽；`extra` 和 `filters` 独立保留在无分隔线的工具栏中，不随标题隐藏。页面内容内的分区标题不受影响。

## 标准生图参数组合（2026-09-25）

- `DsParameterPanel` 统一拥有模型、画面比例、生成数量、分辨率四项控件，不再开放默认插槽让页面自行拼装。仅保留 `after` 插槽承载进度、下载等附加操作。
- 页面通过 `models/modelsLoading`、`aspectRatios/resolutions/countOptions` 提供选项，通过 `v-model:modelId/aspectRatio/count/resolution` 传递当前值。模型名称与售价由业务适配层 `useGenerationModelOptions` 从模型目录生成，公共 UI 不依赖业务 store/API，不硬编码价格。
- `model-change` 与 `resolution-change` 在对应值更新后触发，页面保留已有模型能力、比例校正与计费规则。公共控件不提交任务，只有生成按钮发出 `submit`。
- 单次生成统一数量下拉；批量模式传 `taskCount`，显示只读任务数量，不能误改成一次生成多张。
- 四项参数显示为一排胶囊（灰色键名 + 值，如「尺寸 商品主图 1:1」），自动换行；下方为全宽 44px 主操作。`placement="dock"` 用于创作表单底部，白底、顶部细线、横向 24px 留白；`inset` 用于页面外壳已提供留白的区域。
- 契约回归：`node scripts/test-standard-parameters.mjs`。

## 图片两档展示

- 小图统一使用 `DsThumbnail`（输入原图 `src`，内部选择固定最长边 400px 的展示地址）；预览、下载、编辑与生图输入保留原图地址。
- `DsImageCard`、`DsReferenceImage`、`DsToolCard` 已内置该能力。缩略图失败不自动回退原图，保留占位重试及主动预览、下载入口。
- 图片预览仅在弹窗打开时挂载当前原图；缩略图与预览组件不能提前请求整组原图。不得在页面复制 OSS 参数、加时间戳或按当前存储模式判断历史图片来源。
