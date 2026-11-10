<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import FieldHint from '@/components/FieldHint.vue'
import VideoPromptBox from '@/components/video/VideoPromptBox.vue'
import type { PromptPart } from '@/components/video/promptParts'
import { DsScrollPage as PageLayout, DsUpload } from '@/components/design-system'
import { Button } from '@/components/design-system/primitives/button'
import { Label } from '@/components/design-system/primitives/label'
import { Switch } from '@/components/design-system/primitives/switch'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/design-system/primitives/select'
import { UiNumberInput } from '@/components/design-system'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { ossApi } from '@/services/ossApi'
import { formatRmbFromCredits } from '@/services/userFacingChannels'
import { randomUUID } from '@/utils/randomId'
import { videoApi, type VideoModelOption, type VideoTask } from '@/services/videoApi'

defineOptions({ name: 'Video' })

interface Asset {
  id: string
  kind: 'image' | 'video'
  url: string
  preview: string
  duration?: number
}

const { success, error, warning } = useUiFeedback()
const models = ref<VideoModelOption[]>([])
const tasks = ref<VideoTask[]>([])
const loading = ref(true)
const submitting = ref(false)
const modelId = ref(0)
const prompt = ref('')
const mode = ref<'image' | 'reference'>('image')
const resolution = ref('')
const ratio = ref('')
const duration = ref(5)
const smartDuration = ref(false)
const audio = ref(true)
const firstFrameUrl = ref('')
const lastFrameUrl = ref('')
const uploading = ref('')
const assets = ref<Asset[]>([])
const promptBox = ref<{ parts: () => PromptPart[] } | null>(null)

const current = computed(() => models.value.find((item) => item.id === modelId.value) ?? null)
const referenceLabel = computed(() => current.value?.family === 'kling' ? '全能参考生视频' : '全模态参考生视频')
const allowsLastFrame = computed(() => current.value?.lastFrame !== false)
const referenceBounds = computed(() => {
  const model = current.value
  if (model && Number.isFinite(model.refVideoMin) && Number.isFinite(model.refVideoMax) && Number.isFinite(model.refVideoTotalMax)) {
    return { eachMin: model.refVideoMin, eachMax: model.refVideoMax, totalMax: model.refVideoTotalMax }
  }
  return model?.family === 'kling'
    ? { eachMin: 3, eachMax: 30, totalMax: 30 }
    : { eachMin: 1, eachMax: 15, totalMax: 15 }
})
const pending = computed(() => tasks.value.some((task) => ['submitted', 'queued', 'in_progress'].includes(task.status)))
const priceText = computed(() => {
  const credits = current.value?.credits?.[resolution.value]
  return typeof credits === 'number' ? formatRmbFromCredits(credits) : '未定价'
})
const labeledAssets = computed(() => {
  const counts = { image: 0, video: 0 }
  return assets.value.map((asset) => {
    counts[asset.kind] += 1
    return { ...asset, label: asset.kind === 'image' ? `图片${counts.image}` : `视频${counts.video}` }
  })
})

function applyModel(next: VideoModelOption | undefined) {
  if (!next) return
  modelId.value = next.id
  if (!next.resolutions.includes(resolution.value)) resolution.value = next.resolutions[0] || ''
  if (!next.aspectRatios.includes(ratio.value)) ratio.value = next.aspectRatios[0] || ''
  if (duration.value < next.durationMin || duration.value > next.durationMax) duration.value = Math.min(next.durationMax, Math.max(next.durationMin, 5))
  if (!next.smartDuration) smartDuration.value = false
  if (!next.audio) audio.value = false
}

async function loadModels() {
  const res = await videoApi.models()
  models.value = res.data.data || []
  applyModel(models.value.find((item) => item.id === modelId.value) || models.value[0])
}

async function loadTasks() {
  const res = await videoApi.list()
  tasks.value = res.data.data || []
}

async function uploadFrame(which: 'first' | 'last', files: File[]) {
  const file = files[0]
  if (!file) return
  uploading.value = which
  try {
    const stored = await ossApi.upload(file, 'inputs')
    if (which === 'first') firstFrameUrl.value = stored.publicUrl
    else lastFrameUrl.value = stored.publicUrl
  } catch (e) {
    error(e, '上传失败')
  } finally {
    uploading.value = ''
  }
}

function readDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const value = video.duration
      URL.revokeObjectURL(url)
      resolve(value)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('无法读取视频时长'))
    }
    video.src = url
  })
}

function videoPoster(file: File): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.onloadeddata = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 64
      canvas.getContext('2d')?.drawImage(video, 0, 0, 64, 64)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg'))
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      resolve('')
    }
    video.src = url
  })
}

function fileKind(file: File): 'image' | 'video' | null {
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name)) return 'image'
  if (file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name)) return 'video'
  return null
}

function onDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files || [])
  if (files.length) void addMixed(files)
}

async function addMixed(files: File[]) {
  const known = files.filter((file) => fileKind(file))
  if (known.length < files.length) warning('只接收图片或视频')
  await addReferences(known)
}

async function addReferences(files: File[]) {
  const bounds = referenceBounds.value
  const modelName = current.value?.name || (current.value?.family === 'kling' ? '可灵' : '万相')
  for (const file of files) {
    const kind = fileKind(file)
    if (!kind) continue
    const images = assets.value.filter((item) => item.kind === 'image').length
    const videos = assets.value.filter((item) => item.kind === 'video').length
    if (assets.value.length >= 15) { warning('参考素材最多 15 个'); return }
    if (kind === 'image' && images >= 10) { warning('参考图最多 10 张'); return }
    if (kind === 'video' && videos >= 5) { warning('参考视频最多 5 段'); return }
    let duration: number | undefined
    if (kind === 'video') {
      try { duration = await readDuration(file) } catch (e) { error(e, '无法读取视频时长'); continue }
      if (duration < bounds.eachMin || duration > bounds.eachMax) {
        warning(`${modelName}参考视频每段需在 ${bounds.eachMin}–${bounds.eachMax} 秒`)
        continue
      }
      const used = assets.value.filter((item) => item.kind === 'video').reduce((sum, item) => sum + (item.duration || 0), 0)
      if (used + duration > bounds.totalMax) {
        warning(`${modelName}参考视频总时长不超过 ${bounds.totalMax} 秒`)
        continue
      }
    }
    const preview = kind === 'image' ? URL.createObjectURL(file) : await videoPoster(file)
    uploading.value = 'mixed'
    try {
      const stored = await ossApi.upload(file, 'inputs')
      assets.value = [...assets.value, { id: randomUUID(), kind, url: stored.publicUrl, preview, duration }]
    } catch (e) {
      error(e, '上传失败')
    } finally {
      uploading.value = ''
    }
  }
}

function removeAsset(id: string) {
  assets.value = assets.value.filter((item) => item.id !== id)
}

const imageAssets = computed(() => labeledAssets.value.filter((item) => item.kind === 'image'))
const videoAssets = computed(() => labeledAssets.value.filter((item) => item.kind === 'video'))

function moveAsset(id: string, delta: number) {
  const currentAsset = assets.value.find((item) => item.id === id)
  if (!currentAsset) return
  const same = assets.value.filter((item) => item.kind === currentAsset.kind)
  const index = same.findIndex((item) => item.id === id)
  const next = index + delta
  const target = same[next]
  if (!target) return
  const copy = assets.value.slice()
  const from = copy.findIndex((item) => item.id === id)
  const to = copy.findIndex((item) => item.id === target.id)
  copy[from] = target
  copy[to] = currentAsset
  assets.value = copy
}

async function submit() {
  if (!current.value || submitting.value) return
  const parts = mode.value === 'reference' ? (promptBox.value?.parts() || []) : []
  if (mode.value === 'reference') {
    const hasContent = parts.some((part) => part.type !== 'text' || (part.text || '').trim())
    if (!assets.value.length) { warning('请上传参考图或参考视频'); return }
    if (!hasContent) { warning('请填写提示词或用 @ 引用素材'); return }
  }
  submitting.value = true
  try {
    await videoApi.create({
      logicalModelId: current.value.id,
      prompt: mode.value === 'image' ? prompt.value.trim() : undefined,
      parts: mode.value === 'reference' ? parts : undefined,
      mode: mode.value,
      resolution: resolution.value,
      ratio: ratio.value,
      duration: smartDuration.value ? -1 : duration.value,
      audio: current.value.audio ? audio.value : undefined,
      firstFrameUrl: mode.value === 'image' ? firstFrameUrl.value : undefined,
      lastFrameUrl: mode.value === 'image' && allowsLastFrame.value ? lastFrameUrl.value || undefined : undefined,
      references: mode.value === 'reference' ? assets.value.map((item) => ({ kind: item.kind, url: item.url, duration: item.duration })) : undefined,
    })
    success('已提交')
    await loadTasks()
  } catch (e) {
    error(e, '提交失败')
  } finally {
    submitting.value = false
  }
}

function statusText(status: string): string {
  if (status === 'completed') return '完成'
  if (status === 'failed') return '失败'
  if (status === 'in_progress') return '生成中'
  return '排队'
}

watch(modelId, (id) => applyModel(models.value.find((item) => item.id === id)))

let timer = 0
onMounted(async () => {
  try {
    await Promise.all([loadModels(), loadTasks()])
  } catch (e) {
    error(e, '加载失败')
  } finally {
    loading.value = false
  }
  timer = window.setInterval(() => { if (pending.value) void loadTasks().catch(() => {}) }, 4000)
})
onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <PageLayout show-heading title="视频生成">
    <template #header>
      <div class="flex items-center gap-1">
        <h1>视频生成</h1>
        <FieldHint label="视频生成">结果为 MP4，关闭页面后仍会在后台更新。</FieldHint>
      </div>
    </template>
    <div class="grid items-start gap-4 lg:grid-cols-[32rem_minmax(0,1fr)]">
      <form class="grid gap-3 border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }" @submit.prevent="submit">
        <div v-if="loading" class="text-muted-foreground text-sm">加载中…</div>
        <template v-else-if="current">
          <div class="grid gap-1">
            <Label>模型</Label>
            <Select :model-value="String(modelId)" @update:model-value="(v) => modelId = Number(v)">
              <SelectTrigger aria-label="视频模型"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in models" :key="item.id" :value="String(item.id)">{{ item.name }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="flex items-center gap-2">
            <ToggleGroup type="single" variant="outline" class="max-w-full flex-wrap" :model-value="mode" @update:model-value="(v) => { if (v === 'image' || v === 'reference') mode = v }">
              <ToggleGroupItem value="reference">{{ referenceLabel }}</ToggleGroupItem>
              <ToggleGroupItem value="image">图生视频</ToggleGroupItem>
            </ToggleGroup>
            <FieldHint label="生成方式">图生视频用首帧{{ allowsLastFrame ? '，尾帧可选' : '' }}。万相叫全模态参考生视频，可灵叫全能参考生视频，用参考图或参考视频。两者不能混在一次请求里。</FieldHint>
          </div>
          <template v-if="mode === 'image'">
          <Textarea v-model="prompt" :rows="4" maxlength="20000" placeholder="画面描述" aria-label="提示词" />
          <div class="grid grid-cols-2 gap-2">
            <div>
              <DsUpload variant="tile" label="首帧" hint="必填" :multiple="false" :busy="uploading === 'first'" accept="image/png,image/jpeg,image/webp" @select="uploadFrame('first', $event)" />
              <img v-if="firstFrameUrl" :src="firstFrameUrl" alt="" class="mt-1 h-16 w-full object-cover" />
            </div>
            <div v-if="allowsLastFrame">
              <DsUpload variant="tile" label="尾帧" hint="可选" :multiple="false" :busy="uploading === 'last'" accept="image/png,image/jpeg,image/webp" @select="uploadFrame('last', $event)" />
              <img v-if="lastFrameUrl" :src="lastFrameUrl" alt="" class="mt-1 h-16 w-full object-cover" />
            </div>
          </div>
          </template>
          <template v-else>
            <div @dragover.prevent @drop.prevent="onDrop">
              <DsUpload
                class="w-full"
                label="素材"
                action="选择文件"
                caption=""
                input-label="上传图片或视频"
                :multiple="true"
                :busy="uploading === 'mixed'"
                accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.mp4,.mov"
                @select="addMixed"
              />
            </div>
            <div v-if="imageAssets.length" class="grid gap-1">
              <span class="text-muted-foreground text-xs">图片</span>
              <div class="flex flex-wrap gap-2">
                <div v-for="(asset, index) in imageAssets" :key="asset.id" class="bg-muted flex items-center gap-1 border p-1" :style="{ borderRadius: 'var(--ds-card-radius)' }">
                  <img v-if="asset.preview" :src="asset.preview" alt="" class="size-10 object-cover" />
                  <span class="text-xs">{{ asset.label }}</span>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`前移${asset.label}`" :disabled="index === 0" @click="moveAsset(asset.id, -1)">‹</Button>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`后移${asset.label}`" :disabled="index === imageAssets.length - 1" @click="moveAsset(asset.id, 1)">›</Button>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`移除${asset.label}`" @click="removeAsset(asset.id)"><X /></Button>
                </div>
              </div>
            </div>
            <div v-if="videoAssets.length" class="grid gap-1">
              <span class="text-muted-foreground text-xs">视频</span>
              <div class="flex flex-wrap gap-2">
                <div v-for="(asset, index) in videoAssets" :key="asset.id" class="bg-muted flex items-center gap-1 border p-1" :style="{ borderRadius: 'var(--ds-card-radius)' }">
                  <img v-if="asset.preview" :src="asset.preview" alt="" class="size-10 object-cover" />
                  <span class="text-xs">{{ asset.label }}</span>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`前移${asset.label}`" :disabled="index === 0" @click="moveAsset(asset.id, -1)">‹</Button>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`后移${asset.label}`" :disabled="index === videoAssets.length - 1" @click="moveAsset(asset.id, 1)">›</Button>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`移除${asset.label}`" @click="removeAsset(asset.id)"><X /></Button>
                </div>
              </div>
            </div>
            <VideoPromptBox ref="promptBox" :assets="labeledAssets" />
          </template>
          <div class="grid gap-1">
            <Label>分辨率</Label>
            <ToggleGroup type="single" variant="outline" :model-value="resolution" @update:model-value="(v) => { if (typeof v === 'string' && v) resolution = v }">
              <ToggleGroupItem v-for="item in current.resolutions" :key="item" :value="item">{{ item }}</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div class="grid gap-1">
            <Label>比例</Label>
            <Select :model-value="ratio" @update:model-value="(v) => ratio = String(v)">
              <SelectTrigger aria-label="画面比例"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in current.aspectRatios" :key="item" :value="item">{{ item }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <Label for="video-duration">时长</Label>
            <div class="w-28">
              <UiNumberInput id="video-duration" :model-value="duration" :min="current.durationMin" :max="current.durationMax" :disabled="smartDuration" @update:model-value="(v) => { if (typeof v === 'number') duration = v }" />
            </div>
            <span class="text-muted-foreground text-xs">{{ current.durationMin }}–{{ current.durationMax }} 秒</span>
            <label v-if="current.smartDuration" class="flex items-center gap-2 text-sm">
              <Switch :model-value="smartDuration" @update:model-value="(v: boolean) => smartDuration = v" />
              智能
            </label>
            <label v-if="current.audio" class="flex items-center gap-2 text-sm">
              <Switch :model-value="audio" @update:model-value="(v: boolean) => audio = v" />
              声音
            </label>
          </div>
          <Button type="submit" :disabled="submitting || (mode === 'image' && !firstFrameUrl) || (mode === 'reference' && !assets.length)">
            <LoaderCircle v-if="submitting" class="animate-spin" />
            生成 · {{ priceText }}
          </Button>
          <p v-if="!current.ready" class="text-muted-foreground text-xs">渠道还没有 Key</p>
        </template>
        <p v-else class="text-muted-foreground text-sm">没有可用的视频模型</p>
      </form>
      <section class="grid gap-3">
        <article v-for="task in tasks" :key="task.id" class="border bg-card p-3" :style="{ borderRadius: 'var(--ds-card-radius)' }">
          <div class="mb-2 flex items-center justify-between gap-2">
            <strong class="truncate text-sm">{{ task.providerName || task.model }}</strong>
            <span class="text-muted-foreground text-xs">{{ statusText(task.status) }}<template v-if="task.status !== 'completed' && task.status !== 'failed'"> · {{ task.progress }}%</template></span>
          </div>
          <p class="text-muted-foreground line-clamp-2 text-sm">{{ task.prompt || '图生视频' }}</p>
          <video v-if="task.resultUrl" class="mt-2 max-h-80 w-full bg-black" controls :src="task.resultUrl" />
          <p v-else-if="task.errorMessage" class="text-destructive mt-2 text-sm">{{ task.errorMessage }}</p>
        </article>
        <p v-if="!loading && !tasks.length" class="text-muted-foreground border border-dashed bg-card p-8 text-sm" :style="{ borderRadius: 'var(--ds-card-radius)' }">还没有视频任务</p>
      </section>
    </div>
  </PageLayout>
</template>
