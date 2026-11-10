<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import FieldHint from '@/components/FieldHint.vue'
import { LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { UiEmptyState } from '@/components/design-system'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/design-system/primitives/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { aiConfigApi } from '@/services/aiConfigApi'
import { formatRmbFromCredits } from '@/services/userFacingChannels'

interface PriceModel {
  id: number
  code: string
  name: string
  status: string
  resolutions: string[]
}
interface PriceChannel {
  id: number
  code: string
  name: string
  adapter: string
  logicalModelIds?: number[]
}

const { success, warning, error } = useUiFeedback()
const loading = ref(true)
const savingKey = ref('')
const kind = ref<'image' | 'video'>('image')
const channelFilter = ref('all')
const note = ref('价格单位是积分。人民币按 1000 积分 = 35 元换算。留空表示未设置。')
const channels = ref<PriceChannel[]>([])
const models = ref<PriceModel[]>([])
const drafts = ref<Record<string, string>>({})

const rows = computed(() => channels.value
  .filter((channel) => channelFilter.value === 'all' || String(channel.id) === channelFilter.value)
  .flatMap((channel) => models.value
    .filter((model) => !channel.logicalModelIds || channel.logicalModelIds.includes(model.id))
    .map((model) => ({
      channel,
      model,
      key: `${channel.id}:${model.id}`,
    }))))

function cellKey(providerId: number, logicalModelId: number, resolution: string) {
  return `${providerId}:${logicalModelId}:${resolution}`
}

function setKind(value: unknown) {
  if (value !== 'image' && value !== 'video') return
  if (kind.value === value) return
  kind.value = value
  channelFilter.value = 'all'
  void load()
}

function rmbText(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '未设置'
  const amount = Number(trimmed)
  if (!Number.isFinite(amount)) return '无效'
  return formatRmbFromCredits(amount)
}

async function load() {
  loading.value = true
  try {
    const res = await aiConfigApi.getChannelPrices(kind.value)
    const data = res.data.data
    note.value = data.note || note.value
    channels.value = data.channels
    models.value = data.models
    const next: Record<string, string> = {}
    for (const channel of data.channels) {
      for (const model of data.models) {
        for (const resolution of model.resolutions) next[cellKey(channel.id, model.id, resolution)] = ''
      }
    }
    for (const price of data.prices) {
      if (price.credits === null || price.credits === undefined) continue
      const key = cellKey(price.providerId, price.logicalModelId, price.resolution)
      if (key in next) next[key] = String(price.credits)
    }
    drafts.value = next
    if (!channels.value.some((channel) => String(channel.id) === channelFilter.value)) channelFilter.value = 'all'
  } catch (e) {
    error(e, '加载渠道价格失败')
  } finally {
    loading.value = false
  }
}

async function saveRow(providerId: number, logicalModelId: number, resolutions: string[]) {
  const credits: Record<string, number | null> = {}
  for (const resolution of resolutions) {
    const raw = (drafts.value[cellKey(providerId, logicalModelId, resolution)] || '').trim()
    if (!raw) {
      credits[resolution] = null
      continue
    }
    const amount = Number(raw)
    if (!Number.isFinite(amount) || amount < 0) {
      warning(`「${resolution}」请填写不小于 0 的积分，或留空表示未设置`)
      return
    }
    credits[resolution] = amount
  }
  const key = `${providerId}:${logicalModelId}`
  savingKey.value = key
  try {
    await aiConfigApi.saveChannelPrices({ providerId, logicalModelId, credits })
    success('价格已保存')
  } catch (e) {
    error(e, '保存价格失败')
  } finally {
    savingKey.value = ''
  }
}

onMounted(load)
</script>

<template>
  <section class="border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h3 class="text-sm font-semibold">渠道价格</h3>
      <FieldHint label="渠道价格">{{ note }}</FieldHint>
      <ToggleGroup type="single" variant="outline" :model-value="kind" @update:model-value="setKind">
        <ToggleGroupItem value="image">图片</ToggleGroupItem>
        <ToggleGroupItem value="video">视频</ToggleGroupItem>
      </ToggleGroup>
      <Select v-model="channelFilter">
        <SelectTrigger class="w-44" aria-label="筛选渠道"><SelectValue placeholder="全部渠道" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部渠道</SelectItem>
          <SelectItem v-for="channel in channels" :key="channel.id" :value="String(channel.id)">{{ channel.name }}</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div v-if="loading" class="flex flex-col gap-2">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-24 w-full" />
    </div>
    <div v-else-if="rows.length" class="grid gap-3 lg:grid-cols-2">
      <article v-for="row in rows" :key="row.key" class="border p-3" :style="{ borderRadius: 'var(--ds-card-radius)' }">
        <div class="mb-3 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="truncate font-medium">{{ row.model.name }}</div>
            <div class="text-muted-foreground truncate text-xs">{{ row.channel.name }} · {{ row.model.code }}</div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            :disabled="savingKey === row.key || !row.model.resolutions.length"
            @click="saveRow(row.channel.id, row.model.id, row.model.resolutions)"
          >
            <LoaderCircle v-if="savingKey === row.key" class="animate-spin" />
            保存
          </Button>
        </div>
        <p v-if="!row.model.resolutions.length" class="text-muted-foreground text-sm">没有可标价的档位</p>
        <div v-else class="flex flex-wrap gap-3">
          <label v-for="resolution in row.model.resolutions" :key="resolution" class="flex items-center gap-2 text-sm">
            <span class="text-muted-foreground w-12">{{ resolution }}</span>
            <Input
              v-model="drafts[cellKey(row.channel.id, row.model.id, resolution)]"
              class="w-24"
              inputmode="decimal"
              :aria-label="`${row.channel.name} ${row.model.name} ${resolution} 积分`"
              placeholder="未设置"
            />
            <span class="text-muted-foreground tabular-nums">{{ rmbText(drafts[cellKey(row.channel.id, row.model.id, resolution)] || '') }}</span>
          </label>
        </div>
      </article>
    </div>
    <UiEmptyState v-else :title="kind === 'video' ? '还没有视频渠道' : '还没有目录渠道或生图模型'" />
  </section>
</template>
