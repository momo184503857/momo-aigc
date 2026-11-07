<script setup lang="ts">
import { useRouter } from 'vue-router'
import { usePointsBalance } from '@/composables/usePointsBalance'
import { formatCredits } from '@/types/adapter'
import { Button } from '@/components/design-system/primitives/button'
const router = useRouter()
const { balance, errorText } = usePointsBalance()
</script>
<template>
  <Button variant="ghost" size="sm" class="ds-dock-credits h-auto whitespace-normal px-1"
    :title="errorText || '1 积分＝1 元，联系管理员充值'" aria-label="查看我的积分"
    @click="router.push({ path: '/settings', query: { section: 'keys' } })">
    <strong>{{ errorText ? '余额查询失败' : balance === null ? '积分加载中…' : formatCredits(balance) }}</strong>
  </Button>
</template>
