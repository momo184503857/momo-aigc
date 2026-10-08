<script setup lang="ts">
import type { VariantProps } from 'class-variance-authority'
import type { ToggleGroupRootEmits, ToggleGroupRootProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import type { toggleVariants } from '@/components/design-system/primitives/toggle'
import { reactiveOmit, useMutationObserver, useResizeObserver } from '@vueuse/core'
import { ToggleGroupRoot, useForwardPropsEmits } from 'reka-ui'
import { computed, nextTick, onMounted, provide, ref, watch } from 'vue'
import { cn } from '@/lib/utils'

type ToggleGroupVariants = VariantProps<typeof toggleVariants>

const props = withDefaults(defineProps<ToggleGroupRootProps & {
  class?: HTMLAttributes['class']
  variant?: ToggleGroupVariants['variant']
  size?: ToggleGroupVariants['size']
  spacing?: number
  slidingIndicator?: boolean
}>(), {
  spacing: 0,
  orientation: 'horizontal',
})

const emits = defineEmits<ToggleGroupRootEmits>()

provide('toggleGroup', {
  variant: props.variant,
  size: props.size,
  spacing: props.spacing,
})

const delegatedProps = reactiveOmit(props, 'class', 'size', 'variant', 'slidingIndicator')
const forwarded = useForwardPropsEmits(delegatedProps, emits)

const root = ref<InstanceType<typeof ToggleGroupRoot>>()
const rootElement = computed(() => root.value?.$el as HTMLElement | undefined)
const indicatorStyle = ref<{ transform: string; width: string; height: string }>()
const indicatorAnimated = ref(false)

function updateIndicator() {
  const element = rootElement.value
  const selected = props.slidingIndicator && props.type === 'single'
    ? element?.querySelector<HTMLElement>(":scope > [data-slot='toggle-group-item'][data-state='on']")
    : null
  if (!selected || !selected.offsetWidth || !selected.offsetHeight) {
    indicatorStyle.value = undefined
    indicatorAnimated.value = false
    return
  }
  // 首次显示直接定位；后续切换由同一底色滑块移动，支持不同宽度的选项。
  indicatorAnimated.value = !!indicatorStyle.value
  indicatorStyle.value = {
    transform: `translate(${selected.offsetLeft}px, ${selected.offsetTop}px)`,
    width: `${selected.offsetWidth}px`,
    height: `${selected.offsetHeight}px`,
  }
}

onMounted(() => nextTick(updateIndicator))
watch(() => props.slidingIndicator, () => nextTick(updateIndicator))
useResizeObserver(rootElement, updateIndicator)
useMutationObserver(rootElement, updateIndicator, {
  subtree: true,
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['data-state'],
})
</script>

<template>
  <ToggleGroupRoot
    ref="root"
    v-slot="slotProps"
    data-slot="toggle-group"
    :data-size="size"
    :data-variant="variant"
    :data-spacing="spacing"
    :data-sliding-indicator="slidingIndicator && type === 'single' || undefined"
    :style="{
      '--gap': spacing,
    }"
    v-bind="forwarded"
    :class="cn('rounded-lg data-[size=sm]:rounded-[min(var(--radius-md),10px)] group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] data-vertical:flex-col data-vertical:items-stretch', props.class)"
  >
    <span
      v-if="slidingIndicator && type === 'single' && indicatorStyle"
      class="toggle-group-indicator"
      aria-hidden="true"
      :data-animated="indicatorAnimated"
      :style="indicatorStyle"
    />
    <slot v-bind="slotProps" />
  </ToggleGroupRoot>
</template>

<style scoped>
[data-sliding-indicator='true'] { position: relative; isolation: isolate; }
[data-sliding-indicator='true'] :deep([data-slot='toggle-group-item']) { position: relative; z-index: 1; }
.toggle-group-indicator {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  border-radius: inherit;
  background: var(--card);
  box-shadow: var(--ds-shadow);
}
.toggle-group-indicator[data-animated='true'] {
  transition: transform 220ms cubic-bezier(.22, 1, .36, 1), width 220ms cubic-bezier(.22, 1, .36, 1), height 220ms cubic-bezier(.22, 1, .36, 1);
}
@media (prefers-reduced-motion: reduce) {
  .toggle-group-indicator[data-animated='true'] { transition: none; }
}
</style>
