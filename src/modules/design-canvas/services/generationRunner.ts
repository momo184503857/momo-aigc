import { generationApi } from '@/services/generationApi'
import { pollTask, submitTask } from '@/services/imageGeneration'
import { translateError } from '@/utils/errors'
import { useAuthStore } from '@/stores/auth'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { Bounds, CanvasElement, ElementMeta } from '../types'
import { elementBounds, findFreeSlots, sizeFromRatio, uid, unionBounds } from '../utils/geometry'
import { readImageSize } from '../utils/imageSource'

/**
 * 画布内生图执行器：放占位卡 → 提交生图任务（featureId=design-canvas，计费走统一编排）→
 * 轮询 → 原位替换为结果图。Agent 动作与图片编辑工具都通过它产出图片。
 */

export interface CanvasGenerationRequest {
  prompt: string
  userPrompt?: string
  logicalModelId: number
  aspectRatio: string
  resolution: string
  count?: number
  refUrls?: string[]
  /** 结果放在哪块区域右侧；缺省放在当前选中内容或视口中心 */
  anchor?: Bounds
  /** 占位卡长边（世界坐标）；缺省按锚点高度推算 */
  longEdge?: number
  /** 指定放置位置（左上角），不再自动找空位；仅 count=1 时有效 */
  at?: { x: number; y: number }
  op?: string
  sourceId?: string
  label?: string
}

export interface CanvasGenerationResult {
  elementId: string
  status: 'completed' | 'failed'
  url?: string
  error?: string
}

const activePolls = new Set<string>()

export function placeholderSize(aspectRatio: string, anchor?: Bounds, longEdge?: number) {
  const edge = longEdge ?? (anchor ? Math.max(256, Math.min(1024, Math.max(anchor.width, anchor.height))) : 512)
  return sizeFromRatio(aspectRatio, edge)
}

export interface CanvasGenerationHandle {
  /** 已放到画布上的占位卡 id（同步可得） */
  elementIds: string[]
  bounds: Bounds
  /** 提交阶段的错误（如积分不足）；成功为 null */
  submitted: Promise<string | null>
  /** 全部图片的最终结果 */
  done: Promise<CanvasGenerationResult[]>
}

/** 同步放置占位卡，随后提交生图任务并轮询；调用方可立即拿到占位卡 id 用于排版与追踪 */
export function startCanvasGeneration(req: CanvasGenerationRequest, fallbackAnchor: Bounds): CanvasGenerationHandle {
  const store = useDesignCanvasStore()
  const count = Math.max(1, Math.min(4, req.count ?? 1))
  const anchor = req.anchor ?? unionBounds(store.selectedElements.map(elementBounds)) ?? fallbackAnchor
  const size = placeholderSize(req.aspectRatio, req.anchor, req.longEdge)
  const slots = req.at && count === 1 ? [req.at] : findFreeSlots(store.elements, anchor, size, count)
  const meta: ElementMeta = {
    status: 'pending',
    prompt: req.prompt,
    userPrompt: req.userPrompt,
    logicalModelId: req.logicalModelId,
    aspectRatio: req.aspectRatio,
    resolution: req.resolution,
    refUrls: req.refUrls ?? [],
    op: req.op ?? 'generate',
    sourceId: req.sourceId,
  }
  const placeholders: CanvasElement[] = slots.map((slot, i) => ({
    id: uid('img'),
    type: 'image',
    name: req.label ? (count > 1 ? `${req.label} ${i + 1}` : req.label) : '生成图片',
    x: slot.x,
    y: slot.y,
    width: size.width,
    height: size.height,
    rotation: 0,
    meta: { ...meta },
  }))
  store.addElements(placeholders, { select: false })

  let resolveSubmitted: (error: string | null) => void = () => {}
  const submitted = new Promise<string | null>((resolve) => { resolveSubmitted = resolve })

  const done = (async (): Promise<CanvasGenerationResult[]> => {
    let tasks: Array<{ id: number }>
    try {
      const result = await submitTask({
        logicalModelId: req.logicalModelId,
        prompt: req.prompt,
        userPrompt: req.userPrompt || '',
        size: req.aspectRatio,
        resolution: req.resolution,
        n: count,
        refImages: (req.refUrls ?? []).map((url) => ({ url })),
        featureId: 'design-canvas',
      })
      tasks = result.tasks
      resolveSubmitted(null)
      void useAuthStore().fetchUser().catch(() => {})
    } catch (err) {
      const message = translateError(err) || '提交失败'
      resolveSubmitted(message)
      placeholders.forEach((p) => store.updateMeta(p.id, { status: 'failed', error: message }))
      return placeholders.map((p) => ({ elementId: p.id, status: 'failed' as const, error: message }))
    }
    return Promise.all(placeholders.map((p, i) => {
      const task = tasks[i]
      if (!task) {
        store.updateMeta(p.id, { status: 'failed', error: '未创建任务' })
        return { elementId: p.id, status: 'failed' as const, error: '未创建任务' }
      }
      store.updateMeta(p.id, { taskId: task.id })
      return followTask(p.id, task.id)
    }))
  })()

  return {
    elementIds: placeholders.map((p) => p.id),
    bounds: unionBounds(placeholders.map(elementBounds))!,
    submitted,
    done,
  }
}

/** 轮询任务并回填占位卡；刷新页面后对仍在生成的占位卡调用以恢复 */
export async function followTask(elementId: string, taskId: number): Promise<CanvasGenerationResult> {
  const store = useDesignCanvasStore()
  const key = `${elementId}:${taskId}`
  if (activePolls.has(key)) return { elementId, status: 'failed', error: '重复轮询' }
  activePolls.add(key)
  const projectId = store.projectId
  try {
    const result = await pollTask(taskId, { interval: 3000 })
    // 期间切换了项目：不回填到别的画布
    if (store.projectId !== projectId) return { elementId, status: 'failed', error: '项目已切换' }
    const el = store.byId.get(elementId)
    if (!el) return { elementId, status: 'failed', error: '占位卡已删除' }
    let url = result.resultUrls[0]
    // 上游已出图但结果转存失败：自动重新转存一次，避免用户看到“失败”却已扣费
    if (result.status === 'completed' && !url) {
      try {
        const res = await generationApi.reimport(taskId)
        url = res.data.data.resultUrls[0]
      } catch { /* 走下面的失败提示 */ }
      if (!url) {
        store.updateMeta(elementId, { status: 'failed', error: '图片已生成但保存失败，可在「生图记录」中重新加载' })
        return { elementId, status: 'failed', error: '图片已生成但保存失败' }
      }
    }
    if (result.status !== 'completed' || !url) {
      const error = result.errorMessage || '生成失败'
      store.updateMeta(elementId, { status: 'failed', error })
      return { elementId, status: 'failed', error }
    }
    let natural = { width: el.width, height: el.height }
    try { natural = await readImageSize(url) } catch { /* 用占位尺寸 */ }
    // 保持占位卡宽度，高度按真实比例修正
    const height = Math.round(el.width * (natural.height / Math.max(1, natural.width)))
    store.updateElement(elementId, {
      src: url,
      naturalWidth: natural.width,
      naturalHeight: natural.height,
      height,
      meta: { ...el.meta, status: undefined, error: undefined },
    })
    return { elementId, status: 'completed', url }
  } finally {
    activePolls.delete(key)
  }
}

/** 加载项目后恢复仍在生成中的占位卡 */
export function resumePendingTasks() {
  const store = useDesignCanvasStore()
  for (const el of store.elements) {
    if (el.meta?.status === 'pending' && el.meta.taskId) void followTask(el.id, el.meta.taskId)
    else if (el.meta?.status === 'pending') store.updateMeta(el.id, { status: 'failed', error: '提交中断，请重试' })
  }
}

/** 失败卡重试：原任务若其实已出图（仅转存失败）先免费找回；否则用原参数重新提交，结果仍落在该卡位置 */
export async function retryPlaceholder(elementId: string): Promise<CanvasGenerationResult | null> {
  const store = useDesignCanvasStore()
  const el = store.byId.get(elementId)
  const meta = el?.meta
  if (!el || !meta?.prompt || !meta.logicalModelId) return null
  if (meta.taskId) {
    store.updateMeta(elementId, { status: 'pending', error: undefined })
    const recovered = await followTask(elementId, meta.taskId)
    if (recovered.status === 'completed') return recovered
  }
  store.updateMeta(elementId, { status: 'pending', error: undefined, taskId: undefined })
  try {
    const submitted = await submitTask({
      logicalModelId: meta.logicalModelId,
      prompt: meta.prompt,
      userPrompt: meta.userPrompt || '',
      size: meta.aspectRatio || '1:1',
      resolution: meta.resolution || '1K',
      n: 1,
      refImages: (meta.refUrls ?? []).map((url) => ({ url })),
      featureId: 'design-canvas',
    })
    void useAuthStore().fetchUser().catch(() => {})
    const taskId = submitted.tasks[0]?.id
    if (!taskId) throw new Error('未创建任务')
    store.updateMeta(elementId, { taskId })
    return followTask(elementId, taskId)
  } catch (err) {
    const error = translateError(err) || '提交失败'
    store.updateMeta(elementId, { status: 'failed', error })
    return { elementId, status: 'failed', error }
  }
}
