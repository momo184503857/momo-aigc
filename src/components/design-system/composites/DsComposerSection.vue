<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'
import { Button } from '../primitives/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../primitives/tooltip'
/** 创作表单分区：标题行（标题、可选标记、说明提示、计数、右侧操作）+ 内容。 */
defineProps<{ title: string; hint?: string; meta?: string; optional?: boolean; inlineActions?: boolean }>()
</script>
<template>
  <section class="ds-composer-section" :aria-label="title">
    <header class="ds-composer-section-head" :data-inline-actions="inlineActions || undefined">
      <h2>{{ title }}<span v-if="optional" class="ds-composer-optional">可选</span></h2>
      <TooltipProvider v-if="hint" :delay-duration="200">
        <Tooltip>
          <TooltipTrigger as-child>
            <Button variant="ghost" size="icon-xs" :aria-label="`${title}说明`"><CircleHelp aria-hidden="true" /></Button>
          </TooltipTrigger>
          <TooltipContent side="top" class="max-w-xs">{{ hint }}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <span v-if="meta" class="ds-composer-section-meta">{{ meta }}</span>
      <div v-if="$slots.actions" class="ds-composer-section-actions"><slot name="actions" /></div>
    </header>
    <slot />
  </section>
</template>
