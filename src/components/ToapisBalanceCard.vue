<script setup lang="ts">
import { computed } from 'vue'
import { LoaderCircle, RefreshCw } from '@lucide/vue'
import FieldHint from '@/components/FieldHint.vue'
import { Button } from '@/components/design-system/primitives/button'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { useToapisBalance } from '@/composables/useToapisBalance'
import { generationCallMode } from '@/services/generationCallModeState'
import { formatRmbFromCredits, TOAPIS_BALANCE_HINT } from '@/services/userFacingChannels'

const { target, catalogLoaded, balance, loading, errorText, refresh } = useToapisBalance()

const balanceHint = computed(() => (
  generationCallMode.value === 'server_relay'
    ? '由服务器用已保存的 Key 查询 ToAPIs，按 1000 积分 = 35 元换算。浏览器不直连上游。'
    : TOAPIS_BALANCE_HINT
))

const hint = computed(() => {
  if (errorText.value) return errorText.value
  if (!target.value) return generationCallMode.value === 'server_relay' ? `尚未保存服务器 Key。${balanceHint.value}` : `尚未填写 ToAPIs Key。${balanceHint.value}`
  if (balance.value?.unlimited) return `无限额度。${balanceHint.value}`
  return balanceHint.value
})

const amount = computed(() => {
  if (!target.value || errorText.value || !balance.value) return '—'
  if (balance.value.unlimited) return '∞'
  if (balance.value.remainCredits === null) return '—'
  return formatRmbFromCredits(balance.value.remainCredits)
})

const used = computed(() => {
  if (!balance.value || balance.value.unlimited || balance.value.usedCredits === null) return ''
  return formatRmbFromCredits(balance.value.usedCredits)
})
</script>

<template>
  <section class="mb-4 border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="ToAPIs 余额">
    <div class="flex items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-1">
        <h3 class="text-sm font-semibold">余额</h3>
        <FieldHint label="ToAPIs 余额">{{ hint }}</FieldHint>
      </div>
      <Button v-if="target" type="button" variant="ghost" size="icon-sm" :disabled="loading" aria-label="刷新余额" @click="refresh">
        <LoaderCircle v-if="loading" class="animate-spin" />
        <RefreshCw v-else />
      </Button>
    </div>
    <div v-if="!catalogLoaded" class="mt-3">
      <Skeleton class="h-5 w-24" />
    </div>
    <p v-else class="mt-3 text-sm font-semibold tabular-nums">{{ loading && !balance ? '…' : amount }}</p>
    <p v-if="used" class="text-muted-foreground mt-1 text-sm tabular-nums">已用 {{ used }}</p>
  </section>
</template>
