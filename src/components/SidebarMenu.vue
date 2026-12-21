<script setup lang="ts">
import { computed } from 'vue'
import { BRAND_NAME, BRAND_DOMAIN } from '@/configs/branding'
import { useRoute, useRouter } from 'vue-router'
import { Settings, LogOut, CircleHelp, Moon, Sun, Palette } from '@lucide/vue'
import { homeItem, creationModes, assetTabs, assetItem, designItems, accountItems, isHomePath, isAssetPath, videoItem } from '@/configs/navigation'
import { DsBrandLogo, DsNavigationDock, Button } from '@/components/design-system'
import { Sidebar } from '@/components/design-system/primitives/sidebar'
import { pointsBilling } from '@/services/billingMode'
import PointsBalance from './PointsBalance.vue'
import SidebarToapisBalance from './SidebarToapisBalance.vue'
import TaskDockEntry from './TaskDockEntry.vue'
import { useHelp } from '@/composables/useHelp'
import { useAuthStore } from '@/stores/auth'
import { useThemeAccent } from '@/composables/useThemeAccent'
import { THEME_ACCENTS } from '@/types/appearance'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/design-system/primitives/dropdown-menu'

const auth = useAuthStore()
const { appearance, saving: accentSaving, selectAccent } = useThemeAccent()
const router = useRouter()
const route = useRoute()
const { open: openHelp, available: helpAvailable } = useHelp()
const isActive = (path: string) => route.path === path || route.path.startsWith(path + '/')
// 自由生图在前；AI画布和生图智能体独立排列在我的资产上方。
const menuItems = computed(() => [
  { ...homeItem, active: isHomePath(route.path) },
  ...(auth.canImage ? creationModes.map(item => ({ ...item, active: isActive(item.path) })) : []),
  ...(auth.canVideo ? [{ ...videoItem, active: isActive(videoItem.path) }] : []),
  ...(auth.canImage ? designItems.map(item => ({ ...item, active: isActive(item.path) || (item.path === '/canvas-projects' && route.path.startsWith('/ai-canvas/')) })) : []),
  { ...assetItem, path: assetTabs[0]!.path, active: isAssetPath(route.path) },
])
function navigate(path: string) { router.push(path) }
function handleLogout() { auth.logout(); router.push('/login') }
function toggleColorMode() { appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark' }
</script>

<template>
  <Sidebar variant="dock" collapsible="none">
    <div class="ds-dock-brand">
      <Button variant="ghost" class="ds-brand-button" :aria-label="`${BRAND_NAME}，返回首页`" :title="BRAND_DOMAIN ? `${BRAND_NAME} · ${BRAND_DOMAIN}` : BRAND_NAME" @click="navigate('/home')"><DsBrandLogo /></Button>
    </div>
    <div class="ds-dock-content">
      <div class="ds-dock-stack">
        <DsNavigationDock :items="menuItems" @navigate="navigate" />
        <TaskDockEntry v-if="auth.user" />
      </div>
    </div>
    <div v-if="auth.user" class="ds-dock-account">
      <PointsBalance v-if="pointsBilling" /><SidebarToapisBalance v-else />
      <DropdownMenu>
        <DropdownMenuTrigger as-child><Button variant="ghost" size="icon" aria-label="设置" title="设置"><Settings /></Button></DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" :side-offset="12">
          <DropdownMenuLabel>{{ auth.displayName }}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem v-for="item in accountItems" :key="item.path" @select="navigate(item.path)"><component :is="item.icon" />{{ item.title }}</DropdownMenuItem>
          <DropdownMenuItem @select="toggleColorMode">
            <Sun v-if="appearance.mode === 'dark'" />
            <Moon v-else />
            {{ appearance.mode === 'dark' ? '浅色模式' : '深色模式' }}
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger><Palette />主题色</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup :model-value="appearance.accent" @update:model-value="selectAccent">
                <DropdownMenuRadioItem v-for="option in THEME_ACCENTS" :key="option.value" :value="option.value" :disabled="accentSaving">
                  <span class="ds-theme-accent-option"><span class="ds-theme-accent-dot" :data-accent="option.value" aria-hidden="true" />{{ option.label }}</span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem :disabled="!helpAvailable" :title="helpAvailable ? '使用帮助' : '该页面暂未提供帮助文档'" @select="openHelp"><CircleHelp />使用帮助</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" @select="handleLogout"><LogOut />退出登录</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </Sidebar>
</template>
