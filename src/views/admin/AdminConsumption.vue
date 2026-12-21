<script setup lang="ts">
defineOptions({ name: 'AdminConsumption' })
import { computed, ref } from 'vue'
import VChart from 'vue-echarts'
import { ArrowRight, Search, TrendingUp } from '@lucide/vue'
import {
  DsDatePicker,
  Input,
  Label,
  Button,
  Skeleton,
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  UiPagination,
} from '@/components/design-system'
import { DataTableColumnHeader } from '@/components/data-table'
import { useAdminConsumption } from '@/composables/useAdminConsumption'
import type { ConsumptionFilter, ConsumptionUser } from '@/services/consumptionTypes'
import { formatCredits } from '@/types/adapter'
import { toBJMinute } from '@/utils/datetime'
import { useAdminChartPalette } from '@/styles/adminChartTheme'
import ConsumptionDetails from './consumption/ConsumptionDetails.vue'

const {
  startDate,
  endDate,
  search,
  applied,
  granularity,
  overview,
  users,
  overviewLoading,
  usersLoading,
  overviewError,
  usersError,
  page,
  sort,
  order,
  rangeError,
  pendingChanges,
  loadOverview,
  loadUsers,
  query,
  quickRange,
  changePeriod,
  changePage,
  changeSort,
} = useAdminConsumption()

const palette = useAdminChartPalette()
const selected = ref<{ user: ConsumptionUser; filter: ConsumptionFilter } | null>(null)

function submit() {
  if (rangeError.value) return
  selected.value = null
  query()
}

function details(user: ConsumptionUser) {
  selected.value = { user, filter: { ...applied.value } }
}

const maxUserSpend = computed(() => {
  const list = users.value?.records ?? []
  return Math.max(0.01, ...list.map((u) => Math.max(0, u.net_consumed || 0)))
})

function spendPct(amount: number): number {
  return Math.min(100, Math.round((Math.max(0, amount || 0) / maxUserSpend.value) * 100))
}

function rowRank(index: number): number {
  return (page.value - 1) * 20 + index + 1
}

function avatarTone(id: number): number {
  return Math.abs(id) % 5
}

const stats = computed(() => [
  {
    key: 'net',
    label: '区间净消耗',
    value: formatCredits(overview.value?.summary.net_consumed ?? 0),
    hint: '包含进行中已预扣的费用',
    featured: true,
    dot: 'is-accent',
  },
  {
    key: 'users',
    label: '产生消耗的账号',
    value: `${overview.value?.summary.consuming_users ?? 0} 人`,
    hint: '包含普通用户和管理员',
    featured: false,
    dot: 'is-ok',
  },
  {
    key: 'tasks',
    label: '提交任务数',
    value: `${overview.value?.summary.submitted_count ?? 0} 次`,
    hint: '统计区间内提交的全部任务',
    featured: false,
    dot: 'is-info',
  },
  {
    key: 'pending',
    label: '进行中预扣',
    value: formatCredits(overview.value?.summary.in_progress_credits ?? 0),
    hint: '已计入净消耗，失败自动退回',
    featured: false,
    dot: 'is-accent',
  },
])

const chart = computed(() => {
  const p = palette.value
  return {
    animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    tooltip: {
      trigger: 'axis' as const,
      backgroundColor: p.tooltipBg,
      borderColor: p.tooltipBorder,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: { color: p.tooltipText, fontSize: 12 },
      valueFormatter: (value: number) => formatCredits(value),
    },
    grid: { left: 16, right: 24, top: 24, bottom: 16, containLabel: true },
    xAxis: {
      type: 'category',
      data: overview.value?.trend.map((row) => row.date) ?? [],
      boundaryGap: false,
      axisLine: { lineStyle: { color: p.axisLine } },
      axisLabel: { color: p.muted, fontSize: 11 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      axisLabel: { color: p.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: p.splitLine } },
    },
    series: [
      {
        name: '净消耗',
        type: 'line',
        smooth: 0.35,
        data: overview.value?.trend.map((row) => row.net_consumed) ?? [],
        showSymbol: true,
        symbolSize: 6,
        itemStyle: { color: p.accent },
        lineStyle: { color: p.accent, width: 2.5 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: p.accentSoftTop },
              { offset: 1, color: p.accentSoftBottom },
            ],
          },
        },
      },
    ],
  }
})
</script>

<template>
  <div class="ac-container">
    <header class="ac-page-head">
      <div>
        <div class="ac-page-eyebrow">BILLING &amp; USAGE ANALYTICS</div>
        <h1 class="ac-page-title">用户消耗</h1>
        <p class="ac-page-desc">
          统计周期：<span class="ac-mono">{{ applied.start_date }} 至 {{ applied.end_date }}</span>（北京时间）
          <template v-if="applied.search"> · 筛选：{{ applied.search }}</template>
        </p>
      </div>
      <div class="ac-head-actions">
        <div class="ac-segment" aria-label="快捷日期范围">
          <Button type="button" variant="ghost" class="ac-segment-btn" @click="quickRange('today')">今日</Button>
          <Button type="button" variant="ghost" class="ac-segment-btn" @click="quickRange('week')">近7天</Button>
          <Button type="button" variant="ghost" class="ac-segment-btn" @click="quickRange('month')">本月</Button>
          <Button type="button" variant="ghost" class="ac-segment-btn" @click="quickRange('recent')">近30天</Button>
        </div>
      </div>
    </header>

    <section class="ac-toolbar">
      <form class="flex min-w-0 flex-1 flex-wrap items-end gap-3" @submit.prevent="submit">
        <div class="space-y-1">
          <Label for="consumption-start" class="text-xs text-muted-foreground">开始日期</Label>
          <DsDatePicker id="consumption-start" v-model="startDate" label="开始日期（北京时间）" :max="endDate" />
        </div>
        <div class="space-y-1">
          <Label for="consumption-end" class="text-xs text-muted-foreground">结束日期</Label>
          <DsDatePicker id="consumption-end" v-model="endDate" label="结束日期（北京时间）" :min="startDate" />
        </div>
        <div class="min-w-48 flex-1 space-y-1 sm:max-w-xs">
          <Label for="consumption-search" class="text-xs text-muted-foreground">用户筛选</Label>
          <Input id="consumption-search" v-model="search" placeholder="用户名 / 昵称 / 邮箱" />
        </div>
        <Button type="submit" :disabled="!!rangeError || overviewLoading || usersLoading">
          <Search class="size-3.5" />
          查询
        </Button>
        <p v-if="rangeError" role="alert" class="basis-full text-xs text-destructive">{{ rangeError }}</p>
        <p v-else-if="pendingChanges" role="status" class="basis-full text-xs text-muted-foreground">
          筛选条件已修改，点击「查询」后刷新数据。
        </p>
      </form>
    </section>

    <div v-if="overviewError" role="alert" class="ac-surface ac-surface-pad flex flex-wrap items-center justify-between gap-3">
      <span class="text-sm text-destructive">{{ overviewError }}</span>
      <Button variant="outline" size="sm" @click="loadOverview">重试总览</Button>
    </div>

    <section v-else class="ac-kpi-grid" :aria-busy="overviewLoading">
      <div
        v-for="stat in stats"
        :key="stat.key"
        class="ac-kpi-card"
        :class="{ 'is-featured': stat.featured }"
      >
        <div class="ac-kpi-top">
          <span class="ac-kpi-label">{{ stat.label }}</span>
          <span class="ac-kpi-dot" :class="stat.dot" aria-hidden="true" />
        </div>
        <Skeleton v-if="overviewLoading" class="h-8 w-28" />
        <div v-else class="ac-kpi-value">{{ stat.value }}</div>
        <div class="ac-kpi-sub">{{ stat.hint }}</div>
      </div>
    </section>

    <section class="ac-surface ac-surface-pad">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <TrendingUp class="size-4 text-muted-foreground" />
            <h2 class="ac-surface-title">消耗趋势</h2>
          </div>
          <p class="ac-surface-sub">
            {{ granularity === 'week' ? '以周一为每周起点汇总' : granularity === 'month' ? '按自然月汇总' : '按北京时间自然日汇总' }}
          </p>
        </div>
        <div class="ac-segment" role="group" aria-label="趋势统计周期">
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': granularity === 'day' }" @click="changePeriod('day')">日</Button>
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': granularity === 'week' }" @click="changePeriod('week')">周</Button>
          <Button variant="ghost" class="ac-segment-btn" :class="{ 'is-active': granularity === 'month' }" @click="changePeriod('month')">月</Button>
        </div>
      </div>

      <Skeleton v-if="overviewLoading" class="h-72 w-full" />
      <p v-else-if="overviewError" class="text-sm text-muted-foreground">趋势暂不可用，请重试总览。</p>
      <template v-else-if="overview">
        <p v-if="!overview.summary.submitted_count" role="status" class="mb-3 text-sm text-muted-foreground">
          该区间暂无任务，消耗为 0。
        </p>
        <div class="h-72 w-full">
          <VChart :option="chart" autoresize role="img" aria-label="按所选周期展示净消耗" />
        </div>
      </template>
    </section>

    <section class="ac-surface overflow-hidden">
      <div class="ac-surface-head">
        <div>
          <h2 class="ac-surface-title">消耗排行</h2>
          <p class="ac-surface-sub">区间内有任务的账号均列出；余额为当前可用积分，充值与扣减在「用户管理」操作。</p>
        </div>
        <span v-if="users" class="ac-pill no-dot ac-mono">共 {{ users.total }} 位账号</span>
      </div>

      <div v-if="usersLoading" class="ac-surface-pad">
        <Skeleton class="h-64 w-full" />
        <p class="sr-only" role="status">正在加载用户统计</p>
      </div>
      <div v-else-if="usersError" role="alert" class="ac-surface-pad flex flex-wrap items-center justify-between gap-3">
        <span class="text-sm text-destructive">{{ usersError }}</span>
        <Button variant="outline" size="sm" @click="loadUsers">重试用户统计</Button>
      </div>
      <template v-else-if="users">
        <div class="ac-table-wrap">
          <Table sticky-last-column aria-label="用户消耗排行">
            <TableHeader>
              <TableRow>
                <TableHead class="w-16 pl-5">排名</TableHead>
                <TableHead class="min-w-52">账号</TableHead>
                <TableHead class="w-24">状态</TableHead>
                <TableHead
                  class="min-w-44"
                  :aria-sort="sort === 'net_consumed' ? (order === 'asc' ? 'ascending' : 'descending') : 'none'"
                >
                  <DataTableColumnHeader
                    label="净消耗"
                    sort-key="net_consumed"
                    :active-key="sort"
                    :active-order="order"
                    @sort="changeSort('net_consumed', $event)"
                  />
                </TableHead>
                <TableHead
                  :aria-sort="sort === 'submitted_count' ? (order === 'asc' ? 'ascending' : 'descending') : 'none'"
                >
                  <DataTableColumnHeader
                    label="任务数"
                    sort-key="submitted_count"
                    :active-key="sort"
                    :active-order="order"
                    @sort="changeSort('submitted_count', $event)"
                  />
                </TableHead>
                <TableHead>成功 / 失败</TableHead>
                <TableHead>当前余额</TableHead>
                <TableHead>最近提交</TableHead>
                <TableHead class="pr-5 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="(user, idx) in users.records" :key="user.user_id">
                <TableCell class="pl-5">
                  <span class="ac-rank-badge" :class="{ 'is-top': rowRank(idx) <= 3 }">
                    {{ String(rowRank(idx)).padStart(2, '0') }}
                  </span>
                </TableCell>
                <TableCell>
                  <div class="flex items-center gap-2.5">
                    <span class="ac-user-avatar" :data-tone="avatarTone(user.user_id)" aria-hidden="true">
                      {{ (user.nickname || user.username).charAt(0).toUpperCase() }}
                    </span>
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5">
                        <span class="truncate font-medium">{{ user.username }}</span>
                        <span v-if="user.role === 'admin'" class="ac-pill no-dot is-accent">管理员</span>
                      </div>
                      <div v-if="user.nickname" class="truncate text-xs text-muted-foreground">{{ user.nickname }}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span class="ac-pill" :class="user.status === 'active' ? 'is-ok' : ''">
                    {{ user.status === 'active' ? '正常' : '停用' }}
                  </span>
                </TableCell>
                <TableCell>
                  <div class="ac-credit-num">{{ formatCredits(user.net_consumed) }}</div>
                  <div class="ac-micro-bar mt-1.5 max-w-36">
                    <div class="ac-micro-bar-fill" :style="{ width: `${spendPct(user.net_consumed)}%` }" />
                  </div>
                </TableCell>
                <TableCell class="ac-mono text-xs font-medium">{{ user.submitted_count }}</TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs">
                  <span class="ac-credit-pos">{{ user.completed_count }}</span>
                  <span class="mx-1 text-muted-foreground/50">/</span>
                  <span :class="user.failed_count > 0 ? 'ac-credit-neg' : 'text-muted-foreground'">{{ user.failed_count }}</span>
                </TableCell>
                <TableCell class="ac-credit-num ac-nowrap">{{ formatCredits(user.current_balance) }}</TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">
                  {{ toBJMinute(user.last_submitted_at) }}
                </TableCell>
                <TableCell class="pr-5 text-right">
                  <Button
                    variant="outline"
                    size="xs"
                    :aria-label="`查看 ${user.username} 的消耗明细`"
                    @click="details(user)"
                  >
                    明细
                    <ArrowRight class="size-3" />
                  </Button>
                </TableCell>
              </TableRow>
              <TableRow v-if="!users.records.length">
                <TableCell :colspan="9" class="py-12 text-center text-sm text-muted-foreground">
                  该区间暂无匹配账号的任务记录
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <div v-if="users.total > 20" class="border-t px-5 py-3">
          <UiPagination
            :current-page="page"
            :page-size="20"
            :total="users.total"
            :show-size-selector="false"
            :disabled="usersLoading"
            @current-change="changePage"
          />
        </div>
      </template>
    </section>

    <p class="text-xs leading-relaxed text-muted-foreground">
      口径说明：按已保留的任务记录统计净消耗；失败退款体现在对应区间；已删除任务不计入统计。
    </p>

    <ConsumptionDetails
      v-if="selected"
      :user="selected.user"
      :filter="selected.filter"
      @close="selected = null"
    />
  </div>
</template>
