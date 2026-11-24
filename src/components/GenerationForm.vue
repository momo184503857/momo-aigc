<script setup lang="ts">
import { pointsBilling } from '@/services/billingMode'
import { useGenerationModelOptions } from '@/composables/useGenerationModelOptions'
import { useGenerationChannel } from '@/composables/useGenerationChannel'
const generationModels = useGenerationModelOptions()
const { channels: generationChannels, channelKey, missingKeyReason } = useGenerationChannel()
/**
 * GenerationForm - 生图参数表单
 * 生图参数表单，接入 Web API
 */
import { ref, computed, onUnmounted } from 'vue'
import { Image, Library, TriangleAlert } from '@lucide/vue'
import { useServerStatusStore } from '@/stores/serverStatus'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import type { CatalogModel } from '@/stores/modelCatalog'
import type { PromptLibraryItem } from '@/services/promptLibraryApi'
import { usePromptLibrary } from '@/composables/usePromptLibrary'
import TemplateSelector from './TemplateSelector.vue'
import { Button } from '@/components/design-system/primitives/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/design-system/primitives/alert'
import { Slider } from '@/components/design-system/primitives/slider'
import PromptMentionEditor from '@/components/PromptMentionEditor.vue'
import { DsUpload, DsReferenceImage, DsComposer, DsComposerSection, DsParameterPanel, DsTextPicker, UiImagePreview } from '@/components/design-system'
import {
  DEFAULT_SUNBURST_COMPLEXITY, DEFAULT_SUNBURST_QUALITY, SUNBURST_COMPLEXITIES, SUNBURST_MODEL, SUNBURST_QUALITIES,
  type SunburstComplexity, type SunburstOptions, type SunburstQuality,
} from '../../server/src/providers/sunburstOptions'

const emit = defineEmits<{
  (e: 'generate', params: {
    logicalModelId: number
    prompt: string
    resolution: string
    aspectRatio: string
    count: number
    refImages?: Array<{ url?: string; file?: File }>
    promptSegments?: Record<string, string>
    negativePrompt?: string
    channelKeyRef?: string
  } & SunburstOptions): void
}>()

const serverStatus = useServerStatusStore()
const modelCatalog = useModelCatalogStore()

const selectedModelId = ref(0)
const prompt = ref('')
const resolution = ref('')
const aspectRatio = ref('')
const count = ref(1)
const quality = ref<SunburstQuality>(DEFAULT_SUNBURST_QUALITY)
const complexity = ref<SunburstComplexity>(DEFAULT_SUNBURST_COMPLEXITY)
const levelLabels: Record<SunburstQuality, string> = { low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' }
const showTemplateSelector = ref(false)
const previewVisible = ref(false)
const previewImageUrl = ref('')

// 结构化提示词字段（从提示词库选择结构化提示词时捕获，随任务提交）
const promptSegments = ref<Record<string, string>>({})
const negativePrompt = ref('')

function openPreview(url: string) {
  previewImageUrl.value = url
  previewVisible.value = true
}

// Prompt library selector
const showPromptLibrary = ref(false)
const {
  items: promptLibraryItems,
  loading: promptLibraryLoading,
  keyword: promptLibraryKeyword,
  activeTag: promptLibraryActiveTag,
  onlyFavorites: promptLibraryOnlyFavorites,
  allTags: promptLibraryAllTags,
  displayItems: promptLibraryDisplayItems,
  total: promptLibraryTotal,
  page: promptLibraryPage,
  pageSize: promptLibraryPageSize,
  load: loadPromptLibrary,
  toggleFavorite: togglePromptFavorite,
} = usePromptLibrary({ pageSize: 8 })

function selectLibraryItem(id: string) {
  const item = promptLibraryDisplayItems.value.find(item => item.id === id)
  if (item) selectPromptFromLibrary(item)
}
function favoriteLibraryItem(id: string) {
  const item = promptLibraryDisplayItems.value.find(item => item.id === id)
  if (item) void togglePromptFavorite(item)
}

let promptLibraryTrigger: HTMLElement | null = null
function restorePromptFocus(event: Event) {
  event.preventDefault()
  promptLibraryTrigger?.focus()
}
async function openPromptLibrary() {
  promptLibraryTrigger = document.activeElement as HTMLElement
  showPromptLibrary.value = true
  await loadPromptLibrary()
}

function selectPromptFromLibrary(item: PromptLibraryItem) {
  prompt.value = item.content
  // 捕获结构化字段（如有），随任务提交以便发布作品时快照
  promptSegments.value = item.segments || {}
  negativePrompt.value = ''
  showPromptLibrary.value = false
}

// Reference images: { id, dataUrl, label, sourceUrl? }
// sourceUrl = OSS public URL (for templates), undefined = temp file
interface RefImage {
  id: string
  dataUrl: string
  label: string
  sourceUrl?: string
}

const referenceImages = ref<RefImage[]>([])
const mentionEpoch = ref(0)
const mentionImages = computed(() => referenceImages.value.map((image) => ({
  id: image.id,
  src: image.dataUrl,
  label: image.label,
})))

const draggedIndex = ref<number | null>(null)

const selectedModel = computed<CatalogModel | undefined>(() => modelCatalog.getModel(selectedModelId.value))
const showSunburstOptions = computed(() => selectedModel.value?.logicalCode === SUNBURST_MODEL)

// 目录加载完成后初始化默认模型（目录第一个可用模型）
modelCatalog.ensureLoaded().then(() => {
  if (!selectedModelId.value) {
    const m = modelCatalog.defaultImageModel
    if (m) {
      selectedModelId.value = m.id
      resolution.value = m.capabilities?.resolutions?.[0] ?? ''
      aspectRatio.value = modelCatalog.aspectRatiosFor(m, resolution.value)[0] ?? '1:1'
    }
  }
})

const availableResolutions = computed(() => selectedModel.value?.capabilities?.resolutions || [])

const availableAspectRatios = computed(() => {
  if (!selectedModel.value) return ['1:1']
  return modelCatalog.aspectRatiosFor(selectedModel.value, resolution.value)
})

const maxReferenceImages = computed(() => selectedModel.value?.capabilities?.maxReferenceImages ?? 9)
const maxPromptChars = computed(() => selectedModel.value?.capabilities?.maxPromptChars ?? 32000)
const promptExceeded = computed(() => prompt.value.length > maxPromptChars.value)
const generateButtonLabel = computed(() => {
  const base = count.value > 1 ? `生成图片 · ${count.value} 张` : '生成图片'
  if (selectedModel.value?.logicalCode !== 'minimax-h3') return base
  const unit = modelCatalog.priceFor(selectedModel.value, resolution.value)
  if (unit == null) return base
  const total = Math.round(unit * count.value * 100) / 100
  return `${base} · ¥${total.toFixed(2)}`
})
const promptHint = computed(() => selectedModel.value?.logicalCode === 'minimax-h3'
  ? '有参考图时按图片编辑，@ 对应图1'
  : '输入 @ 选择已上传的参考图。编号与参考图顺序一致。')

const canAddImage = computed(() => referenceImages.value.length < maxReferenceImages.value)
	const canGenerate = computed(() => {
	  if (prompt.value.trim().length === 0 || prompt.value.length > maxPromptChars.value) return false
	  if (!serverStatus.loaded) return false
	  if (!serverStatus.canGenerate) return false
	  if (!selectedModelId.value) return false
	  if (!channelKey.value) return false
	  return true
	})

// Model change: reset resolution/aspect to valid values
function handleModelChange() {
  const model = selectedModel.value
  if (model?.capabilities) {
    if (!model.capabilities.resolutions.includes(resolution.value)) {
      resolution.value = model.capabilities.resolutions[0]
    }
    const ratios = modelCatalog.aspectRatiosFor(model, resolution.value)
    if (!ratios.includes(aspectRatio.value)) {
      aspectRatio.value = ratios[0]
    }
  }
}

// When resolution changes, validate aspect ratio is still valid for new resolution
function handleResolutionChange() {
  const model = selectedModel.value
  if (model) {
    const ratios = modelCatalog.aspectRatiosFor(model, resolution.value)
    if (!ratios.includes(aspectRatio.value)) {
      aspectRatio.value = ratios[0]
    }
  }
}

// Add from file picker
async function handleFiles(files: File[]) {
  for (const file of files) {
    if (!canAddImage.value) break
    const dataUrl = await fileToDataUrl(file)
    referenceImages.value.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, dataUrl, label: file.name })
  }
}

// Delete
function handleRemoveImage(index: number) {
  referenceImages.value.splice(index, 1)
}

// Drag sort
function handleDragStart(index: number) { draggedIndex.value = index }
function handleDragOverItem(index: number) {
  if (draggedIndex.value === null || draggedIndex.value === index) return
  const items = [...referenceImages.value]
  const [moved] = items.splice(draggedIndex.value, 1)
  items.splice(index, 0, moved)
  referenceImages.value = items
  draggedIndex.value = index
}
function handleDragEnd() { draggedIndex.value = null }

// Template selection
function handleTemplateSelect(templates: Array<{ name: string; url: string; previewUrl?: string }>) {
  for (const t of templates) {
    if (!canAddImage.value) break
    referenceImages.value.push({
      id: `tmpl-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      dataUrl: t.previewUrl || t.url,
      label: t.name || '模板图',
      sourceUrl: t.url,
    })
  }
}

// File → dataUrl
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// Drag-and-drop
const isDragOver = ref(false)
function handleDrop(e: DragEvent) {
  e.preventDefault()
  isDragOver.value = false
  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
    for (const file of Array.from(e.dataTransfer.files)) {
      if (!canAddImage.value) break
      if (file.type.startsWith('image/')) {
        fileToDataUrl(file).then((dataUrl) => {
          referenceImages.value.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            dataUrl,
            label: file.name,
          })
        })
      }
    }
    return
  }
  const text = e.dataTransfer?.getData('text/plain')
  if (text?.startsWith('data:image/')) {
    if (!canAddImage.value) return
    referenceImages.value.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      dataUrl: text,
      label: `图片${referenceImages.value.length + 1}`,
    })
    return
  }
  // Handle regular URL dragged from task list or browser
  // （/api/files/ 前缀 = direct 存储模式的任务结果站内地址，后端 resolveUpstreamImageUrls 原生支持）
  if (text?.startsWith('http://') || text?.startsWith('https://') || text?.startsWith('/api/files/')) {
    if (!canAddImage.value) return
    referenceImages.value.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      dataUrl: text,
      label: `参考图${referenceImages.value.length + 1}`,
      sourceUrl: text,
    })
  }
}
function handleDragOver(e: DragEvent) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' }
function handleDragEnter() { isDragOver.value = true }
function handleDragLeave(e: DragEvent) {
  const target = e.currentTarget as HTMLElement
  const related = e.relatedTarget as HTMLElement | null
  if (!related || !target.contains(related)) isDragOver.value = false
}

// 固定两秒防连点，不等待上传、请求或后台生成完成。
const generateLocked = ref(false)
const blockingHint = computed(() => {
  if (generateLocked.value) return '请稍候再提交'
  if (!serverStatus.loaded) return '正在检查服务状态…'
  if (!serverStatus.canGenerate) return '暂无可用模型，请联系管理员配置渠道与模型'
  if (!generationChannels.value.length) return missingKeyReason.value
  if (!selectedModelId.value) return '请选择生成模型'
  if (!prompt.value.trim()) return '请输入画面描述'
  if (prompt.value.length > maxPromptChars.value) return `画面描述不能超过 ${maxPromptChars.value} 字`
  return ''
})
let generateUnlockTimer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(generateUnlockTimer))

// Generate
function handleGenerate() {
  if (!canGenerate.value || generateLocked.value) return

  // Build ordered ref list to preserve user's drag-and-drop order
  const refImages = referenceImages.value.map((r) => {
    if (r.sourceUrl) return { url: r.sourceUrl }
    return { file: dataUrlToFile(r.dataUrl, r.label) }
  })

  generateLocked.value = true
  generateUnlockTimer = setTimeout(() => { generateLocked.value = false }, 2000)

  emit('generate', {
    logicalModelId: selectedModelId.value,
    prompt: prompt.value.trim(),
    resolution: resolution.value,
    aspectRatio: aspectRatio.value,
    count: count.value,
    refImages,
    promptSegments: promptSegments.value,
    negativePrompt: negativePrompt.value,
    channelKeyRef: channelKey.value,
    ...(showSunburstOptions.value ? { quality: quality.value, complexity: complexity.value } : {}),
  })
}

function dataUrlToFile(dataUrl: string, filename: string): File {
  const arr = dataUrl.split(',')
  const mime = arr[0].match(/:(.*?);/)![1]
  const bstr = atob(arr[1])
  const n = bstr.length
  const u8arr = new Uint8Array(n)
  for (let i = 0; i < n; i++) u8arr[i] = bstr.charCodeAt(i)
  return new File([u8arr], filename, { type: mime })
}

// External setParams
async function setParams(params: {
  logicalModelId?: number | null
  modelId: string
  prompt: string
  resolution: string
  aspectRatio: string
  referenceImages?: { dataUrl: string; sourceUrl?: string }[]
  promptSegments?: Record<string, string>
  negativePrompt?: string
} & SunburstOptions) {
  await modelCatalog.ensureLoaded()
  // 旧参数携带模型名字符串：按名反查渠道模型（兼容历史任务「重新生成」）
  const cm = modelCatalog.getModel(params.logicalModelId) ?? modelCatalog.getModelByName(params.modelId)
  if (cm?.capabilities) {
    selectedModelId.value = cm.id
    resolution.value = cm.capabilities.resolutions.includes(params.resolution)
      ? params.resolution
      : (cm.capabilities.resolutions[0] ?? params.resolution)
    const ratios = modelCatalog.aspectRatiosFor(cm, resolution.value)
    aspectRatio.value = ratios.includes(params.aspectRatio) ? params.aspectRatio : (ratios[0] ?? params.aspectRatio)
    if (cm.logicalCode === SUNBURST_MODEL) {
      quality.value = params.quality ?? DEFAULT_SUNBURST_QUALITY
      complexity.value = params.complexity ?? DEFAULT_SUNBURST_COMPLEXITY
    }
  }
  referenceImages.value = (params.referenceImages || [])
    .slice(0, maxReferenceImages.value)
    .map((img, i) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}-${i}`,
      dataUrl: img.dataUrl,
      label: `参考图${i + 1}`,
      sourceUrl: img.sourceUrl,
    }))
  prompt.value = params.prompt
  promptSegments.value = { ...(params.promptSegments || {}) }
  negativePrompt.value = params.negativePrompt || ''
  mentionEpoch.value += 1
}

defineExpose({ setParams })
</script>

<template>
  <DsComposer title="自由生图" description="用参考图和一段描述，生成任意画面">
      <Alert v-if="serverStatus.loaded && !serverStatus.canGenerate" variant="warning"><TriangleAlert /><AlertTitle>暂无可用模型（渠道未配置或已停用），请联系管理员配置渠道与模型</AlertTitle></Alert>
      <DsComposerSection title="参考图片" optional :hint="`可拖入图片、拖拽排序，最多 ${maxReferenceImages} 张`" :meta="referenceImages.length ? `${referenceImages.length} / ${maxReferenceImages}` : undefined">
        <template #actions><Button size="sm" variant="ghost" :disabled="!canAddImage" @click="showTemplateSelector = true"><Image />从模板库选择</Button></template>
        <div class="ds-reference-list" :data-drag-over="isDragOver" @dragover="handleDragOver" @dragenter="handleDragEnter" @dragleave="handleDragLeave" @drop="handleDrop">
          <DsReferenceImage v-for="(img,index) in referenceImages" :key="img.id" :src="img.dataUrl" :label="img.label" :dragging="draggedIndex === index" draggable="true" @dragstart="handleDragStart(index)" @dragover.prevent="handleDragOverItem(index)" @dragend="handleDragEnd" @preview="openPreview(img.dataUrl)" @remove="handleRemoveImage(index)" />
          <DsUpload v-if="canAddImage" variant="tile" label="添加参考图" hint="点击或拖入" accept="image/png,image/jpeg,image/webp,image/gif" @select="handleFiles" />
        </div>
      </DsComposerSection>
      <DsComposerSection title="画面描述" class="ds-prompt-section" :hint="promptHint">
        <template #actions><Button size="sm" variant="ghost" @click="openPromptLibrary"><Library />从提示词库选择</Button></template>
        <PromptMentionEditor :key="mentionEpoch" id="free-gen-prompt" v-model="prompt" :images="mentionImages" :invalid="promptExceeded" aria-label="画面描述" aria-describedby="prompt-count" placeholder="描述你想要生成的图片，比如：浅灰背景，模特侧身站立，自然光">
          <template #footer><div id="prompt-count" class="ds-caption"><span v-if="promptExceeded" class="ds-error">超出字数限制 · </span>{{ prompt.length }}/{{ maxPromptChars }}</div></template>
        </PromptMentionEditor>
      </DsComposerSection>
    <template #footer>
    <DsParameterPanel
      :label="generateButtonLabel"
      :disabled="!canGenerate || generateLocked"
      :reason="blockingHint"
      @submit="handleGenerate"
      v-model:model-id="selectedModelId"
      :models="generationModels"
      :channels="generationChannels"
      :show-channels="!pointsBilling"
      :missing-key-reason="missingKeyReason"
      v-model:channel-key="channelKey"
      :models-loading="!modelCatalog.loaded"
      v-model:aspect-ratio="aspectRatio"
      :aspect-ratios="availableAspectRatios"
      v-model:count="count"
      v-model:resolution="resolution"
      :resolutions="availableResolutions"
      @model-change="handleModelChange"
      @resolution-change="handleResolutionChange"
    >
      <template v-if="showSunburstOptions" #settings>
        <div class="grid grid-cols-1 gap-x-4 px-2 sm:grid-cols-2">
          <div class="min-w-0">
            <div class="flex items-center justify-between gap-2 text-sm">
              <span>画质</span><span class="text-muted-foreground">{{ levelLabels[quality] }}</span>
            </div>
            <Slider
              thumb-label="画质" :thumb-value-text="levelLabels[quality]" class="min-h-11"
              :min="0" :max="SUNBURST_QUALITIES.length - 1" :step="1" :model-value="[SUNBURST_QUALITIES.indexOf(quality)]"
              @update:model-value="quality = SUNBURST_QUALITIES[$event?.[0] ?? -1] ?? quality"
            />
          </div>
          <div class="min-w-0">
            <div class="flex items-center justify-between gap-2 text-sm">
              <span>复杂度</span><span class="text-muted-foreground">{{ levelLabels[complexity] }}</span>
            </div>
            <Slider
              thumb-label="复杂度" :thumb-value-text="levelLabels[complexity]" class="min-h-11"
              :min="0" :max="SUNBURST_COMPLEXITIES.length - 1" :step="1" :model-value="[SUNBURST_COMPLEXITIES.indexOf(complexity)]"
              @update:model-value="complexity = SUNBURST_COMPLEXITIES[$event?.[0] ?? -1] ?? complexity"
            />
          </div>
        </div>
      </template>
    </DsParameterPanel>
    </template>
      <!-- Template Selector Dialog -->
      <TemplateSelector
        v-model:visible="showTemplateSelector"
        @select="handleTemplateSelect"
      />

      <!-- Image Preview Lightbox -->
      <UiImagePreview v-model="previewVisible" :url="previewImageUrl" />

      <DsTextPicker
        v-model:open="showPromptLibrary"
        v-model:keyword="promptLibraryKeyword"
        v-model:only-favorites="promptLibraryOnlyFavorites"
        v-model:active-tag="promptLibraryActiveTag"
        v-model:page="promptLibraryPage"
        title="选择提示词"
        search-placeholder="搜索提示词标题和正文"
        empty-text="提示词库为空，请先在提示词库页面添加"
        :items="promptLibraryDisplayItems.map(item => ({ id: item.id, title: item.name, content: item.content, tags: item.tags, starred: item.is_starred }))"
        :tags="promptLibraryAllTags"
        :loading="promptLibraryLoading"
        :empty="promptLibraryItems.length === 0"
        :total="promptLibraryTotal"
        :page-size="promptLibraryPageSize"
        @select="selectLibraryItem"
        @favorite="favoriteLibraryItem"
        @close-auto-focus="restorePromptFocus"
      />

  </DsComposer>
</template>
