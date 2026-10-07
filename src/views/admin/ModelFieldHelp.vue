<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system/primitives/tooltip'

defineProps<{ label: string }>()
</script>

<template>
  <Tooltip>
    <TooltipTrigger as-child>
      <button type="button" :aria-label="`${label}说明`" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-5 shrink-0 items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2">
        <CircleHelp class="size-3.5" />
      </button>
    </TooltipTrigger>
    <TooltipContent class="max-w-xs leading-relaxed"><slot /></TooltipContent>
  </Tooltip>
</template>
