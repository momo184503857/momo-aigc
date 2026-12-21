<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Menu, Moon, Search, Sun } from '@lucide/vue'
import { adminSections, canonicalAdminPath } from '@/configs/navigation'
import { useAuthStore } from '@/stores/auth'
import { useAppearanceStore } from '@/stores/appearance'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import AppearanceSettings from '@/components/AppearanceSettings.vue'
import { Button } from '@/components/design-system/primitives/button'
import AdminSidebar from './AdminSidebar.vue'
import AdminCommandPalette from '../components/AdminCommandPalette.vue'

useModelCatalogStore().ensureLoaded()

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const appearance = useAppearanceStore()

const commandOpen = ref(false)
const mobileOpen = ref(false)

const currentMeta = computed(() => {
  const path = canonicalAdminPath(route.path)
  for (const section of adminSections) {
    const found = section.items.find((item) => item.path === path)
    if (found) return { section: section.title, title: found.title }
  }
  return { section: '控制台', title: String(route.meta.title || '管理后台') }
})

function handleLogout() {
  auth.logout()
  router.push('/login')
}

function backToUserApp() {
  if (window.location.pathname.endsWith('/admin.html')) {
    window.location.href = '/#/home'
    return
  }
  router.push('/home')
}

function toggleMode() {
  appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <div class="ac-shell">
    <AdminSidebar
      :mobile-open="mobileOpen"
      @logout="handleLogout"
      @back-to-user="backToUserApp"
      @open-command="commandOpen = true"
      @close-mobile="mobileOpen = false"
    />

    <div class="ac-workspace">
      <header class="ac-topbar">
        <div class="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="icon-sm"
            class="ac-mobile-menu-btn"
            aria-label="打开导航菜单"
            @click="mobileOpen = true"
          >
            <Menu class="size-4" />
          </Button>
          <div class="ac-crumb">
            <span class="ac-crumb-root truncate">{{ currentMeta.section }}</span>
            <span class="ac-crumb-sep" aria-hidden="true">/</span>
            <span class="ac-crumb-current truncate">{{ currentMeta.title }}</span>
          </div>
        </div>

        <div class="ac-topbar-right">
          <Button variant="ghost" class="ac-cmd-pill" aria-label="打开快捷命令" @click="commandOpen = true">
            <Search class="size-3.5" />
            <span class="ac-cmd-pill-label">搜索命令</span>
            <span class="ac-kbd ac-kbd-light">⌘K</span>
          </Button>
          <AppearanceSettings />
          <Button
            variant="ghost"
            size="icon-sm"
            class="ac-icon-btn"
            :aria-label="appearance.mode === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
            @click="toggleMode"
          >
            <Sun v-if="appearance.mode === 'dark'" class="size-4" />
            <Moon v-else class="size-4" />
          </Button>
        </div>
      </header>

      <main class="ac-main">
        <router-view />
      </main>
    </div>

    <AdminCommandPalette
      v-model:open="commandOpen"
      @logout="handleLogout"
      @back-to-user="backToUserApp"
    />
  </div>
</template>
