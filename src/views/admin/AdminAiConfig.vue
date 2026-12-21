<script setup lang="ts">
defineOptions({ name: 'AdminAiConfig' })
import { computed, onMounted, ref } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  CircleCheck,
  CircleX,
  Cloud,
  GripVertical,
  HardDrive,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from '@lucide/vue'
import PlatformKeysPanel from './PlatformKeysPanel.vue'
import ModelFieldHelp from './ModelFieldHelp.vue'
import ImageModelOrderDialog from './ImageModelOrderDialog.vue'
import ChannelPricesPanel from './ChannelPricesPanel.vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useUiFeedback } from '@/composables/useUiFeedback'
import {
  aiConfigApi,
  type AdapterInfo,
  type LogicalModelRouteRow,
  type LogicalModelRow,
  type ModelRow,
  type ProviderRow,
} from '@/services/aiConfigApi'
import { Alert, AlertDescription } from '@/components/design-system/primitives/alert'
import { Button } from '@/components/design-system/primitives/button'
import { Checkbox } from '@/components/design-system/primitives/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/design-system/primitives/dialog'
import { Input } from '@/components/design-system/primitives/input'
import { Label } from '@/components/design-system/primitives/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/design-system/primitives/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/design-system/primitives/select'
import { Separator } from '@/components/design-system/primitives/separator'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { Switch } from '@/components/design-system/primitives/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/design-system/primitives/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/design-system/primitives/tabs'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { UiEmptyState, UiNumberInput } from '@/components/design-system'

const { success, warning, error, confirmDanger } = useUiFeedback()

// ── Providers ──
const providers = ref<ProviderRow[]>([])
const adapters = ref<AdapterInfo[]>([])
const loading = ref(false)
const selectedId = ref<number | null>(null)
const selected = computed(() => providers.value.find((p) => p.id === selectedId.value) ?? null)
const activeTab = ref('logical')

async function loadAll() {
  loading.value = true
  try {
    const res = await aiConfigApi.listProviders()
    providers.value = res.data.data || []
    if (providers.value.length && !providers.value.some((p) => p.id === selectedId.value)) {
      selectedId.value = providers.value[0].id
    }
    if (!providers.value.length) selectedId.value = null
  } catch (e) {
    error(e, '加载配置失败')
  } finally {
    loading.value = false
  }
}

async function loadAdapters() {
  try {
    const res = await aiConfigApi.listAdapters()
    adapters.value = res.data.data || []
  } catch { /* fallback */ }
}

// ── Provider Dialog ──
const providerDialog = ref(false)
const providerEditing = ref<ProviderRow | null>(null)
const providerForm = ref({ name: '', display_name: '', code: '', base_url: '', adapter: 'openai_image', remark: '' })
const providerSubmitting = ref(false)

function openProviderCreate() {
  providerEditing.value = null
  providerForm.value = { name: '', display_name: '', code: '', base_url: '', adapter: 'openai_image', remark: '' }
  providerDialog.value = true
}

function openProviderEdit(row: ProviderRow) {
  providerEditing.value = row
  providerForm.value = {
    name: row.name,
    display_name: row.display_name || '',
    code: row.code,
    base_url: row.base_url,
    adapter: row.adapter,
    remark: row.remark,
  }
  providerDialog.value = true
}

async function submitProvider() {
  const f = providerForm.value
  if (!f.name.trim() || !f.base_url.trim()) {
    warning('名称、Base URL 均不能为空')
    return
  }
  providerSubmitting.value = true
  try {
    if (providerEditing.value) {
      await aiConfigApi.updateProvider(providerEditing.value.id, {
        name: f.name.trim(),
        display_name: f.display_name.trim(),
        base_url: f.base_url.trim(),
        adapter: f.adapter,
        remark: f.remark,
      })
      success('服务商已更新')
    } else {
      const res = await aiConfigApi.createProvider({
        name: f.name.trim(),
        display_name: f.display_name.trim(),
        code: f.code.trim(),
        base_url: f.base_url.trim(),
        adapter: f.adapter,
        remark: f.remark,
      })
      selectedId.value = res.data.data.id
      success('服务商已创建，请继续添加模型')
    }
    providerDialog.value = false
    await loadAll()
  } catch (e) {
    error(e, '保存失败')
  } finally {
    providerSubmitting.value = false
  }
}

async function deleteProvider(row: ProviderRow) {
  try {
    await confirmDanger({ message: `确定删除服务商「${row.name}」吗？其下 ${row.models.length} 个模型将一并删除。` })
  } catch { return }
  try {
    await aiConfigApi.deleteProvider(row.id)
    success('已删除')
    await loadAll()
  } catch (e) {
    error(e, '删除失败')
  }
}

// ── Logical Models (for model dialog dropdown) ──
const logicalModels = ref<LogicalModelRow[]>([])
const modelLogical = computed(() => logicalModels.value.find((l) => l.id === modelForm.value.logical_model_id) ?? null)
const modelEffectiveResolutions = computed(() => {
  const base = modelLogical.value?.defaultParams?.resolutions ?? []
  const ovr = modelForm.value.overrideResolutions
  if (!ovr || ovr.length === 0) return base
  return base.filter((r) => ovr.includes(r))
})
const modelLogicalRatios = computed(() => {
  const p = modelLogical.value?.defaultParams
  if (!p) return []
  const set = new Set<string>(p.aspectRatios ?? [])
  for (const list of Object.values(p.aspectRatiosByResolution ?? {})) for (const a of list) set.add(a)
  return [...set]
})

// ── Channel Model Dialog ──
const modelDialog = ref(false)
const modelEditing = ref<ModelRow | null>(null)
const modelForm = ref({
  model_id: '',
  display_name: '',
  supports_vision: false,
  supports_image_gen: false,
  supports_chat: false,
  logical_model_id: null as number | null,
  overrideResolutions: [] as string[],
  overrideRatios: [] as string[],
  overrideMaxRef: null as number | null,
  overrideMaxPromptChars: null as number | null,
  costPricing: {} as Record<string, number>,
  remark: '',
})
const modelSubmitting = ref(false)

function openModelCreate() {
  if (!selected.value) return
  modelEditing.value = null
  modelForm.value = {
    model_id: '',
    display_name: '',
    supports_vision: true,
    supports_image_gen: true,
    supports_chat: false,
    logical_model_id: null,
    overrideResolutions: [],
    overrideRatios: [],
    overrideMaxRef: null,
    overrideMaxPromptChars: null,
    costPricing: {},
    remark: '',
  }
  modelDialog.value = true
}

function openModelEdit(row: ModelRow) {
  modelEditing.value = row
  const overrides = (row.param_overrides ?? {}) as Record<string, any>
  modelForm.value = {
    model_id: row.model_id,
    display_name: row.display_name,
    supports_vision: row.supports_vision,
    supports_image_gen: row.supports_image_gen,
    supports_chat: !!row.supports_chat,
    logical_model_id: row.logical_model_id ?? null,
    overrideResolutions: overrides.resolutions ?? [],
    overrideRatios: overrides.aspectRatios ?? [],
    overrideMaxRef: overrides.maxReferenceImages ?? null,
    overrideMaxPromptChars: overrides.maxPromptChars ?? null,
    costPricing: { ...(row.cost_pricing ?? {}) } as Record<string, number>,
    remark: row.remark,
  }
  modelDialog.value = true
}

function toggleArrayValue(list: string[], option: string, checked: boolean): string[] {
  const next = [...list]
  const idx = next.indexOf(option)
  if (checked && idx < 0) next.push(option)
  if (!checked && idx >= 0) next.splice(idx, 1)
  return next
}

function onGenChange(v: any) {
  modelForm.value.supports_image_gen = !!v
  if (v) modelForm.value.supports_vision = true
}

function buildModelPayloadExtra(): Record<string, unknown> {
  const f = modelForm.value
  const payload: Record<string, unknown> = {
    supports_chat: f.supports_chat,
    logical_model_id: f.supports_image_gen ? f.logical_model_id : null,
  }
  if (f.supports_image_gen && f.logical_model_id) {
    const overrides: Record<string, unknown> = {}
    if (f.overrideResolutions.length > 0) overrides.resolutions = f.overrideResolutions
    if (f.overrideRatios.length > 0) overrides.aspectRatios = f.overrideRatios
    if (f.overrideMaxRef !== null) overrides.maxReferenceImages = f.overrideMaxRef
    if (f.overrideMaxPromptChars !== null) overrides.maxPromptChars = f.overrideMaxPromptChars
    payload.param_overrides = Object.keys(overrides).length > 0 ? overrides : null
    const costs = Object.fromEntries(
      modelEffectiveResolutions.value
        .filter((r) => f.costPricing[r] !== undefined)
        .map((r) => [r, f.costPricing[r]]),
    )
    payload.cost_pricing = Object.keys(costs).length ? costs : null
  } else {
    payload.param_overrides = null
    payload.cost_pricing = null
  }
  return payload
}

async function submitModel() {
  const f = modelForm.value
  if (!f.model_id.trim()) {
    warning('模型 ID 不能为空')
    return
  }
  if (f.supports_image_gen && !f.supports_vision) {
    warning('支持生图的模型必定支持识图，请同时勾选')
    return
  }
  if (f.supports_image_gen && !f.logical_model_id) {
    warning('生图模型必须关联逻辑模型')
    return
  }
  modelSubmitting.value = true
  try {
    const base = {
      model_id: f.model_id.trim(),
      display_name: f.display_name.trim(),
      supports_vision: f.supports_vision,
      supports_image_gen: f.supports_image_gen,
      remark: f.remark,
    }
    const extra = buildModelPayloadExtra()
    if (modelEditing.value) {
      await aiConfigApi.updateModel(modelEditing.value.id, { ...base, ...extra })
      success('模型已更新')
    } else {
      await aiConfigApi.createModel({ ...base, ...extra, provider_id: selected.value!.id } as any)
      success('模型已添加')
    }
    modelDialog.value = false
    await loadAll()
  } catch (e) {
    error(e, '保存失败')
  } finally {
    modelSubmitting.value = false
  }
}

async function toggleModelStatus(row: ModelRow, active: boolean) {
  try {
    await aiConfigApi.updateModel(row.id, { status: active ? 'active' : 'disabled' })
    success(active ? '已启用' : '已停用')
    await loadAll()
  } catch (e) {
    error(e, '状态更新失败')
  }
}

async function deleteModel(row: ModelRow) {
  try {
    await confirmDanger({ message: `确定删除模型「${row.model_id}」吗？` })
  } catch { return }
  try {
    await aiConfigApi.deleteModel(row.id)
    success('已删除')
    await loadAll()
  } catch (e) {
    error(e, '删除失败')
  }
}

// ── Default Vision Model ──
const defaultVisionValue = ref('')
const defaultVisionSaving = ref(false)

const visionModelOptions = computed(() =>
  providers.value
    .filter((p) => p.status === 'active')
    .flatMap((p) =>
      p.models
        .filter((m) => m.status === 'active' && m.supports_vision)
        .map((m) => ({
          value: `${p.id}:${m.model_id}`,
          label: `${p.name} / ${m.display_name || m.model_id}`,
        })),
    ),
)

async function loadDefaultVision() {
  try {
    const res = await aiConfigApi.getDefaultVisionModel()
    const d = res.data.data
    defaultVisionValue.value = d ? `${d.providerId}:${d.modelId}` : ''
  } catch { /* ignore */ }
}

async function saveDefaultVision(value: string) {
  defaultVisionSaving.value = true
  try {
    if (value) {
      const sep = value.indexOf(':')
      await aiConfigApi.setDefaultVisionModel({
        provider_id: Number(value.slice(0, sep)),
        model_id: value.slice(sep + 1),
      })
      const opt = visionModelOptions.value.find((o) => o.value === value)
      success(`默认识图模型已设为「${opt?.label ?? value}」`)
    } else {
      await aiConfigApi.setDefaultVisionModel(null)
      success('已清除默认识图模型')
    }
  } catch (e) {
    error(e, '保存失败')
    await loadDefaultVision()
  } finally {
    defaultVisionSaving.value = false
  }
}

// ── Logical Models Tab ──
const allLogicalModels = ref<LogicalModelRow[]>([])
const logicalKind = ref<'image' | 'video' | 'text'>('image')
const visibleLogicalModels = computed(() => allLogicalModels.value.filter((row) => row.kind === logicalKind.value))
const modelOrderOpen = ref(false)
const modelCatalog = useModelCatalogStore()

async function modelOrderSaved() {
  success('模型排序已保存')
  await loadAllLogicalModels()
  await modelCatalog.refresh()
}

const renamingId = ref<number | null>(null)
const renamingValue = ref('')
const deletingLogicalId = ref<number | null>(null)

async function deleteLogicalModel(row: LogicalModelRow) {
  if (deletingLogicalId.value !== null) return
  try {
    await confirmDanger({
      title: '删除逻辑模型',
      message: `确定删除逻辑模型「${row.name}」吗？删除后将从模型列表移除，历史任务记录保留。`,
      confirmText: '删除',
    })
  } catch { return }
  deletingLogicalId.value = row.id
  try {
    await aiConfigApi.deleteLogicalModel(row.id)
    if (renamingId.value === row.id) renamingId.value = null
    success('逻辑模型已删除')
    await loadAllLogicalModels()
  } catch (e) {
    error(e, '删除逻辑模型失败')
  } finally {
    deletingLogicalId.value = null
  }
}

async function loadAllLogicalModels() {
  try {
    const res = await aiConfigApi.listLogicalModels()
    allLogicalModels.value = (res.data.data || []).map((row) => ({ ...row, salePricing: row.salePricing ?? {} }))
    logicalModels.value = allLogicalModels.value.filter((l) => l.kind === 'image' && l.status === 'active')
  } catch { /* ignore */ }
}

function startRename(row: LogicalModelRow) {
  renamingId.value = row.id
  renamingValue.value = row.name
}

async function commitRename(row: LogicalModelRow) {
  if (renamingId.value !== row.id) return
  const name = renamingValue.value.trim()
  renamingId.value = null
  if (!name || name === row.name) return
  try {
    await aiConfigApi.updateLogicalModel(row.id, { name })
    success('显示名已更新')
    await loadAllLogicalModels()
  } catch (e) {
    error(e, '保存失败')
  }
}

function kindLabel(kind: LogicalModelRow['kind']): string {
  if (kind === 'image') return '图片'
  if (kind === 'video') return '视频'
  return '文字'
}

function kindPillClass(kind: LogicalModelRow['kind']): string {
  if (kind === 'image') return 'is-accent'
  if (kind === 'video') return 'is-info'
  return ''
}

function priceEntries(row: LogicalModelRow): Array<{ res: string; label: string }> {
  const resolutions = row.defaultParams.resolutions ?? []
  return resolutions.map((r) => {
    const price = row.salePricing?.[r]
    return { res: r, label: typeof price === 'number' ? fmtCost(price) : '未定价' }
  })
}

function logicalCapabilitySummary(row: LogicalModelRow): string {
  if (row.kind === 'text') return '文字模型'
  const p = row.defaultParams
  const parts: string[] = []
  if (p.resolutions?.length) parts.push(p.resolutions.join(' / '))
  const ratioCount = p.aspectRatios?.length ?? Object.values(p.aspectRatiosByResolution ?? {})[0]?.length ?? 0
  if (ratioCount) parts.push(`${ratioCount} 种比例`)
  if (row.kind === 'video' && p.durationMin) parts.push(`${p.durationMin}–${p.durationMax} 秒`)
  if (p.maxReferenceImages !== undefined) parts.push(`参考图 ≤ ${p.maxReferenceImages}`)
  return parts.join(' · ') || '—'
}

function fmtCost(value: number): string {
  return Number(value.toFixed(4)).toString()
}

// ── Logical Model Route & Sale Pricing Dialog ──
const routeDialog = ref(false)
const routeEditing = ref<LogicalModelRow | null>(null)
const routeDraft = ref<LogicalModelRouteRow[]>([])
const routeSaving = ref(false)
const saleDraft = ref<Record<string, number>>({})
const draggedRouteId = ref<number | null>(null)

function openRouteEditor(row: LogicalModelRow) {
  routeEditing.value = row
  saleDraft.value = { ...row.salePricing }
  routeDraft.value = (row.routes ?? []).map((route) => ({
    ...route,
    costPricing: route.costPricing ? { ...route.costPricing } : null,
  }))
  draggedRouteId.value = null
  routeDialog.value = true
}

function moveRoute(index: number, offset: number) {
  const target = index + offset
  if (target < 0 || target >= routeDraft.value.length) return
  const next = [...routeDraft.value]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  routeDraft.value = next
}

function startRouteDrag(event: DragEvent, route: LogicalModelRouteRow) {
  draggedRouteId.value = route.channelModelId
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(route.channelModelId))
  }
}

function dropRoute(target: LogicalModelRouteRow) {
  const sourceId = draggedRouteId.value
  draggedRouteId.value = null
  if (!sourceId || sourceId === target.channelModelId) return
  const next = [...routeDraft.value]
  const sourceIndex = next.findIndex((route) => route.channelModelId === sourceId)
  const targetIndex = next.findIndex((route) => route.channelModelId === target.channelModelId)
  if (sourceIndex < 0 || targetIndex < 0) return
  const [item] = next.splice(sourceIndex, 1)
  next.splice(targetIndex, 0, item)
  routeDraft.value = next
}

function routeState(route: LogicalModelRouteRow): { label: string; cls: string } {
  if (!route.routeEnabled) return { label: '已关闭路由', cls: '' }
  if (route.providerStatus !== 'active') return { label: '渠道已停用', cls: '' }
  if (route.modelStatus !== 'active') return { label: '模型已停用', cls: '' }
  return { label: '可路由', cls: 'is-ok' }
}

function routeCostSummary(route: LogicalModelRouteRow): string {
  if (!route.costPricing) return '未配置成本价'
  return Object.entries(route.costPricing).map(([resolution, price]) => `${resolution} ¥${fmtCost(price)}`).join(' · ')
}

async function saveRouteConfig() {
  if (!routeEditing.value) return
  routeSaving.value = true
  try {
    if (routeEditing.value.kind !== 'video') {
      await aiConfigApi.updateLogicalModel(routeEditing.value.id, { sale_pricing: saleDraft.value })
    }
    if (routeDraft.value.length) {
      await aiConfigApi.updateLogicalModelRouteConfig(
        routeEditing.value.id,
        routeDraft.value.map((route) => ({ channelModelId: route.channelModelId, enabled: route.routeEnabled })),
      )
    }
    success('渠道路由配置已保存')
    routeDialog.value = false
    await loadAllLogicalModels()
  } catch (e) {
    error(e, '保存渠道路由配置失败')
  } finally {
    routeSaving.value = false
  }
}

// ── Storage Config ──
const storageForm = ref<{
  mode: 'direct' | 'oss'
  endpoint: string
  bucket: string
  accessKeyId: string
  accessKeySecret: string
  resultImportWorkerUrl: string
  resultImportWorkerSecret: string
}>({
  mode: 'direct',
  endpoint: '',
  bucket: '',
  accessKeyId: '',
  accessKeySecret: '',
  resultImportWorkerUrl: '',
  resultImportWorkerSecret: '',
})
const storageLoading = ref(false)
const storageSaving = ref(false)
const storageTesting = ref(false)
const storageTestResult = ref<{ ok: boolean; message: string } | null>(null)

async function loadStorageConfig() {
  storageLoading.value = true
  try {
    const res = await aiConfigApi.getStorageConfig()
    const d = res.data.data
    storageForm.value = {
      mode: d.mode,
      endpoint: d.oss.endpoint,
      bucket: d.oss.bucket,
      accessKeyId: d.oss.accessKeyId,
      accessKeySecret: d.oss.accessKeySecret,
      resultImportWorkerUrl: d.oss.resultImportWorkerUrl,
      resultImportWorkerSecret: d.oss.resultImportWorkerSecret || '',
    }
  } catch (e) {
    error(e, '加载存储配置失败')
  } finally {
    storageLoading.value = false
  }
}

async function saveStorageConfig() {
  if (storageSaving.value) return
  storageSaving.value = true
  try {
    const f = storageForm.value
    await aiConfigApi.saveStorageConfig({
      mode: f.mode,
      oss: {
        endpoint: f.endpoint.trim(),
        bucket: f.bucket.trim(),
        accessKeyId: f.accessKeyId.trim(),
        accessKeySecret: f.accessKeySecret.trim(),
        resultImportWorkerUrl: f.resultImportWorkerUrl.trim(),
        resultImportWorkerSecret: f.resultImportWorkerSecret.trim(),
      },
    })
    success(f.mode === 'oss' ? '已切换为阿里云 OSS 存储' : '已切换为直接传模式（本机磁盘）')
    storageTestResult.value = null
    await loadStorageConfig()
  } catch (e: any) {
    error(e?.response?.data?.error || e, '保存存储配置失败')
  } finally {
    storageSaving.value = false
  }
}

async function testStorageConfig() {
  if (storageTesting.value) return
  storageTesting.value = true
  storageTestResult.value = null
  try {
    const f = storageForm.value
    const res = await aiConfigApi.testStorageConfig({
      endpoint: f.endpoint.trim(),
      bucket: f.bucket.trim(),
      accessKeyId: f.accessKeyId.trim(),
      accessKeySecret: f.accessKeySecret.trim(),
    })
    storageTestResult.value = res.data.data
  } catch (e: any) {
    storageTestResult.value = { ok: false, message: e?.response?.data?.error || '请求失败' }
  } finally {
    storageTesting.value = false
  }
}

onMounted(() => {
  loadAll()
  loadAdapters()
  loadDefaultVision()
  loadAllLogicalModels()
  loadStorageConfig()
})
</script>

<template>
  <div class="ac-container">
    <header class="ac-page-head">
      <div>
        <div class="ac-page-eyebrow">MODEL ORCHESTRATION &amp; INFRASTRUCTURE</div>
        <h1 class="ac-page-title">模型配置</h1>
        <p class="ac-page-desc">统一编排平台逻辑模型售价、多渠道故障切换路由、平台 Key 池与图片存储架构。</p>
      </div>
      <div class="ac-head-actions">
        <div class="flex items-center gap-2">
          <span class="text-xs font-medium text-muted-foreground">默认识图模型</span>
          <ModelFieldHelp label="默认识图模型">设置平台默认识图模型。文字与识图暂不扣积分。</ModelFieldHelp>
          <Select
            :model-value="defaultVisionValue"
            :disabled="defaultVisionSaving"
            @update:model-value="(v) => saveDefaultVision(String(v))"
          >
            <SelectTrigger class="w-64">
              <SelectValue placeholder="未配置" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="opt in visionModelOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Button
            v-if="defaultVisionValue"
            variant="ghost"
            size="icon-sm"
            title="清除默认识图模型"
            :disabled="defaultVisionSaving"
            @click="saveDefaultVision('')"
          >
            <X class="size-3.5" />
          </Button>
        </div>
      </div>
    </header>

    <Tabs v-model="activeTab" class="space-y-5">
      <TabsList>
        <TabsTrigger value="logical">逻辑模型</TabsTrigger>
        <TabsTrigger value="providers">服务商与模型</TabsTrigger>
        <TabsTrigger value="prices">渠道价格</TabsTrigger>
        <TabsTrigger value="storage">存储</TabsTrigger>
      </TabsList>

      <!-- Tab 1: Logical Models -->
      <TabsContent value="logical" class="space-y-4">
        <div class="ac-toolbar">
          <div class="ac-segment" role="group" aria-label="模型类别">
            <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': logicalKind === 'image' }" @click="logicalKind = 'image'">
              图片模型
            </Button>
            <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': logicalKind === 'video' }" @click="logicalKind = 'video'">
              视频模型
            </Button>
            <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': logicalKind === 'text' }" @click="logicalKind = 'text'">
              文字模型
            </Button>
          </div>

          <span class="ac-pill no-dot ac-mono">{{ visibleLogicalModels.length }} 个模型</span>

          <Button
            v-if="logicalKind === 'image'"
            variant="outline"
            size="sm"
            class="ml-auto"
            :disabled="!allLogicalModels.some((m) => m.kind === 'image')"
            @click="modelOrderOpen = true"
          >
            <GripVertical class="size-3.5" />
            调整排序
          </Button>
        </div>

        <div v-if="visibleLogicalModels.length" class="ac-model-grid">
          <article v-for="row in visibleLogicalModels" :key="row.id" class="ac-model-card">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-center gap-1.5">
                  <Input
                    v-if="renamingId === row.id"
                    v-model="renamingValue"
                    maxlength="100"
                    :aria-label="`${row.code} 显示名`"
                    @keyup.enter="commitRename(row)"
                    @keyup.esc="renamingId = null"
                    @blur="commitRename(row)"
                  />
                  <h3 v-else class="ac-surface-title truncate">{{ row.name }}</h3>
                  <ModelFieldHelp :label="row.name">{{ logicalCapabilitySummary(row) }}</ModelFieldHelp>
                </div>
                <div class="ac-mono mt-1 truncate text-xs text-muted-foreground">{{ row.code }}</div>
              </div>
              <span class="ac-pill no-dot" :class="kindPillClass(row.kind)">{{ kindLabel(row.kind) }}</span>
            </div>

            <div v-if="row.kind === 'image'" class="ac-price-chips">
              <span v-for="item in priceEntries(row)" :key="item.res" class="ac-price-chip">
                <span>{{ item.res }}</span>
                <strong>{{ item.label }}</strong>
              </span>
            </div>
            <p v-else-if="row.kind === 'video'" class="text-xs text-muted-foreground">
              视频标价在「渠道价格」维护 · {{ logicalCapabilitySummary(row) }}
            </p>
            <p v-else class="text-xs text-muted-foreground">文字推理模型（不计费）</p>

            <div class="mt-auto flex items-center justify-between gap-2 border-t pt-3">
              <span class="ac-mono text-xs text-muted-foreground">{{ row.modelCount }} 条渠道</span>
              <div class="flex items-center gap-1">
                <Button v-if="renamingId !== row.id" variant="ghost" size="xs" @click="startRename(row)">
                  <Pencil class="size-3" />
                  改名
                </Button>
                <Button v-if="row.kind !== 'text'" variant="outline" size="xs" @click="openRouteEditor(row)">
                  <SlidersHorizontal class="size-3" />
                  售价与路由
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  class="text-destructive hover:text-destructive"
                  :disabled="deletingLogicalId !== null"
                  :aria-label="`删除逻辑模型 ${row.name}`"
                  @click="deleteLogicalModel(row)"
                >
                  <LoaderCircle v-if="deletingLogicalId === row.id" class="size-3.5 animate-spin" />
                  <Trash2 v-else class="size-3.5" />
                </Button>
              </div>
            </div>
          </article>
        </div>
        <div v-else class="ac-surface ac-surface-pad">
          <UiEmptyState title="这一类还没有模型" />
        </div>
      </TabsContent>

      <!-- Tab 2: Providers & Models -->
      <TabsContent value="providers" class="space-y-4">
        <div class="ac-toolbar">
          <div class="flex items-center gap-1.5">
            <span class="text-sm font-semibold">平台渠道目录</span>
            <ModelFieldHelp label="渠道管理">维护平台渠道与 Key，由服务器统一调用。</ModelFieldHelp>
            <span class="ac-pill no-dot ac-mono ml-1">{{ providers.length }} 个渠道</span>
          </div>
          <div class="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" :disabled="loading" @click="loadAll">
              <LoaderCircle v-if="loading" class="size-3.5 animate-spin" />
              <RefreshCw v-else class="size-3.5" />
              刷新
            </Button>
            <Button size="sm" @click="openProviderCreate">
              <Plus class="size-3.5" />
              新增服务商
            </Button>
          </div>
        </div>

        <div class="ac-provider-split">
          <aside class="flex flex-col gap-2.5">
            <template v-if="loading">
              <Skeleton v-for="i in 4" :key="i" class="h-20 w-full" />
            </template>
            <template v-else-if="providers.length">
              <Button
                v-for="p in providers"
                :key="p.id"
                variant="ghost"
                class="ac-provider-item h-auto flex-col items-stretch justify-start gap-1.5"
                :class="{ 'is-selected': p.id === selectedId, 'is-disabled': p.status !== 'active' }"
                @click="selectedId = p.id"
              >
                <div class="flex w-full items-center justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-2">
                    <span class="ac-kpi-dot" :class="p.status === 'active' ? 'is-ok' : 'is-fail'" />
                    <span class="truncate text-sm font-semibold">{{ p.name }}</span>
                  </div>
                  <span class="ac-pill no-dot">{{ p.adapter_label }}</span>
                </div>
                <div class="ac-mono truncate text-xs text-muted-foreground">{{ p.code }} · {{ p.base_url }}</div>
                <div class="flex w-full items-center justify-between text-xs text-muted-foreground">
                  <span class="ac-mono">{{ p.models.length }} 个模型 · {{ p.keys.length }} 把 Key</span>
                  <span v-if="p.display_name">对外：{{ p.display_name }}</span>
                </div>
              </Button>
            </template>
            <div v-else class="ac-surface ac-surface-pad text-center text-sm text-muted-foreground">
              暂无服务商，点击右上角新增。
            </div>
          </aside>

          <section v-if="selected" class="ac-surface ac-surface-pad min-w-0 space-y-5">
            <div class="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="ac-surface-title">{{ selected.name }}</h2>
                  <span class="ac-pill" :class="selected.status === 'active' ? 'is-ok' : 'is-fail'">
                    {{ selected.status === 'active' ? '已启用' : '已停用' }}
                  </span>
                  <span class="ac-pill no-dot">{{ selected.adapter_label }}</span>
                  <span v-if="selected.display_name" class="ac-pill no-dot is-info">用户可见：{{ selected.display_name }}</span>
                  <ModelFieldHelp v-if="selected.remark" label="服务商备注">{{ selected.remark }}</ModelFieldHelp>
                </div>
                <p class="ac-mono mt-1.5 break-all text-xs text-muted-foreground">{{ selected.base_url }}</p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <Button variant="outline" size="sm" @click="openProviderEdit(selected)">
                  <Pencil class="size-3.5" />
                  编辑
                </Button>
                <Button variant="destructive" size="sm" @click="deleteProvider(selected)">
                  <Trash2 class="size-3.5" />
                  删除
                </Button>
              </div>
            </div>

            <PlatformKeysPanel :key="selected.id" :provider="selected" @changed="loadAll" />

            <div class="space-y-3 border-t pt-5">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-1.5">
                  <h3 class="ac-surface-title">渠道模型</h3>
                  <ModelFieldHelp label="模型管理">模型归属于该服务商；支持生图的模型必定支持识图。</ModelFieldHelp>
                </div>
                <Button size="sm" @click="openModelCreate">
                  <Plus class="size-3.5" />
                  新增模型
                </Button>
              </div>

              <div class="ac-surface overflow-hidden">
                <div class="ac-table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead class="pl-4">模型 ID</TableHead>
                        <TableHead>显示名</TableHead>
                        <TableHead>能力</TableHead>
                        <TableHead>逻辑模型</TableHead>
                        <TableHead>成本价</TableHead>
                        <TableHead class="text-center">状态</TableHead>
                        <TableHead class="pr-4 text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow v-for="row in selected.models" :key="row.id">
                        <TableCell class="ac-mono ac-nowrap pl-4 text-xs" :title="row.model_id">{{ row.model_id }}</TableCell>
                        <TableCell class="ac-nowrap text-xs" :title="row.display_name">{{ row.display_name || '—' }}</TableCell>
                        <TableCell class="ac-nowrap">
                          <div class="inline-flex items-center gap-1">
                            <span v-if="row.supports_image_gen" class="ac-pill no-dot is-accent">生图</span>
                            <span v-else-if="row.supports_video" class="ac-pill no-dot is-info">视频</span>
                            <span v-if="row.supports_vision" class="ac-pill no-dot is-ok">识图</span>
                            <span v-if="row.supports_chat" class="ac-pill no-dot">文字</span>
                          </div>
                        </TableCell>
                        <TableCell class="ac-nowrap">
                          <span v-if="row.logical_code" class="ac-pill no-dot ac-mono">{{ row.logical_code }}</span>
                          <span v-else class="text-xs text-muted-foreground">—</span>
                        </TableCell>
                        <TableCell class="ac-nowrap">
                          <span v-if="row.cost_pricing && Object.keys(row.cost_pricing).length" class="ac-mono text-xs text-muted-foreground">
                            {{ Object.entries(row.cost_pricing).map(([r, p]) => `${r}:¥${p}`).join(' · ') }}
                          </span>
                          <span v-else class="text-xs text-muted-foreground">—</span>
                        </TableCell>
                        <TableCell class="text-center">
                          <Switch
                            size="sm"
                            :model-value="row.status === 'active'"
                            @update:model-value="(v: boolean) => toggleModelStatus(row, v)"
                          />
                        </TableCell>
                        <TableCell class="pr-4 text-right">
                          <div class="inline-flex items-center gap-1">
                            <Button variant="ghost" size="xs" @click="openModelEdit(row)">编辑</Button>
                            <Button variant="ghost" size="icon-xs" class="text-destructive hover:text-destructive" @click="deleteModel(row)">
                              <Trash2 class="size-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      <TableEmpty v-if="!selected.models.length" :colspan="7">
                        <UiEmptyState title="该渠道尚未配置模型" />
                      </TableEmpty>
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          </section>

          <section v-else-if="!loading" class="ac-surface ac-surface-pad flex min-h-72 items-center justify-center">
            <UiEmptyState title="未选择服务商" description="在左侧选择一个服务商，或点击上方新增。" />
          </section>
        </div>
      </TabsContent>

      <!-- Tab 3: Channel Prices -->
      <TabsContent value="prices">
        <ChannelPricesPanel />
      </TabsContent>

      <!-- Tab 4: Storage -->
      <TabsContent value="storage">
        <section class="ac-surface ac-surface-pad max-w-3xl space-y-5">
          <div>
            <h2 class="ac-surface-title">图片存储架构</h2>
            <p class="ac-surface-sub">参考图、结果图与素材库存放位置。配置保存至数据库，切换后立即生效、无需重启。</p>
          </div>

          <div v-if="storageLoading" class="space-y-3">
            <Skeleton class="h-24 w-full" />
            <Skeleton class="h-32 w-full" />
          </div>

          <template v-else>
            <div class="ac-storage-modes">
              <Button
                variant="ghost"
                class="ac-storage-card h-auto items-start justify-start"
                :class="{ 'is-selected': storageForm.mode === 'direct' }"
                @click="storageForm.mode = 'direct'"
              >
                <div class="flex w-full items-center justify-between">
                  <HardDrive class="size-5" />
                  <span v-if="storageForm.mode === 'direct'" class="ac-pill is-accent">当前启用</span>
                </div>
                <div class="text-sm font-semibold">本机直接传</div>
                <p class="whitespace-normal text-xs leading-relaxed text-muted-foreground">
                  图片存本机磁盘（server/data/uploads），由 /api/files/ 提供访问，无需云存储与 CORS 配置。
                </p>
              </Button>

              <Button
                variant="ghost"
                class="ac-storage-card h-auto items-start justify-start"
                :class="{ 'is-selected': storageForm.mode === 'oss' }"
                @click="storageForm.mode = 'oss'"
              >
                <div class="flex w-full items-center justify-between">
                  <Cloud class="size-5" />
                  <span v-if="storageForm.mode === 'oss'" class="ac-pill is-accent">当前启用</span>
                </div>
                <div class="text-sm font-semibold">阿里云 OSS</div>
                <p class="whitespace-normal text-xs leading-relaxed text-muted-foreground">
                  浏览器直传 OSS Bucket，结果图流式转存入桶，适合生产高并发与公网分发。
                </p>
              </Button>
            </div>

            <div v-if="storageForm.mode === 'oss'" class="grid gap-4 border-t pt-5 sm:grid-cols-2">
              <div class="grid gap-1.5">
                <div class="flex items-center gap-1">
                  <Label for="oss-endpoint" class="text-xs font-medium">Endpoint</Label>
                  <ModelFieldHelp label="OSS Endpoint">OSS 地域域名，不含 bucket 名。</ModelFieldHelp>
                </div>
                <Input id="oss-endpoint" v-model="storageForm.endpoint" placeholder="oss-cn-hangzhou.aliyuncs.com" maxlength="120" />
              </div>
              <div class="grid gap-1.5">
                <div class="flex items-center gap-1">
                  <Label for="oss-bucket" class="text-xs font-medium">Bucket <span class="text-destructive">*</span></Label>
                  <ModelFieldHelp label="OSS Bucket">需开启公共读并配置 CORS 允许 POST。</ModelFieldHelp>
                </div>
                <Input id="oss-bucket" v-model="storageForm.bucket" placeholder="your-bucket-name" maxlength="120" />
              </div>
              <div class="grid gap-1.5">
                <Label for="oss-ak" class="text-xs font-medium">AccessKey ID <span class="text-destructive">*</span></Label>
                <Input id="oss-ak" v-model="storageForm.accessKeyId" maxlength="120" />
              </div>
              <div class="grid gap-1.5">
                <div class="flex items-center gap-1">
                  <Label for="oss-sk" class="text-xs font-medium">AccessKey Secret <span class="text-destructive">*</span></Label>
                  <ModelFieldHelp label="OSS AccessKey Secret">仅存本站数据库，不会写入代码仓库。</ModelFieldHelp>
                </div>
                <Input id="oss-sk" v-model="storageForm.accessKeySecret" type="password" maxlength="120" />
              </div>
              <div class="grid gap-1.5 sm:col-span-2">
                <div class="flex items-center gap-1">
                  <Label for="oss-worker" class="text-xs font-medium">结果转存 Worker URL</Label>
                  <ModelFieldHelp label="结果转存 Worker URL">选填，流式转存函数地址；不填则由服务端直接下载上传。</ModelFieldHelp>
                </div>
                <Input id="oss-worker" v-model="storageForm.resultImportWorkerUrl" placeholder="https://your-worker.example.com" maxlength="300" />
              </div>
              <div class="grid gap-1.5 sm:col-span-2">
                <div class="flex items-center gap-1">
                  <Label for="oss-worker-secret" class="text-xs font-medium">结果转存 Worker 密钥</Label>
                  <ModelFieldHelp label="结果转存 Worker 密钥">配置 Worker URL 时建议填写，与函数计算环境变量 OSS_RESULT_IMPORT_WORKER_SECRET 保持一致。</ModelFieldHelp>
                </div>
                <Input id="oss-worker-secret" v-model="storageForm.resultImportWorkerSecret" type="password" placeholder="与 FC Worker 侧一致的共享密钥" maxlength="200" />
              </div>
            </div>

            <Alert v-if="storageTestResult" :variant="storageTestResult.ok ? 'default' : 'destructive'">
              <CircleCheck v-if="storageTestResult.ok" />
              <CircleX v-else />
              <AlertDescription>{{ storageTestResult.message }}</AlertDescription>
            </Alert>

            <div class="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              <Button v-if="storageForm.mode === 'oss'" variant="outline" :disabled="storageTesting" @click="testStorageConfig">
                <LoaderCircle v-if="storageTesting" class="animate-spin" />
                测试连接
              </Button>
              <Button :disabled="storageSaving" @click="saveStorageConfig">
                <LoaderCircle v-if="storageSaving" class="animate-spin" />
                保存配置
              </Button>
            </div>
          </template>
        </section>
      </TabsContent>
    </Tabs>

    <!-- Provider Dialog -->
    <Dialog :open="providerDialog" @update:open="(v: boolean) => (providerDialog = v)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{{ providerEditing ? '编辑服务商' : '新增服务商' }}</DialogTitle>
        </DialogHeader>
        <div v-if="providerDialog" class="flex flex-col gap-4">
          <div class="grid gap-1.5">
            <Label for="provider-name">名称 <span class="text-destructive">*</span></Label>
            <Input id="provider-name" v-model="providerForm.name" placeholder="如：火山引擎" maxlength="100" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="provider-display-name">用户可见名</Label>
              <ModelFieldHelp label="用户可见名">选填，用于对用户隐藏真实渠道商；留空时显示“名称”。</ModelFieldHelp>
            </div>
            <Input id="provider-display-name" v-model="providerForm.display_name" placeholder="如 TA" maxlength="100" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="provider-code">标识</Label>
              <ModelFieldHelp label="服务商标识">选填，留空自动生成；创建后不可改。</ModelFieldHelp>
            </div>
            <Input id="provider-code" v-model="providerForm.code" placeholder="如 volcengine" :disabled="!!providerEditing" maxlength="50" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="provider-adapter">连接方式 <span class="text-destructive">*</span></Label>
              <ModelFieldHelp label="连接方式">{{ adapters.find((a) => a.code === providerForm.adapter)?.description || '协议兼容 OpenAI 的服务商选 OpenAI 兼容生图' }}</ModelFieldHelp>
            </div>
            <Select v-model="providerForm.adapter">
              <SelectTrigger id="provider-adapter" class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent class="max-w-120">
                <SelectItem v-for="a in adapters" :key="a.code" :value="a.code">{{ a.label }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="provider-base-url">Base URL <span class="text-destructive">*</span></Label>
              <ModelFieldHelp label="Base URL">填站点根地址即可，带或不带 /v1 均可自动兼容。</ModelFieldHelp>
            </div>
            <Input id="provider-base-url" v-model="providerForm.base_url" placeholder="https://your-api.example.com" />
          </div>
          <div class="grid gap-1.5">
            <Label for="provider-remark">备注</Label>
            <Textarea id="provider-remark" v-model="providerForm.remark" :rows="2" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="providerDialog = false">取消</Button>
          <Button :disabled="providerSubmitting" @click="submitProvider">
            <LoaderCircle v-if="providerSubmitting" class="animate-spin" />
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <ImageModelOrderDialog v-model:open="modelOrderOpen" :models="allLogicalModels" @saved="modelOrderSaved" />

    <!-- Channel Model Dialog -->
    <Dialog :open="modelDialog" @update:open="(v: boolean) => (modelDialog = v)">
      <DialogContent class="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{{ modelEditing ? '编辑模型' : '新增模型' }}</DialogTitle>
        </DialogHeader>
        <div v-if="modelDialog" class="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
          <div v-if="modelForm.supports_image_gen" class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="model-logical">逻辑模型 <span class="text-destructive">*</span></Label>
              <ModelFieldHelp label="逻辑模型">
                继承所选逻辑模型的能力定义。
                <template v-if="modelLogical">
                  分辨率：{{ modelLogical.defaultParams?.resolutions?.join(' / ') || '—' }}；宽高比 {{ modelLogicalRatios.length }} 种。
                </template>
              </ModelFieldHelp>
            </div>
            <Select
              :model-value="modelForm.logical_model_id === null ? undefined : String(modelForm.logical_model_id)"
              @update:model-value="(v) => { modelForm.logical_model_id = Number(v) }"
            >
              <SelectTrigger id="model-logical" class="w-full"><SelectValue placeholder="选择逻辑模型" /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="lm in logicalModels" :key="lm.id" :value="String(lm.id)">
                  {{ lm.name }}（{{ lm.code }}）
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1.5">
            <Label for="model-id">模型 ID <span class="text-destructive">*</span></Label>
            <Input id="model-id" v-model="modelForm.model_id" placeholder="如 gpt-4o-image" />
          </div>
          <div class="grid gap-1.5">
            <Label for="model-display-name">显示名</Label>
            <Input id="model-display-name" v-model="modelForm.display_name" placeholder="选填，留空使用逻辑模型名" />
          </div>

          <Separator class="my-1" />

          <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                :model-value="modelForm.supports_vision"
                :disabled="modelForm.supports_image_gen"
                @update:model-value="(v) => (modelForm.supports_vision = v === true)"
              />
              支持识图
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox :model-value="modelForm.supports_image_gen" @update:model-value="onGenChange" />
              支持生图
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox :model-value="modelForm.supports_chat" @update:model-value="(v) => (modelForm.supports_chat = v === true)" />
              支持文字
            </label>
          </div>

          <div v-if="modelForm.supports_image_gen && modelLogical" class="grid gap-2">
            <Label>能力覆盖（收窄）</Label>
            <div class="ac-surface ac-surface-pad space-y-3">
              <div class="flex flex-wrap items-center gap-3">
                <span class="w-24 shrink-0 text-xs text-muted-foreground">分辨率</span>
                <div class="flex flex-wrap items-center gap-3">
                  <label v-for="r in (modelLogical.defaultParams?.resolutions || [])" :key="r" class="flex cursor-pointer items-center gap-1.5 text-sm">
                    <Checkbox
                      :model-value="modelForm.overrideResolutions.includes(r)"
                      @update:model-value="(v) => (modelForm.overrideResolutions = toggleArrayValue(modelForm.overrideResolutions, r, v === true))"
                    />
                    {{ r }}
                  </label>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-3">
                <span class="w-24 shrink-0 text-xs text-muted-foreground">宽高比</span>
                <Popover>
                  <PopoverTrigger as-child>
                    <Button variant="outline" size="sm" class="min-w-44 justify-between">
                      <span class="truncate">{{ modelForm.overrideRatios.length ? modelForm.overrideRatios.join('、') : '全部继承' }}</span>
                      <ChevronDown class="size-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent class="max-h-72 w-64 overflow-y-auto p-2" align="start">
                    <label v-for="r in modelLogicalRatios" :key="r" class="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-muted">
                      <Checkbox
                        :model-value="modelForm.overrideRatios.includes(r)"
                        @update:model-value="(v) => (modelForm.overrideRatios = toggleArrayValue(modelForm.overrideRatios, r, v === true))"
                      />
                      {{ r }}
                    </label>
                  </PopoverContent>
                </Popover>
              </div>
              <div class="flex flex-wrap items-center gap-3">
                <span class="w-24 shrink-0 text-xs text-muted-foreground">上限收窄</span>
                <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  参考图 ≤
                  <div class="w-28">
                    <UiNumberInput :model-value="modelForm.overrideMaxRef ?? undefined" :min="0" :max="modelLogical.defaultParams?.maxReferenceImages ?? 20" @update:model-value="(v) => (modelForm.overrideMaxRef = v ?? null)" />
                  </div>
                  提示词 ≤
                  <div class="w-32">
                    <UiNumberInput :model-value="modelForm.overrideMaxPromptChars ?? undefined" :min="100" :max="modelLogical.defaultParams?.maxPromptChars ?? 32000" :step="500" @update:model-value="(v) => (modelForm.overrideMaxPromptChars = v ?? null)" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="modelForm.supports_image_gen && modelLogical" class="grid gap-2">
            <Label>成本价（元 / 张，选填）</Label>
            <div class="ac-surface ac-surface-pad space-y-2">
              <div v-for="r in modelEffectiveResolutions" :key="r" class="flex items-center gap-3">
                <span class="ac-mono w-12 text-xs font-semibold">{{ r }}</span>
                <div class="w-32">
                  <UiNumberInput
                    :model-value="modelForm.costPricing[r]"
                    :min="0"
                    :step="0.01"
                    :precision="2"
                    @update:model-value="(v) => { if (v == null) delete modelForm.costPricing[r]; else modelForm.costPricing[r] = v }"
                  />
                </div>
                <span class="text-xs text-muted-foreground">元 / 张</span>
              </div>
              <div v-if="modelEffectiveResolutions.length === 0" class="text-xs text-muted-foreground">
                当前生效分辨率为空，请调整能力覆盖。
              </div>
            </div>
          </div>

          <div class="grid gap-1.5">
            <Label for="model-remark">备注</Label>
            <Textarea id="model-remark" v-model="modelForm.remark" :rows="2" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="modelDialog = false">取消</Button>
          <Button :disabled="modelSubmitting" @click="submitModel">
            <LoaderCircle v-if="modelSubmitting" class="animate-spin" />
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Logical Model Pricing & Route Priority Dialog -->
    <Dialog :open="routeDialog" @update:open="(v: boolean) => (routeDialog = v)">
      <DialogContent class="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>售价与渠道路由 · {{ routeEditing?.name || '' }}</DialogTitle>
        </DialogHeader>
        <div v-if="routeDialog" class="space-y-5">
          <div v-if="routeEditing?.kind === 'video'" class="flex items-center gap-1.5 text-sm text-muted-foreground">
            视频标价请在「渠道价格」按积分填写（1000 积分＝¥35）。
          </div>
          <div v-else class="space-y-2.5">
            <div class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              统一售价（1 积分＝¥1，按张计费）
            </div>
            <div class="grid gap-3 sm:grid-cols-3">
              <div v-for="r in routeEditing?.defaultParams.resolutions" :key="r" class="grid gap-1.5">
                <Label :for="`sale-${r}`" class="ac-mono text-xs">{{ r }}</Label>
                <Input :id="`sale-${r}`" v-model.number="saleDraft[r]" type="number" min="0" step="0.01" :aria-label="`${r} 积分售价`" />
              </div>
            </div>
          </div>

          <div class="space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-muted-foreground">
                渠道路由优先级（<code class="ac-mono">{{ routeEditing?.code }}</code> · 拖动或按钮排序，开启「参与路由」按序尝试）
              </span>
            </div>

            <div v-if="routeDraft.length" class="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1" role="list" aria-label="渠道优先路由顺序">
              <div
                v-for="(route, index) in routeDraft"
                :key="route.channelModelId"
                class="ac-route-row"
                :class="{
                  'is-dragging': draggedRouteId === route.channelModelId,
                  'is-disabled': !route.routeEnabled,
                }"
                role="listitem"
                draggable="true"
                @dragstart="startRouteDrag($event, route)"
                @dragend="draggedRouteId = null"
                @dragover.prevent
                @drop.prevent="dropRoute(route)"
              >
                <Button variant="ghost" size="icon-xs" class="cursor-grab shrink-0" :aria-label="`拖动调整 ${route.providerName} 的顺序`">
                  <GripVertical class="size-4" />
                </Button>
                <span class="ac-rank-badge shrink-0" :class="{ 'is-top': index === 0 }">{{ index + 1 }}</span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <strong class="text-sm">{{ route.providerName }}</strong>
                    <span class="truncate text-xs text-muted-foreground">{{ route.modelName }}</span>
                    <span class="ac-pill" :class="routeState(route).cls">{{ routeState(route).label }}</span>
                  </div>
                  <div class="ac-mono mt-0.5 flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{{ route.modelId }}</span>
                    <span>{{ routeCostSummary(route) }}</span>
                  </div>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <Switch
                    size="sm"
                    :model-value="route.routeEnabled"
                    draggable="false"
                    :aria-label="`${route.providerName} 参与当前逻辑模型路由`"
                    @update:model-value="(v: boolean) => (route.routeEnabled = v)"
                  />
                  <Button variant="outline" size="icon-xs" :disabled="index === 0" :aria-label="`上移 ${route.providerName}`" @click="moveRoute(index, -1)">
                    <ArrowUp class="size-3.5" />
                  </Button>
                  <Button variant="outline" size="icon-xs" :disabled="index === routeDraft.length - 1" :aria-label="`下移 ${route.providerName}`" @click="moveRoute(index, 1)">
                    <ArrowDown class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
            <UiEmptyState v-else title="还没有关联渠道" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="routeDialog = false">取消</Button>
          <Button :disabled="routeSaving" @click="saveRouteConfig">
            <LoaderCircle v-if="routeSaving" class="animate-spin" />
            保存售价与路由
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
