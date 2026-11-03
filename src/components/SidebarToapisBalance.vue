<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/design-system/primitives/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system/primitives/tooltip'
import { useToapisBalance } from '@/composables/useToapisBalance'
import { generationCallMode } from '@/services/generationCallModeState'
import { formatRmbFromCredits, TOAPIS_BALANCE_HINT } from '@/services/userFacingChannels'

const { target, balance, loading, errorText, refresh } = useToapisBalance()

const figure = computed(() => {
  const channel = target.value
  if (!channel) return null
  if (errorText.value || (!balance.value && !loading.value)) {
    return { text: '—', label: 'ToAPIs 余额不可用', hint: errorText.value || '未返回余额' }
  }
  if (!balance.value) return { text: '…', label: '正在查询 ToAPIs 余额', hint: '正在查询' }
  const balanceHint = generationCallMode.value === 'server_relay'
    ? '由服务器用已保存的 Key 查询 ToAPIs，按 1000 积分 = 35 元换算。浏览器不直连上游。'
    : TOAPIS_BALANCE_HINT
  if (balance.value.unlimited) return { text: '∞', label: 'ToAPIs 无限额度', hint: `无限额度。${balanceHint}` }
  if (balance.value.remainCredits === null) return { text: '—', label: 'ToAPIs 余额未返回', hint: '未返回剩余额度' }
  const text = formatRmbFromCredits(balance.value.remainCredits)
  return { text, label: `ToAPIs 余额 ${text}`, hint: `${channel.label} 剩余 ${text}。${balanceHint}` }
})
</script>

<template>
  <Tooltip v-if="figure">
    <TooltipTrigger as-child>
      <Button variant="ghost" size="sm" class="ds-dock-credits h-auto whitespace-normal px-1" :aria-label="figure.label" @click="refresh">
        <strong>{{ figure.text }}</strong>
      </Button>
    </TooltipTrigger>
    <TooltipContent side="right" class="max-w-xs">{{ figure.hint }}</TooltipContent>
  </Tooltip>
</template>
