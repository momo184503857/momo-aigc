<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, LogOut, Moon, Search, Sun } from '@lucide/vue'
import { adminSections } from '@/configs/navigation'
import { useAppearanceStore } from '@/stores/appearance'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/design-system/primitives/dialog'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ (e: 'logout'): void; (e: 'back-to-user'): void }>()

const router = useRouter()
const appearance = useAppearanceStore()
const query = ref('')
const activeIndex = ref(0)

interface CommandItem {
  id: string
  title: string
  subtitle: string
  group: string
  icon: any
  run: () => void
}

const allItems = computed<CommandItem[]>(() => {
  const navItems: CommandItem[] = adminSections.flatMap((section) =>
    section.items.map((item) => ({
      id: item.path,
      title: item.title,
      subtitle: item.path,
      group: section.title,
      icon: item.icon,
      run: () => {
        router.push(item.path)
      },
    })),
  )

  const actionItems: CommandItem[] = [
    {
      id: 'toggle-theme',
      title: appearance.mode === 'dark' ? '切换至浅色工作室主题' : '切换至深色曜石主题',
      subtitle: '外观模式切换',
      group: '快捷操作',
      icon: appearance.mode === 'dark' ? Sun : Moon,
      run: () => {
        appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark'
      },
    },
    {
      id: 'back-to-user',
      title: '返回用户端工作台',
      subtitle: '/#/home',
      group: '快捷操作',
      icon: ArrowLeft,
      run: () => emit('back-to-user'),
    },
    {
      id: 'logout',
      title: '退出管理员登录',
      subtitle: '清除当前会话',
      group: '快捷操作',
      icon: LogOut,
      run: () => emit('logout'),
    },
  ]

  return [...navItems, ...actionItems]
})

const filtered = computed(() => {
  const kw = query.value.trim().toLowerCase()
  if (!kw) return allItems.value
  return allItems.value.filter(
    (item) =>
      item.title.toLowerCase().includes(kw) ||
      item.subtitle.toLowerCase().includes(kw) ||
      item.group.toLowerCase().includes(kw),
  )
})

watch(open, (v) => {
  if (v) {
    query.value = ''
    activeIndex.value = 0
  }
})

watch(filtered, () => {
  activeIndex.value = 0
})

function execute(item: CommandItem) {
  open.value = false
  item.run()
}

function onKeyDown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    open.value = !open.value
    return
  }
  if (!open.value) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (filtered.value.length) activeIndex.value = (activeIndex.value + 1) % filtered.value.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (filtered.value.length) activeIndex.value = (activeIndex.value - 1 + filtered.value.length) % filtered.value.length
  } else if (e.key === 'Enter') {
    const pick = filtered.value[activeIndex.value]
    if (pick) {
      e.preventDefault()
      execute(pick)
    }
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onUnmounted(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent :show-close-button="false" class="sm:max-w-lg gap-0 p-0 overflow-hidden">
      <DialogHeader class="sr-only">
        <DialogTitle>快捷命令面板</DialogTitle>
        <DialogDescription>输入关键词以快速切换管理页面或执行操作</DialogDescription>
      </DialogHeader>

      <div class="flex items-center gap-2.5 border-b px-4 py-3">
        <Search class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input
          v-model="query"
          placeholder="搜索页面或命令（如：用户、消耗、模型、深色）..."
          class="ac-cmd-input flex-1"
          aria-label="搜索后台命令"
        />
        <span class="ac-kbd ac-kbd-light shrink-0">ESC</span>
      </div>

      <div class="max-h-80 overflow-y-auto p-2">
        <div v-if="!filtered.length" class="py-10 text-center text-sm text-muted-foreground">
          没有找到匹配的命令
        </div>
        <div v-else class="flex flex-col gap-0.5">
          <Button
            v-for="(item, idx) in filtered"
            :key="item.id"
            variant="ghost"
            class="ac-cmd-item h-auto justify-between"
            :class="{ 'is-highlighted': idx === activeIndex }"
            @mouseenter="activeIndex = idx"
            @click="execute(item)"
          >
            <span class="flex min-w-0 items-center gap-3">
              <component :is="item.icon" class="size-4 shrink-0 text-muted-foreground" />
              <span class="min-w-0">
                <span class="block truncate font-medium">{{ item.title }}</span>
                <span class="block truncate text-xs text-muted-foreground ac-mono">{{ item.group }} · {{ item.subtitle }}</span>
              </span>
            </span>
            <ArrowRight class="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
