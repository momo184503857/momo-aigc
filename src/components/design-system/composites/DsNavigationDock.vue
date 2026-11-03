<script setup lang="ts">
import { ref, type Component } from 'vue'
import { Button } from '../primitives/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '../primitives/hover-card'

type DockItem = { path: string; title: string; icon: Component; active?: boolean }
defineProps<{
  /** menuOnly：一级入口只负责展开子菜单（点击或悬停），不直接进入首个子页面；触屏同样可用。 */
  items: (DockItem & { children?: DockItem[]; menuOnly?: boolean })[]
  label?: string
  orientation?: 'vertical' | 'horizontal'
  /** category：文字和图标同行的分类菜单，复用选中态与 navigate 事件。 */
  variant?: 'dock' | 'category'
}>()
const emit = defineEmits<{ navigate: [path: string] }>()
const openPath = ref<string | null>(null)
function setOpen(path: string, open: boolean) {
  if (open) openPath.value = path
  else if (openPath.value === path) openPath.value = null
}
function go(path: string) {
  openPath.value = null
  emit('navigate', path)
}
</script>

<template>
  <nav :class="variant === 'category' ? 'ds-category-menu' : orientation === 'horizontal' ? 'ds-segmented-nav' : 'ds-navigation-dock'" :aria-label="label || '主导航'">
    <template v-for="item in items" :key="item.path">
      <HoverCard v-if="variant !== 'category' && orientation !== 'horizontal' && item.children?.length" :open="openPath === item.path" :open-delay="150" :close-delay="200" @update:open="setOpen(item.path, $event)">
        <HoverCardTrigger as-child data-slot="button">
          <Button type="button" variant="dock" size="dock" :aria-current="item.active ? 'true' : undefined"
            :aria-haspopup="item.menuOnly ? 'menu' : undefined" :aria-expanded="item.menuOnly ? openPath === item.path : undefined"
            @click="item.menuOnly ? setOpen(item.path, true) : go(item.children[0]!.path)">
            <component :is="item.icon" class="size-7" aria-hidden="true" />
            <span>{{ item.title }}</span>
          </Button>
        </HoverCardTrigger>
        <HoverCardContent side="right" align="start" :side-offset="12" class="ds-dock-submenu">
          <div class="ds-dock-children" role="group" :aria-label="`${item.title}子页面`">
            <Button v-for="child in item.children" :key="child.path" type="button"
              :variant="child.active ? 'secondary' : 'ghost'" class="ds-dock-child"
              :aria-current="child.active ? 'page' : undefined" @click="go(child.path)">
              <component :is="child.icon" class="size-4" aria-hidden="true" />
              {{ child.title }}
            </Button>
          </div>
        </HoverCardContent>
      </HoverCard>
      <Button v-else type="button"
        :variant="variant === 'category' ? (item.active ? 'secondary' : 'ghost') : orientation === 'horizontal' ? 'segment' : 'dock'" :size="variant === 'category' || orientation === 'horizontal' ? 'default' : 'dock'"
        :class="{ 'ds-category-menu-item': variant === 'category' }"
        :aria-current="item.active ? 'page' : undefined" @click="go(item.path)">
        <component :is="item.icon" :class="variant === 'category' || orientation === 'horizontal' ? 'size-4' : 'size-7'" aria-hidden="true" />
        <span>{{ item.title }}</span>
      </Button>
    </template>
  </nav>
</template>
