<script setup lang="ts">
import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system'

/** 画布工具按钮：图标按钮 + 提示（含快捷键）。active 表示当前工具/开启状态。 */
withDefaults(defineProps<{
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  side?: 'top' | 'right' | 'bottom' | 'left'
}>(), { side: 'right' })
defineEmits<{ click: [evt: MouseEvent] }>()
</script>

<template>
  <Tooltip :delay-duration="300">
    <TooltipTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        class="design-tool-button"
        :class="{ 'is-active': active }"
        :aria-label="label"
        :aria-pressed="active"
        :disabled="disabled"
        @click="$emit('click', $event)"
      >
        <slot />
      </Button>
    </TooltipTrigger>
    <TooltipContent :side="side">
      {{ label }}<span v-if="shortcut" class="design-tool-button__key">{{ shortcut }}</span>
    </TooltipContent>
  </Tooltip>
</template>

<style scoped>
.design-tool-button.is-active {
  background: color-mix(in srgb, var(--primary) 14%, transparent);
  color: var(--primary);
}

.design-tool-button__key {
  margin-left: 8px;
  opacity: 0.7;
}
</style>
