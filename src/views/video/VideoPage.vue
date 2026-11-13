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
  kind: 'image' | 'video' | 'audio'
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
const frameAudios = ref<Asset[]>([])
const promptExpansion = ref('balanced')
const promptBox = ref<{ parts: () => PromptPart[] } | null>(null)
const expansionLabels: Record<string, string> = { disabled: '关闭', balanced: '均衡', quality: '质量优先' }

const current = computed(() => models.value.find((item) => item.id === modelId.value) ?? null)
const referenceLabel = computed(() => {
  if (current.value?.family === 'kling') return '全能参考生视频'
  if (current.value?.family === 'minimax') return '多模态参考生视频'
  if (current.value?.family === 'seedance') return '参考生视频'
  return '全模态参考生视频'
})
const allowsLastFrame = computed(() => current.value?.lastFrame !== false)
const modeHint = computed(() => {
  const model = current.value
  if (model?.family === 'minimax') {
    const image = model.imageMaxMb || 30
    const video = model.videoMaxMb || 50
    const audioMb = model.audioMaxMb || 15
    const edge = model.imageMinPx && model.imageMaxPx ? `，边长 ${model.imageMinPx}–${model.imageMaxPx}` : ''
    return `多模态参考生视频可上传图片、视频和音频。图生视频用首帧，尾帧可选，比例随输入图片。两者不能混用。图片 JPG、JPEG、PNG、WEBP、HEIC、HEIF，不超过 ${image}MB${edge}。视频 MP4、MOV，每段 ${model.refVideoMin}–${model.refVideoMax} 秒，总时长不超过 ${model.refVideoTotalMax} 秒，不超过 ${video}MB，帧率 23.976–60。音频 WAV、MP3，每段 ${model.refAudioMin ?? 2}–${model.refAudioMax ?? 15} 秒，总时长不超过 ${model.refAudioTotalMax ?? 15} 秒，不超过 ${audioMb}MB。提示词必填。Lite 的多模态参考需指定具体比例。`
  }
  if (model?.family === 'seedance') {
    const image = model.imageMaxMb || 30
    const video = model.videoMaxMb || 200
    const audio = model.audioMaxMb || 15
    return `参考生视频可上传图片、视频和音频。图生视频用首帧，尾帧和参考音频可选。图片小于 ${image}MB；视频 ${model.refVideoMin}–${model.refVideoMax} 秒，不超过 ${video}MB；音频 ${model.refAudioMin ?? 2}–${model.refAudioMax ?? 15} 秒，不超过 ${audio}MB。`
  }
  return `图生视频用首帧${allowsLastFrame.value ? '，尾帧可选' : ''}。万相叫全模态参考生视频，可灵叫全能参考生视频，用参考图或参考视频。两者不能混在一次请求里。`
})
const referenceBounds = computed(() => {
  const model = current.value
  if (model && Number.isFinite(model.refVideoMin) && Number.isFinite(model.refVideoMax) && Number.isFinite(model.refVideoTotalMax)) {
    return { eachMin: model.refVideoMin, eachMax: model.refVideoMax, totalMax: model.refVideoTotalMax }
  }
  return model?.family === 'kling'
    ? { eachMin: 3, eachMax: 30, totalMax: 30 }
    : { eachMin: 1, eachMax: 15, totalMax: 15 }
})
const audioBounds = computed(() => ({
  eachMin: current.value?.refAudioMin ?? 2,
  eachMax: current.value?.refAudioMax ?? 15,
  totalMax: current.value?.refAudioTotalMax ?? 15,
}))
const mediaCounts = computed(() => ({
  image: current.value?.refImageMax ?? 10,
  video: current.value?.refVideoCountMax ?? 5,
  audio: current.value?.refAudioCountMax ?? 0,
  combined: current.value?.refCombinedMax ?? 15,
}))
const imageAccept = computed(() => {
  if (current.value?.family === 'minimax') return 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif'
  if (current.value?.family === 'seedance') return 'image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/gif,image/heic,image/heif,.bmp,.tif,.tiff,.gif,.heic,.heif'
  return 'image/png,image/jpeg,image/webp'
})
const referenceAccept = computed(() => current.value?.refAudioCountMax
  ? `${imageAccept.value},video/mp4,video/quicktime,.mp4,.mov,audio/wav,audio/mpeg,audio/mp3,.wav,.mp3`
  : `${imageAccept.value},video/mp4,video/quicktime,.mp4,.mov`)
const pending = computed(() => tasks.value.some((task) => ['submitted', 'queued', 'in_progress'].includes(task.status)))
const priceText = computed(() => {
  const credits = current.value?.credits?.[resolution.value]
  return typeof credits === 'number' ? formatRmbFromCredits(credits) : '未定价'
})
const labeledAssets = computed(() => {
  const counts = { image: 0, video: 0, audio: 0 }
  return assets.value.map((asset) => {
    counts[asset.kind] += 1
    const label = asset.kind === 'image' ? `图片${counts.image}` : asset.kind === 'video' ? `视频${counts.video}` : `音频${counts.audio}`
    return { ...asset, label }
  })
})

function applyModel(next: VideoModelOption | undefined) {
  if (!next) return
  modelId.value = next.id
  if (!next.resolutions.includes(resolution.value)) resolution.value = next.resolutions[0] || ''
  if (!next.aspectRatios.includes(ratio.value)) ratio.value = next.aspectRatios[0] || ''
  if (duration.value < next.durationMin || duration.value > next.durationMax) duration.value = Math.min(next.durationMax, Math.max(next.durationMin, 5))
  if (!next.smartDuration) smartDuration.value = false
  audio.value = !!next.audio
  const modes = next.promptExpansionModes || []
  if (modes.length && !modes.includes(promptExpansion.value)) promptExpansion.value = next.promptExpansionDefault || modes[0] || 'balanced'
  if ((next.refAudioCountMax ?? 0) < 1) {
    assets.value = assets.value.filter((item) => item.kind !== 'audio')
    frameAudios.value = []
  }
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

function mediaSizeError(kind: 'image' | 'video' | 'audio', size: number): string | null {
  const model = current.value
  if (!model) return null
  const limit = kind === 'image' ? model.imageMaxMb : kind === 'video' ? model.videoMaxMb : model.audioMaxMb
  if (!limit) return null
  const bytes = limit * 1024 * 1024
  const name = kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频'
  const over = model.family === 'seedance' && kind === 'image' ? size >= bytes : size > bytes
  if (!over) return null
  return model.family === 'seedance' && kind === 'image' ? `${name}需小于 ${limit}MB` : `${name}不能超过 ${limit}MB`
}

function pixelError(width: number, height: number): string | null {
  const model = current.value
  if (!model?.imageMinPx || !model.imageMaxPx || !width || !height) return null
  if (width < model.imageMinPx || height < model.imageMinPx || width > model.imageMaxPx || height > model.imageMaxPx) {
    return `宽高需在 ${model.imageMinPx}–${model.imageMaxPx} 像素`
  }
  const aspect = width / height
  const min = model.aspectMin || 0.4
  const max = model.aspectMax || 2.5
  if (aspect < min || aspect > max) return `宽高比需在 ${min}–${max}`
  return null
}

function readImageBox(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })
}

async function imagePixelError(file: File): Promise<string | null> {
  if (!current.value?.imageMinPx) return null
  const box = await readImageBox(file)
  if (!box) {
    if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type)) return null
    return '无法确认图片尺寸'
  }
  return pixelError(box.width, box.height)
}

async function uploadFrame(which: 'first' | 'last', files: File[]) {
  const file = files[0]
  if (!file) return
  if (classifyFile(file) !== 'image') { warning('请上传图片'); return }
  const sizeError = mediaSizeError('image', file.size)
  if (sizeError) { warning(sizeError); return }
  const pixels = await imagePixelError(file)
  if (pixels) { warning(pixels); return }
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

function readDuration(file: File, kind: 'video' | 'audio' = 'video'): Promise<number> {
  return readMediaMeta(file, kind).then((meta) => meta.duration)
}

function readMediaMeta(file: File, kind: 'video' | 'audio'): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const media = document.createElement(kind)
    media.preload = 'metadata'
    media.onloadedmetadata = () => {
      const value = {
        duration: media.duration,
        width: kind === 'video' ? (media as HTMLVideoElement).videoWidth : 0,
        height: kind === 'video' ? (media as HTMLVideoElement).videoHeight : 0,
      }
      URL.revokeObjectURL(url)
      resolve(value)
    }
    media.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(kind === 'audio' ? '无法读取音频时长' : '无法读取视频时长'))
    }
    media.src = url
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

function classifyFile(file: File): 'image' | 'video' | 'audio' | null {
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  const family = current.value?.family
  const wavMp3 = type === 'audio/wav' || type === 'audio/wave' || type === 'audio/mpeg' || type === 'audio/mp3' || /\.(wav|mp3)$/.test(name)
  if (family === 'minimax') {
    if (wavMp3 && (current.value?.refAudioCountMax ?? 0) > 0) return 'audio'
    if (type === 'video/mp4' || type === 'video/quicktime' || /\.(mp4|mov)$/.test(name)) return 'video'
    if (type === 'image/jpeg' || type === 'image/png' || type === 'image/webp' || type === 'image/heic' || type === 'image/heif' || /\.(jpe?g|png|webp|heic|heif)$/.test(name)) return 'image'
    return null
  }
  if (family === 'seedance' && (type.startsWith('audio/') || wavMp3)) return 'audio'
  if (type.startsWith('video/') || /\.(mp4|mov)$/.test(name)) return 'video'
  if (family !== 'seedance') {
    if (type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) return 'image'
    return null
  }
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|tiff?|gif|heic|heif)$/.test(name)) return 'image'
  return null
}

function onDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files || [])
  if (files.length) void addMixed(files)
}

async function addMixed(files: File[]) {
  const known = files.filter((file) => classifyFile(file))
  if (known.length < files.length) warning((current.value?.refAudioCountMax ?? 0) > 0 ? '只接收图片、视频或音频' : '只接收图片或视频')
  await addReferences(known)
}

async function addReferences(files: File[]) {
  const bounds = referenceBounds.value
  const modelName = current.value?.name || '当前模型'
  for (const file of files) {
    const kind = classifyFile(file)
    if (!kind) continue
    const images = assets.value.filter((item) => item.kind === 'image').length
    const videos = assets.value.filter((item) => item.kind === 'video').length
    const audios = assets.value.filter((item) => item.kind === 'audio').length
    const sizeError = mediaSizeError(kind, file.size)
    if (sizeError) { warning(sizeError); continue }
    if (assets.value.length >= mediaCounts.value.combined) { warning(`参考素材最多 ${mediaCounts.value.combined} 个`); return }
    if (kind === 'image' && images >= mediaCounts.value.image) { warning(`参考图最多 ${mediaCounts.value.image} 张`); return }
    if (kind === 'video' && videos >= mediaCounts.value.video) { warning(`参考视频最多 ${mediaCounts.value.video} 段`); return }
    if (kind === 'audio' && audios >= mediaCounts.value.audio) { warning(`参考音频最多 ${mediaCounts.value.audio} 段`); return }
    let duration: number | undefined
    if (kind === 'image') {
      const pixels = await imagePixelError(file)
      if (pixels) { warning(pixels); continue }
    }
    if (kind === 'video' || kind === 'audio') {
      const clip = kind === 'audio' ? audioBounds.value : bounds
      const label = kind === 'audio' ? '参考音频' : '参考视频'
      try {
        const meta = await readMediaMeta(file, kind)
        duration = meta.duration
        if (kind === 'video') {
          const pixels = pixelError(meta.width, meta.height)
          if (pixels) { warning(pixels); continue }
        }
      } catch (e) { error(e, `无法读取${label}时长`); continue }
      if (duration < clip.eachMin || duration > clip.eachMax + 0.05) {
        warning(`${modelName}${label}每段需在 ${clip.eachMin}–${clip.eachMax} 秒`)
        continue
      }
      const used = assets.value.filter((item) => item.kind === kind).reduce((sum, item) => sum + (item.duration || 0), 0)
      if (used + duration > clip.totalMax + 0.05) {
        warning(`${modelName}${label}总时长不超过 ${clip.totalMax} 秒`)
        continue
      }
    }
    const preview = kind === 'image' ? URL.createObjectURL(file) : kind === 'video' ? await videoPoster(file) : ''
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
const audioAssets = computed(() => labeledAssets.value.filter((item) => item.kind === 'audio'))

async function addFrameAudio(files: File[]) {
  for (const file of files) {
    if (classifyFile(file) !== 'audio') { warning('参考音频只接收 wav / mp3'); continue }
    const sizeError = mediaSizeError('audio', file.size)
    if (sizeError) { warning(sizeError); continue }
    if (frameAudios.value.length >= mediaCounts.value.audio) { warning(`参考音频最多 ${mediaCounts.value.audio} 段`); return }
    let duration = 0
    try { duration = await readDuration(file, 'audio') } catch (e) { error(e, '无法读取音频时长'); continue }
    const bounds = audioBounds.value
    if (duration < bounds.eachMin || duration > bounds.eachMax + 0.05) {
      warning(`参考音频每段需在 ${bounds.eachMin}–${bounds.eachMax} 秒`)
      continue
    }
    const used = frameAudios.value.reduce((sum, item) => sum + (item.duration || 0), 0)
    if (used + duration > bounds.totalMax + 0.05) { warning(`参考音频总时长不超过 ${bounds.totalMax} 秒`); continue }
    uploading.value = 'frame-audio'
    try {
      const stored = await ossApi.upload(file, 'inputs')
      frameAudios.value = [...frameAudios.value, { id: randomUUID(), kind: 'audio', url: stored.publicUrl, preview: '', duration }]
    } catch (e) {
      error(e, '上传失败')
    } finally {
      uploading.value = ''
    }
  }
}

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
    if (!assets.value.length) {
      warning((current.value.refAudioCountMax ?? 0) > 0 ? '请上传参考图、参考视频或参考音频' : '请上传参考图或参考视频')
      return
    }
    if (!hasContent) { warning('请填写提示词或用 @ 引用素材'); return }
  }
  if (mode.value === 'image' && current.value.family === 'minimax' && !prompt.value.trim()) {
    warning('请填写提示词')
    return
  }
  submitting.value = true
  try {
    await videoApi.create({
      logicalModelId: current.value.id,
      prompt: mode.value === 'image' ? prompt.value.trim() : undefined,
      parts: mode.value === 'reference' ? parts : undefined,
      mode: mode.value,
      resolution: resolution.value,
      ratio: current.value.family === 'minimax' && mode.value === 'image' ? 'adaptive' : ratio.value,
      duration: smartDuration.value ? -1 : duration.value,
      audio: current.value.audio ? audio.value : undefined,
      promptExpansionMode: current.value.promptExpansionModes?.length ? promptExpansion.value : undefined,
      firstFrameUrl: mode.value === 'image' ? firstFrameUrl.value : undefined,
      lastFrameUrl: mode.value === 'image' && allowsLastFrame.value ? lastFrameUrl.value || undefined : undefined,
      references: mode.value === 'reference'
        ? assets.value.map((item) => ({ kind: item.kind, url: item.url, duration: item.duration }))
        : current.value.referenceAudio
          ? frameAudios.value.map((item) => ({ kind: item.kind, url: item.url, duration: item.duration }))
          : undefined,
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
            <FieldHint label="生成方式">{{ modeHint }}</FieldHint>
          </div>
          <template v-if="mode === 'image'">
          <Textarea v-model="prompt" :rows="4" :maxlength="current.maxPromptChars || 20000" placeholder="画面描述" aria-label="提示词" />
          <div class="grid grid-cols-2 gap-2">
            <div>
              <DsUpload variant="tile" label="首帧" hint="必填" :multiple="false" :busy="uploading === 'first'" :accept="imageAccept" @select="uploadFrame('first', $event)" />
              <img v-if="firstFrameUrl" :src="firstFrameUrl" alt="" class="mt-1 h-16 w-full object-cover" />
            </div>
            <div v-if="allowsLastFrame">
              <DsUpload variant="tile" label="尾帧" hint="可选" :multiple="false" :busy="uploading === 'last'" :accept="imageAccept" @select="uploadFrame('last', $event)" />
              <img v-if="lastFrameUrl" :src="lastFrameUrl" alt="" class="mt-1 h-16 w-full object-cover" />
            </div>
            <div v-if="current.referenceAudio" class="col-span-2">
              <DsUpload variant="tile" label="参考音频" hint="可选" :multiple="true" :busy="uploading === 'frame-audio'" accept="audio/wav,audio/mpeg,audio/mp3,.wav,.mp3" @select="addFrameAudio" />
              <div v-if="frameAudios.length" class="mt-1 flex flex-wrap gap-2">
                <div v-for="asset in frameAudios" :key="asset.id" class="bg-muted flex items-center gap-1 border p-1" :style="{ borderRadius: 'var(--ds-card-radius)' }">
                  <span class="text-xs">音频</span>
                  <Button type="button" variant="ghost" size="icon-xs" aria-label="移除参考音频" @click="frameAudios = frameAudios.filter((item) => item.id !== asset.id)"><X /></Button>
                </div>
              </div>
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
                :input-label="(current.refAudioCountMax ?? 0) > 0 ? '上传图片、视频或音频' : '上传图片或视频'"
                :multiple="true"
                :busy="uploading === 'mixed'"
                :accept="referenceAccept"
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
            <div v-if="audioAssets.length" class="grid gap-1">
              <span class="text-muted-foreground text-xs">音频</span>
              <div class="flex flex-wrap gap-2">
                <div v-for="(asset, index) in audioAssets" :key="asset.id" class="bg-muted flex items-center gap-1 border p-1" :style="{ borderRadius: 'var(--ds-card-radius)' }">
                  <span class="text-xs">{{ asset.label }}</span>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`前移${asset.label}`" :disabled="index === 0" @click="moveAsset(asset.id, -1)">‹</Button>
                  <Button type="button" variant="ghost" size="icon-xs" :aria-label="`后移${asset.label}`" :disabled="index === audioAssets.length - 1" @click="moveAsset(asset.id, 1)">›</Button>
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
          <div v-if="current.family === 'minimax' && mode === 'image'" class="flex items-center gap-1">
            <Label>比例</Label>
            <FieldHint label="比例">图生视频比例由输入图片决定。</FieldHint>
          </div>
          <div v-else class="grid gap-1">
            <Label>比例</Label>
            <Select :model-value="ratio" @update:model-value="(v) => ratio = String(v)">
              <SelectTrigger aria-label="画面比例"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in current.aspectRatios" :key="item" :value="item">{{ item }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div v-if="current.promptExpansionModes?.length" class="grid gap-1">
            <div class="flex items-center gap-1">
              <Label>提示词扩写</Label>
              <FieldHint label="提示词扩写">关闭、均衡或质量优先。默认均衡。只用于 MiniMax H3 Max。</FieldHint>
            </div>
            <Select :model-value="promptExpansion" @update:model-value="(v) => promptExpansion = String(v)">
              <SelectTrigger aria-label="提示词扩写"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in current.promptExpansionModes" :key="item" :value="item">{{ expansionLabels[item] || item }}</SelectItem>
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
            <FieldHint v-if="current.audio && current.family === 'seedance'" label="声音">生成有声视频，默认开启。</FieldHint>
          </div>
          <Button type="submit" :disabled="submitting || (mode === 'image' && (!firstFrameUrl || (current.family === 'minimax' && !prompt.trim()))) || (mode === 'reference' && !assets.length)">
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
