<script setup lang="ts">
import { computed, ref } from 'vue'
import FieldHint from '@/components/FieldHint.vue'
import { Badge } from '@/components/design-system/primitives/badge'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { authApi } from '@/services/authApi'
import {
  CLIENT_MODE_HINT,
  SERVER_MODE_HINT,
  generationCallMode,
  relayTasksHoldingKey,
  serverKeyRefs,
  type GenerationCallMode,
} from '@/services/generationCallModeState'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const { success, error, confirmDanger } = useUiFeedback()
const saving = ref(false)
const mode = computed(() => generationCallMode.value)
const holding = computed(() => relayTasksHoldingKey.value)

async function selectMode(value: unknown) {
  const next = value === 'server_relay' || value === 'client_direct' ? value as GenerationCallMode : null
  if (!next || next === mode.value || saving.value) return
  if (next === 'client_direct' && serverKeyRefs.value.length) {
    try {
      await confirmDanger({
        title: '切回本地直连',
        message: '没有未结束的中转任务时，服务器上的 Key 会马上删除。如果还有任务在进行，Key 会留到它们完成后再删，这些任务可以继续查询。',
        confirmText: '切换',
      })
    } catch {
      return
    }
  }
  saving.value = true
  try {
    const res = await authApi.updateGenerationMode(next)
    auth.applyGenerationPrefs(res.data.data)
    const held = Number(res.data.data.relay_tasks_holding_key) || 0
    success(next === 'server_relay'
      ? '已改为服务器中转'
      : held > 0
        ? `已改为本地直连。还有 ${held} 个中转任务未结束，服务器 Key 会等它们完成后再删除。`
        : '已改为本地直连')
  } catch (e: any) {
    error(e?.response?.data?.error || '保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="mb-4 border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="调用方式">
    <div class="mb-3 flex items-center gap-1">
      <h3 class="text-sm font-semibold">调用方式</h3>
      <FieldHint label="调用方式">本地直连把 Key 留在浏览器。服务器中转把 Key 留在服务器，浏览器只访问本站。</FieldHint>
    </div>
    <ToggleGroup
      type="single"
      variant="outline"
      :model-value="mode"
      :disabled="saving"
      aria-label="生图调用方式"
      @update:model-value="selectMode"
    >
      <ToggleGroupItem value="client_direct">本地直连</ToggleGroupItem>
      <ToggleGroupItem value="server_relay">服务器中转</ToggleGroupItem>
    </ToggleGroup>
    <div class="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span class="inline-flex items-center gap-1">
        本地直连
        <Badge variant="secondary">建议</Badge>
        <FieldHint label="本地直连">{{ CLIENT_MODE_HINT }}</FieldHint>
      </span>
      <span class="inline-flex items-center gap-1">
        服务器中转
        <FieldHint label="服务器中转">{{ SERVER_MODE_HINT }}</FieldHint>
      </span>
    </div>
    <p v-if="mode === 'client_direct' && holding > 0" class="text-muted-foreground mt-3 text-sm">
      还有 {{ holding }} 个服务器中转任务未结束。新的任务走本地直连；这些任务继续用服务器 Key 查询，全部结束后再删除 Key。
    </p>
  </section>
</template>
