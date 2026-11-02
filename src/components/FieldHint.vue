<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system/primitives/tooltip'
import { Button } from '@/components/design-system/primitives/button'

defineProps<{ label: string }>()
</script>

<template>
  <Tooltip>
    <TooltipTrigger as-child>
      <Button variant="ghost" size="icon-xs" :aria-label="`${label}说明`" class="text-muted-foreground shrink-0">
        <CircleHelp class="size-3.5" />
      </Button>
    </TooltipTrigger>
    <TooltipContent side="top" class="max-w-xs leading-relaxed"><slot /></TooltipContent>
  </Tooltip>
</template>
