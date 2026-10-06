import { defineStore } from 'pinia'
import { ref } from 'vue'
import { translateError } from '@/utils/errors'
import { agentApi, type AgentAction, type AgentTurnRequest, type StoredMessage } from '../services/agentApi'
import { startCanvasGeneration } from '../services/generationRunner'
import type { Bounds, CanvasElement } from '../types'
import { elementBounds, uid, unionBounds } from '../utils/geometry'
import { measureTextHeight, measureTextWidth } from '../canvas/measure'
import { useDesignCanvasStore } from './designCanvasStore'

/** 一次用户输入最多自动执行的 Agent 步数（防止无限循环与失控消耗） */
const MAX_STEPS = 5

export interface CanvasBridge {
  fallbackAnchor(): Bounds
  reveal(bounds: Bounds): void
  bestRatio(width: number, height: number): { aspectRatio: string; resolution: string }
  imageDefaults(): { logicalModelId?: number; resolution?: string; aspectRatio?: string }
  textColor(): string
}

export interface UiMessage extends StoredMessage {
  /** 本地占位（服务端尚未返回 id） */
  pending?: boolean
}

/**
 * 设计 Agent 会话：发送 → 服务端规划 → 本地执行动作（生图/改图/加字）→ 若 continue 则带着结果继续，
 * 直到完成、达到步数上限或用户停止。动作执行结果回写到消息，刷新后任务卡仍可定位到画布元素。
 */
export const useDesignAgentStore = defineStore('designAgent', () => {
  const messages = ref<UiMessage[]>([])
  const running = ref(false)
  const loadingHistory = ref(false)
  const error = ref('')
  let stopRequested = false
  let controller: AbortController | null = null
  let bridge: CanvasBridge | null = null
  let loadedProjectId: number | null = null

  function setBridge(b: CanvasBridge | null) {
    bridge = b
  }

  async function loadHistory(projectId: number) {
    if (loadedProjectId === projectId && messages.value.length) return
    loadedProjectId = projectId
    messages.value = []
    error.value = ''
    loadingHistory.value = true
    try {
      const rows = await agentApi.messages(projectId)
      if (loadedProjectId === projectId) messages.value = rows
    } catch (err) {
      error.value = translateError(err) || '对话记录加载失败'
    } finally {
      loadingHistory.value = false
    }
  }

  function stop() {
    stopRequested = true
    controller?.abort()
  }

  // ── 画布摘要（发给 Agent 的上下文） ──

  function canvasSummary(): AgentTurnRequest['canvas'] {
    const canvas = useDesignCanvasStore()
    const selected = new Set(canvas.selectedIds)
    return [...canvas.elements].reverse()
      .filter((el) => !el.hidden && (el.type === 'image' || el.type === 'text' || el.type === 'frame') && el.meta?.status !== 'failed')
      .slice(0, 40)
      .map((el) => ({
        id: el.id,
        type: el.meta?.status === 'pending' ? 'image(生成中)' : el.type,
        name: el.name,
        width: Math.round(el.naturalWidth || el.width),
        height: Math.round(el.naturalHeight || el.height),
        prompt: el.meta?.prompt?.slice(0, 200),
        text: el.text?.slice(0, 80),
        selected: selected.has(el.id),
      }))
  }

  function attachmentsOf(ids: string[]): AgentTurnRequest['attachments'] {
    const canvas = useDesignCanvasStore()
    return ids.map((id) => canvas.byId.get(id))
      .filter((el): el is CanvasElement => !!el?.src && !el.meta?.status)
      .map((el) => ({
        id: el.id, name: el.name, url: el.src!,
        width: Math.round(el.naturalWidth || el.width), height: Math.round(el.naturalHeight || el.height),
      }))
  }

  // ── 执行动作 ──

  async function executeActions(actions: AgentAction[], onProgress: () => void): Promise<void> {
    const canvas = useDesignCanvasStore()
    const b = bridge!
    const defaults = b.imageDefaults()
    if (!defaults.logicalModelId) throw new Error('暂无可用的生图模型')
    const producedByAction = new Map<string, string[]>()
    let chainAnchor: Bounds | null = null
    const waits: Promise<void>[] = []

    for (const action of actions) {
      if (stopRequested) { action.result = { status: 'skipped', elementIds: [] }; continue }

      if (action.type === 'generate_image' || action.type === 'edit_image') {
        let refEls: CanvasElement[]
        let prompt: string
        let aspectRatio: string
        let resolution = action.resolution
        let longEdge: number | undefined
        if (action.type === 'edit_image') {
          const target = canvas.byId.get(action.target)
          if (!target?.src) { action.result = { status: 'failed', elementIds: [], error: '要修改的图片不存在' }; continue }
          refEls = [target]
          prompt = `${action.instruction}\n严格以参考图为基础修改，除上述要求外，主体、构图、文字和风格保持不变。`
          ;({ aspectRatio, resolution } = b.bestRatio(target.naturalWidth || target.width, target.naturalHeight || target.height))
          longEdge = Math.max(target.width, target.height)
        } else {
          refEls = action.refs.map((id) => canvas.byId.get(id)).filter((e): e is CanvasElement => !!e?.src && !e.meta?.status)
          prompt = action.prompt
          aspectRatio = action.aspectRatio
        }
        const refBounds = unionBounds(refEls.map(elementBounds))
        const handle = startCanvasGeneration({
          prompt,
          logicalModelId: defaults.logicalModelId,
          aspectRatio,
          resolution,
          count: action.type === 'generate_image' ? action.count : 1,
          refUrls: refEls.map((e) => e.src!),
          anchor: chainAnchor ?? refBounds ?? undefined,
          longEdge,
          label: action.label,
          op: action.type === 'edit_image' ? 'agent-edit' : 'agent-generate',
          sourceId: action.type === 'edit_image' ? action.target : undefined,
        }, b.fallbackAnchor())
        chainAnchor = handle.bounds
        producedByAction.set(action.id, handle.elementIds)
        action.result = { status: 'running', elementIds: handle.elementIds }
        b.reveal(handle.bounds)
        onProgress()
        waits.push(handle.done.then((results) => {
          const ok = results.filter((r) => r.status === 'completed').length
          const firstError = results.find((r) => r.error)?.error
          action.result = {
            status: ok === results.length ? 'completed' : ok > 0 ? 'partial' : 'failed',
            elementIds: handle.elementIds,
            error: ok === results.length ? undefined : firstError,
          }
          onProgress()
        }))
      } else if (action.type === 'add_text') {
        const nearIds = action.near ? (producedByAction.get(action.near) ?? [action.near]) : []
        const nearBox = unionBounds(nearIds.map((id) => canvas.byId.get(id)).filter(Boolean).map((e) => elementBounds(e!)))
        const fontSize = action.fontSize
        const width = Math.min(measureTextWidth(action.text, fontSize) + 4, nearBox ? Math.max(nearBox.width, 200) : 800)
        const base = nearBox ?? chainAnchor ?? b.fallbackAnchor()
        const el: CanvasElement = {
          id: uid('txt'), type: 'text', name: action.text.slice(0, 12), rotation: 0,
          x: base.x, y: base.y + base.height + 24, width, height: 0,
          text: action.text, fontSize, fill: action.color || b.textColor(), meta: { op: 'agent-text' },
        }
        el.height = measureTextHeight(el)
        canvas.addElements([el], { select: false })
        action.result = { status: 'completed', elementIds: [el.id] }
        onProgress()
      }
    }
    await Promise.all(waits)
  }

  function toolResultsOf(actions: AgentAction[]): NonNullable<AgentTurnRequest['toolResults']> {
    const canvas = useDesignCanvasStore()
    return actions.map((a) => ({
      actionId: a.id,
      label: a.type === 'add_text' ? a.text.slice(0, 20) : a.label,
      status: a.result?.status === 'completed' ? 'completed' : a.result?.status === 'partial' ? 'partial' : 'failed',
      elementIds: (a.result?.elementIds ?? []).filter((id) => canvas.byId.get(id)?.src),
      urls: (a.result?.elementIds ?? []).map((id) => canvas.byId.get(id)?.src).filter((u): u is string => !!u),
      error: a.result?.error,
    }))
  }

  // ── 主循环 ──

  async function send(projectId: number, text: string, refIds: string[], textModelId?: number) {
    if (running.value || !bridge) return
    running.value = true
    stopRequested = false
    error.value = ''
    const attachments = attachmentsOf(refIds)
    messages.value.push({
      id: -Date.now(), role: 'user', content: text, created_at: new Date().toISOString(), pending: true,
      attachments: attachments.map((a) => ({ id: a.id, name: a.name, url: a.url })), actions: {},
    })

    let toolResults: AgentTurnRequest['toolResults']
    try {
      for (let step = 0; step < MAX_STEPS && !stopRequested; step++) {
        controller = new AbortController()
        const res = await agentApi.turn({
          projectId,
          message: step === 0 ? text : undefined,
          step,
          attachments: step === 0 ? attachments : [],
          canvas: canvasSummary(),
          toolResults,
          textModelId,
          imageDefaults: bridge.imageDefaults(),
        }, controller.signal)
        controller = null

        const msg: UiMessage = {
          id: res.messageId, role: 'assistant', content: res.reply, attachments: [], created_at: new Date().toISOString(),
          actions: { plan: res.plan, actions: res.actions, continue: res.continue, suggestions: res.suggestions, model: res.model },
        }
        messages.value.push(msg)
        const live = messages.value[messages.value.length - 1]
        const persist = () => agentApi.saveActions(projectId, res.messageId, live.actions).catch(() => {})
        if (res.actions.length === 0) break

        // 占位卡一放下就回写元素 id，刷新页面后任务卡仍能定位到画布上的图片
        let persistTimer: ReturnType<typeof setTimeout> | null = null
        await executeActions(live.actions.actions!, () => {
          if (persistTimer) clearTimeout(persistTimer)
          persistTimer = setTimeout(() => { persistTimer = null; void persist() }, 500)
        })
        if (persistTimer) clearTimeout(persistTimer)
        await persist()
        if (!res.continue || stopRequested) break
        toolResults = toolResultsOf(live.actions.actions!)
        // 本步全部失败时不再自动继续，交给用户决定
        if (toolResults.every((r) => r.status === 'failed')) break
      }
    } catch (err) {
      if (!stopRequested) error.value = translateError(err) || 'Agent 调用失败'
    } finally {
      controller = null
      running.value = false
      const userMsg = messages.value.find((m) => m.pending)
      if (userMsg) userMsg.pending = false
    }
  }


  return { messages, running, loadingHistory, error, setBridge, loadHistory, send, stop }
})
