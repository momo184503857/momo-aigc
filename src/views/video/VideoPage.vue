<script setup lang="ts">
import '@/styles/video-studio.css'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  AlertCircle,
  Aperture,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Copy,
  Download,
  Film,
  Info,
  LayoutGrid,
  LoaderCircle,
  MonitorPlay,
  Moon,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from '@lucide/vue'
import VideoPromptBox, { type MentionAsset } from '@/components/video/VideoPromptBox.vue'
import { extractTaskReferences, type PromptPart } from '@/components/video/promptParts'
import { Button } from '@/components/design-system/primitives/button'
import { Switch } from '@/components/design-system/primitives/switch'
import { Slider } from '@/components/design-system/primitives/slider'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/design-system/primitives/popover'
import DsFileInput from '@/components/design-system/primitives/DsFileInput.vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { useAppearanceStore } from '@/stores/appearance'
import { ossApi } from '@/services/ossApi'
import { formatRmbFromCredits } from '@/services/userFacingChannels'
import { randomUUID } from '@/utils/randomId'
import { videoApi, type VideoCreateMode, type VideoModelOption, type VideoTask } from '@/services/videoApi'

defineOptions({ name: 'Video' })

interface Asset {
  id: string
  kind: 'image' | 'video' | 'audio'
  url: string
  preview: string
  duration?: number
}

interface StoryboardPreset {
  id: string
  tag: string
  title: string
  desc: string
  ratio: string
  duration: number
  prompt: string
}

const DIRECTOR_PRESETS: StoryboardPreset[] = [
  {
    id: 'neon-rain',
    tag: '21:9 · 追焦',
    title: '霓虹雨夜追焦',
    desc: '低机位跟随镜头，湿润柏油路倒映暖橘与青蓝霓虹',
    ratio: '21:9',
    duration: 10,
    prompt: '电影级变形宽银幕镜头，细雨飘落的深夜东京小巷，低机位匀速跟拍一位穿深色风衣的旅人缓步穿过积水路面，水面折射出暖橘与青蓝霓虹光影，雨水打在雨伞上的细密声响与远处电车驶过的环境音自然交织，浅景深，柔和胶片颗粒。',
  },
  {
    id: 'golden-portrait',
    tag: '9:16 · 特写',
    title: '黄金时刻逆光人像',
    desc: '85mm 长焦推镜，夕阳穿过发丝，呼吸感电影光影',
    ratio: '9:16',
    duration: 8,
    prompt: '85mm 电影定焦镜头缓缓推进，黄金时刻海边露台，温暖逆光勾勒出人物发丝与肩线轮廓，海风轻拂亚麻衬衫衣角，人物微微转头望向镜头露出松弛自然的微笑，背景海面散景如碎金闪烁，轻柔海浪与微风环境音。',
  },
  {
    id: 'macro-dew',
    tag: '16:9 · 升格',
    title: '微观水珠慢镜头',
    desc: '高速微距摄影，晨露滴落绿叶泛起晶莹涟漪',
    ratio: '16:9',
    duration: 6,
    prompt: '超高速微距电影摄影，清晨热带森林深绿叶片边缘挂着一颗晶莹剔透的露珠，微弱晨光穿过叶脉呈现通透翠绿，露珠在重力作用下缓慢拉伸并轻盈滴落，击中下方水面激起清晰慢动作水花与细碎水声，极高清晰度。',
  },
  {
    id: 'aurora-aerial',
    tag: '16:9 · 航拍',
    title: '航拍极光雪原',
    desc: '无人机云端掠过冰川峡湾，翠绿极光流淌夜空',
    ratio: '16:9',
    duration: 15,
    prompt: '高空航拍长镜头，无人机平稳飞越冰岛午夜雪山与静谧峡湾，天空舞动着流动的翠绿与幽蓝极光，极光照亮下方冰川纹理与微光木屋，云雾在山脊间缓缓流动，宏大空灵的电影配乐与凛冽风声，无缝流畅运镜。',
  },
]

const { success, error, warning } = useUiFeedback()
const appearance = useAppearanceStore()

const STUDIO_THEME_KEY = 'momo_video_studio_theme_v1'
function readStudioTheme(): 'light' | 'dark' | null {
  try {
    const v = localStorage.getItem(STUDIO_THEME_KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}
const studioThemeOverride = ref<'light' | 'dark' | null>(readStudioTheme())
const studioTheme = computed<'light' | 'dark'>(() => studioThemeOverride.value ?? (appearance.mode === 'dark' ? 'dark' : 'light'))

function toggleStudioTheme() {
  const next: 'light' | 'dark' = studioTheme.value === 'dark' ? 'light' : 'dark'
  studioThemeOverride.value = next
  try { localStorage.setItem(STUDIO_THEME_KEY, next) } catch { /* ignore */ }
}

const models = ref<VideoModelOption[]>([])
const tasks = ref<VideoTask[]>([])
const loading = ref(true)
const submitting = ref(false)

// Composer states
const modelId = ref(0)
const prompt = ref('')
const refCharCount = ref(0)
const refHasContent = ref(false)
const mode = ref<VideoCreateMode>('reference')
const resolution = ref('')
const ratio = ref('')
const duration = ref(5)
const smartDuration = ref(false)
const audio = ref(true)
const promptExpansion = ref('balanced')
const uploading = ref(false)
const capturingFrame = ref(false)
const assets = ref<Asset[]>([])

// Studio view states
const stageView = ref<'theater' | 'gallery'>('theater')
const taskFilter = ref<'all' | 'active' | 'completed'>('all')
const showReel = ref(true)
const selectedTaskId = ref<number | null>(null)
const promptExpanded = ref(false)
const copiedPrompt = ref(false)
const draggingFiles = ref(false)
let dragDepth = 0

// Popover open states
const modelPopoverOpen = ref(false)
const ratioPopoverOpen = ref(false)
const resPopoverOpen = ref(false)
const durationPopoverOpen = ref(false)
const expansionPopoverOpen = ref(false)

// Refs
const promptBox = ref<{
  parts: () => PromptPart[]
  insertAsset: (asset: MentionAsset) => void
  setText: (text: string) => void
  setRichPrompt: (text: string, overrideAssets?: MentionAsset[]) => void
  focusEnd: () => void
  clear: () => void
} | null>(null)
const dockRef = ref<HTMLElement | null>(null)
const dockReusedPulse = ref(false)
let dockPulseTimer = 0
const fileInput = ref<{ click: () => void; value: string } | null>(null)
const playerRef = ref<HTMLVideoElement | null>(null)

const expansionLabels: Record<string, string> = { disabled: '关闭', balanced: '均衡', quality: '质量优先' }

const current = computed(() => models.value.find((item) => item.id === modelId.value) ?? null)
const isSeedance25 = computed(() => current.value?.family === 'seedance25')
const isHappyWan = computed(() => current.value?.family === 'happywan')
const supportsText = computed(() => current.value?.family === 'magi' || isSeedance25.value || isHappyWan.value)
const allowsAudioReferences = computed(() => (current.value?.refAudioCountMax ?? 0) > 0)

const referenceLabel = computed(() => {
  if (isHappyWan.value) return '全模态参考生视频'
  if (supportsText.value || current.value?.family === 'minimax') return '多模态参考生视频'
  if (current.value?.family === 'kling') return '全能参考生视频'
  if (current.value?.family === 'seedance') return '参考生视频'
  return '全模态参考生视频'
})

const modeHint = computed(() => {
  const model = current.value
  if (model?.family === 'minimax') {
    const image = model.imageMaxMb || 30
    const video = model.videoMaxMb || 50
    const audioMb = model.audioMaxMb || 15
    const edge = model.imageMinPx && model.imageMaxPx ? `，边长 ${model.imageMinPx}–${model.imageMaxPx}` : ''
    return `多模态参考生视频可上传图片、视频和音频。图片 JPG、JPEG、PNG、WEBP、HEIC、HEIF，不超过 ${image}MB${edge}。视频 MP4、MOV，每段 ${model.refVideoMin}–${model.refVideoMax} 秒，总时长不超过 ${model.refVideoTotalMax} 秒，不超过 ${video}MB，帧率 23.976–60。音频 WAV、MP3，每段 ${model.refAudioMin ?? 2}–${model.refAudioMax ?? 15} 秒，总时长不超过 ${model.refAudioTotalMax ?? 15} 秒，不超过 ${audioMb}MB。提示词必填。Lite 需指定具体比例。`
  }
  if (model?.family === 'happywan') {
    const image = model.imageMaxMb || 30
    const video = model.videoMaxMb || 200
    const audioMb = model.audioMaxMb || 15
    return `文生视频使用文字提示词。全模态参考生视频可上传图片、视频和音频：图片不超过 ${image}MB（最多 ${model.refImageMax || 50} 张）；视频 ${model.refVideoMin}–${model.refVideoMax} 秒、总时长不超过 ${model.refVideoTotalMax} 秒、不超过 ${video}MB（最多 ${model.refVideoCountMax || 10} 段）；音频 ${model.refAudioMin ?? 2}–${model.refAudioMax ?? 45} 秒、总时长不超过 ${model.refAudioTotalMax ?? 45} 秒、不超过 ${audioMb}MB（最多 ${model.refAudioCountMax || 10} 段）。`
  }
  if (model?.family === 'seedance') {
    const image = model.imageMaxMb || 30
    const video = model.videoMaxMb || 200
    const audioMb = model.audioMaxMb || 15
    return `参考生视频可上传图片、视频和音频。图片小于 ${image}MB；视频 ${model.refVideoMin}–${model.refVideoMax} 秒，不超过 ${video}MB；音频 ${model.refAudioMin ?? 2}–${model.refAudioMax ?? 15} 秒，不超过 ${audioMb}MB。`
  }
  if (supportsText.value) return '文生视频使用文字提示词。多模态参考生视频可混合图片、视频和音频。'
  return '可上传参考图或参考视频，并在提示词中用 @ 引用素材。'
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
  if (current.value?.family === 'seedance' || isHappyWan.value) {
    return 'image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/gif,image/heic,image/heif,.bmp,.tif,.tiff,.gif,.heic,.heif'
  }
  return 'image/png,image/jpeg,image/webp'
})

const referenceAccept = computed(() => allowsAudioReferences.value
  ? `${imageAccept.value},video/mp4,video/quicktime,.mp4,.mov,audio/wav,audio/mpeg,audio/mp3,.wav,.mp3`
  : `${imageAccept.value},video/mp4,video/quicktime,.mp4,.mov`)

const activeTaskCount = computed(() => tasks.value.filter((task) => ['submitted', 'queued', 'in_progress'].includes(task.status)).length)
const pending = computed(() => activeTaskCount.value > 0)

const filteredTasks = computed(() => {
  if (taskFilter.value === 'active') return tasks.value.filter((task) => ['submitted', 'queued', 'in_progress'].includes(task.status))
  if (taskFilter.value === 'completed') return tasks.value.filter((task) => task.status === 'completed')
  return tasks.value
})

const selectedTask = computed(() => selectedTaskId.value === null ? null : tasks.value.find((t) => t.id === selectedTaskId.value) ?? null)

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

const assetSummary = computed(() => {
  const img = assets.value.filter((a) => a.kind === 'image').length
  const vid = assets.value.filter((a) => a.kind === 'video').length
  const aud = assets.value.filter((a) => a.kind === 'audio').length
  const parts = [`图 ${img}/${mediaCounts.value.image}`, `视 ${vid}/${mediaCounts.value.video}`]
  if (allowsAudioReferences.value) parts.push(`音 ${aud}/${mediaCounts.value.audio}`)
  return parts.join(' · ')
})

const activeCharCount = computed(() => mode.value === 'text' ? Array.from(prompt.value.trim()).length : refCharCount.value)
const charLimit = computed(() => current.value?.maxPromptChars ?? 20000)
const charMeterClass = computed(() => {
  if (activeCharCount.value > charLimit.value) return 'vs-char-meter vs-char-meter--over'
  if (activeCharCount.value > charLimit.value * 0.85) return 'vs-char-meter vs-char-meter--warn'
  return 'vs-char-meter'
})

const viewfinderStyle = computed(() => {
  const map: Record<string, string> = {
    '16:9': '16 / 9',
    '9:16': '9 / 16',
    '21:9': '21 / 9',
    '4:3': '4 / 3',
    '3:4': '3 / 4',
    '1:1': '1 / 1',
    adaptive: '16 / 9',
  }
  return { '--vs-aspect': map[ratio.value] || '16 / 9' }
})

const timecodeText = computed(() => {
  if (smartDuration.value) return 'AUTO'
  return `00:${String(duration.value).padStart(2, '0')}`
})

const durationPresets = computed(() => {
  const model = current.value
  if (!model) return [5, 10, 15]
  const candidates = [3, 4, 5, 8, 10, 15, 20, 30, 45]
  const list = candidates.filter((sec) => sec >= model.durationMin && sec <= model.durationMax)
  if (!list.includes(model.durationMin)) list.unshift(model.durationMin)
  if (!list.includes(model.durationMax)) list.push(model.durationMax)
  return list
})

const canSubmit = computed(() => {
  if (!current.value || submitting.value) return false
  if (supportsText.value && !current.value.ready) return false
  if (mode.value === 'reference' && !assets.value.length) return false
  if (mode.value === 'text' && !prompt.value.trim()) return false
  return true
})

function ratioRectClass(value: string): string {
  const key = value.replace(':', '-')
  return `vs-ratio-rect vs-ratio-rect--${key}`
}

function ratioDisplay(value: string): string {
  return value === 'adaptive' ? '自适应' : value
}

function priceForResolution(model: VideoModelOption | null, res: string): string {
  const credits = model?.credits?.[res]
  return typeof credits === 'number' ? formatRmbFromCredits(credits) : '未定价'
}

function modelHighlight(model: VideoModelOption): string {
  if (model.family === 'happywan') return 'NEW · 45s'
  if (model.family === 'seedance25') return '4K · 30s'
  if (model.family === 'magi') return '文生+参考'
  if (model.family === 'minimax') return 'V2'
  return `${model.durationMax}s`
}

function modelCapSummary(model: VideoModelOption): string[] {
  const tags: string[] = []
  const maxRes = model.resolutions[model.resolutions.length - 1]
  if (maxRes) tags.push(maxRes)
  tags.push(`${model.durationMin}–${model.durationMax}s`)
  if (model.family === 'happywan' || model.family === 'magi' || model.family === 'seedance25') tags.push('文生/参考')
  else tags.push('参考')
  if ((model.refAudioCountMax ?? 0) > 0) tags.push('含音频参考')
  return tags
}

function applyModel(next: VideoModelOption | undefined) {
  if (!next) return
  modelId.value = next.id
  if (!next.resolutions.includes(resolution.value)) resolution.value = next.resolutions[0] || ''
  if (!next.aspectRatios.includes(ratio.value)) ratio.value = next.aspectRatios[0] || ''
  if (duration.value < next.durationMin || duration.value > next.durationMax) {
    duration.value = Math.min(next.durationMax, Math.max(next.durationMin, 5))
  }
  if (!next.smartDuration) smartDuration.value = false
  audio.value = !!next.audio
  const modes = next.promptExpansionModes || []
  if (modes.length && !modes.includes(promptExpansion.value)) {
    promptExpansion.value = next.promptExpansionDefault || modes[0] || 'balanced'
  }
  if (!(next.family === 'magi' || next.family === 'seedance25' || next.family === 'happywan')) {
    mode.value = 'reference'
  }
  if (!next.refAudioCountMax) {
    assets.value = assets.value.filter((item) => item.kind !== 'audio')
  }
}

function pickModel(item: VideoModelOption) {
  applyModel(item)
  modelPopoverOpen.value = false
}

function selectMode(value: unknown) {
  if (value === 'reference' || (value === 'text' && supportsText.value)) {
    mode.value = value
  }
}

async function loadModels() {
  const res = await videoApi.models()
  models.value = res.data.data || []
  const preferred = models.value.find((item) => item.id === modelId.value)
    || models.value.find((item) => item.family === 'happywan' && item.ready)
    || models.value[0]
  applyModel(preferred)
}

async function loadTasks() {
  const res = await videoApi.list()
  tasks.value = res.data.data || []
  if (selectedTaskId.value !== null && !tasks.value.some((t) => t.id === selectedTaskId.value)) {
    selectedTaskId.value = null
  }
}

function mediaSizeError(kind: 'image' | 'video' | 'audio', size: number): string | null {
  const model = current.value
  if (!model) return null
  const limit = kind === 'image' ? model.imageMaxMb : kind === 'video' ? model.videoMaxMb : model.audioMaxMb
  if (!limit) return null
  const bytes = limit * 1024 * 1024
  const name = kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频'
  const strictLess = kind === 'image' && model.family === 'seedance'
  if (strictLess ? size >= bytes : size > bytes) return strictLess ? `${name}需小于 ${limit}MB` : `${name}不能超过 ${limit}MB`
  return null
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

function readMediaMeta(file: File, kind: 'video' | 'audio' = 'video'): Promise<{ duration: number; width: number; height: number }> {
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
      canvas.width = 96
      canvas.height = 96
      canvas.getContext('2d')?.drawImage(video, 0, 0, 96, 96)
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
  if (isHappyWan.value) {
    if (type.startsWith('audio/') || /\.(wav|mp3)$/.test(name)) {
      return (['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3'].includes(type) || /\.(wav|mp3)$/.test(name)) ? 'audio' : null
    }
    if (['video/mp4', 'video/quicktime'].includes(type) || /\.(mp4|mov)$/.test(name)) return 'video'
    if (
      ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/tiff', 'image/gif', 'image/heic', 'image/heif'].includes(type)
      || /\.(png|jpe?g|webp|bmp|tiff?|gif|heic|heif)$/.test(name)
    ) return 'image'
    return null
  }
  if (current.value?.family === 'minimax') {
    const wavMp3 = ['audio/wav', 'audio/wave', 'audio/x-wav', 'audio/mpeg', 'audio/mp3'].includes(type) || /\.(wav|mp3)$/.test(name)
    if (wavMp3 && allowsAudioReferences.value) return 'audio'
    if (['video/mp4', 'video/quicktime'].includes(type) || /\.(mp4|mov)$/.test(name)) return 'video'
    if (['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(type) || /\.(jpe?g|png|webp|heic|heif)$/.test(name)) return 'image'
    return null
  }
  if (supportsText.value) {
    if (['image/png', 'image/jpeg', 'image/webp'].includes(type) || /\.(png|jpe?g|webp)$/.test(name)) return 'image'
    if (['video/mp4', 'video/quicktime'].includes(type) || /\.(mp4|mov)$/.test(name)) return 'video'
    if (['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3'].includes(type) || /\.(wav|mp3)$/.test(name)) return 'audio'
    return null
  }
  const seedance = current.value?.family === 'seedance'
  if (type.startsWith('audio/') || /\.(wav|mp3)$/.test(name)) return seedance ? 'audio' : null
  if (type.startsWith('video/') || /\.(mp4|mov)$/.test(name)) return 'video'
  if (!seedance) {
    if (type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) return 'image'
    return null
  }
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|tiff?|gif|heic|heif)$/.test(name)) return 'image'
  return null
}

function triggerAssetPicker() {
  fileInput.value?.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (files.length) void addMixed(files)
  if (fileInput.value) fileInput.value.value = ''
}

function onStudioDragEnter(event: DragEvent) {
  if (!event.dataTransfer?.types?.includes('Files')) return
  dragDepth += 1
  draggingFiles.value = true
}

function onStudioDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) draggingFiles.value = false
}

function onStudioDrop(event: DragEvent) {
  dragDepth = 0
  draggingFiles.value = false
  const files = Array.from(event.dataTransfer?.files || [])
  if (!files.length) return
  if (mode.value !== 'reference') mode.value = 'reference'
  void addMixed(files)
}

async function addMixed(files: File[]) {
  const known = files.filter((file) => classifyFile(file))
  if (known.length < files.length) {
    warning(allowsAudioReferences.value ? '只接收支持格式的图片、视频或音频' : '只接收图片或视频')
  }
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
    let fileDuration: number | undefined
    if (kind === 'image') {
      const pixels = await imagePixelError(file)
      if (pixels) { warning(pixels); continue }
    }
    if (kind === 'video' || kind === 'audio') {
      const clip = kind === 'audio' ? audioBounds.value : bounds
      const label = kind === 'audio' ? '参考音频' : '参考视频'
      try {
        const meta = await readMediaMeta(file, kind)
        fileDuration = meta.duration
        if (kind === 'video') {
          const pixels = pixelError(meta.width, meta.height)
          if (pixels) { warning(pixels); continue }
        }
      } catch (e) {
        if (!isSeedance25.value) { error(e, `无法读取${label}时长`); continue }
      }
      const used = assets.value.filter((item) => item.kind === kind).reduce((sum, item) => sum + (item.duration || 0), 0)
      if (fileDuration !== undefined && !isSeedance25.value) {
        if (fileDuration < clip.eachMin || fileDuration > clip.eachMax + 0.05) {
          warning(`${modelName}${label}每段需在 ${clip.eachMin}–${clip.eachMax} 秒`)
          continue
        }
        if (used + fileDuration > clip.totalMax + 0.05) {
          warning(`${modelName}${label}总时长不超过 ${clip.totalMax} 秒`)
          continue
        }
      }
    }
    const preview = kind === 'image' ? URL.createObjectURL(file) : kind === 'video' ? await videoPoster(file) : ''
    uploading.value = true
    try {
      const stored = await ossApi.upload(file, 'inputs')
      assets.value = [...assets.value, { id: randomUUID(), kind, url: stored.publicUrl, preview, duration: fileDuration }]
    } catch (e) {
      error(e, '上传失败')
    } finally {
      uploading.value = false
    }
  }
}

function removeAsset(id: string) {
  assets.value = assets.value.filter((item) => item.id !== id)
}

function canMoveAsset(id: string, delta: number): boolean {
  const currentAsset = assets.value.find((item) => item.id === id)
  if (!currentAsset) return false
  const same = assets.value.filter((item) => item.kind === currentAsset.kind)
  const index = same.findIndex((item) => item.id === id)
  const next = index + delta
  return next >= 0 && next < same.length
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

function insertAssetMention(asset: MentionAsset) {
  promptBox.value?.insertAsset(asset)
}

function applyPreset(preset: StoryboardPreset) {
  if (supportsText.value) {
    mode.value = 'text'
    prompt.value = preset.prompt
  } else {
    mode.value = 'reference'
    void nextTick(() => promptBox.value?.setText(preset.prompt))
  }
  if (current.value?.aspectRatios.includes(preset.ratio)) {
    ratio.value = preset.ratio
  }
  if (current.value) {
    smartDuration.value = false
    duration.value = Math.min(current.value.durationMax, Math.max(current.value.durationMin, preset.duration))
  }
  success(`已载入分镜「${preset.title}」`)
}

function selectTask(task: VideoTask) {
  selectedTaskId.value = task.id
  stageView.value = 'theater'
  promptExpanded.value = false
}

function openTheater() {
  stageView.value = 'theater'
  if (selectedTaskId.value === null && tasks.value.length) {
    selectedTaskId.value = tasks.value[0].id
  }
}

function openViewfinder() {
  selectedTaskId.value = null
  stageView.value = 'theater'
}

function taskAssetSummary(task: VideoTask): string {
  if (task.mode === 'text') return '文生视频'
  const items = extractTaskReferences(task.inputMedia)
  if (!items.length) return '参考生视频'
  const img = items.filter((item) => item.kind === 'image').length
  const vid = items.filter((item) => item.kind === 'video').length
  const aud = items.filter((item) => item.kind === 'audio').length
  const parts: string[] = []
  if (img) parts.push(`${img} 图`)
  if (vid) parts.push(`${vid} 视`)
  if (aud) parts.push(`${aud} 音`)
  return parts.join(' · ')
}

function pulseConsoleDock() {
  dockReusedPulse.value = false
  window.clearTimeout(dockPulseTimer)
  void nextTick(() => {
    dockReusedPulse.value = true
    dockPulseTimer = window.setTimeout(() => { dockReusedPulse.value = false }, 950)
  })
}

async function reuseTaskScript(task: VideoTask) {
  modelPopoverOpen.value = false
  ratioPopoverOpen.value = false
  resPopoverOpen.value = false
  durationPopoverOpen.value = false
  expansionPopoverOpen.value = false

  const codeLower = String(task.model || '').trim().toLowerCase()
  const matched = models.value.find((m) => task.logicalModelId !== null && m.id === task.logicalModelId)
    || models.value.find((m) => m.code === task.model)
    || models.value.find((m) => codeLower && m.code.toLowerCase() === codeLower)
  if (matched) applyModel(matched)

  const targetModel = current.value
  const matchedResolution = targetModel?.resolutions.find(
    (item) => item.toLowerCase() === String(task.resolution || '').trim().toLowerCase(),
  )
  if (matchedResolution) resolution.value = matchedResolution

  const matchedRatio = targetModel?.aspectRatios.find(
    (item) => item.toLowerCase() === String(task.ratio || '').trim().toLowerCase(),
  )
  if (matchedRatio) ratio.value = matchedRatio

  if (task.duration === -1) {
    smartDuration.value = Boolean(targetModel?.smartDuration)
  } else if (typeof task.duration === 'number' && Number.isFinite(task.duration) && task.duration > 0 && targetModel) {
    smartDuration.value = false
    duration.value = Math.min(targetModel.durationMax, Math.max(targetModel.durationMin, Math.round(task.duration)))
  }

  if (targetModel?.audio) {
    audio.value = Boolean(task.audio)
  } else {
    audio.value = false
  }

  const expModes = targetModel?.promptExpansionModes || []
  if (expModes.length && task.promptExpansionMode && expModes.includes(task.promptExpansionMode)) {
    promptExpansion.value = task.promptExpansionMode
  }

  const rawRefs = extractTaskReferences(task.inputMedia)
  const restoredAssets: Asset[] = rawRefs
    .filter((entry) => entry.kind !== 'audio' || allowsAudioReferences.value)
    .map((entry) => ({
      id: randomUUID(),
      kind: entry.kind,
      url: entry.url,
      preview: entry.kind === 'image' ? entry.url : '',
      duration: entry.duration,
    }))

  const useTextMode = task.mode === 'text' && supportsText.value
  if (useTextMode) {
    mode.value = 'text'
    assets.value = []
    prompt.value = task.prompt || ''
    refCharCount.value = 0
    refHasContent.value = false
  } else {
    mode.value = 'reference'
    prompt.value = ''
    assets.value = restoredAssets
    await nextTick()
    promptBox.value?.setRichPrompt(task.prompt || '', labeledAssets.value)
  }

  pulseConsoleDock()
  await nextTick()
  dockRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  if (useTextMode) {
    dockRef.value?.querySelector<HTMLTextAreaElement>('textarea[data-slot="textarea"]')?.focus()
  } else {
    promptBox.value?.focusEnd()
  }

  const summaryParts: string[] = []
  if (targetModel) summaryParts.push(targetModel.name)
  if (resolution.value) summaryParts.push(resolution.value)
  if (ratio.value) summaryParts.push(ratioDisplay(ratio.value))
  summaryParts.push(smartDuration.value ? '智能时长' : `${duration.value}s`)
  if (targetModel?.audio) summaryParts.push(audio.value ? '有声' : '静音')
  if (!useTextMode && restoredAssets.length) summaryParts.push(`${restoredAssets.length} 个素材`)
  const fallbackNote = !matched && task.model ? '（原模型不可用，已用当前模型载入）' : ''
  success(`已复用剧本：${summaryParts.join(' · ')}${fallbackNote}`)
}

async function copyTaskPrompt(text: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copiedPrompt.value = true
    window.setTimeout(() => { copiedPrompt.value = false }, 1800)
    success('已复制提示词')
  } catch {
    warning('当前浏览器不支持自动复制')
  }
}

function downloadTaskVideo(task: VideoTask) {
  if (!task.resultUrl) return
  const link = document.createElement('a')
  link.href = task.resultUrl
  link.download = `${task.taskNo || 'video'}.mp4`
  link.target = '_blank'
  link.rel = 'noopener'
  link.click()
}

async function captureCurrentFrameAsRef() {
  const video = playerRef.value
  if (!video || !video.videoWidth || !video.videoHeight || capturingFrame.value) {
    warning('视频尚未加载完成，无法截取画面')
    return
  }
  capturingFrame.value = true
  try {
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法初始化画布')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('当前视频跨域限制无法直接截帧')
    const file = new File([blob], `frame-${Date.now()}.png`, { type: 'image/png' })
    mode.value = 'reference'
    await addReferences([file])
    success('已截取当前帧加入参考素材')
  } catch (e) {
    error(e, '无法截取当前帧，请下载后上传')
  } finally {
    capturingFrame.value = false
  }
}

function onTextareaKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    void submit()
  }
}

function clearPrompt() {
  if (mode.value === 'text') prompt.value = ''
  else promptBox.value?.clear()
}

async function submit() {
  if (!current.value || submitting.value) return
  if (supportsText.value && !current.value.ready) return
  const parts = mode.value === 'reference' ? (promptBox.value?.parts() || []) : []
  const plainPrompt = prompt.value.trim()
  if (mode.value === 'text') {
    if (!plainPrompt) { warning('请填写提示词'); return }
    if (Array.from(plainPrompt).length > current.value.maxPromptChars) {
      warning(`提示词最长 ${current.value.maxPromptChars} 字`)
      return
    }
  }
  if (mode.value === 'reference') {
    const hasContent = parts.some((part) => part.type !== 'text' || (part.text || '').trim())
    if (!assets.value.length) {
      warning(allowsAudioReferences.value ? '请上传参考图、参考视频或参考音频' : '请上传参考图或参考视频')
      return
    }
    if (!hasContent && !isSeedance25.value && !isHappyWan.value) {
      warning('请填写提示词或用 @ 引用素材')
      return
    }
  }
  submitting.value = true
  try {
    const created = await videoApi.create({
      logicalModelId: current.value.id,
      prompt: mode.value === 'text' ? plainPrompt : undefined,
      parts: mode.value === 'reference' ? parts : undefined,
      mode: mode.value,
      resolution: resolution.value,
      ratio: ratio.value,
      duration: smartDuration.value ? -1 : duration.value,
      audio: current.value.audio ? audio.value : undefined,
      promptExpansionMode: current.value.promptExpansionModes?.length ? promptExpansion.value : undefined,
      references: mode.value === 'reference'
        ? assets.value.map((item) => ({ kind: item.kind, url: item.url, duration: item.duration }))
        : undefined,
    })
    success('已开拍，进入片场显影队列')
    await loadTasks()
    const createdId = created.data?.data?.id
    if (createdId) {
      selectedTaskId.value = createdId
      stageView.value = 'theater'
    }
  } catch (e) {
    error(e, '提交失败')
  } finally {
    submitting.value = false
  }
}

function statusText(status: string): string {
  if (status === 'completed') return '已完成'
  if (status === 'failed') return '渲染失败'
  if (status === 'in_progress') return '显影合成中'
  return '队列调度中'
}

function stageStepState(task: VideoTask, step: number): 'done' | 'active' | 'idle' {
  const p = task.progress || 0
  if (step === 1) return 'done'
  if (step === 2) return task.status === 'submitted' ? 'active' : 'done'
  if (step === 3) return task.status === 'in_progress' && p < 85 ? 'active' : p >= 85 ? 'done' : 'idle'
  return p >= 85 ? 'active' : 'idle'
}

function formatClipDuration(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec)) return ''
  return `${sec.toFixed(sec >= 10 ? 0 : 1)}s`
}

function formatTaskDuration(d: number): string {
  return d === -1 ? '智能' : `${d}s`
}

let timer = 0
onMounted(async () => {
  try {
    await Promise.all([loadModels(), loadTasks()])
    if (tasks.value.length && selectedTaskId.value === null) {
      selectedTaskId.value = tasks.value[0].id
    }
  } catch (e) {
    error(e, '加载失败')
  } finally {
    loading.value = false
  }
  timer = window.setInterval(() => {
    if (pending.value) void loadTasks().catch(() => {})
  }, 4000)
})
onUnmounted(() => {
  window.clearInterval(timer)
  window.clearTimeout(dockPulseTimer)
})
</script>

<template>
  <div
    class="vs-studio"
    :data-vs-theme="studioTheme"
    @dragenter.prevent="onStudioDragEnter"
    @dragover.prevent
    @dragleave.prevent="onStudioDragLeave"
    @drop.prevent="onStudioDrop"
  >
    <!-- Global Drag & Drop Cinema Overlay -->
    <div v-if="draggingFiles" class="vs-drop-overlay" aria-live="polite">
      <div class="vs-drop-icon">
        <Upload class="size-6" />
      </div>
      <p class="vs-drop-title">松手加入多模态参考素材轨</p>
      <p class="vs-drop-sub">{{ allowsAudioReferences ? '支持图片、视频与参考音频，自动切入参考创作模式' : '支持参考图片与参考视频' }}</p>
    </div>

    <!-- Hidden File Picker Primitive -->
    <DsFileInput
      ref="fileInput"
      :accept="referenceAccept"
      multiple
      @change="onFileInputChange"
    />

    <!-- Top Cinema Slate Header -->
    <header class="vs-slate">
      <div class="vs-slate-brand">
        <span class="vs-rec-badge">
          <span :class="pending ? 'vs-rec-dot' : 'vs-rec-dot vs-rec-dot--idle'" />
          {{ pending ? 'RENDER' : 'STUDIO' }}
        </span>
        <h1 class="vs-slate-title">视频片场</h1>
        <span v-if="current" class="vs-slate-spec">
          {{ current.name }} · {{ resolution || '—' }} · {{ ratioDisplay(ratio) }} · {{ timecodeText }}
        </span>
      </div>

      <div class="vs-slate-center">
        <div class="vs-segmented" role="tablist" aria-label="视图切换">
          <Button
            type="button"
            variant="ghost"
            :class="stageView === 'theater' && selectedTask ? 'vs-seg-btn vs-seg-btn--active' : 'vs-seg-btn'"
            @click="openTheater"
          >
            <MonitorPlay class="size-3.5" />
            放映厅
          </Button>
          <Button
            type="button"
            variant="ghost"
            :class="stageView === 'theater' && !selectedTask ? 'vs-seg-btn vs-seg-btn--active' : 'vs-seg-btn'"
            @click="openViewfinder"
          >
            <Aperture class="size-3.5" />
            取景器
          </Button>
          <Button
            type="button"
            variant="ghost"
            :class="stageView === 'gallery' ? 'vs-seg-btn vs-seg-btn--active' : 'vs-seg-btn'"
            @click="stageView = 'gallery'"
          >
            <LayoutGrid class="size-3.5" />
            片库墙
          </Button>
        </div>
      </div>

      <div class="vs-slate-right">
        <span v-if="activeTaskCount > 0" class="vs-queue-pill">
          <LoaderCircle class="size-3 animate-spin" />
          {{ activeTaskCount }} 支显影中
        </span>
        <Button
          type="button"
          variant="ghost"
          class="vs-icon-btn"
          :aria-label="studioTheme === 'dark' ? '切换到浅色影棚模式' : '切换到影院暗房模式'"
          @click="toggleStudioTheme"
        >
          <Sun v-if="studioTheme === 'dark'" class="size-3.5" />
          <Moon v-else class="size-3.5" />
          <span>{{ studioTheme === 'dark' ? '浅色影棚' : '影院暗房' }}</span>
        </Button>
        <Button
          v-if="stageView === 'theater'"
          type="button"
          variant="ghost"
          :class="showReel ? 'vs-icon-btn vs-icon-btn--active' : 'vs-icon-btn'"
          :aria-label="showReel ? '收起胶片片库' : '展开胶片片库'"
          @click="showReel = !showReel"
        >
          <PanelRightClose v-if="showReel" class="size-4" />
          <PanelRightOpen v-else class="size-4" />
          片库 {{ tasks.length }}
        </Button>
      </div>
    </header>

    <!-- Main Cinema Workspace -->
    <div v-if="loading" class="vs-loading-stage">
      <LoaderCircle class="size-6 animate-spin" />
      <span>正在校准片场设备与模型列表…</span>
    </div>

    <div v-else class="vs-workspace">
      <div class="vs-main-column">
        <!-- GALLERY WALL MODE -->
        <section v-if="stageView === 'gallery'" class="vs-stage vs-stage--gallery" aria-label="影片片库墙">
          <div v-if="filteredTasks.length" class="vs-gallery-grid">
            <article
              v-for="task in filteredTasks"
              :key="task.id"
              :class="selectedTaskId === task.id ? 'vs-gallery-card vs-gallery-card--selected' : 'vs-gallery-card'"
              @click="selectTask(task)"
            >
              <div class="vs-gallery-thumb">
                <video
                  v-if="task.resultUrl"
                  class="vs-gallery-video"
                  :src="task.resultUrl"
                  preload="metadata"
                  muted
                  playsinline
                />
                <div v-else-if="task.status === 'failed'" class="vs-failed-icon">
                  <AlertCircle class="size-5" />
                </div>
                <div v-else class="vs-dev-status">
                  <LoaderCircle class="size-4 animate-spin" />
                  <span>{{ task.progress }}%</span>
                </div>
                <div
                  v-if="task.status !== 'completed' && task.status !== 'failed'"
                  class="vs-reel-progress-bar"
                >
                  <div class="vs-reel-progress-fill" :style="{ width: `${Math.max(10, task.progress)}%` }" />
                </div>
                <div v-if="task.resultUrl" class="vs-gallery-play">
                  <span class="vs-gallery-play-circle">
                    <Play class="size-4" />
                  </span>
                </div>
              </div>
              <div class="vs-gallery-body">
                <div class="vs-gallery-top">
                  <span class="vs-chip-mono vs-chip-model">{{ task.model || task.providerName }}</span>
                  <span class="vs-chip-mono">{{ task.resolution }} · {{ formatTaskDuration(task.duration) }}</span>
                </div>
                <p class="vs-gallery-prompt">{{ task.prompt || '全模态参考视频生成' }}</p>
                <div class="vs-gallery-foot">
                  <span class="vs-gallery-meta">
                    {{ ratioDisplay(task.ratio) }} · {{ taskAssetSummary(task) }}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    class="vs-card-reuse-btn"
                    @click.stop="reuseTaskScript(task)"
                  >
                    <RotateCcw class="size-3" />
                    复用剧本
                  </Button>
                </div>
              </div>
            </article>
          </div>
          <div v-else class="vs-viewfinder-wrap">
            <p class="vs-vf-sub">当前筛选下还没有视频成片，在下方导演台写下第一句分镜即刻开拍。</p>
            <Button type="button" variant="ghost" class="vs-action-pill" @click="openViewfinder">
              <Aperture class="size-3.5" />
              返回光学取景器
            </Button>
          </div>
        </section>

        <!-- THEATER MODE: Screening Player / Developing Visualizer / Optical Viewfinder -->
        <section v-else class="vs-stage" aria-label="主放映舞台">
          <!-- Selected Task Screening -->
          <section v-if="selectedTask" class="vs-screening">
            <!-- Completed Video Player -->
            <div v-if="selectedTask.resultUrl" class="vs-player-frame">
              <video
                ref="playerRef"
                class="vs-player-video"
                :src="selectedTask.resultUrl"
                controls
                playsinline
                crossorigin="anonymous"
              />
            </div>

            <!-- Failed Diagnostic Panel -->
            <div v-else-if="selectedTask.status === 'failed'" class="vs-failed-stage">
              <div class="vs-failed-icon">
                <AlertCircle class="size-5" />
              </div>
              <p class="vs-vf-headline">渲染任务未能完成</p>
              <p class="vs-failed-msg">{{ selectedTask.errorMessage || '上游推理异常，未扣减费用。' }}</p>
              <Button type="button" variant="ghost" class="vs-action-pill vs-action-pill--primary" @click="reuseTaskScript(selectedTask)">
                <RotateCcw class="size-3.5" />
                复用剧本重试
              </Button>
            </div>

            <!-- Developing / Rendering Progress Visualizer -->
            <div v-else class="vs-developing">
              <div class="vs-scanbeam" aria-hidden="true" />
              <div class="vs-dev-percent">{{ selectedTask.progress }}%</div>
              <div class="vs-dev-status">
                <LoaderCircle class="size-3.5 animate-spin" />
                <span>{{ statusText(selectedTask.status) }} · 关闭页面后仍会在云端继续完成</span>
              </div>
              <div class="vs-dev-bar" aria-hidden="true">
                <div class="vs-dev-bar-fill" :style="{ width: `${Math.max(8, selectedTask.progress)}%` }" />
              </div>
              <div class="vs-dev-steps">
                <span
                  v-for="(label, idx) in ['任务入库', '算力调度', '光影合成', '转存片库']"
                  :key="label"
                  :class="stageStepState(selectedTask, idx + 1) === 'done'
                    ? 'vs-dev-step vs-dev-step--done'
                    : stageStepState(selectedTask, idx + 1) === 'active'
                      ? 'vs-dev-step vs-dev-step--active'
                      : 'vs-dev-step'"
                >
                  {{ label }}
                </span>
              </div>
            </div>

            <!-- Film Slate Metadata & Director Actions Strip -->
            <div class="vs-meta-strip">
              <div class="vs-meta-info">
                <div class="vs-meta-tags">
                  <span class="vs-chip-mono vs-chip-model">{{ selectedTask.model || selectedTask.providerName }}</span>
                  <span class="vs-chip-mono">{{ selectedTask.resolution }}</span>
                  <span class="vs-chip-mono">{{ ratioDisplay(selectedTask.ratio) }}</span>
                  <span class="vs-chip-mono">{{ formatTaskDuration(selectedTask.duration) }}</span>
                  <span class="vs-chip-mono">{{ selectedTask.audio ? '有声' : '静音' }}</span>
                </div>
                <p
                  :class="promptExpanded ? 'vs-meta-prompt' : 'vs-meta-prompt vs-meta-prompt--clamp'"
                  @click="promptExpanded = !promptExpanded"
                >
                  {{ selectedTask.prompt || '无文本提示词（纯多模态参考生成）' }}
                </p>
              </div>
              <div class="vs-meta-actions">
                <Button type="button" variant="ghost" class="vs-action-pill vs-action-pill--primary" @click="reuseTaskScript(selectedTask)">
                  <RotateCcw class="size-3.5" />
                  复用剧本
                </Button>
                <Button
                  v-if="selectedTask.prompt"
                  type="button"
                  variant="ghost"
                  class="vs-action-pill"
                  @click="copyTaskPrompt(selectedTask.prompt)"
                >
                  <Check v-if="copiedPrompt" class="size-3.5" />
                  <Copy v-else class="size-3.5" />
                  {{ copiedPrompt ? '已复制' : '复制剧本' }}
                </Button>
                <Button
                  v-if="selectedTask.resultUrl"
                  type="button"
                  variant="ghost"
                  class="vs-action-pill"
                  :disabled="capturingFrame"
                  @click="captureCurrentFrameAsRef"
                >
                  <LoaderCircle v-if="capturingFrame" class="size-3.5 animate-spin" />
                  <Camera v-else class="size-3.5" />
                  截帧作参考
                </Button>
                <Button
                  v-if="selectedTask.resultUrl"
                  type="button"
                  variant="ghost"
                  class="vs-action-pill"
                  @click="downloadTaskVideo(selectedTask)"
                >
                  <Download class="size-3.5" />
                  下载 MP4
                </Button>
              </div>
            </div>
          </section>

          <!-- Optical Viewfinder Stage (Standby / New Shot Composition) -->
          <section v-else class="vs-viewfinder-wrap">
            <div class="vs-viewfinder" :style="viewfinderStyle">
              <div class="vs-vf-grid" aria-hidden="true" />
              <span class="vs-vf-corner vs-vf-corner--tl" aria-hidden="true" />
              <span class="vs-vf-corner vs-vf-corner--tr" aria-hidden="true" />
              <span class="vs-vf-corner vs-vf-corner--bl" aria-hidden="true" />
              <span class="vs-vf-corner vs-vf-corner--br" aria-hidden="true" />

              <div class="vs-vf-osd-top" aria-hidden="true">
                <span>REC ● STANDBY</span>
                <span>{{ current?.name || 'CINEMA' }} · {{ resolution || '1080P' }}</span>
              </div>

              <div class="vs-vf-center">
                <div class="vs-vf-crosshair">
                  <Clapperboard class="size-4" />
                </div>
                <h2 class="vs-vf-headline">准备好执导你的下一支影片</h2>
                <p class="vs-vf-sub">
                  拖入图片、视频或音频，或直接写下镜头语言；上方取景框会随所选画幅实时校准构图。
                </p>
              </div>

              <div class="vs-vf-osd-bottom" aria-hidden="true">
                <span>FRAME {{ ratioDisplay(ratio) }}</span>
                <span>TC {{ timecodeText }} · {{ current?.audio && audio ? 'AUDIO ON' : 'MUTE' }}</span>
              </div>
            </div>

            <!-- 4 Curated Director Storyboard Presets -->
            <div class="vs-presets" aria-label="导演分镜灵感预设">
              <Button
                v-for="preset in DIRECTOR_PRESETS"
                :key="preset.id"
                type="button"
                variant="ghost"
                class="vs-preset-card"
                @click="applyPreset(preset)"
              >
                <div class="vs-preset-top">
                  <span class="vs-preset-title">{{ preset.title }}</span>
                  <span class="vs-preset-tag">{{ preset.tag }}</span>
                </div>
                <span class="vs-preset-desc">{{ preset.desc }}</span>
              </Button>
            </div>
          </section>
        </section>

        <!-- Bottom Floating Glass Director Composer Dock -->
        <section class="vs-dock-region" aria-label="导演创作台">
          <form
            v-if="current"
            ref="dockRef"
            :class="dockReusedPulse ? 'vs-dock vs-dock--reused' : 'vs-dock'"
            @submit.prevent="submit"
          >
            <!-- Layer 1: Multimodal Magnetic Asset Rail (Reference mode) -->
            <div v-if="mode === 'reference'" class="vs-asset-rail">
              <Button
                type="button"
                variant="ghost"
                class="vs-asset-add"
                :disabled="uploading"
                :aria-label="allowsAudioReferences ? '上传图片、视频或参考音频' : '上传图片或视频'"
                @click="triggerAssetPicker"
              >
                <LoaderCircle v-if="uploading" class="size-4 animate-spin" />
                <Plus v-else class="size-4" />
                <span>{{ uploading ? '上传中…' : '添加参考素材' }}</span>
              </Button>

              <div
                v-for="asset in labeledAssets"
                :key="asset.id"
                class="vs-asset-chip"
              >
                <Button
                  type="button"
                  variant="ghost"
                  class="vs-asset-trigger"
                  :aria-label="`插入引用 ${asset.label}`"
                  @click="insertAssetMention(asset)"
                >
                  <img v-if="asset.preview" :src="asset.preview" alt="" class="vs-asset-thumb" />
                  <span v-else class="vs-asset-thumb">
                    <Music v-if="asset.kind === 'audio'" class="size-4" />
                    <Film v-else class="size-4" />
                  </span>
                  <span class="vs-asset-meta">
                    <span class="vs-asset-label">{{ asset.label }}</span>
                    <span v-if="asset.duration" class="vs-asset-dur">{{ formatClipDuration(asset.duration) }}</span>
                  </span>
                </Button>

                <span class="vs-asset-ops">
                  <Button
                    type="button"
                    variant="ghost"
                    class="vs-asset-op-btn"
                    :aria-label="`前移${asset.label}`"
                    :disabled="!canMoveAsset(asset.id, -1)"
                    @click="moveAsset(asset.id, -1)"
                  >
                    <ChevronLeft class="size-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    class="vs-asset-op-btn"
                    :aria-label="`后移${asset.label}`"
                    :disabled="!canMoveAsset(asset.id, 1)"
                    @click="moveAsset(asset.id, 1)"
                  >
                    <ChevronRight class="size-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    class="vs-asset-op-btn"
                    :aria-label="`移除${asset.label}`"
                    @click="removeAsset(asset.id)"
                  >
                    <X class="size-3" />
                  </Button>
                </span>
              </div>

              <span class="vs-quota-text">{{ assetSummary }}</span>
            </div>

            <!-- Layer 2: Director Script Input -->
            <div class="vs-prompt-stage">
              <div class="vs-prompt-shell">
                <Textarea
                  v-if="mode === 'text'"
                  v-model="prompt"
                  class="vs-textarea"
                  :rows="3"
                  :maxlength="current.maxPromptChars * 2"
                  required
                  placeholder="描述画面构图、运镜轨迹、光影氛围与声场细节…（按 ⌘↵ 立即开拍）"
                  aria-label="提示词"
                  @keydown="onTextareaKeydown"
                />
                <VideoPromptBox
                  v-else
                  ref="promptBox"
                  :assets="labeledAssets"
                  @change="(meta) => { refCharCount = meta.charCount; refHasContent = meta.hasContent }"
                  @submit="submit"
                />
                <div class="vs-prompt-corner">
                  <Button
                    v-if="activeCharCount > 0"
                    type="button"
                    variant="ghost"
                    class="vs-asset-op-btn"
                    aria-label="清空提示词"
                    @click="clearPrompt"
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                  <span :class="charMeterClass">{{ activeCharCount }} / {{ charLimit }}</span>
                </div>
              </div>
            </div>

            <!-- Layer 3: Tactile Instrument Control Strip -->
            <div class="vs-control-strip">
              <div class="vs-controls-left">
                <!-- 1. Flagship Model Showcase Popover -->
                <Popover v-model:open="modelPopoverOpen">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="ghost"
                      class="vs-pill-trigger vs-pill-trigger--model"
                      aria-label="视频模型"
                    >
                      <Sparkles class="size-3.5" />
                      <span>{{ current.name }}</span>
                      <ChevronDown class="size-3.5 opacity-60" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--models">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">选择视频引擎</span>
                      <span class="vs-pop-sub">共 {{ models.length }} 个可用模型</span>
                    </div>
                    <div class="vs-model-grid">
                      <Button
                        v-for="item in models"
                        :key="item.id"
                        type="button"
                        variant="ghost"
                        :class="item.id === modelId ? 'vs-model-card vs-model-card--selected' : 'vs-model-card'"
                        @click="pickModel(item)"
                      >
                        <div class="vs-model-card-head">
                          <span class="vs-model-name">{{ item.name }}</span>
                          <span
                            :class="item.family === 'happywan'
                              ? 'vs-model-badge vs-model-badge--flagship'
                              : 'vs-model-badge'"
                          >
                            {{ modelHighlight(item) }}
                          </span>
                        </div>
                        <div class="vs-model-caps">
                          <template v-for="(cap, idx) in modelCapSummary(item)" :key="cap">
                            <span v-if="idx > 0" class="vs-model-cap-sep">/</span>
                            <span>{{ cap }}</span>
                          </template>
                          <template v-if="!item.ready">
                            <span class="vs-model-cap-sep">/</span>
                            <span>未配 Key</span>
                          </template>
                        </div>
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <!-- 2. Mode Segmented Toggle -->
                <ToggleGroup
                  v-if="supportsText"
                  type="single"
                  class="vs-mode-toggle"
                  :model-value="mode"
                  @update:model-value="selectMode"
                >
                  <ToggleGroupItem value="reference">{{ referenceLabel }}</ToggleGroupItem>
                  <ToggleGroupItem value="text">文生视频</ToggleGroupItem>
                </ToggleGroup>
                <span v-else class="vs-mode-badge">{{ referenceLabel }}</span>

                <!-- 3. Aspect Ratio Popover with Optical Frame Icons -->
                <Popover v-model:open="ratioPopoverOpen">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="ghost"
                      class="vs-pill-trigger"
                      aria-label="画面比例"
                    >
                      <span class="vs-ratio-box" aria-hidden="true">
                        <span :class="ratioRectClass(ratio)" />
                      </span>
                      <span class="vs-pill-mono">{{ ratioDisplay(ratio) }}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--compact">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">画幅比例</span>
                      <span class="vs-pop-sub">实时同步取景器</span>
                    </div>
                    <div class="vs-option-grid">
                      <Button
                        v-for="item in current.aspectRatios"
                        :key="item"
                        type="button"
                        variant="ghost"
                        :class="item === ratio ? 'vs-option-btn vs-option-btn--active' : 'vs-option-btn'"
                        @click="ratio = item; ratioPopoverOpen = false"
                      >
                        <span class="vs-ratio-box" aria-hidden="true">
                          <span :class="ratioRectClass(item)" />
                        </span>
                        <span class="vs-pill-mono">{{ ratioDisplay(item) }}</span>
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <!-- 4. Resolution Popover -->
                <Popover v-model:open="resPopoverOpen">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="ghost"
                      class="vs-pill-trigger"
                      aria-label="清晰度"
                    >
                      <SlidersHorizontal class="size-3.5" />
                      <span class="vs-pill-mono">{{ resolution }}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--compact">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">成片分辨率</span>
                      <span class="vs-pop-sub">按档位展示价格</span>
                    </div>
                    <div class="vs-option-col">
                      <Button
                        v-for="item in current.resolutions"
                        :key="item"
                        type="button"
                        variant="ghost"
                        :class="item === resolution
                          ? 'vs-option-btn vs-option-row vs-option-btn--active'
                          : 'vs-option-btn vs-option-row'"
                        @click="resolution = item; resPopoverOpen = false"
                      >
                        <span class="vs-pill-mono">{{ item }}</span>
                        <span class="vs-pop-sub vs-pill-mono">{{ priceForResolution(current, item) }}</span>
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <!-- 5. Duration Slider + Presets + Smart Switch Popover -->
                <Popover v-model:open="durationPopoverOpen">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="ghost"
                      class="vs-pill-trigger"
                      aria-label="视频时长"
                    >
                      <Clock class="size-3.5" />
                      <span class="vs-pill-mono">{{ smartDuration ? '智能时长' : `${duration}s` }}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--duration">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">成片时长</span>
                      <span class="vs-duration-readout">{{ smartDuration ? 'AUTO' : `${duration}s` }}</span>
                    </div>
                    <Slider
                      :model-value="[duration]"
                      :min="current.durationMin"
                      :max="current.durationMax"
                      :step="1"
                      :disabled="smartDuration"
                      thumb-label="视频时长"
                      :thumb-value-text="`${duration} 秒`"
                      @update:model-value="(vals) => { if (typeof vals?.[0] === 'number') duration = vals[0] }"
                    />
                    <div class="vs-duration-presets">
                      <Button
                        v-for="sec in durationPresets"
                        :key="sec"
                        type="button"
                        variant="ghost"
                        :class="!smartDuration && duration === sec ? 'vs-duration-chip vs-duration-chip--active' : 'vs-duration-chip'"
                        @click="smartDuration = false; duration = sec"
                      >
                        {{ sec }}s
                      </Button>
                    </div>
                    <div v-if="current.smartDuration" class="vs-smart-row">
                      <span>智能时长（自动匹配剧本节奏）</span>
                      <Switch :model-value="smartDuration" @update:model-value="(v: boolean) => smartDuration = v" />
                    </div>
                  </PopoverContent>
                </Popover>

                <!-- 6. Audio Toggle Pill -->
                <Button
                  v-if="current.audio"
                  type="button"
                  variant="ghost"
                  :class="audio ? 'vs-pill-trigger vs-pill-trigger--on' : 'vs-pill-trigger'"
                  :aria-label="audio ? '关闭声音生成' : '开启声音生成'"
                  @click="audio = !audio"
                >
                  <Volume2 v-if="audio" class="size-3.5" />
                  <VolumeX v-else class="size-3.5" />
                  <span>{{ audio ? '有声' : '静音' }}</span>
                </Button>

                <!-- 7. Prompt Expansion Popover (MiniMax H3 Max) -->
                <Popover v-if="current.promptExpansionModes?.length" v-model:open="expansionPopoverOpen">
                  <PopoverTrigger as-child>
                    <Button type="button" variant="ghost" class="vs-pill-trigger" aria-label="提示词扩写">
                      <Wand2 class="size-3.5" />
                      <span>扩写 · {{ expansionLabels[promptExpansion] || promptExpansion }}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--compact">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">提示词扩写</span>
                      <span class="vs-pop-sub">仅 MiniMax H3 Max</span>
                    </div>
                    <div class="vs-option-col">
                      <Button
                        v-for="item in current.promptExpansionModes"
                        :key="item"
                        type="button"
                        variant="ghost"
                        :class="item === promptExpansion
                          ? 'vs-option-btn vs-option-row vs-option-btn--active'
                          : 'vs-option-btn vs-option-row'"
                        @click="promptExpansion = item; expansionPopoverOpen = false"
                      >
                        <span>{{ expansionLabels[item] || item }}</span>
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <!-- Model Spec & Upload Rules Info Popover -->
                <Popover>
                  <PopoverTrigger as-child>
                    <Button type="button" variant="ghost" class="vs-pill-trigger" aria-label="当前模型规格与素材限制">
                      <Info class="size-3.5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" :side-offset="10" :data-vs-theme="studioTheme" class="vs-popover vs-popover--hint">
                    <div class="vs-pop-head">
                      <span class="vs-pop-title">{{ current.name }} · 规格说明</span>
                      <span class="vs-pop-sub">{{ current.durationMin }}–{{ current.durationMax }}s</span>
                    </div>
                    <p class="vs-hint-copy">{{ modeHint }}</p>
                  </PopoverContent>
                </Popover>
              </div>

              <div class="vs-controls-right">
                <span v-if="!current.ready" class="vs-unready-tip">渠道尚未配置 Key</span>
                <Button
                  type="submit"
                  class="vs-cta"
                  :disabled="!canSubmit"
                >
                  <LoaderCircle v-if="submitting" class="size-4 animate-spin" />
                  <Clapperboard v-else class="size-4" />
                  <span>{{ submitting ? '调度中…' : '开拍' }}</span>
                  <span class="vs-cta-price">{{ priceText }}</span>
                </Button>
              </div>
            </div>
          </form>
          <p v-else class="vs-vf-sub">当前没有可用的视频模型，请在管理后台检查模型配置。</p>
        </section>
      </div>

      <!-- Right Collapsible Filmstrip Reel Sidebar -->
      <aside v-if="stageView === 'theater' && showReel" class="vs-reel" aria-label="胶片片库">
        <div class="vs-reel-header">
          <div class="vs-reel-title">
            <Film class="size-3.5" />
            <span>片库轨道</span>
            <span class="vs-reel-count">{{ filteredTasks.length }}</span>
          </div>
          <div class="vs-segmented">
            <Button
              type="button"
              variant="ghost"
              :class="taskFilter === 'all' ? 'vs-seg-btn vs-seg-btn--xs vs-seg-btn--active' : 'vs-seg-btn vs-seg-btn--xs'"
              @click="taskFilter = 'all'"
            >
              全部
            </Button>
            <Button
              type="button"
              variant="ghost"
              :class="taskFilter === 'active' ? 'vs-seg-btn vs-seg-btn--xs vs-seg-btn--active' : 'vs-seg-btn vs-seg-btn--xs'"
              @click="taskFilter = 'active'"
            >
              显影
            </Button>
            <Button
              type="button"
              variant="ghost"
              :class="taskFilter === 'completed' ? 'vs-seg-btn vs-seg-btn--xs vs-seg-btn--active' : 'vs-seg-btn vs-seg-btn--xs'"
              @click="taskFilter = 'completed'"
            >
              成片
            </Button>
          </div>
        </div>

        <div class="vs-reel-list">
          <div
            v-for="task in filteredTasks"
            :key="task.id"
            role="button"
            tabindex="0"
            :class="selectedTaskId === task.id ? 'vs-reel-item vs-reel-item--active' : 'vs-reel-item'"
            @click="selectTask(task)"
            @keydown.enter.prevent="selectTask(task)"
            @keydown.space.prevent="selectTask(task)"
          >
            <div class="vs-reel-thumb">
              <video
                v-if="task.resultUrl"
                :src="task.resultUrl"
                preload="metadata"
                muted
                playsinline
              />
              <AlertCircle v-else-if="task.status === 'failed'" class="size-4 opacity-70" />
              <LoaderCircle v-else class="size-4 animate-spin opacity-75" />
              <div
                v-if="task.status !== 'completed' && task.status !== 'failed'"
                class="vs-reel-progress-bar"
              >
                <div class="vs-reel-progress-fill" :style="{ width: `${Math.max(10, task.progress)}%` }" />
              </div>
            </div>

            <div class="vs-reel-info">
              <div class="vs-reel-row">
                <span class="vs-reel-model">{{ task.model || task.providerName }}</span>
                <span
                  :class="task.status === 'completed'
                    ? 'vs-status-dot vs-status-dot--completed'
                    : task.status === 'failed'
                      ? 'vs-status-dot vs-status-dot--failed'
                      : 'vs-status-dot vs-status-dot--running'"
                />
              </div>
              <span class="vs-reel-prompt">{{ task.prompt || '多模态参考视频' }}</span>
              <div class="vs-reel-foot">
                <span class="vs-reel-specs">
                  {{ task.resolution }} · {{ formatTaskDuration(task.duration) }}
                  <template v-if="task.status !== 'completed' && task.status !== 'failed'"> · {{ task.progress }}%</template>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  class="vs-reel-reuse-btn"
                  title="复用剧本"
                  aria-label="复用剧本"
                  @click.stop="reuseTaskScript(task)"
                >
                  <RotateCcw class="size-3" />
                  复用
                </Button>
              </div>
            </div>
          </div>

          <div v-if="!filteredTasks.length" class="vs-reel-empty">
            <Film class="size-5 opacity-45" />
            <span>暂无影片记录</span>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
