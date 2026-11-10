<script setup lang="ts">
import { ref, onMounted, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { pointsApi } from '@/services/pointsApi'
import { usePointsBalance } from '@/composables/usePointsBalance'
import { formatCredits } from '@/types/adapter'
import { toBJMinute } from '@/utils/datetime'
import { Button } from '@/components/design-system/primitives/button'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/design-system/primitives/table'
const auth = useAuthStore()
const { balance, errorText, refresh } = usePointsBalance()
interface Transaction { id: number; created_at: string; amount: number; balance_after: number; reason: string; note: string }
const records = ref<Transaction[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const listError = ref('')
const reasons: Record<string, string> = { generation: '图片生成', video_generation: '视频生成', refund: '失败退款', admin_recharge: '管理员充值', admin_deduct: '管理员扣减', balance_reset: '历史余额清零' }
let latestRequest = 0
async function load() {
  const requestId = ++latestRequest
  const token = localStorage.getItem('auth_token')
  loading.value = true
  try {
    const res = await pointsApi.getTransactions(page.value)
    if (requestId !== latestRequest || localStorage.getItem('auth_token') !== token) return
    records.value = res.data.data.records
    total.value = res.data.data.total
    listError.value = ''
  } catch { if (requestId === latestRequest) listError.value = '流水加载失败，请重试' }
  finally { if (requestId === latestRequest) loading.value = false }
}
function turn(offset: number) { page.value += offset; void load() }
watch(() => auth.user?.id, () => {
  latestRequest++; records.value = []; total.value = 0; page.value = 1
  if (auth.user) void load()
})
onMounted(load)
</script>
<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="space-y-1"><h3 class="text-sm font-semibold">我的积分</h3><p role="status">{{ balance === null ? '加载中…' : formatCredits(balance) }}</p><p class="text-muted-foreground text-sm">1 积分＝1 元，联系管理员充值。图片生成预扣积分，失败自动退回。</p></div>
      <Button variant="outline" :disabled="loading" @click="refresh(); load()">刷新</Button>
    </div>
    <p v-if="errorText || listError" role="alert" class="text-destructive text-sm">{{ errorText || listError }}</p>
    <Table aria-label="积分流水" :aria-busy="loading">
      <TableHeader><TableRow><TableHead>时间</TableHead><TableHead>类型</TableHead><TableHead>变动</TableHead><TableHead>余额</TableHead><TableHead>备注</TableHead></TableRow></TableHeader>
      <TableBody><TableRow v-for="row in records" :key="row.id"><TableCell>{{ toBJMinute(row.created_at) }}</TableCell><TableCell>{{ reasons[row.reason] || row.reason }}</TableCell><TableCell>{{ row.amount > 0 ? '+' : '' }}{{ formatCredits(row.amount) }}</TableCell><TableCell>{{ formatCredits(row.balance_after) }}</TableCell><TableCell>{{ row.note || '—' }}</TableCell></TableRow>
        <TableRow v-if="!records.length"><TableCell :colspan="5" class="text-center">{{ loading ? '加载中…' : '暂无积分流水' }}</TableCell></TableRow>
      </TableBody>
    </Table>
    <div class="flex items-center justify-end gap-3"><span class="text-muted-foreground text-sm">共 {{ total }} 条 · 第 {{ page }} 页</span><Button variant="outline" :disabled="loading || page === 1" @click="turn(-1)">上一页</Button><Button variant="outline" :disabled="loading || page * 20 >= total" @click="turn(1)">下一页</Button></div>
  </section>
</template>
