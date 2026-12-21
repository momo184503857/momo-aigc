import { Router } from 'express'
import { config } from '../config.js'
import { db } from '../db/index.js'
import { authMiddleware, AuthRequest } from '../middleware/auth.js'
import { requireImagePermission } from '../middleware/generationAccess.js'
import { userRateLimit } from '../middleware/userRateLimit.js'
import { getAdapter } from '../providers/index.js'
import type { ChatImage } from '../providers/types.js'
import { ProviderContextError, withPlatformKey } from '../utils/channelModel.js'
import { buildPointsImageModels as buildImageModels } from '../utils/imageCatalog.js'
import { resolveUpstreamInlineImages } from '../utils/upstreamImages.js'
import { safeJson } from './design.js'

/**
 * AI 设计 Agent（Lovart 式）：只做「规划」，不直接生图。
 *
 * POST /api/design/agent/turn
 *   入参：用户消息 / 已选图片 / 画布摘要 / 上一步动作结果 / 文字模型 / 生图默认参数
 *   出参：{ messageId, reply, plan, actions, continue, suggestions }
 *
 * 前端按 actions 调用统一生图编排（计费、退款不变）放置结果；需要基于结果继续时带着 toolResults 再调本接口。
 * 文字模型适配器只支持单条 user 消息，因此把系统说明、历史、画布与本轮输入拼成一段结构化文本；
 * 输出约定为 JSON，服务端严格校验（白名单动作、比例/分辨率/数量钳制、引用元素必须存在）。
 */

export const designAgentRouter = Router()
designAgentRouter.use(authMiddleware, requireImagePermission)

const MAX_IMAGES_PER_TURN = 8
const MAX_ACTIONS = 8
const HISTORY_LIMIT = 16
const MAX_VISION_IMAGES = 6

interface CanvasItem {
  id: string
  type: string
  name?: string
  width?: number
  height?: number
  prompt?: string
  text?: string
  selected?: boolean
}

interface AttachmentInput {
  id: string
  name?: string
  url: string
  width?: number
  height?: number
}

interface ToolResultInput {
  actionId: string
  label?: string
  status: 'completed' | 'failed' | 'partial'
  elementIds?: string[]
  urls?: string[]
  error?: string
}

type AgentAction =
  | { type: 'generate_image'; id: string; prompt: string; aspectRatio: string; resolution: string; count: number; refs: string[]; label: string }
  | { type: 'edit_image'; id: string; target: string; instruction: string; resolution: string; label: string }
  | { type: 'add_text'; id: string; text: string; near?: string; fontSize: number; color?: string }

interface AgentResponse {
  reply: string
  plan: Array<{ title: string; status: 'todo' | 'doing' | 'done' }>
  actions: AgentAction[]
  continue: boolean
  suggestions: string[]
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/** 生图提示词里不能出现画布内部 id（模型可能把它画成文字），统一替换为“参考图” */
function scrubIds(text: string): string {
  return text.replace(/\b(?:img|txt|el|grp)_[a-z0-9]{6,}\b/gi, '参考图')
}

/** 选择文字模型：指定的可用模型 → 首个识图模型 → 首个对话模型 */
function resolveTextModel(textModelId: unknown) {
  const base = `
    SELECT m.id, m.model_id, m.display_name, m.supports_vision, m.provider_id, p.adapter
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE m.supports_chat = 1 AND m.status = 'active' AND p.status = 'active'`
  if (Number(textModelId)) {
    const row = db.prepare(`${base} AND m.id = ?`).get(Number(textModelId)) as any
    if (row) return row
  }
  return db.prepare(`${base} ORDER BY m.supports_vision DESC, m.id ASC LIMIT 1`).get() as any
}

function describeModels(models: ReturnType<typeof buildImageModels>, defaultId: number) {
  return models.map((m) => {
    const ratios = [...new Set(Object.values(m.capabilities.aspectRatiosByResolution).flat())]
    const price = Object.entries(m.pricing).map(([r, p]) => `${r}=${p}积分`).join(' ')
    return `- ${m.displayName}${m.id === defaultId ? '（当前使用）' : ''}：分辨率 ${m.capabilities.resolutions.join('/')}；比例 ${ratios.join(' ')}；单价 ${price}`
  }).join('\n')
}

function buildPrompt(opts: {
  modelsText: string
  defaults: { resolution: string; aspectRatio: string }
  history: string
  canvas: CanvasItem[]
  attachments: AttachmentInput[]
  toolResults: ToolResultInput[]
  message: string
  step: number
  visionImageCount: number
}) {
  const canvasText = opts.canvas.length === 0
    ? '（画布为空）'
    : opts.canvas.map((c) => {
      const parts = [`[${c.id}] ${c.type}`]
      if (c.name) parts.push(`名称「${c.name}」`)
      if (c.width && c.height) parts.push(`${Math.round(c.width)}x${Math.round(c.height)}`)
      if (c.text) parts.push(`文字「${c.text.slice(0, 60)}」`)
      if (c.prompt) parts.push(`生成提示词「${c.prompt.slice(0, 160)}」`)
      if (c.selected) parts.push('（用户已选中）')
      return parts.join(' ')
    }).join('\n')

  const attachText = opts.attachments.length === 0
    ? '无'
    : opts.attachments.map((a) => `[${a.id}] ${a.name || '图片'}${a.width && a.height ? ` ${a.width}x${a.height}` : ''}`).join('\n')

  const toolText = opts.toolResults.length === 0
    ? ''
    : `\n## 上一步动作的执行结果\n${opts.toolResults.map((r) =>
      `- 动作 ${r.actionId}${r.label ? `「${r.label}」` : ''}：${r.status === 'completed' ? '完成' : r.status === 'partial' ? '部分完成' : '失败'}`
      + `${r.elementIds?.length ? `，生成的画布元素 ${r.elementIds.join(', ')}` : ''}${r.error ? `，错误：${r.error}` : ''}`).join('\n')}\n`
      + (opts.visionImageCount > 0 ? `（附带的图片依次为：已选参考图在前，上一步结果在后）\n` : '')

  return `# 角色
你是「${config.brandName} 设计」的设计 Agent，类似 Lovart：理解用户的设计需求，拆解任务，调用生图工具在无限画布上产出图片，并用简洁的中文与用户沟通。

# 能力与规则
1. 你只能通过输出 JSON 动作来操作画布，动作会由系统执行。
2. 生图模型（由用户选择，你不能更换）：
${opts.modelsText}
   默认分辨率 ${opts.defaults.resolution}，默认比例 ${opts.defaults.aspectRatio}。只能使用上面列出的比例和分辨率；没有特别需要时用默认值。
3. 提示词要具体：主体、场景、构图、光线、材质、色彩、风格、镜头。需要在图中出现的文字用引号写明原文。
4. 引用已有图片（参考、改图、保持风格一致）时，在 refs / target 字段里填画布元素 id（形如 img_xxx）；prompt 和 instruction 正文里不要写元素 id，用“参考图”“参考图1/2”指代。
5. 系列设计（如一套海报、多张主图）：如果需要风格一致，先生成 1 张主视觉并设置 "continue": true，等结果出来后，下一步以主视觉为参考生成其余；不需要一致时，可以一次生成多张。
6. 每一步最多 ${MAX_IMAGES_PER_TURN} 张图。用户只是闲聊或提问时，不要生图，actions 为空。需求含糊且无法合理假设时，先简短提问。
7. 改图（换背景、改颜色、加元素、改风格）用 edit_image，target 为要修改的图片 id；基于参考图做全新设计用 generate_image + refs。
8. 当前是第 ${opts.step + 1} 步。拿到执行结果后：任务完成就总结，并设置 "continue": false；失败可以调整后重试一次。

# 输出格式（只输出一个 JSON 对象，不要输出其他文字，不要使用 Markdown 代码块）
{
  "reply": "给用户看的简短说明，1-3 句",
  "plan": [{"title": "步骤描述", "status": "todo|doing|done"}],
  "actions": [
    {"type": "generate_image", "id": "a1", "label": "简短标题", "prompt": "详细提示词", "aspectRatio": "3:4", "resolution": "${opts.defaults.resolution}", "count": 1, "refs": ["img_xxx"]},
    {"type": "edit_image", "id": "a2", "label": "简短标题", "target": "img_xxx", "instruction": "具体修改要求，并说明其余部分保持不变"},
    {"type": "add_text", "id": "a3", "text": "文案", "near": "img_xxx 或动作 id", "fontSize": 48, "color": "#1c1917"}
  ],
  "continue": false,
  "suggestions": ["用户接下来可能想做的事，最多 3 条，每条不超过 16 字"]
}
plan 只在多步任务时给出；动作 id 在本步内唯一。

# 对话历史
${opts.history || '（无）'}

# 当前画布（最近的元素在前）
${canvasText}

# 用户本轮选中的参考图
${attachText}
${toolText}
# 本轮输入
${opts.message || (opts.toolResults.length ? '（系统：上一步动作已执行完毕，请根据结果决定下一步）' : '（空）')}
`
}

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced ? fenced[1] : text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try { return JSON.parse(body.slice(start, end + 1)) } catch { return null }
}

/** 白名单校验 + 钳制；非法字段丢弃，不信任模型输出的任何结构 */
function sanitize(raw: any, ctx: {
  ratios: string[]
  resolutions: string[]
  defaults: { resolution: string; aspectRatio: string }
  knownIds: Set<string>
}): AgentResponse | null {
  if (!raw || typeof raw !== 'object') return null
  const reply = str(raw.reply, 2000)
  const plan = Array.isArray(raw.plan)
    ? raw.plan.slice(0, 10).map((p: any) => ({
      title: str(p?.title, 80),
      status: (['todo', 'doing', 'done'].includes(p?.status) ? p.status : 'todo') as 'todo' | 'doing' | 'done',
    })).filter((p: { title: string }) => p.title)
    : []
  const actionIds = new Set<string>()
  const actions: AgentAction[] = []
  let images = 0
  for (const a of Array.isArray(raw.actions) ? raw.actions.slice(0, MAX_ACTIONS) : []) {
    let id = str(a?.id, 32).replace(/[^\w-]/g, '') || `a${actions.length + 1}`
    if (actionIds.has(id)) id = `${id}_${actions.length + 1}`
    const resolution = ctx.resolutions.includes(a?.resolution) ? a.resolution : ctx.defaults.resolution
    if (a?.type === 'generate_image') {
      const prompt = scrubIds(str(a.prompt, 4000))
      if (!prompt) continue
      const count = Math.max(1, Math.min(4, Math.floor(Number(a.count) || 1), MAX_IMAGES_PER_TURN - images))
      if (count <= 0) break
      images += count
      actionIds.add(id)
      actions.push({
        type: 'generate_image', id, prompt, resolution, count,
        aspectRatio: ctx.ratios.includes(a.aspectRatio) ? a.aspectRatio : ctx.defaults.aspectRatio,
        refs: (Array.isArray(a.refs) ? a.refs : []).filter((r: unknown) => typeof r === 'string' && ctx.knownIds.has(r)).slice(0, 8),
        label: str(a.label, 40) || prompt.slice(0, 16),
      })
    } else if (a?.type === 'edit_image') {
      const target = str(a.target, 64)
      const instruction = scrubIds(str(a.instruction, 2000))
      if (!ctx.knownIds.has(target) || !instruction || images >= MAX_IMAGES_PER_TURN) continue
      images += 1
      actionIds.add(id)
      actions.push({ type: 'edit_image', id, target, instruction, resolution, label: str(a.label, 40) || '改图' })
    } else if (a?.type === 'add_text') {
      const text = str(a.text, 500)
      if (!text) continue
      actionIds.add(id)
      const near = str(a.near, 64)
      const color = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : undefined
      actions.push({
        type: 'add_text', id, text, color,
        near: ctx.knownIds.has(near) || actionIds.has(near) ? near : undefined,
        fontSize: Math.max(12, Math.min(200, Number(a.fontSize) || 48)),
      })
    }
  }
  if (!reply && actions.length === 0) return null
  return {
    reply: reply || '好的，开始处理。',
    plan,
    actions,
    continue: !!raw.continue && actions.length > 0,
    suggestions: (Array.isArray(raw.suggestions) ? raw.suggestions : [])
      .map((s: unknown) => str(s, 30)).filter(Boolean).slice(0, 3),
  }
}

function historyText(projectId: number, userId: number): string {
  const rows = db.prepare(`
    SELECT role, content, attachments, actions FROM design_messages
    WHERE project_id = ? AND user_id = ? ORDER BY id DESC LIMIT ?
  `).all(projectId, userId, HISTORY_LIMIT) as any[]
  return rows.reverse().map((r) => {
    if (r.role === 'user') {
      const att = safeJson<Array<{ id: string }>>(r.attachments, [])
      return `用户：${r.content}${att.length ? `（参考图 ${att.map((a) => a.id).join(', ')}）` : ''}`
    }
    if (r.role === 'tool') return `系统：${r.content}`
    const acts = safeJson<{ actions?: Array<any> }>(r.actions, {}).actions ?? []
    const summary = acts.map((a) => {
      // 用户中途停止时动作未执行，需如实告诉模型
      const produced = a.result?.elementIds?.length ? ` → ${a.result.elementIds.join(', ')}`
        : !a.result || a.result.status === 'skipped' ? '（未执行）' : ''
      return a.type === 'generate_image' ? `生图「${a.label}」${produced}`
        : a.type === 'edit_image' ? `改图 ${a.target}「${a.label}」${produced}`
          : `加文字「${String(a.text).slice(0, 20)}」`
    }).join('；')
    return `助手：${r.content}${summary ? `［动作：${summary}］` : ''}`
  }).join('\n')
}

designAgentRouter.post('/turn', userRateLimit('design-agent', 20), async (req: AuthRequest, res) => {
  const userId = req.user!.userId
  const body = req.body || {}
  const projectId = Number(body.projectId)
  const project = db.prepare(`SELECT id FROM design_projects WHERE id = ? AND user_id = ?`).get(projectId, userId)
  if (!project) { res.status(404).json({ success: false, error: '项目不存在' }); return }

  const message = str(body.message, 4000)
  const step = Math.max(0, Math.min(10, Number(body.step) || 0))
  const attachments: AttachmentInput[] = (Array.isArray(body.attachments) ? body.attachments : [])
    .filter((a: any) => typeof a?.id === 'string' && typeof a?.url === 'string').slice(0, 8)
  const canvas: CanvasItem[] = (Array.isArray(body.canvas) ? body.canvas : [])
    .filter((c: any) => typeof c?.id === 'string' && typeof c?.type === 'string').slice(0, 60)
  const toolResults: ToolResultInput[] = (Array.isArray(body.toolResults) ? body.toolResults : [])
    .filter((r: any) => typeof r?.actionId === 'string').slice(0, MAX_ACTIONS)
  if (!message && toolResults.length === 0) { res.status(400).json({ success: false, error: '请输入内容' }); return }

  const models = buildImageModels(userId)
  const imageModel = models.find((m) => m.id === Number(body.imageDefaults?.logicalModelId)) ?? models[0]
  if (!imageModel) { res.status(400).json({ success: false, error: '暂无可用的生图模型' }); return }
  const resolutions = imageModel.capabilities.resolutions
  const resolution = resolutions.includes(body.imageDefaults?.resolution) ? body.imageDefaults.resolution : resolutions[0]
  const ratios = imageModel.capabilities.aspectRatiosByResolution[resolution] ?? []
  const aspectRatio = ratios.includes(body.imageDefaults?.aspectRatio) ? body.imageDefaults.aspectRatio : (ratios.includes('1:1') ? '1:1' : ratios[0])

  const textModel = resolveTextModel(body.textModelId)
  if (!textModel) { res.status(400).json({ success: false, error: '暂无可用的文字模型，请联系管理员配置' }); return }

  // 先落用户消息 / 上一步结果，保证即使模型失败历史也完整
  const now = () => new Date().toISOString()
  const insertMsg = db.prepare(`
    INSERT INTO design_messages (project_id, user_id, role, content, attachments, actions, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  const history = historyText(projectId, userId)
  let userMessageId: number | null = null
  if (message) {
    userMessageId = Number(insertMsg.run(projectId, userId, 'user', message,
      JSON.stringify(attachments.map((a) => ({ id: a.id, name: a.name, url: a.url }))), '{}', now()).lastInsertRowid)
  } else {
    const summary = toolResults.map((r) => `${r.label || r.actionId}${r.status === 'failed' ? '失败' : '完成'}`).join('，')
    insertMsg.run(projectId, userId, 'tool', `上一步执行结果：${summary}`, '[]', JSON.stringify({ toolResults }), now())
  }

  // 识图模型才附图：已选参考图优先，其次上一步结果
  let images: ChatImage[] = []
  if (textModel.supports_vision) {
    const urls = [...attachments.map((a) => a.url), ...toolResults.flatMap((r) => r.urls ?? [])].slice(0, MAX_VISION_IMAGES)
    if (urls.length) images = await resolveUpstreamInlineImages(urls).catch(() => [])
  }

  const knownIds = new Set<string>([...canvas.map((c) => c.id), ...attachments.map((a) => a.id), ...toolResults.flatMap((r) => r.elementIds ?? [])])
  const prompt = buildPrompt({
    modelsText: describeModels(models.filter((m) => m.id === imageModel.id), imageModel.id),
    defaults: { resolution, aspectRatio },
    history,
    canvas,
    attachments,
    toolResults,
    message,
    step,
    visionImageCount: images.length,
  })

  const adapter = getAdapter(textModel.adapter)
  const callModel = (content: string) => withPlatformKey(textModel.provider_id, 'chat', (config) =>
    adapter.chat({ model: textModel.model_id, messages: [{ role: 'user', content }], images, maxTokens: 4096, temperature: 0.6 }, config))

  try {
    const ctx = { ratios, resolutions, defaults: { resolution, aspectRatio }, knownIds }
    let result = await callModel(prompt)
    let parsed = sanitize(extractJson(result.text), ctx)
    if (!parsed) {
      // 一次修复重试：明确要求只输出 JSON
      result = await callModel(`${prompt}\n\n# 注意\n你上一次的输出不是合法 JSON：\n${result.text.slice(0, 1500)}\n请严格按「输出格式」只输出一个 JSON 对象。`)
      parsed = sanitize(extractJson(result.text), ctx) ?? {
        reply: result.text.replace(/```[\s\S]*?```/g, '').trim().slice(0, 2000) || '抱歉，我没能理解，请换个说法。',
        plan: [], actions: [], continue: false, suggestions: [],
      }
    }
    const stored = { plan: parsed.plan, actions: parsed.actions, continue: parsed.continue, suggestions: parsed.suggestions, model: textModel.display_name || textModel.model_id, step }
    const messageId = Number(insertMsg.run(projectId, userId, 'assistant', parsed.reply, '[]', JSON.stringify(stored), now()).lastInsertRowid)
    res.json({ success: true, data: { messageId, userMessageId, ...parsed, model: stored.model } })
  } catch (err: any) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    const status = err instanceof ProviderContextError ? err.status : 502
    const error = isTimeout ? '文字模型响应超时，请稍后重试或更换模型' : (err?.message || '设计助手调用失败')
    console.error('[design-agent] turn 失败:', err?.message || err)
    insertMsg.run(projectId, userId, 'assistant', `（调用失败：${error}）`, '[]', JSON.stringify({ error: true }), now())
    res.status(status >= 400 && status < 600 ? status : 502).json({ success: false, error })
  }
})

/**
 * POST /api/design/agent/analyze —— 识图分析一张画布图片（编辑文字 / 拆分图层用）
 * 出参：{ texts: [{ text, bbox:[x,y,w,h], color, bold }], subject: { name, bbox } | null }，bbox 为相对宽高的 0-1 小数。
 * 优先使用标记了识图能力的模型；没有时尝试项目所选文字模型（失败会提示需要识图模型）。
 */
designAgentRouter.post('/analyze', userRateLimit('design-analyze', 20), async (req: AuthRequest, res) => {
  const url = str(req.body?.url, 1000)
  if (!url) { res.status(400).json({ success: false, error: '缺少图片' }); return }
  const vision = db.prepare(`
    SELECT m.id, m.model_id, m.display_name, m.supports_vision, m.provider_id, p.adapter
    FROM ai_models m JOIN api_providers p ON p.id = m.provider_id
    WHERE m.supports_chat = 1 AND m.supports_vision = 1 AND m.status = 'active' AND p.status = 'active'
    ORDER BY m.id ASC LIMIT 1
  `).get() as any
  const model = vision ?? resolveTextModel(req.body?.textModelId)
  if (!model) { res.status(400).json({ success: false, error: '暂无可用的识图模型，请联系管理员配置' }); return }

  let images: ChatImage[]
  try {
    images = await resolveUpstreamInlineImages([url])
  } catch {
    res.status(400).json({ success: false, error: '图片读取失败' }); return
  }
  const prompt = `分析这张设计图，只输出一个 JSON 对象，不要其他文字：
{
  "texts": [{"text": "图中一段文字的原文（同一行/同一块的文字合并为一项）", "bbox": [x, y, w, h], "color": "#RRGGBB", "bold": true}],
  "subject": {"name": "画面主体（如一杯冰咖啡）", "bbox": [x, y, w, h]}
}
bbox 为相对图片宽高的 0-1 小数（左上角 x、y 与宽 w、高 h），尽量贴合。没有文字时 texts 为空数组；没有明确主体时 subject 为 null。`
  try {
    const adapter = getAdapter(model.adapter)
    const result = await withPlatformKey(model.provider_id, 'chat', (config) =>
      adapter.chat({ model: model.model_id, messages: [{ role: 'user', content: prompt }], images, maxTokens: 2000, temperature: 0.1 }, config))
    const raw = extractJson(result.text) as any
    if (!raw || typeof raw !== 'object') throw new Error('识图结果无法解析')
    const box = (b: unknown): [number, number, number, number] | null => {
      if (!Array.isArray(b) || b.length !== 4) return null
      const [x, y, w, h] = b.map((v) => Math.max(0, Math.min(1, Number(v) || 0)))
      return w > 0.005 && h > 0.005 ? [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)] : null
    }
    const texts = (Array.isArray(raw.texts) ? raw.texts : []).slice(0, 30).map((t: any) => ({
      text: str(t?.text, 200),
      bbox: box(t?.bbox),
      color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#1c1917',
      bold: !!t?.bold,
    })).filter((t: { text: string; bbox: unknown }) => t.text && t.bbox)
    const subjectBox = box(raw.subject?.bbox)
    res.json({
      success: true,
      data: { texts, subject: subjectBox ? { name: str(raw.subject?.name, 60) || '主体', bbox: subjectBox } : null, model: model.display_name || model.model_id },
    })
  } catch (err: any) {
    const hint = model.supports_vision ? '' : '（当前文字模型未标记支持识图，可在管理后台为识图模型开启“支持识图”）'
    console.error('[design-agent] analyze 失败:', err?.message || err)
    res.status(502).json({ success: false, error: `识图失败：${err?.message || '未知错误'}${hint}` })
  }
})
