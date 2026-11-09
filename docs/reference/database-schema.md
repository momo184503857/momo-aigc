# Database Schema

## 时间戳约定

- 所有 `created_at` / `updated_at` / `completed_at` / `last_login_at` / `checked_at` / `expires_at` 等 `TIMESTAMP` 列**一律以 UTC 存储**：列默认 `CURRENT_TIMESTAMP`（SQLite，`YYYY-MM-DD HH:MM:SS` UTC），或写入 `new Date().toISOString()`（ISO `...Z`）。**不改成北京时间存储。**
- **展示与按天逻辑才换算成北京时间（UTC+8）**：前端用 `src/utils/datetime.ts`（`toBJMinute`/`toBJSecond`/`toBJDate` 等）格式化，**禁止裸 `.slice()`**；后端按天统计/过滤用 `server/src/utils/datetime.ts`（`bjDay(col)`=`DATE(col,'+8 hours')`、`bjDateRangeClause(col,start,end)`）。
- API 返回给前端的 `*_at` 仍是 UTC 原值，由前端负责格式化为北京时间。

详见 `docs/records/decision-log.md`（2026-06-19）。

## users

用户账号表。支持邮箱注册与旧用户名账号兼容。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK AUTOINCREMENT | |
| username | VARCHAR(64) NOT NULL UNIQUE | 登录标识；邮箱注册用户存 email 本身（满足 NOT NULL UNIQUE 约束） |
| password_hash | VARCHAR(255) NOT NULL | bcrypt 哈希（cost=10） |
| email | TEXT | 邮箱（新注册必填，旧账号为空）；部分唯一索引 `idx_users_email` 保证非空值唯一 |
| nickname | TEXT | 可修改的展示名；展示优先级 nickname > username > email |
| role | VARCHAR(20) DEFAULT 'user' | `admin` / `user` |
| status | VARCHAR(20) DEFAULT 'active' | `active` / `disabled` |
| points | REAL DEFAULT 0 | 新积分余额，1 积分 = ¥1 |
| tags | TEXT DEFAULT '[]' | 用户标签 JSON 数组（历史字段，标签映射另见 `user_tag_mappings`） |
| last_login_at | TIMESTAMP NULL | UTC |
| last_active_at | TIMESTAMP NULL | 最近一次登录或有效访问，UTC；每个账号最多每 5 分钟更新一次，历史空值不回填 |
| created_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | UTC |
| updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | UTC |

## email_codes

邮箱验证码表（注册 / 登录 / 重置密码）。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK AUTOINCREMENT | |
| email | VARCHAR(128) NOT NULL | 目标邮箱 |
| code | VARCHAR(8) NOT NULL | 6 位数字验证码 |
| purpose | VARCHAR(20) NOT NULL | `register` / `login` / `reset_password` |
| expires_at | TIMESTAMP NOT NULL | 过期时间（默认 10 分钟） |
| consumed | INTEGER DEFAULT 0 | 0 未消费 / 1 已消费；验证成功后置 1 |
| created_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | UTC |

索引：`idx_email_codes_lookup(email, purpose, consumed)`。

## photography_elements

AI摄影功能——管理员配置的元素定义。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| name | VARCHAR(100) UNIQUE NOT NULL | 元素标识符，如 `face`, `pose` |
| label | VARCHAR(100) NOT NULL | 中文标签，如 `人脸`, `姿势` |
| max_images | INTEGER DEFAULT 1 | 该元素最多接受几张图片（1-10） |
| sort_order | INTEGER DEFAULT 0 | 排序（生成时按此顺序拼接 prompt） |
| status | VARCHAR(20) DEFAULT 'active' | active / inactive |
| created_at | TIMESTAMP | |
| updated_at | TIMESTAMP | |

种子数据（5 个默认元素）：
- face / 人脸 (max_images=1)
- pose / 姿势 (max_images=1)
- clothes / 衣服 (max_images=1)
- accessory / 配饰 (max_images=2)
- background / 背景 (max_images=1)

## photography_element_prompts

AI摄影——每元素×每模型的 system_prompt。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| element_id | INTEGER FK → photography_elements(id) ON DELETE CASCADE | |
| model_id | VARCHAR(100) NOT NULL | 模型 ID |
| system_prompt | TEXT DEFAULT '' | 该元素在该模型下的 system_prompt |
| created_at | TIMESTAMP | |
| updated_at | TIMESTAMP | |
| UNIQUE(element_id, model_id) | | |

种子数据：每个元素 × 4 个默认模型，system_prompt 初始为空字符串。

## 与 generation_tasks 的关系

AI摄影任务写入 `generation_tasks` 表，字段使用方式：
- `feature_id = 'ai-photography'` — 标识任务来源
- `supplementary_images` — 存储元素到图片的映射，格式 `[{name: "人脸", url: "oss://..."}, ...]`
- `input_image_urls` — 所有输入图片的 OSS URL（flat list）
- `user_prompt` — 用户输入的补充提示词
- `prompt` — 完整 prompt（含各元素 system_prompt + 参考图映射 + user_prompt）

---

## AI 买家秀（素材库）

### buyer_show_tags

买家秀素材库——全局共享、管理员维护的标签（**不复用** 按用户隔离的 `gallery_tags`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| name | VARCHAR(100) UNIQUE NOT NULL | 全局唯一标签名 |
| sort_order | INTEGER DEFAULT 0 | 预留排序（v1 未在 UI 暴露） |
| created_at | TIMESTAMP | |

### buyer_show_materials

买家秀素材库——单条素材 = 一张 OSS 图 + 一段提示词 + 标签（经关联表）。软删除。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| oss_bucket | VARCHAR(255) NOT NULL | OSS bucket |
| oss_object_key | VARCHAR(1024) NOT NULL | OSS 对象 key（`materials/<userId>/...`） |
| public_url | TEXT NOT NULL | OSS 公开访问 URL |
| prompt | TEXT NOT NULL | 提示词（必填） |
| original_filename | VARCHAR(255) | 原始文件名（管理员可见） |
| mime_type | VARCHAR(100) | |
| size_bytes | INTEGER | |
| width / height | INTEGER | 图片尺寸 |
| status | VARCHAR(20) DEFAULT 'active' | active / deleted（软删） |
| sort_order | INTEGER DEFAULT 0 | 预留排序 |
| created_by | INTEGER FK → users(id) | 上传该素材的管理员 |
| created_at / updated_at | TIMESTAMP | |
| deleted_at | TIMESTAMP NULL | 软删时间 |

索引：`idx_buyer_show_materials_status(status)`。

### buyer_show_material_tags

素材 ↔ 标签 多对多关联。

| 字段 | 类型 | 说明 |
|------|------|------|
| material_id | INTEGER FK → buyer_show_materials(id) ON DELETE CASCADE | |
| tag_id | INTEGER FK → buyer_show_tags(id) ON DELETE CASCADE | |
| PRIMARY KEY (material_id, tag_id) | | 复合主键去重，配合 `INSERT OR IGNORE` |

索引：`material_id`、`tag_id`。

### 与 generation_tasks 的关系（制作买家秀）

制作买家秀 Tab 的生图复用 `generation_tasks`，使用 `feature_id = 'buyer-show'` 标识来源。

---

## AI 买家秀（制作买家秀）

### buyer_show_batch_items

制作买家秀——用户上传的表格行（商品ID/主图链接/提示词）及其与生图任务的映射，按 `batch_id` 分组、按用户隔离。**该模块已实现、通过类型检查；真实环境端到端待验证。** `model/resolution/aspect_ratio/result_image_urls/input_image_urls/completed_at` 等展示字段由 `GET /items` 左联 `generation_tasks` 取得，不在本表。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| user_id | INTEGER FK → users(id) | 所属用户 |
| batch_id | TEXT NOT NULL | 批次 ID |
| product_id | TEXT NOT NULL | 商品 ID |
| main_image_url | TEXT NOT NULL | 1:1 主图链接 |
| prompt | TEXT DEFAULT '' | 提示词 |
| task_id | INTEGER NULL FK → generation_tasks(id) | 关联的生图任务 |
| toapis_task_id | TEXT NULL | ToAPIs 任务 ID（用于刷新后恢复轮询） |
| status | TEXT DEFAULT 'pending' | pending/submitting/in_progress/completed/failed |
| progress | INTEGER DEFAULT 0 | 进度 |
| error_message | TEXT NULL | |
| sort_order | INTEGER DEFAULT 0 | |
| created_at / updated_at | TIMESTAMP | |

索引：`user_id`、`batch_id`、`task_id`。

> `model / resolution / aspect_ratio / n / result_image_urls / input_image_urls / completed_at` 等字段**不在本表**：`GET /items` 通过 `LEFT JOIN generation_tasks` 取得（本行有 `task_id` 时以任务状态/结果为准）。

### buyer_show_batches

买家秀批次元数据（任务历史）。一个 `batch_id` = 一个「任务」；`status='active'` 为当前工作区任务，`'archived'` 为已进任务历史。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| user_id | INTEGER FK → users(id) | 所属用户 |
| batch_id | TEXT NOT NULL UNIQUE | 批次 ID（对应 buyer_show_batch_items.batch_id） |
| name | TEXT DEFAULT '' | 任务名（空则前端展示默认「时间 · N个商品」） |
| status | TEXT DEFAULT 'active' | active=当前工作区 / archived=任务历史 |
| created_at | TIMESTAMP | |
| archived_at | TIMESTAMP NULL | 归档时间 |

索引：`user_id`、`status`。

---

## 作品库

用户从已完成的生图任务一键「发布到作品库」，展示结果图 + 模式/提示词/参数，其他人可浏览学习并「一键同款」复用参数生成。先发后审（admin 可下架）。相关路由：`server/src/routes/works.ts`、`server/src/routes/admin/works.ts`。

### works

作品主表。一条记录 = 一件作品（来源一个已完成任务，防重：`source_task_id` 唯一）。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | TEXT PK | UUID |
| user_id | INTEGER FK -> users(id) NOT NULL | 发布者 |
| title | TEXT NOT NULL DEFAULT '' | **已废弃**（保留列兼容 NOT NULL 约束，统一存空串） |
| description | TEXT DEFAULT '' | **已废弃**（数据已迁移到 remark，列保留兼容） |
| remark | TEXT DEFAULT '' | 备注（发布人/管理员可编辑，原 description 已合并至此） |
| image_url | TEXT NOT NULL | 作品图 OSS URL（来自任务结果图） |
| thumb_url | TEXT DEFAULT '' | 缩略图（初始 = image_url） |
| prompt | TEXT NOT NULL | 最终发送给 API 的完整 prompt |
| user_prompt | TEXT DEFAULT '' | 用户原始补充词（功能模式） |
| prompt_segments | TEXT DEFAULT '{}' | 结构化字段快照 JSON，见下方说明 |
| negative_prompt | TEXT DEFAULT '' | 负向规避词（自然语言，展示用） |
| model | VARCHAR(100) NOT NULL | 模型 ID |
| resolution | VARCHAR(50) | 分辨率 |
| aspect_ratio | VARCHAR(50) | 宽高比 |
| feature_id | TEXT | 来源模式（`free-gen` / `change-clothes` 等） |
| reference_image_urls | TEXT DEFAULT '[]' | JSON 数组，参考图 OSS URL |
| source_task_id | INTEGER | 来源任务 ID（官方种子无来源，为 NULL） |
| status | TEXT DEFAULT 'published' | `published` / `hidden`（先发后审） |
| is_official | INTEGER DEFAULT 0 | 1=官方种子内容 |
| like_count | INTEGER DEFAULT 0 | 点赞数（累计冗余计数） |
| favorite_count | INTEGER DEFAULT 0 | 收藏数（冗余计数） |
| reuse_count | INTEGER DEFAULT 0 | 被一键同款次数 |
| view_count | INTEGER DEFAULT 0 | 浏览量（作者自己不计） |
| created_at / updated_at | TIMESTAMP | UTC |

索引：`idx_works_status_created(status, created_at DESC)`、`idx_works_feature(feature_id)`、`idx_works_user(user_id)`、`idx_works_likes(like_count DESC)`、`idx_works_reuse(reuse_count DESC)`。

**`prompt_segments` JSON 结构**：
```json
{
  "subject": "穿着白色连衣裙的女孩",
  "style": "日系清新, 柔焦",
  "scene": "樱花树下, 春日午后",
  "lighting": "逆光, 柔光",
  "composition": "三分构图, 浅景深",
  "quality": "高画质, 细节丰富"
}
```
空对象 `{}` 表示该作品来自非结构化提示词（如功能模式），仍可展示但不参与结构化检索。

### work_tags

全局共享的作品标签（区别于用户私有的 `gallery_tags`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| name | VARCHAR(100) UNIQUE NOT NULL | 全局唯一标签名 |
| created_at | TIMESTAMP | |

### work_tag_relations

作品 ↔ 标签 多对多关联。

| 字段 | 类型 | 说明 |
|------|------|------|
| work_id | TEXT FK -> works(id) ON DELETE CASCADE | |
| tag_id | INTEGER FK -> work_tags(id) ON DELETE CASCADE | |
| PRIMARY KEY (work_id, tag_id) | | 复合主键去重 |

索引：`work_id`、`tag_id`。

### work_favorites

收藏（联合主键防重，ON DELETE CASCADE 级联清理）。

| 字段 | 类型 | 说明 |
|------|------|------|
| user_id | INTEGER FK -> users(id) | |
| work_id | TEXT FK -> works(id) ON DELETE CASCADE | |
| created_at | TIMESTAMP | |
| PRIMARY KEY (user_id, work_id) | | 联合主键，配合 `INSERT OR IGNORE` 防重 |

索引：`work_favorites(user_id)`。

### work_likes

点赞（每人每天可对同一作品点赞一次，含自己的作品；ON DELETE CASCADE 级联清理）。

| 字段 | 类型 | 说明 |
|------|------|------|
| user_id | INTEGER FK -> users(id) | |
| work_id | TEXT FK -> works(id) ON DELETE CASCADE | |
| like_date | TEXT NOT NULL | 北京日 `YYYY-MM-DD`（`bjToday()`） |
| created_at | TIMESTAMP | |
| PRIMARY KEY (user_id, work_id, like_date) | | 三列联合主键：同一用户每天可赞一次 |

索引：`work_likes(work_id)`。

> 从 `(user_id, work_id)` 单次防重迁移而来：旧表数据 `like_date` 取原 `created_at` 的北京日期。`works.like_count` 为累计计数（所有天点赞之和），`is_liked` 语义为「今天是否已赞」。

---

## 结构化提示词参考案例库

针对每个结构化字段（尤其光影、风格）的某个关键词，配一组参考图，让用户「看图选词」。来源双轨：官方预生成（`prompt_cases` 表）+ 作品库聚合（`works` 表中 `prompt_segments` 该字段非空的作品）。相关路由：`server/src/routes/promptCases.ts`、`server/src/routes/admin/promptCases.ts`。

### prompt_cases

官方预生成的参考案例图。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| segment_key | TEXT NOT NULL | 字段标识：`subject`/`style`/`scene`/`lighting`/`composition`/`quality` |
| keyword | TEXT NOT NULL | 关键词，如 `柔光`/`侧光`/`逆光` |
| image_url | TEXT NOT NULL | 参考图 OSS URL |
| prompt_snapshot | TEXT DEFAULT '' | 生成该图时的完整 prompt（可复现） |
| model | VARCHAR(100) DEFAULT '' | 生成模型 |
| sort_order | INTEGER DEFAULT 0 | 排序 |
| is_official | INTEGER DEFAULT 0 | 1=官方维护 |
| created_at | TIMESTAMP | |

索引：`idx_prompt_cases_segment(segment_key, keyword)`。

---

## 提示词工坊 · 结构化模块体系（重构版）

提示词工坊从「六层权重表单 + 看图选词」重构为「**模块化提示词卡片社区库 + 拼接预览**」。模块分三类：要求（`requirement`，固定首段）/ 元素（`element`，中间按添加顺序）/ 禁止出现（`forbidden`，固定末段）。「要求」「禁止出现」为系统内置（`is_system=1`，不可改名/删除），管理员可自由增删元素模块。相关路由：`server/src/routes/promptCards.ts`、`server/src/routes/admin/promptModules.ts`。

### prompt_modules

模块定义。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| name | VARCHAR(100) NOT NULL | 模块名，如「风格」「要求」「禁止出现」 |
| type | VARCHAR(20) DEFAULT 'element' | `requirement` / `element` / `forbidden` |
| sort_order | INTEGER DEFAULT 0 | 排序（要求 0，禁止出现 9999，元素 10/20/30…） |
| is_system | INTEGER DEFAULT 0 | 1=系统内置，不可改名/删除 |
| created_at | TIMESTAMP | |
| updated_at | TIMESTAMP | |

索引：`idx_prompt_modules_type(type, sort_order)`。seed 守卫 `seed_prompt_modules_v1` 预置 2 个系统模块（要求/禁止出现）+ 5 个常用元素模块（风格/场景/光影/构图/画质，`is_system=0` 可改可删）。

### prompt_cards

提示词卡片（公开社区库）。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | TEXT PK | UUID |
| user_id | INTEGER NOT NULL | 发布者 |
| module_id | INTEGER REFERENCES prompt_modules | 所属模块，`ON DELETE SET NULL`（模块删除后卡片保留，前端回退显示「已删除模块」） |
| content | TEXT NOT NULL | 提示词文本内容 |
| images | TEXT DEFAULT '[]' | JSON 数组，OSS URL，1~10 张 |
| cover_index | INTEGER DEFAULT 0 | 置顶图下标；`cover_url` = `images[cover_index]\|\|images[0]` |
| remark | TEXT DEFAULT '' | 备注（可选） |
| status | TEXT DEFAULT 'published' | `published` / `hidden` |
| is_official | INTEGER DEFAULT 0 | 1=官方 |
| like_count | INTEGER DEFAULT 0 | 点赞数 |
| favorite_count | INTEGER DEFAULT 0 | 收藏数 |
| reuse_count | INTEGER DEFAULT 0 | 复用次数 |
| created_at | TIMESTAMP | |
| updated_at | TIMESTAMP | |

索引：`idx_prompt_cards_status_created`、`idx_prompt_cards_module`、`idx_prompt_cards_user`、`idx_prompt_cards_likes`、`idx_prompt_cards_reuse`。

### prompt_card_favorites

收藏（联合主键防重）。

| 字段 | 类型 | 说明 |
|------|------|------|
| user_id | INTEGER NOT NULL | |
| card_id | TEXT NOT NULL | `ON DELETE CASCADE` |
| created_at | TIMESTAMP | |
| | PRIMARY KEY (user_id, card_id) | |

索引：`idx_prompt_card_favorites_user(user_id)`。

### prompt_card_likes

点赞 —— 每人每天可对同一卡片点赞一次（参考 `work_likes`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| user_id | INTEGER NOT NULL | |
| card_id | TEXT NOT NULL | `ON DELETE CASCADE` |
| like_date | TEXT NOT NULL | 北京日（YYYY-MM-DD） |
| created_at | TIMESTAMP | |
| | PRIMARY KEY (user_id, card_id, like_date) | |

索引：`idx_prompt_card_likes_card(card_id)`。已赞今天 → 取消（`-1`），未赞 → 新增（`+1`，`INSERT OR IGNORE` 防并发）。

---

## 结构化提示词迁移列

以下列在 `schema.ts` 启动时通过幂等 `ALTER TABLE ... ADD COLUMN` 迁移添加。

### prompt_library.segments

| 字段 | 类型 | 说明 |
|------|------|------|
| segments | TEXT DEFAULT '{}' | 六层结构化字段 JSON（与 `works.prompt_segments` 结构一致） |

`content` 仍存最终拼接好的 prompt 文本（向后兼容），`segments` 存六层结构化字段 JSON。纯文本提示词 `segments='{}'`，结构化提示词有值。

### generation_tasks.prompt_segments / negative_prompt

| 字段 | 类型 | 说明 |
|------|------|------|
| prompt_segments | TEXT DEFAULT '{}' | 任务提交时的结构化字段快照（来自提示词工坊） |
| negative_prompt | TEXT DEFAULT '' | 负向规避词快照 |

发布作品时直接从任务拷贝，无需用户重填。

---

## 积分与 Key 计费体系

### user_toapis_keys（已 DROP）

用户自带的 ToAPIs 个人 Key 表已随 fixed-channels 重构（T7.5）删除：渠道收敛为管理员配置的平台渠道，个人 Key 体系整体退役。历史结构见 git 记录（AES-256-GCM 加密存储、每用户一行）。

### users.points（语义：新积分，1 积分 = ¥1）

`points`（REAL，默认 0）为用户**新积分**余额。`1 积分 = ¥1`（2026-09-01 起）。

**历史迁移**：①曾以「元（人民币）」为存储单位，`system_config.migration_credits_v1`（`×200/7`）转为旧积分（¥0.035/积分）；②2026-09-01 汇率 1:1 化，`system_config.migration_credits_v2`（`×0.035`，迁移前 `VACUUM INTO` 自动备份）将 `users.points`、`generation_tasks.{points_cost, points_balance_after}`、`points_transactions.{amount, balance_after}`、`ai_models.pricing`（逐行 JSON）全部换算，价值不变。两者均为启动时幂等迁移（标志位守卫，已 done 则跳过）。`toapis_balance_history.balance`（ToAPIs CNY 快照）不迁移。

### points_transactions

积分流水。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER PK | |
| user_id | INTEGER FK → users(id) | |
| amount | REAL | 带符号（新积分），充值正、扣费负 |
| balance_after | REAL | 变动后余额（新积分） |
| reason | TEXT | `generation` 生图扣费 / `admin_recharge` 充值 / `admin_deduct` 扣减 / `refund` 失败退款 |
| reference_type | VARCHAR | 如 `generation_task` / `admin` |
| reference_id | INTEGER | 关联任务/管理员 id |
| operator_id | INTEGER FK → users(id) | 操作者（管理员调账时） |
| note | TEXT | 备注 |
| created_at | TIMESTAMP | |

索引：`user_id`、`created_at`、`reason`。

> **失败退款与净消耗口径（2026-06-20）**：`generation` 扣费在任务创建时发生（`points_cost` 记入 `generation_tasks`）；任务失败时（`PATCH /api/tasks/:id` 转 `failed`）写一条 `refund` 流水（`amount=+points_cost`，`reference_type='generation_task'`）并**清零该任务 `points_cost`**。故 `SUM(generation_tasks.points_cost)` 即「净消耗」（失败退款后为 0），统计消耗无需再加 `status` 过滤。`completed→failed` 不退款（防套退）。历史已扣未退的失败任务由启动迁移 `refund_failed_v1` 一次性幂等补退（`system_config` 标记，与 `migration_credits_v1` 同模式）；附 `scripts/refund-failed-tasks.mjs` 手动补退脚本。

---

## AI 接入体系（ai-provider · 2026-08 迁移新增）

### 新表 `ai_logical_models`（逻辑模型）

| 列 | 类型 | 说明 |
|----|------|------|
| id / code(UNIQUE) / name / kind(image\|text) / status / remark | | 标准模型抽象 |
| default_params | TEXT(JSON) | 能力定义：`{ resolutions, aspectRatiosByResolution?, aspectRatios?, maxReferenceImages?, maxPromptChars? }` |

种子（`seed_ai_provider_v1`）：4 生图（gpt-image-2 / gemini-3-pro / gemini-3.1-flash / gemini-2.5-flash）+ 3 文字。

### 扩列 `api_providers`（fixed-channels 后全为平台渠道）

- `owner_user_id INTEGER`：休眠死列（T7 后全表恒 NULL，代码零引用；下个大版本清理）。用户自建渠道已随 fixed-channels 重构删除。
- `balance_check_interval_sec INTEGER`：休眠死列（随用户渠道退役，同上）。

### `api_provider_keys` Key 池（fixed-channels）

- **Key 池模型**：一渠道多 Key；`priority INTEGER NOT NULL DEFAULT 100`（正整数，**小者优先**，允许重复；选取序 `priority ASC, id ASC` 取第一个 `status='active'`）；`exhausted_at TIMESTAMP NULL`（耗尽时间，仅展示/对账）。
- **状态机**：`status` ∈ active / disabled（管理员启停）/ exhausted（**仅服务端欠费切换写入**：HTTP 402 或 400/403/429×文案「余额不足|欠费|insufficient|quota|balance」→ 标记耗尽 → 换下一个可用 Key 重试本次请求）。exhausted→active 仅管理员「重新启用」（清 `exhausted_at`）。
- **存储**：明文存储（`encrypted_key` 存明文、`key_iv`/`key_tag` 置空串）；管理端接口回传完整 Key（后台可查看/复制）。存量密文由启动迁移 T6 自动解密转明文（幂等：`key_iv=''` 即已转换）。服务端统一读取入口：`resolveKeyPlain()`（`server/src/utils/crypto.ts`，密文分支仅剩历史兜底）。
- 旧 `is_primary` 列与 `idx_api_provider_keys_primary` 部分唯一索引已由 T7 拆除（DROP COLUMN 需 SQLite ≥ 3.35，失败保留死列、代码零引用）。

### 扩列 `ai_models`（渠道模型）

- `logical_model_id` → ai_logical_models（生图模型必填）
- `param_overrides TEXT(JSON)`（覆盖只允许收窄：分辨率/宽高比 ⊆ 逻辑模型，上限只能 ≤）
- `pricing TEXT(JSON)`（`{"1K":3,...}`；生图必填覆盖全部生效分辨率，无豁免——fixed-channels 后全部渠道模型按平台定价扣积分）
- `supports_chat INTEGER`（文字模型标记，画布文字 AI 节点用）

### 扩列 `generation_tasks`（任务键切换）

- `task_no VARCHAR(64)` UNIQUE —— 内部任务号 `gen-{id:08d}`，业务主键（展示/搜索/下载命名）
- `provider_task_id VARCHAR(255)` —— 渠道任务号（仅异步渠道轮询用）
- `channel_model_id / channel_provider_id` —— 渠道模型/渠道软引用（删除后置 NULL，快照保留）
- `provider_code VARCHAR(50)` —— 渠道 code 冗余快照（报表可读）
- 旧列 `toapis_task_id` 停写（迁移时值复制到 provider_task_id；一个版本后删除）

### 迁移标记（system_config）

`seed_ai_provider_v1`（T1-T3 逻辑模型+toapis 平台渠道+渠道模型×7）、
`migrate_user_keys_v1`（T4 个人 Key→用户渠道）、`migrate_tasks_v1`（T5 历史任务回填）、
`migrate_fixed_channels_v1`（T7 fixed-channels 收尾：Key 池列+回填 priority、拆 is_primary 约束、
删除全部用户渠道（历史任务外键置空）、DROP `user_toapis_keys`）。
T6（平台渠道 Key 密文→明文）无标记，按 `key_iv=''` 天然幂等，每次启动扫描待转行。
迁移前自动备份（VACUUM INTO `server/data/backup-pre-ai-provider-*.db`）；校验脚本
`scripts/verify-ai-provider-migration.mjs`。

---

## AI 设计（2026-10 新增）

### `design_projects`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INTEGER PK | |
| user_id | INTEGER | 所属用户 |
| name | VARCHAR(100) | 项目名称，默认「未命名设计」 |
| thumbnail | TEXT | 封面图 URL（最上层已完成图片），可空 |
| canvas_data | TEXT | 画布 JSON：`{ version: 1, elements, viewport }`，上限 8MB |
| settings | TEXT | JSON：`logicalModelId / resolution / aspectRatio / textModelId` |
| element_count | INTEGER | 元素数（列表展示） |
| created_at / updated_at | TIMESTAMP | ISO 字符串 |

索引：`idx_design_projects_user (user_id, updated_at)`。

### `design_messages`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INTEGER PK | |
| project_id / user_id | INTEGER | 所属项目 / 用户 |
| role | VARCHAR(16) | `user` / `assistant` / `tool`（上一步执行结果） |
| content | TEXT | 消息文本 |
| attachments | TEXT | JSON：用户消息引用的画布图片 `[{ id, name, url }]` |
| actions | TEXT | JSON：`{ plan, actions(含 result.elementIds), continue, suggestions, model }` |
| created_at | TIMESTAMP | |

索引：`idx_design_messages_project (project_id, id)`。删除项目时一并删除其消息。

## channel_model_prices

管理员配置的目录渠道 × 生图逻辑模型价格。单位是 ToAPIs 积分，不是人民币。人民币只在界面按 1000 积分 = 35 元换算。没有行，或该分辨率没有行，表示未设置。

| 列 | 类型 | 说明 |
|---|---|---|
| provider_id | INTEGER | 平台目录渠道 `api_providers.id`。与 `logical_model_id`、`resolution` 组成主键 |
| logical_model_id | INTEGER | 生图逻辑模型 |
| resolution | TEXT | 如 `1K` / `2K` / `4K` |
| credits | REAL | 每张的 ToAPIs 积分。删除该行表示未设置 |
| updated_at | TIMESTAMP | |

启动时用一次性标记 `seed_toapis_credit_prices_v2` 覆盖平台 ToAPIs 六个生图逻辑模型的 1K/2K/4K：`gpt-image-2` 3/4/5，`gpt-image-2.5` 4.5/6/7.5，`gemini-3-pro-image-preview` 8/10/12，`gemini-3.1-flash-image-preview` 5/6/8，`gemini-nano-banana-2.1` 3/4/6，`gemini-nano-banana-2.1-vip` 4/6/10。不写 `gpt_web`，不改其他渠道。标记完成后不再覆盖管理员的修改。旧标记 `seed_toapis_credit_prices_v1` 不再使用。
