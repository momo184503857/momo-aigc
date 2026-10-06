import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { designApi } from '../services/designApi'
import type { CanvasDoc, CanvasElement, CanvasTool, DesignProjectSettings, Viewport } from '../types'
import { elementBounds, uid, unionBounds } from '../utils/geometry'

const HISTORY_LIMIT = 100
const AUTOSAVE_DELAY = 1200

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

function cloneElements(list: CanvasElement[]): CanvasElement[] {
  return JSON.parse(JSON.stringify(list))
}

/**
 * AI 设计画布状态：元素（数组顺序即层级，越靠后越在上）、选中、视口、工具、撤销栈与自动保存。
 * 所有会进入撤销栈的修改都先调用 checkpoint()（拖拽/变换在开始时调用一次）。
 */
export const useDesignCanvasStore = defineStore('designCanvas', () => {
  const projectId = ref<number | null>(null)
  const projectName = ref('')
  const settings = ref<DesignProjectSettings>({})
  const loading = ref(false)

  const elements = ref<CanvasElement[]>([])
  const selectedIds = ref<string[]>([])
  const viewport = ref<Viewport>({ x: 0, y: 0, scale: 1 })
  const tool = ref<CanvasTool>('select')
  const editingTextId = ref<string | null>(null)

  const past = shallowRef<string[]>([])
  const future = shallowRef<string[]>([])
  const saveState = ref<SaveState>('saved')
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let savingPromise: Promise<void> | null = null

  const byId = computed(() => new Map(elements.value.map((e) => [e.id, e])))
  const selectedElements = computed(() => selectedIds.value.map((id) => byId.value.get(id)).filter(Boolean) as CanvasElement[])
  const selectedImages = computed(() => selectedElements.value.filter((e) => e.type === 'image' && e.src && !e.meta?.status))
  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  // ── 加载 / 保存 ──

  async function load(id: number) {
    clearSaveTimer()
    loading.value = true
    try {
      const project = await designApi.getProject(id)
      projectId.value = project.id
      projectName.value = project.name
      settings.value = project.settings || {}
      let doc: Partial<CanvasDoc> = {}
      try { doc = project.canvas_data ? JSON.parse(project.canvas_data) : {} } catch { doc = {} }
      elements.value = Array.isArray(doc.elements) ? doc.elements : []
      viewport.value = doc.viewport ?? { x: 0, y: 0, scale: 1 }
      selectedIds.value = []
      editingTextId.value = null
      tool.value = 'select'
      past.value = []
      future.value = []
      saveState.value = 'saved'
    } finally {
      loading.value = false
    }
  }

  function serialize(): string {
    // 上传中的图片（本地 blob 预览）不落库，上传完成替换为正式 URL 后再保存
    const persisted = elements.value.filter((el) => !el.src?.startsWith('blob:'))
    const doc: CanvasDoc = { version: 1, elements: persisted, viewport: viewport.value }
    return JSON.stringify(doc)
  }

  /** 封面：最上层的一张已完成图片 */
  function coverUrl(): string | null {
    for (let i = elements.value.length - 1; i >= 0; i--) {
      const el = elements.value[i]
      if (el.type === 'image' && el.src && !el.meta?.status) return el.src
    }
    return null
  }

  function getSavePayload() {
    if (!projectId.value || saveState.value === 'saved') return null
    return { projectId: projectId.value, canvasData: serialize(), elementCount: elements.value.length, thumbnail: coverUrl() }
  }

  function clearSaveTimer() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
  }

  function markDirty() {
    saveState.value = 'dirty'
    clearSaveTimer()
    saveTimer = setTimeout(() => { saveTimer = null; void flushSave() }, AUTOSAVE_DELAY)
  }

  async function flushSave(): Promise<void> {
    clearSaveTimer()
    if (savingPromise) await savingPromise
    const payload = getSavePayload()
    if (!payload) return
    saveState.value = 'saving'
    savingPromise = designApi.updateProject(payload.projectId, {
      canvasData: payload.canvasData,
      elementCount: payload.elementCount,
      thumbnail: payload.thumbnail,
    }).then(() => {
      // 保存期间又有新修改时保持 dirty，由下一轮定时器继续保存
      if (saveState.value === 'saving') saveState.value = 'saved'
    }).catch(() => {
      saveState.value = 'error'
    }).finally(() => { savingPromise = null })
    await savingPromise
  }

  async function rename(name: string) {
    const trimmed = name.trim()
    if (!projectId.value || !trimmed || trimmed === projectName.value) return
    await designApi.updateProject(projectId.value, { name: trimmed })
    projectName.value = trimmed
  }

  async function saveSettings(patch: Partial<DesignProjectSettings>) {
    settings.value = { ...settings.value, ...patch }
    if (projectId.value) await designApi.updateProject(projectId.value, { settings: settings.value }).catch(() => {})
  }

  function setViewport(v: Viewport) {
    viewport.value = v
    markDirty()
  }

  // ── 撤销 / 重做 ──

  function checkpoint() {
    past.value = [...past.value.slice(-(HISTORY_LIMIT - 1)), JSON.stringify(elements.value)]
    future.value = []
  }

  function restore(snapshot: string) {
    elements.value = JSON.parse(snapshot)
    const ids = new Set(elements.value.map((e) => e.id))
    selectedIds.value = selectedIds.value.filter((id) => ids.has(id))
    markDirty()
  }

  function undo() {
    const snapshot = past.value[past.value.length - 1]
    if (!snapshot) return
    future.value = [...future.value, JSON.stringify(elements.value)]
    past.value = past.value.slice(0, -1)
    restore(snapshot)
  }

  function redo() {
    const snapshot = future.value[future.value.length - 1]
    if (!snapshot) return
    past.value = [...past.value, JSON.stringify(elements.value)]
    future.value = future.value.slice(0, -1)
    restore(snapshot)
  }

  // ── 元素增删改 ──

  function addElements(list: CanvasElement[], options: { select?: boolean; record?: boolean } = {}) {
    if (list.length === 0) return
    if (options.record !== false) checkpoint()
    elements.value = [...elements.value, ...list]
    if (options.select !== false) selectedIds.value = list.map((e) => e.id)
    markDirty()
  }

  /** 原地修改；需要进入撤销栈时调用方先 checkpoint() */
  function updateElement(id: string, patch: Partial<CanvasElement>) {
    const el = byId.value.get(id)
    if (!el) return
    Object.assign(el, patch)
    markDirty()
  }

  function updateMeta(id: string, patch: CanvasElement['meta']) {
    const el = byId.value.get(id)
    if (!el) return
    el.meta = { ...el.meta, ...patch }
    markDirty()
  }

  function removeElements(ids: string[]) {
    const set = new Set(ids)
    if (!elements.value.some((e) => set.has(e.id))) return
    checkpoint()
    elements.value = elements.value.filter((e) => !set.has(e.id))
    selectedIds.value = selectedIds.value.filter((id) => !set.has(id))
    if (editingTextId.value && set.has(editingTextId.value)) editingTextId.value = null
    markDirty()
  }

  function removeSelected() {
    removeElements(selectedElements.value.filter((e) => !e.locked).map((e) => e.id))
  }

  // ── 选中 ──

  /** 选中时把同组成员一并带上 */
  function withGroups(ids: string[]): string[] {
    const groups = new Set(ids.map((id) => byId.value.get(id)?.groupId).filter(Boolean))
    if (groups.size === 0) return ids
    const extra = elements.value.filter((e) => e.groupId && groups.has(e.groupId)).map((e) => e.id)
    return [...new Set([...ids, ...extra])]
  }

  function select(ids: string[], additive = false) {
    const next = withGroups(ids)
    if (!additive) { selectedIds.value = next; return }
    const current = new Set(selectedIds.value)
    const allSelected = next.every((id) => current.has(id))
    if (allSelected) next.forEach((id) => current.delete(id))
    else next.forEach((id) => current.add(id))
    selectedIds.value = [...current]
  }

  function clearSelection() {
    selectedIds.value = []
  }

  function selectAll() {
    selectedIds.value = elements.value.filter((e) => !e.hidden && !e.locked).map((e) => e.id)
  }

  // ── 层级 / 编组 / 对齐 ──

  function reorder(mode: 'front' | 'back' | 'forward' | 'backward') {
    const set = new Set(selectedIds.value)
    if (set.size === 0) return
    checkpoint()
    const list = [...elements.value]
    if (mode === 'front' || mode === 'back') {
      const picked = list.filter((e) => set.has(e.id))
      const rest = list.filter((e) => !set.has(e.id))
      elements.value = mode === 'front' ? [...rest, ...picked] : [...picked, ...rest]
    } else if (mode === 'forward') {
      for (let i = list.length - 2; i >= 0; i--) {
        if (set.has(list[i].id) && !set.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]]
      }
      elements.value = list
    } else {
      for (let i = 1; i < list.length; i++) {
        if (set.has(list[i].id) && !set.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]]
      }
      elements.value = list
    }
    markDirty()
  }

  /** 图层面板拖拽：把 id 移到 targetIndex（数组下标） */
  function moveToIndex(id: string, targetIndex: number) {
    const from = elements.value.findIndex((e) => e.id === id)
    if (from < 0 || from === targetIndex) return
    checkpoint()
    const list = [...elements.value]
    const [item] = list.splice(from, 1)
    list.splice(Math.max(0, Math.min(list.length, targetIndex)), 0, item)
    elements.value = list
    markDirty()
  }

  function group() {
    if (selectedElements.value.length < 2) return
    checkpoint()
    const groupId = uid('grp')
    selectedElements.value.forEach((e) => { e.groupId = groupId })
    markDirty()
  }

  function ungroup() {
    if (!selectedElements.value.some((e) => e.groupId)) return
    checkpoint()
    selectedElements.value.forEach((e) => { delete e.groupId })
    markDirty()
  }

  function align(mode: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
    const list = selectedElements.value.filter((e) => !e.locked)
    const box = unionBounds(list.map(elementBounds))
    if (!box || list.length < 2) return
    checkpoint()
    for (const el of list) {
      const b = elementBounds(el)
      const dx = mode === 'left' ? box.x - b.x
        : mode === 'right' ? box.x + box.width - (b.x + b.width)
          : mode === 'hcenter' ? box.x + box.width / 2 - (b.x + b.width / 2) : 0
      const dy = mode === 'top' ? box.y - b.y
        : mode === 'bottom' ? box.y + box.height - (b.y + b.height)
          : mode === 'vcenter' ? box.y + box.height / 2 - (b.y + b.height / 2) : 0
      el.x += dx
      el.y += dy
    }
    markDirty()
  }

  function distribute(axis: 'x' | 'y') {
    const list = selectedElements.value.filter((e) => !e.locked)
    if (list.length < 3) return
    checkpoint()
    const sized = list.map((el) => ({ el, b: elementBounds(el) }))
      .sort((a, b) => (axis === 'x' ? a.b.x - b.b.x : a.b.y - b.b.y))
    const first = sized[0].b
    const last = sized[sized.length - 1].b
    const total = sized.reduce((sum, s) => sum + (axis === 'x' ? s.b.width : s.b.height), 0)
    const span = axis === 'x' ? last.x + last.width - first.x : last.y + last.height - first.y
    const gap = (span - total) / (sized.length - 1)
    let cursor = axis === 'x' ? first.x : first.y
    for (const { el, b } of sized) {
      if (axis === 'x') { el.x += cursor - b.x; cursor += b.width + gap } else { el.y += cursor - b.y; cursor += b.height + gap }
    }
    markDirty()
  }

  function toggleLock(ids = selectedIds.value) {
    const list = ids.map((id) => byId.value.get(id)).filter(Boolean) as CanvasElement[]
    if (list.length === 0) return
    checkpoint()
    const lock = !list.every((e) => e.locked)
    list.forEach((e) => { e.locked = lock })
    markDirty()
  }

  function toggleHidden(ids = selectedIds.value) {
    const list = ids.map((id) => byId.value.get(id)).filter(Boolean) as CanvasElement[]
    if (list.length === 0) return
    checkpoint()
    const hide = !list.every((e) => e.hidden)
    list.forEach((e) => { e.hidden = hide })
    if (hide) selectedIds.value = selectedIds.value.filter((id) => !list.some((e) => e.id === id))
    markDirty()
  }

  // ── 复制粘贴 ──

  let clipboard: CanvasElement[] = []

  function cloneWithNewIds(list: CanvasElement[], offset: number): CanvasElement[] {
    const groupMap = new Map<string, string>()
    return cloneElements(list).map((e) => {
      const copy: CanvasElement = { ...e, id: uid(), x: e.x + offset, y: e.y + offset, locked: false }
      if (e.groupId) {
        if (!groupMap.has(e.groupId)) groupMap.set(e.groupId, uid('grp'))
        copy.groupId = groupMap.get(e.groupId)
      }
      // 生成中的占位卡不可复制出第二个轮询者
      if (copy.meta?.status === 'pending') copy.meta = { ...copy.meta, status: 'failed', error: '复制的占位卡不会继续生成', taskId: undefined }
      return copy
    })
  }

  function copySelected() {
    clipboard = cloneElements(selectedElements.value)
    return clipboard.length
  }

  function cutSelected() {
    copySelected()
    removeSelected()
  }

  function paste() {
    if (clipboard.length === 0) return false
    const copies = cloneWithNewIds(clipboard, 24)
    clipboard = cloneElements(copies)
    addElements(copies)
    return true
  }

  function duplicateSelected() {
    if (selectedElements.value.length === 0) return
    addElements(cloneWithNewIds(selectedElements.value, 24))
  }

  return {
    projectId, projectName, settings, loading,
    elements, selectedIds, viewport, tool, editingTextId, saveState,
    byId, selectedElements, selectedImages, canUndo, canRedo,
    load, serialize, getSavePayload, markDirty, flushSave, rename, saveSettings, setViewport,
    checkpoint, undo, redo,
    addElements, updateElement, updateMeta, removeElements, removeSelected,
    select, clearSelection, selectAll,
    reorder, moveToIndex, group, ungroup, align, distribute, toggleLock, toggleHidden,
    copySelected, cutSelected, paste, duplicateSelected,
  }
})
