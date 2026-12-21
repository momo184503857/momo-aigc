<script setup lang="ts">
defineOptions({ name: 'AdminDashboard' })
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartBar,
  ChartPie,
  CircleAlert,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from '@lucide/vue'
import { toBJMinute, toBJDate } from '@/utils/datetime'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { useClientSort } from '@/composables/useClientSort'
import { adminApi } from '@/services/adminApi'
import { formatCredits } from '@/types/adapter'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useAdminChartPalette } from '@/styles/adminChartTheme'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/design-system/primitives/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/design-system/primitives/sheet'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/design-system/primitives/table'
import { UiDateRangePicker, UiEmptyState, UiPagination } from '@/components/design-system'

const { success, error, confirmDanger } = useUiFeedback()
const modelCatalog = useModelCatalogStore()
const palette = useAdminChartPalette()

const activeTab = ref<'activity' | 'stats'>('activity')
const isLog = computed(() => activeTab.value === 'activity')

// ─── Shared ───
interface UserOption { id: number; username: string }
const allUsers = ref<UserOption[]>([])

async function loadAllUsers() {
  try {
    const res = await adminApi.listUsers({ page: 1, pageSize: 1000 })
    allUsers.value = (res.data.data.list || []).map((u: any) => ({ id: u.id, username: u.username }))
  } catch { /* ignore */ }
}

function fmtDate(d: Date | string): string {
  return typeof d === 'string' ? d.slice(0, 10) : toBJDate(d.toISOString())
}

const dateShortcuts = [
  { text: '近7天', value: (): [Date, Date] => { const e = new Date(); const s = new Date(); s.setDate(s.getDate() - 7); return [s, e] } },
  { text: '近30天', value: (): [Date, Date] => { const e = new Date(); const s = new Date(); s.setDate(s.getDate() - 30); return [s, e] } },
  { text: '近90天', value: (): [Date, Date] => { const e = new Date(); const s = new Date(); s.setDate(s.getDate() - 90); return [s, e] } },
]

const statusMap: Record<string, string> = {
  submitted: '已提交', queued: '排队中', in_progress: '生成中',
  completed: '已完成', failed: '生成失败',
}

const reasonLabel: Record<string, string> = {
  generation: '图片生成', admin_recharge: '管理员充值', admin_deduct: '管理员扣减', refund: '失败退款', balance_reset: '历史余额清零',
}

const ALL = '__all__'

// ─── View 1: Activity Ledger ───
interface ActivityRow {
  type: 'task' | 'txn'
  id: number
  task_no: string | null
  toapis_task_id?: string | null
  provider_code?: string | null
  user_id: number
  username: string
  model: string | null
  prompt: string | null
  status: string | null
  amount: number
  balance_after: number | null
  reason: string
  operator_name: string
  note: string
  created_at: string
}

const activity = ref<ActivityRow[]>([])
const activityLoading = ref(false)
const activityPage = ref(1)
const activityPageSize = ref(20)
const activityTotal = ref(0)
const actFilterType = ref('')
const actFilterStatus = ref('')
const actFilterUser = ref('')
const actFilterTaskId = ref('')
const actDateRange = ref<[Date, Date] | null>(null)

async function loadActivity() {
  activityLoading.value = true
  try {
    const params: any = {
      page: activityPage.value,
      pageSize: activityPageSize.value,
      type: actFilterType.value || undefined,
      status: actFilterStatus.value || undefined,
      user: actFilterUser.value.trim() || undefined,
      task_id: actFilterTaskId.value.trim() || undefined,
    }
    if (actDateRange.value) {
      params.start_date = fmtDate(actDateRange.value[0])
      params.end_date = fmtDate(actDateRange.value[1])
    }
    const res = await adminApi.listActivity(params)
    const data = res.data.data
    activity.value = data.records || []
    activityTotal.value = data.total || 0
  } catch {
    error('加载日志失败')
  } finally {
    activityLoading.value = false
  }
}

async function handleDeleteActivity(row: ActivityRow) {
  try {
    await confirmDanger({ title: '确认删除', message: '确定删除该任务记录吗？' })
    await adminApi.deleteTask(row.id)
    success('已删除')
    await loadActivity()
  } catch { /* cancelled */ }
}

watch([actFilterType, actFilterStatus, actFilterUser, actFilterTaskId, actDateRange], () => {
  activityPage.value = 1
  loadActivity()
})

const logFilterDirty = computed(
  () => !!(actFilterUser.value || actFilterTaskId.value || actFilterType.value || actFilterStatus.value || actDateRange.value),
)

function clearLogFilters() {
  actFilterUser.value = ''
  actFilterTaskId.value = ''
  actFilterType.value = ''
  actFilterStatus.value = ''
  actDateRange.value = null
}

function toggleFailedOnly() {
  actFilterStatus.value = actFilterStatus.value === 'failed' ? '' : 'failed'
}

const detailOpen = ref(false)
const detailRow = ref<ActivityRow | null>(null)

function openDetail(row: ActivityRow) {
  detailRow.value = row
  detailOpen.value = true
}

async function deleteFromDetail() {
  const row = detailRow.value
  if (!row) return
  await handleDeleteActivity(row)
  if (!activity.value.some((r) => r.type === row.type && r.id === row.id)) detailOpen.value = false
}

// ─── View 2: Generation Analytics ───
interface StatRow {
  user_id: number; username: string; role: string; status: string
  points: number; submitted_count: number; completed_count: number
  failed_count: number; total_cost: number
  last_submitted_at: string | null; last_completed_at: string | null
}

interface DailyRow {
  date: string; total_tasks: number; completed: number
  failed: number; in_progress: number; total_cost: number
}

interface SummaryData {
  total_tasks: number; total_completed: number; total_failed: number
  total_points_consumed: number; active_users: number; total_balance: number
}

const stats = ref<StatRow[]>([])

interface StatColumn {
  key?: string
  label: string
  cls?: string
  sortable?: boolean
}

const statColumns: StatColumn[] = [
  { key: 'username', label: '用户名', sortable: true },
  { label: '状态', cls: 'w-20' },
  { key: 'points', label: '积分余额', cls: 'w-36', sortable: true },
  { key: 'submitted_count', label: '提交', cls: 'w-20', sortable: true },
  { key: 'completed_count', label: '成功', cls: 'w-20', sortable: true },
  { key: 'failed_count', label: '失败', cls: 'w-20', sortable: true },
  { key: 'total_cost', label: '消耗', cls: 'w-36', sortable: true },
  { key: 'last_submitted_at', label: '最近提交', cls: 'w-36', sortable: true },
  { key: 'last_completed_at', label: '最近完成', cls: 'w-36', sortable: true },
]

const { sortField, sortOrder, handleSort, sorted: sortedStats } = useClientSort(() => stats.value)

const dailyStats = ref<DailyRow[]>([])
const statsActivated = ref(false)
const summary = ref<SummaryData>({
  total_tasks: 0, total_completed: 0, total_failed: 0,
  total_points_consumed: 0, active_users: 0, total_balance: 0,
})
const statsLoading = ref(false)
const statsUpdatedAt = ref('')

function defaultStatsRange(): [Date, Date] {
  return [new Date(Date.now() - 30 * 86400000), new Date()]
}
const statsDateRange = ref<[Date, Date]>(defaultStatsRange())
const statsUserId = ref<number | null>(null)
const statsMetric = ref<'count' | 'cost'>('cost')
const statsGranularity = ref<'day' | 'week' | 'month'>('day')

const trendTitle = computed(() => {
  const period = statsGranularity.value === 'month' ? '每月' : statsGranularity.value === 'week' ? '每周' : '每日'
  return statsMetric.value === 'cost' ? `${period}积分消耗` : `${period}任务趋势`
})

const chartTooltip = computed(() => ({
  trigger: 'axis' as const,
  backgroundColor: palette.value.tooltipBg,
  borderColor: palette.value.tooltipBorder,
  borderWidth: 1,
  padding: [10, 14],
  textStyle: { color: palette.value.tooltipText, fontSize: 12 },
}))

const trendOption = computed(() => {
  const p = palette.value
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const grid = { left: 20, right: 24, bottom: 32, top: 20, containLabel: true }
  const xAxis = {
    type: 'category' as const,
    data: dailyStats.value.map((d) => d.date),
    boundaryGap: false,
    axisLabel: { color: p.muted, fontSize: 11, margin: 12 },
    axisLine: { lineStyle: { color: p.axisLine } },
    axisTick: { show: false },
  }

  if (statsMetric.value === 'cost') {
    return {
      animation: animate,
      animationDuration: 300,
      color: [p.accent],
      tooltip: {
        ...chartTooltip.value,
        formatter: (items: any) => {
          const credits = dailyStats.value[items[0].dataIndex]?.total_cost ?? 0
          return `${items[0].axisValue}<br/>消耗 <strong>${formatCredits(credits, { creditDigits: 2 })}</strong>`
        },
      },
      grid,
      xAxis,
      yAxis: {
        type: 'value' as const,
        axisLabel: { color: p.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: p.splitLine } },
      },
      series: [{
        name: '消耗积分',
        type: 'line',
        data: dailyStats.value.map((d) => d.total_cost),
        smooth: 0.35,
        symbol: 'circle',
        symbolSize: 6,
        lineStyle: { width: 2.5 },
        areaStyle: {
          color: {
            type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: p.accentSoftTop },
              { offset: 1, color: p.accentSoftBottom },
            ],
          },
        },
      }],
    }
  }

  return {
    animation: animate,
    animationDuration: 300,
    color: [p.info, p.ok, p.danger],
    tooltip: chartTooltip.value,
    legend: { data: ['总任务', '成功', '失败'], bottom: 0, textStyle: { color: p.secondary, fontSize: 12 } },
    grid,
    xAxis,
    yAxis: {
      type: 'value' as const,
      minInterval: 1,
      axisLabel: { color: p.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: p.splitLine } },
    },
    series: [
      {
        name: '总任务', type: 'line', data: dailyStats.value.map((d) => d.total_tasks),
        smooth: 0.35, symbol: 'circle', symbolSize: 5, lineStyle: { width: 2.5 },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: p.infoSoftTop }, { offset: 1, color: p.infoSoftBottom }] } },
      },
      {
        name: '成功', type: 'line', data: dailyStats.value.map((d) => d.completed),
        smooth: 0.35, symbol: 'circle', symbolSize: 5, lineStyle: { width: 2 },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: p.okSoftTop }, { offset: 1, color: p.okSoftBottom }] } },
      },
      {
        name: '失败', type: 'line', data: dailyStats.value.map((d) => d.failed),
        smooth: 0.35, symbol: 'circle', symbolSize: 5, lineStyle: { width: 2, type: 'dashed' },
      },
    ],
  }
})

const pieOption = computed(() => {
  const p = palette.value
  return {
    color: [p.ok, p.danger, p.accent],
    tooltip: {
      trigger: 'item' as const,
      backgroundColor: p.tooltipBg,
      borderColor: p.tooltipBorder,
      textStyle: { color: p.tooltipText, fontSize: 12 },
      formatter: '{b}: {c} ({d}%)',
    },
    legend: { bottom: 0, textStyle: { color: p.secondary, fontSize: 12 } },
    graphic: [
      { type: 'text', left: 'center', top: '38%', style: { text: `${summary.value.total_tasks}`, textAlign: 'center', fill: p.ink, fontSize: 24, fontWeight: 650 } },
      { type: 'text', left: 'center', top: '51%', style: { text: '总任务', textAlign: 'center', fill: p.muted, fontSize: 12 } },
    ],
    series: [{
      name: '任务分布',
      type: 'pie',
      radius: ['58%', '80%'],
      center: ['50%', '45%'],
      avoidLabelOverlap: false,
      itemStyle: { borderRadius: 6, borderColor: p.surface, borderWidth: 3 },
      label: { show: false },
      data: [
        { value: summary.value.total_completed, name: '成功' },
        { value: summary.value.total_failed, name: '失败' },
        { value: Math.max(0, summary.value.total_tasks - summary.value.total_completed - summary.value.total_failed), name: '进行中' },
      ],
    }],
  }
})

const barTitle = computed(() => (statsMetric.value === 'cost' ? '用户积分消耗排行' : '用户生成任务分布'))
const barHint = computed(() => (statsMetric.value === 'cost' ? '按净消耗降序' : '成功 / 失败堆叠'))

const barOption = computed(() => {
  const p = palette.value
  const grid = { left: 16, right: 20, bottom: 42, top: 14, containLabel: true }
  const axisLine = { lineStyle: { color: p.axisLine } }

  if (statsMetric.value === 'cost') {
    const sorted = [...stats.value].sort((a, b) => b.total_cost - a.total_cost)
    return {
      color: [p.accent],
      tooltip: {
        ...chartTooltip.value,
        formatter: (items: any) => {
          const credits = sorted[items[0].dataIndex]?.total_cost ?? 0
          return `${items[0].name}<br/>消耗 <strong>${formatCredits(credits, { creditDigits: 2 })}</strong>`
        },
      },
      grid,
      xAxis: { type: 'category' as const, data: sorted.map((s) => s.username), axisLabel: { rotate: 28, color: p.muted, fontSize: 11 }, axisLine, axisTick: { show: false } },
      yAxis: { type: 'value' as const, axisLabel: { color: p.muted, fontSize: 11 }, splitLine: { lineStyle: { color: p.splitLine } } },
      series: [{
        name: '消耗积分', type: 'bar', data: sorted.map((s) => s.total_cost),
        barMaxWidth: 32, itemStyle: { borderRadius: [6, 6, 0, 0] },
      }],
    }
  }

  return {
    color: [p.ok, p.danger],
    tooltip: chartTooltip.value,
    legend: { data: ['成功', '失败'], bottom: 0, textStyle: { color: p.secondary, fontSize: 12 } },
    grid,
    xAxis: { type: 'category' as const, data: stats.value.map((s) => s.username), axisLabel: { rotate: 28, color: p.muted, fontSize: 11 }, axisLine, axisTick: { show: false } },
    yAxis: { type: 'value' as const, minInterval: 1, axisLabel: { color: p.muted, fontSize: 11 }, splitLine: { lineStyle: { color: p.splitLine } } },
    series: [
      { name: '成功', type: 'bar', data: stats.value.map((s) => s.completed_count), stack: 'x', barMaxWidth: 32, itemStyle: { borderRadius: [4, 4, 0, 0] } },
      { name: '失败', type: 'bar', data: stats.value.map((s) => s.failed_count), stack: 'x', barMaxWidth: 32 },
    ],
  }
})

async function loadStats() {
  statsLoading.value = true
  try {
    const params = {
      start_date: fmtDate(statsDateRange.value[0]),
      end_date: fmtDate(statsDateRange.value[1]),
      user_id: statsUserId.value || undefined,
      granularity: statsGranularity.value,
    }
    const [statsRes, dailyRes, summaryRes] = await Promise.all([
      adminApi.getStats(params),
      adminApi.getDailyStats(params),
      adminApi.getStatsSummary(params),
    ])
    stats.value = statsRes.data.data || []
    dailyStats.value = dailyRes.data.data || []
    summary.value = summaryRes.data.data || summary.value
    statsUpdatedAt.value = toBJMinute(new Date().toISOString()).slice(11)
  } catch {
    error('加载统计失败')
  } finally {
    statsLoading.value = false
  }
}

function handleStatsDateRangeChange(v: [Date, Date] | null) {
  if (!v) {
    statsDateRange.value = defaultStatsRange()
    loadStats()
    return
  }
  statsDateRange.value = v
}

watch(statsGranularity, () => loadStats())

function switchView(v: 'activity' | 'stats') {
  if (v === activeTab.value) return
  activeTab.value = v
  if (v === 'stats') {
    nextTick(() => { statsActivated.value = true })
    loadStats()
  } else if (activity.value.length === 0) {
    loadActivity()
  }
}

type RangeShortcut = { text: string; value: () => [Date, Date] }

function applyRangeShortcut(s: RangeShortcut) {
  if (isLog.value) {
    actDateRange.value = s.value()
    return
  }
  handleStatsDateRangeChange(s.value())
  loadStats()
}

function isRangeActive(s: RangeShortcut): boolean {
  const range = isLog.value ? actDateRange.value : statsDateRange.value
  if (!range) return false
  const [start, end] = s.value()
  return fmtDate(range[0]) === fmtDate(start) && fmtDate(range[1]) === fmtDate(end)
}

const statsScope = computed(() => `${fmtDate(statsDateRange.value[0])} ~ ${fmtDate(statsDateRange.value[1])}`)

function ratePct(n: number): number {
  const total = summary.value.total_tasks
  return total ? Math.min(100, Math.round((n / total) * 1000) / 10) : 0
}

function rateLabel(n: number): string {
  return summary.value.total_tasks ? `${ratePct(n)}%` : '—'
}

const kpiCredits = computed(() => formatCredits(summary.value.total_points_consumed, { creditDigits: 2 }))

function pickFailedFilter() {
  actFilterStatus.value = 'failed'
  switchView('activity')
}

function statusPillClass(status: string | null): string {
  if (status === 'completed') return 'is-ok'
  if (status === 'failed') return 'is-fail'
  return 'is-warn'
}

onMounted(async () => {
  await loadAllUsers()
  loadActivity()
  loadStats()
})
</script>

<template>
  <div class="ac-container">
    <header class="ac-page-head">
      <div>
        <div class="ac-page-eyebrow">GENERATION TELEMETRY</div>
        <h1 class="ac-page-title">生图日志</h1>
        <p class="ac-page-desc">实时追踪全站生成任务、积分流水与成功率表现；账号充值与扣减在「用户管理」操作。</p>
      </div>
      <div class="ac-head-actions">
        <div class="ac-segment" role="tablist" aria-label="视图切换">
          <Button
            variant="ghost"
            class="ac-segment-btn"
            :class="{ 'is-active': isLog }"
            @click="switchView('activity')"
          >
            任务与历史流水
          </Button>
          <Button
            variant="ghost"
            class="ac-segment-btn"
            :class="{ 'is-active': !isLog }"
            @click="switchView('stats')"
          >
            生成统计
          </Button>
        </div>
      </div>
    </header>

    <!-- Hero Telemetry Bento Strip -->
    <section class="ac-kpi-grid" :aria-label="`统计概览 ${statsScope}`">
      <div class="ac-kpi-card is-featured">
        <div class="ac-kpi-top">
          <span class="ac-kpi-label">区间积分消耗</span>
          <span class="ac-kpi-dot is-accent" aria-hidden="true" />
        </div>
        <Skeleton v-if="statsLoading" class="h-8 w-28" />
        <div v-else class="ac-kpi-value">{{ kpiCredits }}</div>
        <div class="ac-kpi-sub">
          <span>含进行中预扣，失败自动退款</span>
        </div>
      </div>

      <div class="ac-kpi-card">
        <div class="ac-kpi-top">
          <span class="ac-kpi-label">提交任务</span>
          <span class="ac-kpi-dot is-info" aria-hidden="true" />
        </div>
        <Skeleton v-if="statsLoading" class="h-8 w-20" />
        <div v-else class="ac-kpi-value">{{ summary.total_tasks }}</div>
        <div class="ac-kpi-sub">
          <span>活跃用户 {{ summary.active_users }} 人</span>
          <span class="ac-mono">{{ statsUpdatedAt ? `更新 ${statsUpdatedAt}` : '' }}</span>
        </div>
      </div>

      <div class="ac-kpi-card">
        <div class="ac-kpi-top">
          <span class="ac-kpi-label">成功完成</span>
          <span class="ac-kpi-dot is-ok" aria-hidden="true" />
        </div>
        <Skeleton v-if="statsLoading" class="h-8 w-20" />
        <div v-else class="ac-kpi-value is-ok">{{ summary.total_completed }}</div>
        <div class="ac-kpi-sub">
          <span>成功率 {{ rateLabel(summary.total_completed) }}</span>
        </div>
        <div class="ac-micro-bar">
          <div class="ac-micro-bar-fill is-ok" :style="{ width: `${ratePct(summary.total_completed)}%` }" />
        </div>
      </div>

      <Button
        variant="ghost"
        class="ac-kpi-card is-clickable h-auto items-stretch justify-start"
        title="点击在任务流水中筛出失败记录"
        @click="pickFailedFilter"
      >
        <div class="ac-kpi-top">
          <span class="ac-kpi-label">生成失败</span>
          <span class="ac-kpi-dot is-fail" aria-hidden="true" />
        </div>
        <Skeleton v-if="statsLoading" class="h-8 w-20" />
        <div v-else class="ac-kpi-value is-fail">{{ summary.total_failed }}</div>
        <div class="ac-kpi-sub">
          <span>失败率 {{ rateLabel(summary.total_failed) }}</span>
          <span>点击筛查 →</span>
        </div>
        <div class="ac-micro-bar">
          <div class="ac-micro-bar-fill is-fail" :style="{ width: `${ratePct(summary.total_failed)}%` }" />
        </div>
      </Button>
    </section>

    <!-- Filter Bar -->
    <section class="ac-toolbar" aria-label="日志筛选">
      <div class="ac-segment">
        <Button
          v-for="s in dateShortcuts"
          :key="s.text"
          variant="ghost"
          class="ac-segment-btn"
          :class="{ 'is-active': isRangeActive(s) }"
          @click="applyRangeShortcut(s)"
        >
          {{ s.text }}
        </Button>
      </div>

      <UiDateRangePicker
        v-if="isLog"
        :model-value="actDateRange"
        :shortcuts="dateShortcuts"
        placeholder="开始日期 ~ 结束日期"
        @update:model-value="(v) => (actDateRange = v)"
      />
      <UiDateRangePicker
        v-else
        :model-value="statsDateRange"
        :shortcuts="dateShortcuts"
        placeholder="开始日期 ~ 结束日期"
        @update:model-value="handleStatsDateRangeChange"
      />

      <span class="ac-toolbar-sep" aria-hidden="true" />

      <template v-if="isLog">
        <div class="relative w-44">
          <Input v-model="actFilterUser" placeholder="用户名 / 昵称 / 邮箱" class="pr-8" />
          <Button
            v-if="actFilterUser"
            variant="ghost"
            size="icon-xs"
            type="button"
            class="absolute top-1/2 right-1.5 -translate-y-1/2"
            title="清除"
            @click="actFilterUser = ''"
          >
            <X class="size-3.5" />
          </Button>
        </div>

        <div class="relative w-52">
          <Input v-model="actFilterTaskId" placeholder="任务号（gen-xxx）" class="pr-8" />
          <Button
            v-if="actFilterTaskId"
            variant="ghost"
            size="icon-xs"
            type="button"
            class="absolute top-1/2 right-1.5 -translate-y-1/2"
            title="清除"
            @click="actFilterTaskId = ''"
          >
            <X class="size-3.5" />
          </Button>
        </div>

        <Select
          :model-value="actFilterType || ALL"
          @update:model-value="(v) => (actFilterType = String(v) === ALL ? '' : String(v))"
        >
          <SelectTrigger class="w-32">
            <SelectValue placeholder="全部类型" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部类型</SelectItem>
            <SelectItem value="task">生成任务</SelectItem>
            <SelectItem value="txn">充值 / 扣减</SelectItem>
          </SelectContent>
        </Select>

        <Select
          :model-value="actFilterStatus || ALL"
          @update:model-value="(v) => (actFilterStatus = String(v) === ALL ? '' : String(v))"
        >
          <SelectTrigger class="w-28">
            <SelectValue placeholder="全部状态" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部状态</SelectItem>
            <SelectItem v-for="(label, key) in statusMap" :key="key" :value="String(key)">
              {{ label }}
            </SelectItem>
          </SelectContent>
        </Select>

        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            :variant="actFilterStatus === 'failed' ? 'destructive' : 'outline'"
            @click="toggleFailedOnly"
          >
            <CircleAlert class="size-3.5" />
            仅看失败
          </Button>
          <Button v-if="logFilterDirty" variant="ghost" size="sm" @click="clearLogFilters">
            清除
          </Button>
          <Button variant="outline" size="sm" :disabled="activityLoading" @click="loadActivity">
            <RefreshCw class="size-3.5" :class="{ 'animate-spin': activityLoading }" />
            刷新
          </Button>
        </div>
      </template>

      <template v-else>
        <Select
          :model-value="statsUserId ? String(statsUserId) : ALL"
          @update:model-value="(v) => (statsUserId = String(v) === ALL ? null : Number(v))"
        >
          <SelectTrigger class="w-44">
            <SelectValue placeholder="全部用户" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部用户</SelectItem>
            <SelectItem v-for="u in allUsers" :key="u.id" :value="String(u.id)">
              {{ u.username }}
            </SelectItem>
          </SelectContent>
        </Select>

        <div class="ac-segment">
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': statsMetric === 'cost' }" @click="statsMetric = 'cost'">
            按积分
          </Button>
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': statsMetric === 'count' }" @click="statsMetric = 'count'">
            按次数
          </Button>
        </div>

        <div class="ac-segment">
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': statsGranularity === 'day' }" @click="statsGranularity = 'day'">
            日
          </Button>
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': statsGranularity === 'week' }" @click="statsGranularity = 'week'">
            周
          </Button>
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': statsGranularity === 'month' }" @click="statsGranularity = 'month'">
            月
          </Button>
        </div>

        <Button class="ml-auto" size="sm" :disabled="statsLoading" @click="loadStats">
          <Search class="size-3.5" />
          查询
        </Button>
      </template>
    </section>

    <!-- View 1: Activity Ledger -->
    <section v-if="isLog" class="ac-surface overflow-hidden">
      <div class="ac-surface-head">
        <div>
          <h2 class="ac-surface-title">任务与积分流水</h2>
          <p class="ac-surface-sub">点击任意一行可展开完整提示词、渠道任务号与操作详情</p>
        </div>
        <span class="ac-pill no-dot ac-mono">共 {{ activityTotal }} 条</span>
      </div>

      <div class="ac-table-wrap">
        <Table sticky-last-column>
          <TableHeader>
            <TableRow>
              <TableHead class="min-w-64 pl-5">记录与内容</TableHead>
              <TableHead class="w-28">用户</TableHead>
              <TableHead class="w-40">模型</TableHead>
              <TableHead class="w-28">状态</TableHead>
              <TableHead class="w-36">积分变动</TableHead>
              <TableHead class="w-40">时间</TableHead>
              <TableHead class="w-28 pr-5 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <template v-if="activityLoading">
              <TableRow v-for="i in 6" :key="i">
                <TableCell :colspan="7" class="px-5"><Skeleton class="h-10 w-full" /></TableCell>
              </TableRow>
            </template>
            <template v-else>
              <TableRow
                v-for="row in activity"
                :key="`${row.type}-${row.id}`"
                class="cursor-pointer"
                @click="openDetail(row)"
              >
                <TableCell class="pl-5">
                  <div class="flex items-center gap-2">
                    <span
                      class="ac-pill no-dot"
                      :class="row.type === 'task' ? 'is-info' : row.amount >= 0 ? 'is-ok' : 'is-fail'"
                    >
                      {{ row.type === 'task' ? '生成' : (reasonLabel[row.reason] || row.reason) }}
                    </span>
                    <span
                      v-if="row.type === 'task'"
                      class="ac-mono max-w-64 truncate text-xs text-muted-foreground"
                      :title="row.task_no || row.toapis_task_id || '-'"
                    >
                      {{ row.task_no || row.toapis_task_id || '-' }}
                    </span>
                  </div>
                  <div
                    class="mt-1 max-w-96 truncate text-xs text-muted-foreground"
                    :title="row.type === 'task' ? (row.prompt || '—') : (row.note || '—')"
                  >
                    {{ row.type === 'task' ? (row.prompt || '—') : (row.note || '—') }}
                  </div>
                </TableCell>
                <TableCell>
                  <div class="max-w-28 truncate font-medium" :title="row.username">{{ row.username }}</div>
                </TableCell>
                <TableCell>
                  <div class="max-w-40 truncate text-xs text-muted-foreground">
                    {{ row.model ? modelCatalog.displayNameFor(row.model) : '—' }}
                  </div>
                </TableCell>
                <TableCell>
                  <span v-if="row.type === 'task'" class="ac-pill" :class="statusPillClass(row.status)">
                    {{ statusMap[row.status!] || row.status }}
                  </span>
                  <span v-else class="text-xs text-muted-foreground">—</span>
                </TableCell>
                <TableCell class="ac-nowrap">
                  <div class="ac-credit-num ac-nowrap" :class="row.amount >= 0 ? 'ac-credit-pos' : 'ac-credit-neg'">
                    {{ row.amount >= 0 ? '+' : '' }}{{ formatCredits(row.amount, { creditDigits: 2 }) }}
                  </div>
                  <div v-if="row.balance_after != null" class="ac-mono ac-nowrap mt-0.5 text-xs text-muted-foreground">
                    余 {{ formatCredits(row.balance_after, { creditDigits: 2 }) }}
                  </div>
                </TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">
                  {{ toBJMinute(row.created_at) }}
                </TableCell>
                <TableCell class="pr-5 text-right">
                  <div class="inline-flex items-center justify-end gap-1">
                    <Button variant="ghost" size="xs" @click.stop="openDetail(row)">详情</Button>
                    <Button
                      v-if="row.type === 'task'"
                      variant="ghost"
                      size="icon-xs"
                      class="text-destructive hover:text-destructive"
                      title="删除任务"
                      @click.stop="handleDeleteActivity(row)"
                    >
                      <Trash2 class="size-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
              <TableEmpty v-if="!activity.length" :colspan="7">
                <UiEmptyState title="没有符合条件的记录" description="放宽时间区间或清除筛选后再试。" />
              </TableEmpty>
            </template>
          </TableBody>
        </Table>
      </div>

      <div v-if="activityTotal > activityPageSize" class="border-t px-5 py-3">
        <UiPagination
          v-model:current-page="activityPage"
          v-model:page-size="activityPageSize"
          :total="activityTotal"
          :show-size-selector="false"
          @current-change="loadActivity"
        />
      </div>
    </section>

    <!-- View 2: Generation Analytics -->
    <template v-else>
      <section class="ac-surface ac-surface-pad">
        <div class="mb-4 flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <TrendingUp class="size-4 text-muted-foreground" />
            <h2 class="ac-surface-title">{{ trendTitle }}</h2>
          </div>
          <span class="ac-pill no-dot ac-mono">{{ statsScope }} · {{ dailyStats.length }} 个数据点</span>
        </div>
        <Skeleton v-if="statsLoading || !statsActivated" class="h-80 w-full" />
        <VChart v-else-if="dailyStats.length" :option="trendOption" style="height: 320px" autoresize />
        <UiEmptyState v-else title="该区间没有生成记录" description="换个时间区间，或选择其他用户后点查询。" />
      </section>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section class="ac-surface ac-surface-pad xl:col-span-2">
          <div class="mb-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <ChartBar class="size-4 text-muted-foreground" />
              <h2 class="ac-surface-title">{{ barTitle }}</h2>
            </div>
            <span class="text-xs text-muted-foreground">{{ barHint }}</span>
          </div>
          <Skeleton v-if="statsLoading || !statsActivated" class="h-72 w-full" />
          <VChart v-else-if="stats.length" :option="barOption" style="height: 300px" autoresize />
          <UiEmptyState v-else title="暂无用户数据" />
        </section>

        <section class="ac-surface ac-surface-pad">
          <div class="mb-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <ChartPie class="size-4 text-muted-foreground" />
              <h2 class="ac-surface-title">任务构成</h2>
            </div>
            <span class="text-xs text-muted-foreground">状态占比</span>
          </div>
          <Skeleton v-if="statsLoading || !statsActivated" class="h-72 w-full" />
          <VChart v-else-if="summary.total_tasks" :option="pieOption" style="height: 300px" autoresize />
          <UiEmptyState v-else title="暂无任务数据" />
        </section>
      </div>

      <section class="ac-surface overflow-hidden">
        <div class="ac-surface-head">
          <div>
            <h2 class="ac-surface-title">用户明细</h2>
            <p class="ac-surface-sub">点击表头按列排序 · 共 {{ stats.length }} 位用户</p>
          </div>
        </div>
        <div class="ac-table-wrap">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead v-for="(c, idx) in statColumns" :key="c.label" :class="[c.cls, idx === 0 ? 'pl-5' : '']">
                  <Button
                    v-if="c.sortable"
                    variant="ghost"
                    size="xs"
                    class="-ml-2 inline-flex items-center gap-1"
                    @click="handleSort(c.key)"
                  >
                    {{ c.label }}
                    <ArrowUp v-if="sortField === c.key && sortOrder === 'asc'" class="size-3" />
                    <ArrowDown v-else-if="sortField === c.key && sortOrder === 'desc'" class="size-3" />
                    <ArrowUpDown v-else class="size-3 text-muted-foreground" />
                  </Button>
                  <template v-else>{{ c.label }}</template>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <template v-if="statsLoading">
                <TableRow v-for="i in 5" :key="i">
                  <TableCell :colspan="9" class="px-5"><Skeleton class="h-8 w-full" /></TableCell>
                </TableRow>
              </template>
              <template v-else>
                <TableRow v-for="row in sortedStats" :key="row.user_id">
                  <TableCell class="pl-5 font-medium">{{ row.username }}</TableCell>
                  <TableCell>
                    <span class="ac-pill" :class="row.status === 'active' ? 'is-ok' : 'is-fail'">
                      {{ row.status === 'active' ? '正常' : '禁用' }}
                    </span>
                  </TableCell>
                  <TableCell class="ac-credit-num">{{ formatCredits(row.points, { creditDigits: 2 }) }}</TableCell>
                  <TableCell class="ac-mono text-xs">{{ row.submitted_count }}</TableCell>
                  <TableCell class="ac-mono text-xs ac-credit-pos">{{ row.completed_count }}</TableCell>
                  <TableCell class="ac-mono text-xs" :class="row.failed_count > 0 ? 'ac-credit-neg' : 'text-muted-foreground'">
                    {{ row.failed_count }}
                  </TableCell>
                  <TableCell class="ac-credit-num">{{ formatCredits(row.total_cost, { creditDigits: 2 }) }}</TableCell>
                  <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">{{ toBJMinute(row.last_submitted_at) }}</TableCell>
                  <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">{{ toBJMinute(row.last_completed_at) }}</TableCell>
                </TableRow>
                <TableEmpty v-if="!stats.length" :colspan="9">
                  <UiEmptyState title="暂无数据" description="该区间内没有任何用户产生记录。" />
                </TableEmpty>
              </template>
            </TableBody>
          </Table>
        </div>
      </section>
    </template>

    <!-- Inspector Drawer -->
    <Sheet :open="detailOpen" @update:open="(v: boolean) => (detailOpen = v)">
      <SheetContent side="right" class="gap-0 p-0 sm:max-w-md w-full">
        <SheetHeader class="border-b px-5 py-4 text-left">
          <SheetTitle class="flex flex-wrap items-center gap-2">
            <span>{{ detailRow?.type === 'task' ? '生成任务详情' : '积分流水详情' }}</span>
            <span
              v-if="detailRow?.type === 'task'"
              class="ac-pill"
              :class="statusPillClass(detailRow.status)"
            >
              {{ statusMap[detailRow.status!] || detailRow.status }}
            </span>
          </SheetTitle>
          <SheetDescription class="ac-mono truncate text-xs">
            {{
              detailRow
                ? detailRow.type === 'task'
                  ? detailRow.task_no || detailRow.toapis_task_id || '无任务号'
                  : `流水 #${detailRow.id}`
                : ''
            }}
          </SheetDescription>
        </SheetHeader>

        <div v-if="detailRow" class="ac-sheet-hero">
          <div>
            <div class="text-xs text-muted-foreground">积分变动</div>
            <div class="ac-kpi-value mt-0.5" :class="detailRow.amount >= 0 ? 'is-ok' : 'is-fail'">
              {{ detailRow.amount >= 0 ? '+' : '' }}{{ formatCredits(detailRow.amount, { creditDigits: 2 }) }}
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs text-muted-foreground">当时余额</div>
            <div class="ac-credit-num mt-1">
              {{ detailRow.balance_after == null ? '—' : formatCredits(detailRow.balance_after, { creditDigits: 2 }) }}
            </div>
          </div>
        </div>

        <div v-if="detailRow" class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <dl class="ac-detail-dl">
            <dt>用户</dt>
            <dd>{{ detailRow.username }} <span class="ac-mono text-xs text-muted-foreground">#{{ detailRow.user_id }}</span></dd>
            <dt>类型</dt>
            <dd>{{ detailRow.type === 'task' ? '图片生成' : (reasonLabel[detailRow.reason] || detailRow.reason) }}</dd>
            <dt>模型</dt>
            <dd>{{ detailRow.model ? modelCatalog.displayNameFor(detailRow.model) : '—' }}</dd>
            <dt>渠道</dt>
            <dd class="ac-mono text-xs">{{ detailRow.type === 'task' ? (detailRow.provider_code || '—') : '—' }}</dd>
            <dt>渠道任务号</dt>
            <dd class="ac-mono break-all text-xs">{{ detailRow.toapis_task_id || '—' }}</dd>
            <dt>操作人</dt>
            <dd>{{ detailRow.type === 'task' ? '—' : (detailRow.operator_name || '系统') }}</dd>
            <dt>时间</dt>
            <dd class="ac-mono text-xs">{{ toBJMinute(detailRow.created_at) }}</dd>
          </dl>

          <div class="mt-5">
            <div class="text-xs font-medium text-muted-foreground">{{ detailRow.type === 'task' ? '提示词' : '备注' }}</div>
            <div class="ac-prompt-box">
              {{ (detailRow.type === 'task' ? detailRow.prompt : detailRow.note) || '—' }}
            </div>
          </div>
        </div>

        <SheetFooter v-if="detailRow?.type === 'task'" class="border-t px-5 py-3 sm:flex-row sm:justify-end">
          <Button variant="outline" size="sm" @click="detailOpen = false">关闭</Button>
          <Button variant="destructive" size="sm" @click="deleteFromDetail">
            <Trash2 class="size-3.5" />
            删除记录
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  </div>
</template>
