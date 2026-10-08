<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Check, CloudOff, Download, LoaderCircle, PanelRightClose, PanelRightOpen, Sparkles } from '@lucide/vue'
import {
  Button, DsFileInput, Input, ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from '@/components/design-system'
import { useUiFeedback } from '@/composables/useUiFeedback'
import CanvasStage from '../canvas/CanvasStage.vue'
import { downloadBlob, exportSelection, fetchImageBlob, renderRegion } from '../canvas/exportImage'
import ContextToolbar from '../components/ContextToolbar.vue'
import EditBar from '../components/EditBar.vue'
import ImageTools from '../components/ImageTools.vue'
import LayersPanel from '../components/LayersPanel.vue'
import LeftToolbar from '../components/LeftToolbar.vue'
import Minimap from '../components/Minimap.vue'
import ShortcutsDialog from '../components/ShortcutsDialog.vue'
import AgentPanel from '../components/AgentPanel.vue'
import ZoomControls from '../components/ZoomControls.vue'
import { useCanvasShortcuts } from '../composables/useCanvasShortcuts'
import { useImageModelParams } from '../composables/useImageModelParams'
import { resumePendingTasks, retryPlaceholder, startCanvasGeneration } from '../services/generationRunner'
import { importImageFiles } from '../services/imageImport'
import * as editOps from '../services/editOps'
import { useDesignAgentStore } from '../stores/designAgentStore'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import { useDesignEditStore, type EditMode } from '../stores/designEditStore'
import { elementBounds, findFreeSlots, unionBounds } from '../utils/geometry'
import { agentApi } from '../services/agentApi'
import { ensureImageHost } from '../utils/imageSource'
import { CONTENT } from '../canvas/contentColors'

defineOptions({ name: 'DesignEditor' })

const route = useRoute()
const router = useRouter()
const store = useDesignCanvasStore()
const agent = useDesignAgentStore()
const edit = useDesignEditStore()
const feedback = useUiFeedback()
const params = useImageModelParams()

const stageApi = ref<InstanceType<typeof CanvasStage> | null>(null)
const canvasArea = ref<HTMLDivElement | null>(null)
const fileInput = ref<{ click(): void } | null>(null)
const layersOpen = ref(false)
const sideOpen = ref(true)
const loadFailed = ref(false)
const dragOver = ref(false)
const canvasWidth = ref(800)
const canvasHeight = ref(600)
const minimapOpen = ref(false)
const shortcutsOpen = ref(false)

// ── 加载 ──

async function loadProject(id: number) {
  loadFailed.value = false
  try {
    await Promise.all([ensureImageHost(), store.load(id)])
    resumePendingTasks()
    await nextTick()
    if (store.elements.length > 0 && store.viewport.x === 0 && store.viewport.y === 0 && store.viewport.scale === 1) stageApi.value?.fitTo()
  } catch {
    loadFailed.value = true
  }
}

watch(() => Number(route.params.projectId), async (id, oldId) => {
  if (!id || id === oldId) return
  if (oldId) await store.flushSave()
  await loadProject(id)
}, { immediate: true })

// ── 标题 ──

const nameDraft = ref('')
watch(() => store.projectName, (v) => { nameDraft.value = v }, { immediate: true })

async function commitName() {
  const name = nameDraft.value.trim()
  if (!name) { nameDraft.value = store.projectName; return }
  try { await store.rename(name) } catch (err) { feedback.error(err, '重命名失败'); nameDraft.value = store.projectName }
}

const saveLabel = computed(() => ({
  saved: '已保存', dirty: '未保存', saving: '保存中…', error: '保存失败',
}[store.saveState]))

// ── 选中浮动工具条位置（屏幕坐标） ──

const selectionAnchor = computed(() => {
  if (store.tool !== 'select' || store.editingTextId || edit.mode) return null
  const list = store.selectedElements.filter((e) => !e.hidden)
  const box = unionBounds(list.map(elementBounds))
  if (!box) return null
  const { x, y, scale } = store.viewport
  return { x: box.x * scale + x, y: box.y * scale + y, width: box.width * scale, height: box.height * scale }
})

function measureCanvas() {
  canvasWidth.value = canvasArea.value?.clientWidth ?? 800
  canvasHeight.value = canvasArea.value?.clientHeight ?? 600
}

// ── 生图 ──

function fallbackAnchor() {
  const c = stageApi.value?.viewportCenter() ?? { x: 0, y: 0 }
  return { x: c.x - 300, y: c.y - 256, width: 0, height: 0 }
}

const generating = ref(0)

async function onGenerate(payload: { text: string; count: number; refIds: string[] }) {
  const model = params.model.value
  if (!model) { feedback.warning('暂无可用的生图模型'); return }
  const refs = payload.refIds.map((id) => store.byId.get(id)).filter((e) => e?.src) as Array<{ src: string }>
  const anchorEls = payload.refIds.map((id) => store.byId.get(id)).filter(Boolean)
  const anchor = unionBounds(anchorEls.map((e) => elementBounds(e!))) ?? undefined
  generating.value++
  try {
    const handle = startCanvasGeneration({
      prompt: payload.text,
      userPrompt: payload.text,
      logicalModelId: model.id,
      aspectRatio: params.aspectRatio.value,
      resolution: params.resolution.value,
      count: payload.count,
      refUrls: refs.map((r) => r.src),
      anchor,
      label: payload.text.slice(0, 16),
    }, fallbackAnchor())
    stageApi.value?.revealBounds(handle.bounds)
    const submitError = await handle.submitted
    if (submitError) feedback.error(submitError)
  } finally {
    generating.value--
  }
}

async function onRetry(id: string) {
  const result = await retryPlaceholder(id)
  if (result?.status === 'failed' && result.error) feedback.error(result.error)
}

// ── 上传 / 粘贴 / 拖放 ──

function dropPoint(evt?: { clientX: number; clientY: number }) {
  if (evt && stageApi.value) return stageApi.value.screenToWorld(evt.clientX, evt.clientY)
  return stageApi.value?.viewportCenter() ?? { x: 0, y: 0 }
}

function onFilesPicked(evt: Event) {
  const input = evt.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  void importImageFiles(files, dropPoint(), (msg) => feedback.error(msg))
}

function onDrop(evt: DragEvent) {
  dragOver.value = false
  const files = [...(evt.dataTransfer?.files ?? [])]
  if (files.length) void importImageFiles(files, dropPoint(evt), (msg) => feedback.error(msg))
}

function onDragOver(evt: DragEvent) {
  if (!evt.dataTransfer?.types.includes('Files')) return
  evt.preventDefault()
  dragOver.value = true
}

function onPaste(evt: ClipboardEvent) {
  const target = evt.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
  const files = [...(evt.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
  evt.preventDefault()
  if (files.length) void importImageFiles(files, dropPoint(), (msg) => feedback.error(msg))
  else store.paste()
}

// ── 导出 / 下载 ──

async function exportCurrent() {
  try {
    const selected = store.selectedElements.filter((e) => !e.hidden)
    let blob: Blob
    if (selected.length) {
      blob = await exportSelection(store.elements, selected)
    } else {
      const box = unionBounds(store.elements.filter((e) => !e.hidden).map(elementBounds))
      if (!box) { feedback.info('画布还是空的'); return }
      blob = await renderRegion(store.elements, box)
    }
    downloadBlob(blob, `${store.projectName || '设计'}.png`)
  } catch (err) {
    feedback.error(err, '导出失败')
  }
}

async function downloadSelectedImage() {
  const el = store.selectedImages[0]
  if (!el?.src) return
  try {
    const blob = await fetchImageBlob(el.src)
    const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    downloadBlob(blob, `${el.name || '图片'}.${ext}`)
  } catch (err) {
    feedback.error(err, '下载失败')
  }
}

function focusComposer() {
  sideOpen.value = true
  nextTick(() => document.querySelector<HTMLTextAreaElement>('.design-editor__side textarea')?.focus())
}

function focusElement(id: string) {
  focusElements([id])
}

function focusElements(ids: string[]) {
  const existing = ids.filter((id) => store.byId.get(id))
  if (existing.length === 0) { feedback.info('该图片已从画布删除'); return }
  store.select(existing)
  stageApi.value?.fitTo(existing, 160)
}

// Agent 执行动作时需要的画布能力（排版锚点、视野、比例、文字颜色、生图默认参数）
agent.setBridge({
  fallbackAnchor,
  reveal: (bounds) => stageApi.value?.revealBounds(bounds),
  bestRatio: (w, h) => params.bestRatio(w, h),
  imageDefaults: () => ({
    logicalModelId: params.model.value?.id,
    resolution: params.resolution.value,
    aspectRatio: params.aspectRatio.value,
  }),
  textColor: () => stageApi.value?.palette.foreground ?? CONTENT.ink,
})

// ── 图片 AI 编辑 ──

function editContext(): editOps.EditContext {
  const model = params.model.value
  if (!model) throw new Error('暂无可用的生图模型')
  return {
    logicalModelId: model.id,
    resolution: params.resolution.value,
    nearestRatio: (w, h) => params.nearestRatio(w, h),
    bestRatio: (w, h, r) => params.bestRatio(w, h, r),
    fallbackAnchor,
    reveal: (bounds) => stageApi.value?.revealBounds(bounds),
  }
}

async function runEdit(task: () => Promise<string | null | void>) {
  try {
    const error = await task()
    if (error) feedback.error(error)
  } catch (err) {
    feedback.error(editOps.editErrorMessage(err))
  }
}

function currentImage() {
  return store.selectedImages.length === 1 ? store.selectedImages[0] : null
}

function onUpscale(resolution: string) {
  const el = currentImage()
  if (el) void runEdit(() => editOps.upscale(el, editContext(), resolution))
}

function onRemoveBg() {
  const el = currentImage()
  if (el) void runEdit(() => editOps.removeBackground(el, editContext()))
}

function onMockup(kind: editOps.MockupKind) {
  const el = currentImage()
  if (el) void runEdit(() => editOps.mockup(el, editContext(), kind))
}

function startSession(mode: EditMode) {
  const el = currentImage()
  if (!el) return
  if (Math.abs(el.rotation || 0) > 0.5) { feedback.warning('请先把图片旋转角度归零再编辑'); return }
  edit.start(mode, el)
  if (mode === 'text') void recogniseText(el.id, el.src!)
}

/** 编辑文字：先识图得到文字块；识别失败仍可手动填写 */
async function recogniseText(targetId: string, src: string) {
  edit.analyzing = true
  try {
    const result = await agentApi.analyze(src, store.settings.textModelId)
    if (edit.targetId !== targetId || edit.mode !== 'text') return
    edit.textBlocks = result.texts.map((t) => ({ text: t.text, next: t.text, bbox: t.bbox }))
    if (!result.texts.length) edit.analyzeError = '没有识别到文字'
  } catch (err) {
    if (edit.targetId === targetId) edit.analyzeError = editOps.editErrorMessage(err)
  } finally {
    if (edit.targetId === targetId) edit.analyzing = false
  }
}

const splitting = ref(false)

async function onSplitLayers() {
  const el = currentImage()
  if (!el || splitting.value) return
  if (Math.abs(el.rotation || 0) > 0.5) { feedback.warning('请先把图片旋转角度归零再编辑'); return }
  splitting.value = true
  feedback.info('正在识别画面中的文字与主体…')
  try {
    const ctx = editContext()
    const analysis = await agentApi.analyze(el.src!, store.settings.textModelId)
    const [at] = findFreeSlots(store.elements, elementBounds(el), { width: el.width, height: el.height }, 1)
    const error = await editOps.splitLayers(el, ctx, analysis, at)
    if (error) feedback.error(error)
    else feedback.success(`已拆分：背景${analysis.subject ? '、主体' : ''}与 ${analysis.texts.length} 段文字`)
  } catch (err) {
    feedback.error(editOps.editErrorMessage(err))
  } finally {
    splitting.value = false
  }
}

async function confirmEdit() {
  const el = edit.target
  if (!el || !edit.mode) return
  edit.busy = true
  try {
    const ctx = edit.mode === 'crop' ? null : editContext()
    let error: string | null | void = null
    if (edit.mode === 'crop') await editOps.crop(el, edit.rect!)
    else if (edit.mode === 'expand') error = await editOps.expand(el, ctx!, edit.rect!, edit.instruction.trim())
    else if (edit.mode === 'erase') error = await editOps.erase(el, ctx!, edit.strokes)
    else if (edit.mode === 'mark') error = await editOps.markEdit(el, ctx!, edit.points, edit.instruction)
    else if (edit.mode === 'text') error = await editOps.editText(el, ctx!, edit.textBlocks)
    if (error) { feedback.error(error); edit.busy = false; return }
    edit.cancel()
  } catch (err) {
    edit.busy = false
    feedback.error(editOps.editErrorMessage(err))
  }
}

// 编辑对象被删除 / 撤销掉时结束会话
watch(() => edit.target, (t) => { if (edit.mode && !t) edit.cancel() })

useCanvasShortcuts({
  escape: () => {
    if (!edit.mode || edit.busy) return false
    edit.cancel()
    return true
  },
  zoomIn: () => stageApi.value?.zoomIn(),
  zoomOut: () => stageApi.value?.zoomOut(),
  zoomTo: (s) => stageApi.value?.zoomTo(s),
  fit: () => stageApi.value?.fitTo(),
  fitSelection: () => store.selectedIds.length && stageApi.value?.fitTo(store.selectedIds, 120),
  exportSelection: exportCurrent,
  help: () => { shortcutsOpen.value = true },
})

// ── 离开前保存 ──

function onBeforeUnload() {
  const payload = store.getSavePayload()
  if (!payload) return
  const token = localStorage.getItem('auth_token')
  try {
    void fetch(`/api/design/projects/${payload.projectId}`, {
      method: 'PUT',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ canvasData: payload.canvasData, elementCount: payload.elementCount, thumbnail: payload.thumbnail }),
    })
  } catch { /* 关闭阶段尽力而为 */ }
}

onBeforeRouteLeave(async () => { await store.flushSave() })

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('paste', onPaste)
  window.addEventListener('resize', measureCanvas)
  measureCanvas()
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('resize', measureCanvas)
  agent.setBridge(null)
  void store.flushSave()
})

watch(sideOpen, () => nextTick(measureCanvas))
</script>

<template>
  <div class="design-editor">
    <header class="design-editor__top">
      <Button variant="ghost" size="icon" aria-label="返回项目列表" @click="router.push('/design')"><ArrowLeft /></Button>
      <Input
        v-model="nameDraft"
        class="design-editor__name"
        aria-label="项目名称"
        maxlength="100"
        @blur="commitName"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
        @keydown.stop
      />
      <span class="design-editor__save ds-caption" :data-state="store.saveState">
        <LoaderCircle v-if="store.saveState === 'saving'" class="size-3.5 animate-spin" />
        <CloudOff v-else-if="store.saveState === 'error'" class="size-3.5" />
        <Check v-else-if="store.saveState === 'saved'" class="size-3.5" />
        {{ saveLabel }}
      </span>
      <div class="design-editor__top-actions">
        <Button variant="outline" @click="exportCurrent"><Download />导出</Button>
        <Button variant="ghost" size="icon" :aria-label="sideOpen ? '收起侧栏' : '展开侧栏'" @click="sideOpen = !sideOpen">
          <PanelRightClose v-if="sideOpen" /><PanelRightOpen v-else />
        </Button>
      </div>
    </header>

    <div class="design-editor__body">
      <div
        ref="canvasArea"
        class="design-editor__canvas"
        @dragover="onDragOver"
        @dragleave.self="dragOver = false"
        @drop.prevent="onDrop"
      >
        <ContextMenu>
          <ContextMenuTrigger as-child>
            <div class="design-editor__stage">
              <CanvasStage ref="stageApi" />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent class="min-w-52">
            <template v-if="store.selectedIds.length">
              <ContextMenuItem @select="store.copySelected()">复制<ContextMenuShortcut>Ctrl+C</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="store.cutSelected()">剪切<ContextMenuShortcut>Ctrl+X</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="store.duplicateSelected()">创建副本<ContextMenuShortcut>Ctrl+D</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem @select="store.reorder('front')">置于顶层<ContextMenuShortcut>Ctrl+Shift+]</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="store.reorder('back')">置于底层<ContextMenuShortcut>Ctrl+Shift+[</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem v-if="store.selectedIds.length > 1" @select="store.group()">编组<ContextMenuShortcut>Ctrl+G</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem v-if="store.selectedElements.some((e) => e.groupId)" @select="store.ungroup()">取消编组<ContextMenuShortcut>Ctrl+Shift+G</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="store.toggleLock()">锁定 / 解锁<ContextMenuShortcut>Ctrl+Shift+L</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="exportCurrent">导出 PNG<ContextMenuShortcut>Ctrl+Shift+E</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem variant="destructive" @select="store.removeSelected()">删除<ContextMenuShortcut>Delete</ContextMenuShortcut></ContextMenuItem>
            </template>
            <template v-else>
              <ContextMenuItem @select="store.paste()">粘贴<ContextMenuShortcut>Ctrl+V</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuItem @select="fileInput?.click()">上传图片</ContextMenuItem>
              <ContextMenuItem @select="store.selectAll()">全选<ContextMenuShortcut>Ctrl+A</ContextMenuShortcut></ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem @select="stageApi?.fitTo()">适应画布<ContextMenuShortcut>Shift+1</ContextMenuShortcut></ContextMenuItem>
            </template>
          </ContextMenuContent>
        </ContextMenu>

        <LeftToolbar class="design-editor__left" @upload="fileInput?.click()" />
        <LayersPanel v-if="layersOpen" class="design-editor__layers" @close="layersOpen = false" @focus="focusElement" />
        <ZoomControls
          class="design-editor__zoom"
          :layers-open="layersOpen"
          :minimap-open="minimapOpen"
          @toggle-minimap="minimapOpen = !minimapOpen"
          @shortcuts="shortcutsOpen = true"
          @toggle-layers="layersOpen = !layersOpen"
          @zoom-in="stageApi?.zoomIn()"
          @zoom-out="stageApi?.zoomOut()"
          @zoom-to="stageApi?.zoomTo($event)"
          @fit="stageApi?.fitTo()"
          @fit-selection="stageApi?.fitTo(store.selectedIds, 120)"
        />
        <Minimap v-if="minimapOpen" class="design-editor__minimap" :view-width="canvasWidth" :view-height="canvasHeight" />
        <ContextToolbar
          v-if="selectionAnchor"
          :anchor="selectionAnchor"
          :container-width="canvasWidth"
          @download="downloadSelectedImage"
          @export-png="exportCurrent"
          @retry="onRetry"
          @send-to-chat="focusComposer"
        >
          <template #image-tools>
            <ImageTools
              :resolutions="params.resolutions.value"
              @upscale="onUpscale"
              @remove-bg="onRemoveBg"
              @mockup="onMockup"
              @split-layers="onSplitLayers"
              @session="startSession"
            />
          </template>
        </ContextToolbar>
        <EditBar
          v-if="edit.mode"
          class="design-editor__edit-bar"
          :unit-price="params.unitPrice.value"
          @confirm="confirmEdit"
          @cancel="edit.cancel()"
        />

        <div v-if="!store.loading && store.elements.length === 0 && !loadFailed" class="design-editor__empty">
          <Sparkles class="size-6" />
          <p class="ds-heading">从一句话开始设计</p>
          <p class="ds-caption">在右侧描述你想要的画面，或把图片拖进来、直接粘贴</p>
        </div>
        <div v-if="loadFailed" class="design-editor__empty">
          <p class="ds-heading">项目加载失败</p>
          <Button variant="outline" class="design-editor__retry" @click="loadProject(Number(route.params.projectId))">重试</Button>
        </div>
        <div v-if="dragOver" class="design-editor__drop">松开即可把图片放到画布上</div>
      </div>

      <aside v-show="sideOpen" class="design-editor__side">
        <AgentPanel :generating="generating > 0" @generate="onGenerate" @focus="focusElements" />
      </aside>
    </div>

    <ShortcutsDialog v-model:open="shortcutsOpen" />
    <DsFileInput ref="fileInput" accept="image/*" multiple @change="onFilesPicked" />
  </div>
</template>

<style scoped>
.design-editor {
  display: flex;
  flex-direction: column;
  height: 100svh;
  overflow: hidden;
  background: var(--background);
  color: var(--foreground);
}

.design-editor__top {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 52px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
  background: var(--card);
}

.design-editor__name {
  width: 240px;
  font-weight: 600;
}

.design-editor__save {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.design-editor__save[data-state='error'] { color: var(--destructive); }

.design-editor__top-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.design-editor__body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.design-editor__canvas {
  position: relative;
  flex: 1;
  min-width: 0;
}

.design-editor__stage {
  width: 100%;
  height: 100%;
}

.design-editor__left {
  position: absolute;
  top: 50%;
  left: 12px;
  z-index: 4;
  transform: translateY(-50%);
}

.design-editor__layers {
  position: absolute;
  top: 12px;
  bottom: 72px;
  left: 68px;
  z-index: 4;
}

.design-editor__minimap {
  position: absolute;
  bottom: 64px;
  left: 12px;
  z-index: 4;
}

.design-editor__edit-bar {
  position: absolute;
  bottom: 16px;
  left: 50%;
  z-index: 6;
  transform: translateX(-50%);
}

.design-editor__zoom {
  position: absolute;
  bottom: 12px;
  left: 12px;
  z-index: 4;
}

.design-editor__empty {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  transform: translate(-50%, -50%);
  color: var(--muted-foreground);
  text-align: center;
  pointer-events: none;
}

.design-editor__retry { pointer-events: auto; }

.design-editor__drop {
  position: absolute;
  inset: 12px;
  z-index: 6;
  display: grid;
  place-items: center;
  border: 2px dashed var(--primary);
  border-radius: 18px;
  background: color-mix(in srgb, var(--primary) 6%, transparent);
  color: var(--primary);
  font-weight: 600;
  pointer-events: none;
}

.design-editor__side {
  display: flex;
  flex-direction: column;
  width: 380px;
  flex-shrink: 0;
  gap: 12px;
  padding: 12px;
  border-left: 1px solid var(--border);
  background: var(--card);
}


@media (max-width: 1023px) {
  .design-editor__side {
    position: absolute;
    top: 52px;
    right: 0;
    bottom: 0;
    z-index: 8;
    width: min(380px, 100vw);
    box-shadow: var(--ds-shadow);
  }
}
</style>
