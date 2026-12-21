<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  Button,
  Skeleton,
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
  UiPagination,
  DsStatus,
} from '@/components/design-system'
import { adminApi } from '@/services/adminApi'
import type { ConsumptionFilter, ConsumptionRecords, ConsumptionUser } from '@/services/consumptionTypes'
import { formatCredits } from '@/types/adapter'
import { toBJMinute } from '@/utils/datetime'
import { useModelCatalogStore } from '@/stores/modelCatalog'

const props = defineProps<{ user: ConsumptionUser; filter: ConsumptionFilter }>()
const emit = defineEmits<{ close: [] }>()

const catalog = useModelCatalogStore()
const data = ref<ConsumptionRecords | null>(null)
const page = ref(1)
const activeView = ref<'daily' | 'tasks'>('daily')
const loading = ref(false)
const loadError = ref('')
let version = 0

const title = computed(() => `${props.user.nickname || props.user.username} · 消耗明细`)

const maxDailySpend = computed(() => {
  const days = data.value?.daily ?? []
  return Math.max(0.01, ...days.map((d) => Math.max(0, d.net_consumed || 0)))
})

function dayPct(amount: number): number {
  return Math.min(100, Math.round((Math.max(0, amount || 0) / maxDailySpend.value) * 100))
}

function taskStatus(status: string): 'done' | 'failed' | 'pending' | 'running' | 'cancelled' {
  return status === 'completed'
    ? 'done'
    : status === 'failed'
      ? 'failed'
      : status === 'cancelled'
        ? 'cancelled'
        : status === 'running' || status === 'processing'
          ? 'running'
          : 'pending'
}

async function load(nextPage = page.value) {
  page.value = nextPage
  const current = ++version
  loading.value = true
  loadError.value = ''
  try {
    const result = await adminApi.getConsumptionRecords({
      start_date: props.filter.start_date,
      end_date: props.filter.end_date,
      user_id: props.user.user_id,
      page: page.value,
      pageSize: 20,
    })
    if (current === version) data.value = result
  } catch {
    if (current === version) {
      data.value = null
      loadError.value = '消耗明细加载失败，请重试'
    }
  } finally {
    if (current === version) loading.value = false
  }
}

onMounted(() => load())
onUnmounted(() => {
  version++
})
</script>

<template>
  <Sheet :open="true" @update:open="!$event && emit('close')">
    <SheetContent class="w-full gap-0 p-0 sm:max-w-3xl">
      <SheetHeader class="border-b px-6 py-4 text-left">
        <SheetTitle>{{ title }}</SheetTitle>
        <SheetDescription class="ac-mono text-xs">
          {{ user.username }} · {{ filter.start_date }} 至 {{ filter.end_date }}（北京时间）
        </SheetDescription>
      </SheetHeader>

      <div v-if="data && !loading" class="ac-sheet-hero">
        <div>
          <div class="text-xs text-muted-foreground">区间净消耗</div>
          <div class="ac-kpi-value mt-0.5">{{ formatCredits(data.net_consumed) }}</div>
        </div>
        <div class="ac-segment" role="tablist" aria-label="用户消耗视图">
          <Button
            variant="ghost"
            class="ac-segment-btn"
            :class="{ 'is-active': activeView === 'daily' }"
            @click="activeView = 'daily'"
          >
            每日消耗
          </Button>
          <Button
            variant="ghost"
            class="ac-segment-btn"
            :class="{ 'is-active': activeView === 'tasks' }"
            @click="activeView = 'tasks'"
          >
            任务明细 ({{ data.total }})
          </Button>
        </div>
      </div>

      <div class="min-h-0 flex-1 space-y-4 overflow-auto px-6 py-5" :aria-busy="loading">
        <template v-if="loading">
          <Skeleton class="h-16 w-full" />
          <Skeleton class="h-64 w-full" />
          <p class="sr-only" role="status">正在加载消耗明细</p>
        </template>

        <div v-else-if="loadError" role="alert" class="space-y-3">
          <p class="text-sm text-destructive">{{ loadError }}</p>
          <Button variant="outline" size="sm" @click="load()">重试明细</Button>
        </div>

        <template v-else-if="data">
          <div v-if="activeView === 'daily'" class="ac-surface overflow-hidden">
            <div class="ac-table-wrap">
              <Table aria-label="用户每日消耗">
                <TableHeader>
                  <TableRow>
                    <TableHead class="w-40 pl-4">日期（北京时间）</TableHead>
                    <TableHead>占比分布</TableHead>
                    <TableHead class="w-32 pr-4 text-right">净消耗</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow v-for="day in data.daily" :key="day.date">
                    <TableCell class="ac-mono pl-4 text-xs">{{ day.date }}</TableCell>
                    <TableCell>
                      <div class="ac-micro-bar">
                        <div class="ac-micro-bar-fill" :style="{ width: `${dayPct(day.net_consumed)}%` }" />
                      </div>
                    </TableCell>
                    <TableCell class="ac-credit-num pr-4 text-right">{{ formatCredits(day.net_consumed) }}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </div>

          <div v-else class="space-y-4">
            <div class="ac-surface overflow-hidden">
              <div class="ac-table-wrap">
                <Table aria-label="用户消耗任务明细">
                  <TableHeader>
                    <TableRow>
                      <TableHead class="pl-4">时间</TableHead>
                      <TableHead>任务号</TableHead>
                      <TableHead>模型</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead class="pr-4 text-right">净消耗</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow v-for="record in data.records" :key="record.id">
                      <TableCell class="ac-mono pl-4 text-xs text-muted-foreground whitespace-nowrap">
                        {{ toBJMinute(record.created_at) }}
                      </TableCell>
                      <TableCell class="ac-mono text-xs">{{ record.task_no || `#${record.id}` }}</TableCell>
                      <TableCell class="text-xs">{{ catalog.displayNameFor(record.model) || record.model }}</TableCell>
                      <TableCell><DsStatus :status="taskStatus(record.status)" /></TableCell>
                      <TableCell class="ac-credit-num pr-4 text-right">{{ formatCredits(record.net_consumed) }}</TableCell>
                    </TableRow>
                    <TableRow v-if="!data.records.length">
                      <TableCell :colspan="5" class="py-10 text-center text-sm text-muted-foreground">
                        该区间暂无任务记录
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
            <UiPagination
              v-if="data.total > 20"
              :current-page="page"
              :page-size="20"
              :total="data.total"
              :show-size-selector="false"
              :disabled="loading"
              @current-change="load"
            />
          </div>

          <p class="text-xs text-muted-foreground">失败退款后净消耗记为 0。</p>
        </template>
      </div>
    </SheetContent>
  </Sheet>
</template>
