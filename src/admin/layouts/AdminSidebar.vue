<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ChevronsUpDown, LogOut, Moon, Search, Sun, X } from '@lucide/vue'
import { BRAND_NAME } from '@/configs/branding'
import { adminSections, canonicalAdminPath } from '@/configs/navigation'
import { useAuthStore } from '@/stores/auth'
import { useAppearanceStore } from '@/stores/appearance'
import { Button } from '@/components/design-system/primitives/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/design-system/primitives/dropdown-menu'

const props = defineProps<{ mobileOpen?: boolean }>()
const emit = defineEmits<{
  (e: 'logout'): void
  (e: 'back-to-user'): void
  (e: 'open-command'): void
  (e: 'close-mobile'): void
}>()

const auth = useAuthStore()
const appearance = useAppearanceStore()
const route = useRoute()
const router = useRouter()

const sectionEyebrows: Record<string, string> = {
  用户与运行: 'OPERATIONS · 用户与运行',
  内容与配置: 'CONFIGURATION · 内容与配置',
}

const avatarInitial = computed(() => auth.displayName.charAt(0).toUpperCase())

function isActive(path: string): boolean {
  return canonicalAdminPath(route.path) === path
}

function navigate(path: string) {
  emit('close-mobile')
  router.push(path)
}

function toggleMode() {
  appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <div v-if="props.mobileOpen" class="ac-rail-backdrop" aria-hidden="true" @click="emit('close-mobile')" />

  <aside class="ac-rail" :class="{ 'is-mobile-open': props.mobileOpen }" aria-label="管理后台导航">
    <div class="ac-rail-brand">
      <div class="ac-brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M5 7.5L12 3.5L19 7.5V16.5L12 20.5L5 16.5V7.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          <path d="M12 3.5V12M12 12L19 7.5M12 12L5 7.5" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      </div>
      <div class="ac-brand-meta">
        <span class="ac-brand-title">{{ BRAND_NAME }}</span>
        <span class="ac-brand-sub">
          <span class="ac-live-dot" aria-hidden="true" />
          SUPER CONSOLE
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        class="ac-mobile-menu-btn ml-auto"
        aria-label="关闭导航菜单"
        @click="emit('close-mobile')"
      >
        <X class="size-4" />
      </Button>
    </div>

    <div class="ac-rail-cmd-wrap">
      <Button variant="ghost" class="ac-rail-cmd justify-between" @click="emit('open-command')">
        <span class="flex items-center gap-2">
          <Search class="size-3.5" />
          <span>快速跳转...</span>
        </span>
        <span class="ac-kbd">⌘K</span>
      </Button>
    </div>

    <nav class="ac-rail-nav">
      <div v-for="section in adminSections" :key="section.title">
        <div class="ac-nav-group-label">{{ sectionEyebrows[section.title] || section.title }}</div>
        <div class="ac-nav-list">
          <Button
            v-for="item in section.items"
            :key="item.path"
            variant="ghost"
            class="ac-nav-item justify-start"
            :class="{ 'is-active': isActive(item.path) }"
            :aria-current="isActive(item.path) ? 'page' : undefined"
            @click="navigate(item.path)"
          >
            <component :is="item.icon" />
            <span class="truncate">{{ item.title }}</span>
          </Button>
        </div>
      </div>
    </nav>

    <div class="ac-rail-footer">
      <div class="ac-rail-utility-row">
        <Button variant="ghost" class="ac-rail-util-btn" @click="toggleMode">
          <Sun v-if="appearance.mode === 'dark'" />
          <Moon v-else />
          <span>{{ appearance.mode === 'dark' ? '浅色' : '深色' }}</span>
        </Button>
        <Button variant="ghost" class="ac-rail-util-btn" @click="emit('back-to-user')">
          <ArrowLeft />
          <span>用户端</span>
        </Button>
      </div>

      <DropdownMenu v-if="auth.user">
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" class="ac-rail-account h-auto justify-start">
            <span class="ac-rail-avatar">{{ avatarInitial }}</span>
            <span class="grid min-w-0 flex-1 text-left leading-tight">
              <span class="truncate text-sm font-medium">{{ auth.displayName }}</span>
              <span class="truncate text-xs opacity-65">超级管理员</span>
            </span>
            <ChevronsUpDown class="size-3.5 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent class="min-w-56" side="top" align="start" :side-offset="10">
          <DropdownMenuLabel class="font-normal">
            <div class="flex flex-col gap-0.5">
              <span class="text-sm font-semibold">{{ auth.displayName }}</span>
              <span class="text-xs text-muted-foreground">超级管理员权限</span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="emit('back-to-user')">
            <ArrowLeft />
            返回用户端
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" @select="emit('logout')">
            <LogOut />
            退出登录
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </aside>
</template>
