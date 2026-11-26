<script setup lang="ts">
import PlatformKeysPanel from './PlatformKeysPanel.vue'
import ModelFieldHelp from './ModelFieldHelp.vue'
import ImageModelOrderDialog from './ImageModelOrderDialog.vue'
import ChannelPricesPanel from './ChannelPricesPanel.vue'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { SUNBURST_MODEL } from '../../../server/src/providers/sunburstOptions'
/**
 * AdminAiConfig - 管理后台「配置」页：渠道目录与模型清单。
 *
 * 管理平台渠道、Key、统一积分售价与渠道优先级。
 * 模型能力：识图（图片输入）/ 生图（图片输出，生图模型必定支持识图）。
 */
defineOptions({ name: 'AdminAiConfig' })
import { ref, computed, onMounted } from 'vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { DsScrollPage as PageLayout } from '@/components/design-system'
import {
  aiConfigApi,
  type ProviderRow,
  type ModelRow,
  type AdapterInfo,
  type LogicalModelRow,
  type LogicalModelRouteRow,
} from '@/services/aiConfigApi'
import { Plus, RefreshCw, Pencil, Trash2, CircleHelp, ArrowUp, ArrowDown, LoaderCircle, CircleCheck, CircleX, X, GripVertical, ChevronDown } from '@lucide/vue'
import { Alert, AlertDescription } from '@/components/design-system/primitives/alert'
import { Badge } from '@/components/design-system/primitives/badge'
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
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import { UiEmptyState, UiNumberInput } from '@/components/design-system'

const { success, warning, error, confirmDanger } = useUiFeedback()

// ── 服务商列表 ──
const providers = ref<ProviderRow[]>([])
const adapters = ref<AdapterInfo[]>([])
const loading = ref(false)
const selectedId = ref<number | null>(null)
const selected = computed(() => providers.value.find((p) => p.id === selectedId.value) ?? null)
/** 顶层页签：providers（服务商与模型）/ logical（逻辑模型） */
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
  } catch { /* 下拉兜底为空，新建时后端仍会校验 */ }
}

// ── 服务商弹窗 ──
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
  providerForm.value = { name: row.name, display_name: row.display_name || '', code: row.code, base_url: row.base_url, adapter: row.adapter, remark: row.remark }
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
        name: f.name.trim(), display_name: f.display_name.trim(), base_url: f.base_url.trim(), adapter: f.adapter, remark: f.remark,
      })
      success('服务商已更新')
    } else {
      const res = await aiConfigApi.createProvider({
        name: f.name.trim(), display_name: f.display_name.trim(), code: f.code.trim(), base_url: f.base_url.trim(), adapter: f.adapter, remark: f.remark,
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

// ── 逻辑模型清单（模型弹窗下拉用）──
const logicalModels = ref<LogicalModelRow[]>([])
async function loadLogicalModels() {
  try {
    const res = await aiConfigApi.listLogicalModels()
    logicalModels.value = (res.data.data || []).filter((l) => l.kind === 'image' && l.status === 'active')
  } catch { /* ignore */ }
}

/** 模型弹窗中当前选中逻辑模型的参数（供能力覆盖与定价行渲染） */
const modelLogical = computed(() => logicalModels.value.find((l) => l.id === modelForm.value.logical_model_id) ?? null)
/** 生效分辨率（逻辑模型 ∩ 覆盖），定价行按它渲染 */
const modelEffectiveResolutions = computed(() => {
  const base = modelLogical.value?.defaultParams?.resolutions ?? []
  const ovr = modelForm.value.overrideResolutions
  if (!ovr || ovr.length === 0) return base
  return base.filter((r) => ovr.includes(r))
})
/** 逻辑模型全部宽高比（覆盖勾选用） */
const modelLogicalRatios = computed(() => {
  const p = modelLogical.value?.defaultParams
  if (!p) return []
  const set = new Set<string>(p.aspectRatios ?? [])
  for (const list of Object.values(p.aspectRatiosByResolution ?? {})) for (const a of list) set.add(a)
  return [...set]
})

// ── 模型弹窗 ──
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
    model_id: '', display_name: '', supports_vision: true, supports_image_gen: true, supports_chat: false,
    logical_model_id: null as number | null,
    overrideResolutions: [], overrideRatios: [],
    overrideMaxRef: null as number | null, overrideMaxPromptChars: null as number | null,
    costPricing: {} as Record<string, number>, remark: '',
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

/** 纯 UI：数组型字段（多选/复选组）勾选切换，保持原数组语义 */
function toggleArrayValue(list: string[], option: string, checked: boolean): string[] {
  const next = [...list]
  const idx = next.indexOf(option)
  if (checked && idx < 0) next.push(option)
  if (!checked && idx >= 0) next.splice(idx, 1)
  return next
}

/** 勾选「支持生图」时自动勾选并锁定「支持识图」（生图模型必定支持识图） */
function onGenChange(v: any) {
  modelForm.value.supports_image_gen = !!v
  if (v) modelForm.value.supports_vision = true
}

/** 组装能力覆盖与可选成本价；空值不作为零成本提交。 */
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
    const costs = Object.fromEntries(modelEffectiveResolutions.value
      .filter((r) => f.costPricing[r] !== undefined)
      .map((r) => [r, f.costPricing[r]]))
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
      model_id: f.model_id.trim(), display_name: f.display_name.trim(),
      supports_vision: f.supports_vision, supports_image_gen: f.supports_image_gen, remark: f.remark,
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

// ── 默认识图模型（业务侧 AI 识别出口，如成套生图的服装识别） ──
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
  } catch { /* 加载失败时下拉保持空，不阻塞页面 */ }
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

// ── 逻辑模型 ──
const allLogicalModels = ref<LogicalModelRow[]>([])
const logicalKind = ref<'image' | 'video' | 'text'>('image')
const visibleLogicalModels = computed(() => allLogicalModels.value.filter((row) => row.kind === logicalKind.value))
function setLogicalKind(value: unknown) {
  if (value === 'image' || value === 'video' || value === 'text') logicalKind.value = value
}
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
const savingAvailability = ref(false)

async function updateAvailability(row: LogicalModelRow, enabled: boolean) {
  if (savingAvailability.value) return
  savingAvailability.value = true
  try {
    const { data } = await aiConfigApi.updateLogicalModel(row.id, { status: enabled ? 'active' : 'disabled' })
    row.status = data.data.status
    success(row.status === 'active' ? '模型已开启' : '模型已关闭')
    await loadAllLogicalModels()
    await modelCatalog.refresh()
  } catch (e) {
    error(e, '保存模型开关失败')
  } finally {
    savingAvailability.value = false
  }
}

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

function catalogSaleSummary(row: LogicalModelRow): string {
  if (row.kind === 'video') return '标价在渠道价格'
  const resolutions = row.defaultParams.resolutions ?? []
  if (!resolutions.length) return '无分辨率'
  return resolutions.map((resolution) => {
    const price = row.salePricing?.[resolution]
    return typeof price === 'number' ? `${resolution} ${fmtCost(price)}` : `${resolution} 未登记`
  }).join(' · ')
}

function logicalCapabilitySummary(row: LogicalModelRow): string {
  if (row.kind === 'text') return '文字模型'
  const p = row.defaultParams
  const parts: string[] = []
  if (p.resolutions?.length) parts.push(p.resolutions.join('/'))
  const ratioCount = p.aspectRatios?.length ?? Object.values(p.aspectRatiosByResolution ?? {})[0]?.length ?? 0
  if (ratioCount) parts.push(`${ratioCount} 种比例`)
  if (row.kind === 'video' && p.durationMin) parts.push(`${p.durationMin}–${p.durationMax} 秒`)
  if (p.maxReferenceImages !== undefined) parts.push(`参考图≤${p.maxReferenceImages}`)
  return parts.join(' · ') || '—'
}

function fmtCost(value: number): string {
  return Number(value.toFixed(4)).toString()
}

// ── 逻辑模型渠道路由顺序 ──
const routeDialog = ref(false)
const routeEditing = ref<LogicalModelRow | null>(null)
const routeDraft = ref<LogicalModelRouteRow[]>([])
const routeSaving = ref(false)
const saleDraft = ref<Record<string, number>>({})
const draggedRouteId = ref<number | null>(null)

function openRouteEditor(row: LogicalModelRow) {
  routeEditing.value = row
  saleDraft.value = { ...row.salePricing }
  routeDraft.value = (row.routes ?? []).map((route) => ({ ...route, costPricing: route.costPricing ? { ...route.costPricing } : null }))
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

function routeState(route: LogicalModelRouteRow): { label: string; type: 'success' | 'info' | 'warning' | 'danger' } {
  if (!route.routeEnabled) return { label: '已关闭路由', type: 'info' }
  if (route.providerStatus !== 'active') return { label: '渠道已停用', type: 'info' }
  if (route.modelStatus !== 'active') return { label: '模型已停用', type: 'info' }
  return { label: '目录可路由', type: 'success' }
}

/** 纯 UI：原 EP tag type → Badge variant */
function tagVariant(type: 'success' | 'info' | 'warning' | 'danger') {
  const map = { success: 'success', info: 'secondary', warning: 'warning', danger: 'destructive' } as const
  return map[type]
}

function routeCostSummary(route: LogicalModelRouteRow): string {
  if (!route.costPricing) return '未配置成本价'
  return Object.entries(route.costPricing).map(([resolution, price]) => `${resolution} ${fmtCost(price)}`).join(' · ')
}

async function saveRouteConfig() {
  if (!routeEditing.value) return
  routeSaving.value = true
  try {
    if (routeEditing.value.kind !== 'video') {
      await aiConfigApi.updateLogicalModel(routeEditing.value.id, { sale_pricing: saleDraft.value })
    }
    if (routeDraft.value.length) await aiConfigApi.updateLogicalModelRouteConfig(
      routeEditing.value.id,
      routeDraft.value.map((route) => ({ channelModelId: route.channelModelId, enabled: route.routeEnabled })),
    )
    success('渠道路由配置已保存')
    routeDialog.value = false
    await loadAllLogicalModels()
  } catch (e) {
    error(e, '保存渠道路由配置失败')
  } finally {
    routeSaving.value = false
  }
}

// ── 存储配置（直接传 / 阿里云 OSS）──
const storageForm = ref<{
  mode: 'direct' | 'oss'
  endpoint: string
  bucket: string
  accessKeyId: string
  accessKeySecret: string
  resultImportWorkerUrl: string
}>({
  mode: 'direct',
  endpoint: '',
  bucket: '',
  accessKeyId: '',
  accessKeySecret: '',
  resultImportWorkerUrl: '',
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
  <PageLayout>
    <template #header>
      <div class="flex min-w-0 items-center gap-1">
        <h2>模型配置</h2>
        <ModelFieldHelp label="模型配置">维护平台渠道、Key、模型售价与路由优先级。</ModelFieldHelp>
      </div>
    </template>
    <template #extra>
      <div class="flex items-center gap-2">
        <span class="text-muted-foreground shrink-0 text-sm">默认识图模型</span>
        <ModelFieldHelp label="默认识图模型">设置平台默认识图模型。文字与识图暂不扣积分。</ModelFieldHelp>
        <Select
          :model-value="defaultVisionValue"
          :disabled="defaultVisionSaving"
          @update:model-value="(v) => saveDefaultVision(String(v))"
        >
          <SelectTrigger class="w-70">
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
          <X />
        </Button>
      </div>
    </template>

    <Tabs v-model="activeTab">
      <TabsList>
        <TabsTrigger value="logical">逻辑模型</TabsTrigger>
        <TabsTrigger value="providers">服务商与模型</TabsTrigger>
        <TabsTrigger value="prices">渠道价格</TabsTrigger>
        <TabsTrigger value="storage">存储</TabsTrigger>
      </TabsList>

      <!-- ═══ Tab 1：服务商与模型（渠道 / 渠道模型 / Key / 调试调用）═══ -->
      <TabsContent value="providers">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div class="flex items-center gap-1">
            <span class="text-sm font-semibold">渠道管理</span>
            <ModelFieldHelp label="渠道管理">维护平台渠道与 Key，由服务器统一调用。</ModelFieldHelp>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-muted-foreground text-xs">{{ providers.length }} 个渠道</span>
            <Button @click="openProviderCreate"><Plus />新增服务商</Button>
            <Button variant="outline" :disabled="loading" @click="loadAll">
              <LoaderCircle v-if="loading" class="animate-spin" />
              <RefreshCw v-else />
              刷新
            </Button>
          </div>
        </div>

        <div class="flex min-h-100 flex-col items-stretch gap-4 lg:flex-row">
          <!-- 左：服务商列表 -->
          <aside class="flex max-h-180 w-full shrink-0 flex-col gap-2.5 overflow-y-auto lg:w-[300px]">
            <div
              v-for="p in providers"
              :key="p.id"
              class="cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:border-primary/50"
              :class="[
                p.id === selectedId ? 'border-primary ring-1 ring-primary ring-inset' : 'border-border',
                p.status !== 'active' && 'opacity-60',
              ]"
              @click="selectedId = p.id"
            >
              <div class="flex items-center gap-2">
                <span
                  class="size-2 shrink-0 rounded-full"
                  :class="p.status === 'active' ? 'bg-success' : 'bg-destructive'"
                />
                <span class="text-foreground min-w-0 truncate font-semibold">{{ p.name }}</span>
                <Badge variant="secondary">{{ p.adapter_label }}</Badge>
              </div>
              <div class="text-muted-foreground mt-1.5 truncate text-xs">{{ p.code }} · {{ p.base_url }}</div>
              <div class="text-muted-foreground mt-1.5 flex justify-between gap-2 text-xs">
                <span>{{ p.models.length }} 个模型</span>
                <span v-if="p.display_name">用户可见：{{ p.display_name }}</span>
              </div>
            </div>
            <div v-if="loading" class="flex flex-col gap-2">
              <Skeleton class="h-20 w-full" />
              <Skeleton class="h-20 w-full" />
            </div>
            <div v-else-if="!providers.length" class="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
              暂无服务商 <ModelFieldHelp label="新增服务商">点击右上角“新增服务商”开始配置。</ModelFieldHelp>
            </div>
          </aside>

          <!-- 右：所选服务商详情 -->
          <section v-if="selected" class="min-w-0 flex-1 rounded-lg border bg-card p-4">
            <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-lg font-semibold">{{ selected.name }}</h3>
                  <ModelFieldHelp v-if="selected.remark" label="服务商备注">{{ selected.remark }}</ModelFieldHelp>
                  <Badge variant="outline">{{ selected.adapter_label }}</Badge>
                  <Badge :variant="selected.status === 'active' ? 'success' : 'destructive'">
                    {{ selected.status === 'active' ? '已启用' : '已停用' }}
                  </Badge>
                  <Badge v-if="selected.display_name" variant="secondary">用户可见：{{ selected.display_name }}</Badge>
                </div>
                <p class="text-muted-foreground mt-1 font-mono text-xs break-all">{{ selected.base_url }}</p>
              </div>
              <div class="flex shrink-0 flex-wrap items-center gap-2">
                <Button variant="outline" @click="openProviderEdit(selected)"><Pencil />编辑</Button>
                <Button variant="destructive" @click="deleteProvider(selected)"><Trash2 />删除</Button>
              </div>
            </div>

            <PlatformKeysPanel :key="selected.id" :provider="selected" @changed="loadAll" />
            <Separator class="my-3" />

            <div>
              <!-- 模型清单 -->
              <div>
                <div class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <ModelFieldHelp label="模型管理">模型归属于该服务商；支持生图的模型必定支持识图。</ModelFieldHelp>
                  <Button size="sm" @click="openModelCreate"><Plus />新增模型</Button>
                </div>
                <div class="overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>模型 ID</TableHead>
                        <TableHead>显示名</TableHead>
                        <TableHead class="w-20 text-center">识图</TableHead>
                        <TableHead class="w-20 text-center">生图</TableHead>
                        <TableHead class="w-20 text-center">文字</TableHead>
                        <TableHead>逻辑模型</TableHead>
                        <TableHead>成本价（元/张）</TableHead>
                        <TableHead class="w-20 text-center">状态</TableHead>
                        <TableHead>备注</TableHead>
                        <TableHead class="w-32 text-center">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow v-for="row in selected.models" :key="row.id">
                        <TableCell class="max-w-50 truncate" :title="row.model_id">{{ row.model_id }}</TableCell>
                        <TableCell class="max-w-36 truncate" :title="row.display_name">{{ row.display_name || '—' }}</TableCell>
                        <TableCell class="text-center">
                          <Badge v-if="row.supports_vision" variant="success">识图</Badge>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="text-center">
                          <Badge v-if="row.supports_image_gen" variant="warning">生图</Badge>
                          <Badge v-else-if="row.supports_video" variant="secondary">视频</Badge>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="text-center">
                          <Badge v-if="row.supports_chat" variant="secondary">文字</Badge>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="max-w-44 truncate" :title="row.logical_code || ''">
                          <Badge v-if="row.logical_code" variant="outline">{{ row.logical_code }}</Badge>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="max-w-44 truncate" :title="row.cost_pricing ? Object.entries(row.cost_pricing).map(([r, p]) => `${r}:¥${p}`).join(' · ') : ''">
                          <span v-if="row.cost_pricing && Object.keys(row.cost_pricing).length" class="font-mono text-xs">
                            {{ Object.entries(row.cost_pricing).map(([r, p]) => `${r}:¥${p}`).join(' · ') }}
                          </span>
                          <span v-else-if="row.supports_image_gen" class="text-muted-foreground/60">未配置</span>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="text-center">
                          <Switch
                            :model-value="row.status === 'active'"
                            @update:model-value="(v: boolean) => toggleModelStatus(row, v)"
                          />
                        </TableCell>
                        <TableCell>
                          <ModelFieldHelp v-if="row.remark" :label="`${row.model_id} 备注`">{{ row.remark }}</ModelFieldHelp>
                          <span v-else class="text-muted-foreground/60">—</span>
                        </TableCell>
                        <TableCell class="text-center">
                          <div class="flex items-center justify-center gap-1">
                            <Button variant="ghost" size="sm"  @click="openModelEdit(row)"><Pencil />编辑</Button>
                            <Button variant="destructive" size="sm"  @click="deleteModel(row)"><Trash2 />删除</Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      <TableEmpty v-if="!selected.models.length" :colspan="10">
                        <UiEmptyState title="暂无模型" />
                      </TableEmpty>
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          </section>

          <section v-else-if="!loading" class="min-w-0 flex-1 rounded-lg border bg-card">
            <div class="flex h-full min-h-80 items-center justify-center">
              <div class="flex items-center justify-center gap-1"><UiEmptyState title="未选择服务商" /><ModelFieldHelp label="服务商详情">选择左侧服务商查看详情，或新增一个服务商。</ModelFieldHelp></div>
            </div>
          </section>
        </div>
      </TabsContent>

      <TabsContent value="logical">
        <section class="rounded-lg border bg-card p-4">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-semibold">逻辑模型</h3>
            <ModelFieldHelp label="逻辑模型">这里可修改显示名、渠道开关和图片售价。Sunburst 的用户端开关控制生图列表展示和新任务提交。视频标价在「渠道价格」。</ModelFieldHelp>
            <ToggleGroup
              type="single"
              variant="outline"
              :model-value="logicalKind"
              @update:model-value="setLogicalKind"
            >
              <ToggleGroupItem value="image">图片</ToggleGroupItem>
              <ToggleGroupItem value="video">视频</ToggleGroupItem>
              <ToggleGroupItem value="text">文字</ToggleGroupItem>
            </ToggleGroup>
            <Button v-if="logicalKind === 'image'" variant="outline" size="sm" class="ml-auto" :disabled="!allLogicalModels.some(model => model.kind === 'image')" @click="modelOrderOpen = true"><GripVertical class="size-4" />排序</Button>
          </div>
          <div v-if="visibleLogicalModels.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <article v-for="row in visibleLogicalModels" :key="row.id" class="flex flex-col gap-2 rounded-lg border p-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex min-w-0 items-center gap-1">
                    <Input
                      v-if="renamingId === row.id"
                      v-model="renamingValue"
                      maxlength="100"
                      :aria-label="`${row.code} 显示名`"
                      @keyup.enter="commitRename(row)"
                      @keyup.esc="renamingId = null"
                      @blur="commitRename(row)"
                    />
                    <span v-else class="truncate font-medium">{{ row.name }}</span>
                    <ModelFieldHelp :label="row.name">{{ logicalCapabilitySummary(row) }}</ModelFieldHelp>
                  </div>
                  <div class="text-muted-foreground truncate text-xs">{{ row.code }}</div>
                </div>
                <div v-if="row.code === SUNBURST_MODEL" class="flex shrink-0 flex-col items-end gap-1">
                  <span class="text-muted-foreground text-xs">用户端开关</span>
                  <div class="flex items-center gap-2">
                    <span class="text-xs">{{ row.status === 'active' ? '已开启' : '已关闭' }}</span>
                    <Switch
                      :model-value="row.status === 'active'"
                      :disabled="savingAvailability"
                      :aria-label="`${row.name} 用户端开关`"
                      @update:model-value="updateAvailability(row, $event)"
                    />
                  </div>
                </div>
                <Badge v-else :variant="row.kind === 'image' ? 'warning' : 'secondary'">{{ kindLabel(row.kind) }}</Badge>
              </div>
              <p class="text-muted-foreground text-xs">{{ catalogSaleSummary(row) }}</p>
              <p class="text-muted-foreground text-xs">{{ row.modelCount }} 个渠道</p>
              <div class="mt-auto flex flex-wrap gap-1">
                <Button v-if="renamingId !== row.id" variant="ghost" size="sm" @click="startRename(row)"><Pencil />改名</Button>
                <Button v-if="row.kind !== 'text'" variant="ghost" size="sm" @click="openRouteEditor(row)"><Pencil />渠道</Button>
                <Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" :disabled="deletingLogicalId !== null" :aria-label="`删除逻辑模型 ${row.name}`" @click="deleteLogicalModel(row)">
                  <LoaderCircle v-if="deletingLogicalId === row.id" class="animate-spin" />
                  <Trash2 v-else />删除
                </Button>
              </div>
            </article>
          </div>
          <UiEmptyState v-else title="这一类还没有模型" />
        </section>
      </TabsContent>

      <TabsContent value="prices">
        <ChannelPricesPanel />
      </TabsContent>

      <!-- ═══ Tab 3：存储（直接传 / 阿里云 OSS）═══ -->
      <TabsContent value="storage">
        <section class="w-full max-w-160 rounded-lg border bg-card p-4">
          <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 class="text-sm font-semibold">图片存储模式</h3>
            <ModelFieldHelp label="图片存储模式">参考图、结果图与素材库存放位置。配置仅存数据库，切换后立即生效、无需重启。</ModelFieldHelp>
          </div>

          <div v-if="storageLoading" class="flex flex-col gap-3">
            <Skeleton class="h-8 w-64" />
            <Skeleton class="h-20 w-full" />
          </div>
          <template v-else>
          <div class="mb-4 flex items-center gap-1">
          <ToggleGroup
            type="single" variant="outline"
            :model-value="storageForm.mode"
            @update:model-value="(v) => { if (v) storageForm.mode = String(v) as 'direct' | 'oss' }"
          >
            <ToggleGroupItem value="direct">直接传（默认）</ToggleGroupItem>
            <ToggleGroupItem value="oss">阿里云 OSS</ToggleGroupItem>
          </ToggleGroup>
          <ModelFieldHelp label="当前存储方式">
            {{ storageForm.mode === 'direct'
              ? '图片保存在本机磁盘（server/data/uploads/），由本站 /api/files/ 提供访问；参考图提交时直传 AI 渠道（ToAPIs 走官方上传接口，OpenAI 兼容/火山走 base64）。无需任何云存储与 CORS 配置，适合自部署与开源开箱即用。'
              : '浏览器直传 OSS bucket（需 bucket 允许跨域 POST），结果图经转存 Worker 流式入桶。适合已有阿里云 OSS 的部署，图片走 CDN 公网分发。' }}
          </ModelFieldHelp>
          </div>

          <template v-if="storageForm.mode === 'oss'">
            <div class="mb-4 grid gap-3.5 sm:grid-cols-2">
              <div class="grid gap-1">
                <div class="flex items-center gap-1"><Label for="oss-endpoint" class="text-xs font-semibold">Endpoint</Label><ModelFieldHelp label="OSS Endpoint">OSS 地域域名，不含 bucket 名。</ModelFieldHelp></div>
                <Input id="oss-endpoint" v-model="storageForm.endpoint" placeholder="oss-cn-hangzhou.aliyuncs.com" maxlength="120" />
              </div>
              <div class="grid gap-1">
                <div class="flex items-center gap-1"><Label for="oss-bucket" class="text-xs font-semibold">Bucket <span class="text-destructive">*</span></Label><ModelFieldHelp label="OSS Bucket">需开启公共读以直接展示图片 URL，并配置 CORS 允许 POST。</ModelFieldHelp></div>
                <Input id="oss-bucket" v-model="storageForm.bucket" placeholder="your-bucket-name" maxlength="120" />
              </div>
              <div class="grid gap-1">
                <Label for="oss-ak" class="text-xs font-semibold">AccessKey ID <span class="text-destructive">*</span></Label>
                <Input id="oss-ak" v-model="storageForm.accessKeyId" maxlength="120" />
              </div>
              <div class="grid gap-1">
                <div class="flex items-center gap-1"><Label for="oss-sk" class="text-xs font-semibold">AccessKey Secret <span class="text-destructive">*</span></Label><ModelFieldHelp label="OSS AccessKey Secret">仅存本站数据库，不会写入代码仓库。</ModelFieldHelp></div>
                <Input id="oss-sk" v-model="storageForm.accessKeySecret" type="password" maxlength="120" />
              </div>
              <div class="grid gap-1 sm:col-span-2">
                <div class="flex items-center gap-1"><Label for="oss-worker" class="text-xs font-semibold">结果转存 Worker URL</Label><ModelFieldHelp label="结果转存 Worker URL">选填，流式转存函数（FC Worker）地址；不配置则由服务端直接下载上传，直接传模式下不需要。</ModelFieldHelp></div>
                <Input id="oss-worker" v-model="storageForm.resultImportWorkerUrl" placeholder="https://your-worker.example.com" maxlength="300" />
              </div>
            </div>
          </template>

          <Alert
            v-if="storageTestResult"
            :variant="storageTestResult.ok ? 'default' : 'destructive'"
            class="mb-3"
          >
            <CircleCheck v-if="storageTestResult.ok" />
            <CircleX v-else />
            <AlertDescription>{{ storageTestResult.message }}</AlertDescription>
          </Alert>

          <div class="flex flex-wrap items-center justify-end gap-2">
            <Button v-if="storageForm.mode === 'oss'" variant="outline" :disabled="storageTesting" @click="testStorageConfig">
              <LoaderCircle v-if="storageTesting" class="animate-spin" />
              测试连接
            </Button>
            <Button :disabled="storageSaving" @click="saveStorageConfig">
              <LoaderCircle v-if="storageSaving" class="animate-spin" />
              保存
            </Button>
          </div>
          </template>
        </section>
      </TabsContent>
    </Tabs>

    <!-- 服务商弹窗 -->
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
            <div class="flex items-center gap-1"><Label for="provider-display-name">用户可见名</Label><ModelFieldHelp label="用户可见名">选填，模型下拉、计费说明等用户侧界面显示此名，用于隐藏真实渠道商；管理后台始终显示真实名称。留空时显示“名称”。</ModelFieldHelp></div>
            <Input id="provider-display-name" v-model="providerForm.display_name" placeholder="如 TA" maxlength="100" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1"><Label for="provider-code">标识</Label><ModelFieldHelp label="服务商标识">选填，留空自动生成；仅含小写字母、数字和中划线。用于任务记录溯源，不影响协议与调用；创建后不可改。</ModelFieldHelp></div>
            <Input
              id="provider-code"
              v-model="providerForm.code" placeholder="如 volcengine"
              :disabled="!!providerEditing" maxlength="50"
            />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="provider-adapter">连接方式 <span class="text-destructive">*</span></Label>
              <ModelFieldHelp label="连接方式">{{ adapters.find((a) => a.code === providerForm.adapter)?.description || '协议兼容 OpenAI 的服务商直接选“OpenAI 兼容生图”' }}</ModelFieldHelp>
            </div>
            <Select v-model="providerForm.adapter">
              <SelectTrigger id="provider-adapter" class="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="max-w-120">
                <SelectItem v-for="a in adapters" :key="a.code" :value="a.code">
                  {{ a.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1"><Label for="provider-base-url">Base URL <span class="text-destructive">*</span></Label><ModelFieldHelp label="Base URL">填站点根地址即可，一般无需带 /v1，带 /v1 也能自动兼容。</ModelFieldHelp></div>
            <Input id="provider-base-url" v-model="providerForm.base_url" placeholder="https://your-api.example.com" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1"><Label for="provider-remark">备注</Label><ModelFieldHelp label="服务商备注">选填，可记录服务商的补充说明。</ModelFieldHelp></div>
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
    <!-- 模型弹窗（渠道模型：关联逻辑模型 + 能力覆盖 + 定价） -->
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
                  模板能力：{{ modelLogical.defaultParams?.resolutions?.join(' / ') || '—' }}；
                  宽高比 {{ modelLogicalRatios.length }} 种；
                  参考图 ≤ {{ modelLogical.defaultParams?.maxReferenceImages ?? '—' }}。
                </template>
              </ModelFieldHelp>
            </div>
            <Select
              :model-value="modelForm.logical_model_id === null ? undefined : String(modelForm.logical_model_id)"
              @update:model-value="(v) => { modelForm.logical_model_id = Number(v) }"
            >
              <SelectTrigger id="model-logical" class="w-full">
                <SelectValue placeholder="选择逻辑模型" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="lm in logicalModels" :key="lm.id" :value="String(lm.id)">
                  {{ lm.name }}（{{ lm.code }}）
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="model-id">模型 ID <span class="text-destructive">*</span></Label>
              <ModelFieldHelp label="模型 ID">调用 API 时使用的渠道模型名。同一逻辑模型在不同渠道可使用不同名称。</ModelFieldHelp>
            </div>
            <Input id="model-id" v-model="modelForm.model_id" placeholder="如 gpt-4o-image" />
          </div>
          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="model-display-name">显示名</Label>
              <ModelFieldHelp label="显示名">选填，留空时使用逻辑模型名称。</ModelFieldHelp>
            </div>
            <Input id="model-display-name" v-model="modelForm.display_name" />
          </div>

          <Separator class="my-1" />

          <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                :model-value="modelForm.supports_vision"
                :disabled="modelForm.supports_image_gen"
                @update:model-value="(v) => modelForm.supports_vision = v === true"
              />
              支持识图
            </label>
            <ModelFieldHelp label="支持识图">支持上传图片作为输入。生图模型必定支持识图，启用生图后自动勾选。</ModelFieldHelp>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox :model-value="modelForm.supports_image_gen" @update:model-value="onGenChange" />
              支持生图
            </label>
            <ModelFieldHelp label="支持生图">支持输出图片，启用后自动要求支持识图。</ModelFieldHelp>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                :model-value="modelForm.supports_chat"
                @update:model-value="(v) => modelForm.supports_chat = v === true"
              />
              支持文字
            </label>
            <ModelFieldHelp label="支持文字">标记该模型可用于文字能力，服务器使用平台 Key 调用。</ModelFieldHelp>
          </div>

          <div v-if="modelForm.supports_image_gen && modelLogical" class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label>能力覆盖</Label>
              <ModelFieldHelp label="能力覆盖">覆盖只允许收窄，不能超出逻辑模型能力；生效能力即时反映在成本价分辨率中。</ModelFieldHelp>
            </div>
            <div class="w-full rounded-lg border border-dashed p-2.5">
              <div class="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-2 last:mb-0">
                <span class="text-muted-foreground flex w-36 shrink-0 items-center gap-1 text-xs">分辨率 <ModelFieldHelp label="分辨率">不勾选时全部继承逻辑模型的分辨率。</ModelFieldHelp></span>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <label
                    v-for="r in (modelLogical.defaultParams?.resolutions || [])"
                    :key="r"
                    class="flex cursor-pointer items-center gap-1.5 text-sm"
                  >
                    <Checkbox
                      :model-value="modelForm.overrideResolutions.includes(r)"
                      @update:model-value="(v) => modelForm.overrideResolutions = toggleArrayValue(modelForm.overrideResolutions, r, v === true)"
                    />
                    {{ r }}
                  </label>
                </div>
              </div>
              <!-- TODO(multiple-select): 原 EP Select 多选（multiple + collapse-tags）无对应物，改为 Popover + Checkbox 列表（值仍为字符串数组，语义等价） -->
              <div class="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-2 last:mb-0">
                <span class="text-muted-foreground flex w-36 shrink-0 items-center gap-1 text-xs">宽高比 <ModelFieldHelp label="宽高比">不勾选时全部继承逻辑模型的宽高比。</ModelFieldHelp></span>
                <Popover>
                  <PopoverTrigger as-child>
                    <Button
                      variant="outline"
                      class="min-w-0 flex-1 justify-between sm:max-w-[420px]"
                    >
                      <span class="truncate">
                        {{ modelForm.overrideRatios.length ? modelForm.overrideRatios.join('、') : '全部继承' }}
                      </span>
                      <ChevronDown class="size-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent class="max-h-72 w-64 overflow-y-auto p-2" align="start">
                    <label
                      v-for="r in modelLogicalRatios"
                      :key="r"
                      class="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                    >
                      <Checkbox
                        :model-value="modelForm.overrideRatios.includes(r)"
                        @update:model-value="(v) => modelForm.overrideRatios = toggleArrayValue(modelForm.overrideRatios, r, v === true)"
                      />
                      {{ r }}
                    </label>
                  </PopoverContent>
                </Popover>
              </div>
              <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2 last:mb-0">
                <span class="text-muted-foreground flex w-36 shrink-0 items-center gap-1 text-xs">上限收窄 <ModelFieldHelp label="上限收窄">选填，留空时继承逻辑模型的参考图和提示词上限。</ModelFieldHelp></span>
                <div class="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                  参考图 ≤
                  <div class="w-32 shrink-0">
                    <UiNumberInput
                      :model-value="modelForm.overrideMaxRef ?? undefined"
                      :min="0" :max="modelLogical.defaultParams?.maxReferenceImages ?? 20"
                      @update:model-value="(v) => modelForm.overrideMaxRef = v ?? null"
                    />
                  </div>
                  提示词 ≤
                  <div class="w-36 shrink-0">
                    <UiNumberInput
                      :model-value="modelForm.overrideMaxPromptChars ?? undefined"
                      :min="100" :max="modelLogical.defaultParams?.maxPromptChars ?? 32000" :step="500"
                      @update:model-value="(v) => modelForm.overrideMaxPromptChars = v ?? null"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="modelForm.supports_image_gen && modelLogical" class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label>成本价（选填）</Label>
              <ModelFieldHelp label="成本价">可全部留空或仅填写部分分辨率。成本价用于诊断记录，不影响渠道路由顺序或用户售价。</ModelFieldHelp>
            </div>
            <div class="w-full rounded-lg border border-dashed p-2.5">
              <div v-for="r in modelEffectiveResolutions" :key="r" class="mb-1.5 flex flex-wrap items-center gap-2.5 last:mb-0">
                <span class="w-15 font-semibold">{{ r }}</span>
                <div class="w-35 shrink-0">
                  <UiNumberInput
                    :model-value="modelForm.costPricing[r]"
                    :min="0" :step="0.01" :precision="2"
                    @update:model-value="(v) => { if (v == null) delete modelForm.costPricing[r]; else modelForm.costPricing[r] = v }"
                  />
                </div>
                <span class="text-muted-foreground text-xs">元 / 张</span>
              </div>
              <div v-if="modelEffectiveResolutions.length === 0" class="flex items-center gap-1 text-sm">暂无可用分辨率 <ModelFieldHelp label="可用分辨率">生效能力为空，能力覆盖过度收窄，请调整。</ModelFieldHelp></div>
            </div>
          </div>

          <Separator class="my-1" />

          <div class="grid gap-1.5">
            <div class="flex items-center gap-1">
              <Label for="model-remark">备注</Label>
              <ModelFieldHelp label="备注">选填，可记录渠道模型的补充说明。</ModelFieldHelp>
            </div>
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

    <!-- 逻辑模型渠道优先路由弹窗 -->
    <Dialog :open="routeDialog" @update:open="(v: boolean) => (routeDialog = v)">
      <DialogContent class="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{{ `编辑逻辑模型 · ${routeEditing?.name || ''}` }}</DialogTitle>
        </DialogHeader>
        <div v-if="routeDialog">
          <div v-if="routeEditing?.kind === 'video'" class="mb-4 flex items-center gap-1 text-sm">
            视频标价
            <ModelFieldHelp label="视频标价">在「渠道价格」按积分填写。页面显示人民币，1000 积分＝¥35。留空则未定价，生成不扣积分。</ModelFieldHelp>
          </div>
          <div v-else class="mb-4 space-y-3">
            <div class="flex items-center gap-1 text-sm">统一售价<ModelFieldHelp label="统一售价">1 积分＝1 元，按张计费。</ModelFieldHelp></div>
            <div v-for="r in routeEditing?.defaultParams.resolutions" :key="r" class="flex items-center gap-3"><Label :for="`sale-${r}`">{{ r }}</Label><Input :id="`sale-${r}`" v-model.number="saleDraft[r]" type="number" min="0" step="0.01" :aria-label="`${r} 积分售价`" /></div>
          </div>
          <div class="route-editor-intro">
            <div>
              <strong>{{ routeEditing?.code }}</strong>
              <ModelFieldHelp label="渠道路由顺序">打开「参与路由」后按顺序尝试。成本价不参与排序。</ModelFieldHelp>
            </div>
          </div>

          <div v-if="routeDraft.length" class="route-list" role="list" aria-label="渠道优先路由顺序">
            <div
              v-for="(route, index) in routeDraft"
              :key="route.channelModelId"
              class="route-item"
              :class="{
                'route-item-dragging': draggedRouteId === route.channelModelId,
                'route-item-disabled': !route.routeEnabled,
              }"
              role="listitem"
              draggable="true"
              @dragstart="startRouteDrag($event, route)"
              @dragend="draggedRouteId = null"
              @dragover.prevent
              @drop.prevent="dropRoute(route)"
            >
              <Button variant="ghost"
                type="button"
                class="route-drag-handle"
                :aria-label="`拖动调整 ${route.providerName} 的顺序`"
              >
                <GripVertical class="size-4" />
              </Button>
              <span class="route-index">{{ index + 1 }}</span>
              <div class="route-main">
                <div class="route-title-row">
                  <strong>{{ route.providerName }}</strong>
                  <span class="route-model-name">{{ route.modelName }}</span>
                  <Badge :variant="tagVariant(routeState(route).type)">
                    {{ routeState(route).label }}
                  </Badge>
                </div>
                <div class="route-meta">
                  <code>{{ route.modelId }}</code>
                  <span>{{ routeCostSummary(route) }}</span>
                </div>
              </div>
              <div class="route-toggle">
                <span>参与路由</span>
                <Switch
                  :model-value="route.routeEnabled"
                  draggable="false"
                  :aria-label="`${route.providerName} 参与当前逻辑模型路由`"
                  @update:model-value="(v: boolean) => route.routeEnabled = v"
                />
              </div>
              <div class="route-keyboard-actions" aria-label="键盘调整顺序">
                <Button
                  variant="outline" size="icon-sm" :disabled="index === 0"
                  :aria-label="`上移 ${route.providerName}`" title="上移"
                  @click="moveRoute(index, -1)"
                ><ArrowUp /></Button>
                <Button
                  variant="outline" size="icon-sm" :disabled="index === routeDraft.length - 1"
                  :aria-label="`下移 ${route.providerName}`" title="下移"
                  @click="moveRoute(index, 1)"
                ><ArrowDown /></Button>
              </div>
            </div>
          </div>
          <UiEmptyState v-else title="还没有渠道" />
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

  </PageLayout>
</template>

<style scoped>
/* ── 逻辑模型渠道优先路由 ── */
.route-editor-intro {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--ds-space-3);
  margin-bottom: var(--ds-space-3);
  padding: var(--ds-space-2) var(--ds-space-3);
  border: 1px solid var(--border);
  border-radius: var(--ds-radius);
  background: var(--muted);
}
.route-editor-intro > div {
  display: flex;
  flex-direction: column;
  gap: var(--ds-space-1);
  min-width: 0;
}
.route-editor-intro span {
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
  line-height: 1.6;
}
.route-list {
  display: flex;
  flex-direction: column;
  gap: var(--ds-space-2);
  max-height: var(--ds-dialog-width);
  overflow-y: auto;
}
.route-item {
  display: flex;
  align-items: center;
  gap: var(--ds-space-2);
  min-height: calc(var(--ds-space-8) * 2);
  padding: var(--ds-space-2) var(--ds-space-3);
  border: 1px solid var(--border);
  border-radius: var(--ds-radius);
  background: var(--card);
  transition: border-color var(--ds-motion-fast), background-color var(--ds-motion-fast), opacity var(--ds-motion-fast);
}
.route-item:hover {
  border-color: var(--border);
  background: var(--accent);
}
.route-item-disabled {
  background: var(--muted);
}
.route-item-disabled .route-main {
  opacity: 0.72;
}
.route-item-dragging { opacity: 0.55; }
.route-drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--ds-space-7);
  height: var(--ds-control-height);
  padding: 0;

  cursor: grab;
}
.route-drag-handle:active { cursor: grabbing; }
.route-drag-handle:focus-visible {

  outline-offset: 2px;

}
.route-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--ds-space-6);
  height: var(--ds-space-6);
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--muted);
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
  font-weight: var(--ds-weight-heading);
}
.route-main { flex: 1; min-width: 0; }
.route-title-row {
  display: flex;
  align-items: center;
  gap: var(--ds-space-2);
  min-width: 0;
}
.route-model-name {
  min-width: 0;
  overflow: hidden;
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.route-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ds-space-2) var(--ds-space-3);
  margin-top: var(--ds-space-1);
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
}
.route-meta code {
  color: var(--muted-foreground);
  word-break: break-all;
}
.route-toggle {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--ds-space-1);
  flex-shrink: 0;
  color: var(--muted-foreground);
  font-size: var(--ds-font-small);
}
.route-keyboard-actions {
  display: flex;
  gap: var(--ds-space-1);
  flex-shrink: 0;
}
</style>

<style>
/* 成本价 tooltip 内容挂载在 body 下，scoped 样式不可达 */
.cost-tip {
  min-width: 220px;
  max-width: 360px;
  font-size: var(--ds-font-small);
  line-height: 1.6;
}
.cost-tip-title {
  font-weight: 600;
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--card);
}
.cost-tip-row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}
.cost-tip-row b { flex-shrink: 0; }
.cost-tip-disabled { opacity: 0.5; }
.cost-tip-empty { opacity: 0.7; }
</style>
