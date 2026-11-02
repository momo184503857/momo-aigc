<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import FieldHint from '@/components/FieldHint.vue'
import { LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { UiEmptyState } from '@/components/design-system'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/design-system/primitives/table'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { aiConfigApi } from '@/services/aiConfigApi'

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
}

const { success, warning, error } = useUiFeedback()
const loading = ref(true)
const savingKey = ref('')
const note = ref('价格单位是 ToAPIs 积分。人民币只按 1000 积分 = 35 元换算展示，不另存。留空表示未设置。')
const rate = ref(35)
const channels = ref<PriceChannel[]>([])
const models = ref<PriceModel[]>([])
const drafts = ref<Record<string, string>>({})

const rows = computed(() => channels.value.flatMap((channel) => models.value.map((model) => ({
  channel,
  model,
  key: `${channel.id}:${model.id}`,
}))))

function cellKey(providerId: number, logicalModelId: number, resolution: string) {
  return `${providerId}:${logicalModelId}:${resolution}`
}

function rmbText(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '未设置'
  const amount = Number(trimmed)
  if (!Number.isFinite(amount)) return '无效'
  return `¥${(amount * rate.value / 1000).toFixed(2)}`
}

async function load() {
  loading.value = true
  try {
    const res = await aiConfigApi.getChannelPrices()
    const data = res.data.data
    note.value = data.note || note.value
    rate.value = data.rmbPerThousandCredits || 35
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
    <div class="mb-3 flex items-center gap-1">
      <h3 class="text-sm font-semibold">渠道价格</h3>
      <FieldHint label="渠道价格">{{ note }}</FieldHint>
    </div>
    <div v-if="loading" class="flex flex-col gap-2">
      <Skeleton class="h-8 w-full" />
      <Skeleton class="h-8 w-full" />
    </div>
    <div v-else class="overflow-hidden border" :style="{ borderRadius: 'var(--ds-card-radius)' }">
      <Table aria-label="渠道模型价格">
        <TableHeader>
          <TableRow>
            <TableHead>渠道</TableHead>
            <TableHead>模型</TableHead>
            <TableHead>积分 / 张</TableHead>
            <TableHead class="w-24 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="row in rows" :key="row.key">
            <TableCell>
              <div class="font-medium">{{ row.channel.name }}</div>
              <div class="text-muted-foreground text-sm">{{ row.channel.adapter }}</div>
            </TableCell>
            <TableCell>
              <div>{{ row.model.name }}</div>
              <div class="text-muted-foreground text-sm">{{ row.model.code }}</div>
            </TableCell>
            <TableCell>
              <p v-if="!row.model.resolutions.length" class="text-muted-foreground text-sm">该模型没有分辨率，无法标价</p>
              <div v-else class="flex flex-wrap gap-3">
                <label v-for="resolution in row.model.resolutions" :key="resolution" class="flex items-center gap-2 text-sm">
                  <span class="text-muted-foreground w-8">{{ resolution }}</span>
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
            </TableCell>
            <TableCell class="text-right">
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
            </TableCell>
          </TableRow>
          <TableEmpty v-if="!rows.length" :colspan="4">
            <UiEmptyState title="还没有目录渠道或生图模型" />
          </TableEmpty>
        </TableBody>
      </Table>
    </div>
  </section>
</template>
