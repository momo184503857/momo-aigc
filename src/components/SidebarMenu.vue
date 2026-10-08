<script setup lang="ts">
import { computed } from 'vue'
import { BRAND_NAME, BRAND_DOMAIN } from '@/configs/branding'
import { useRoute, useRouter } from 'vue-router'
import { Settings, LogOut, CircleHelp, Moon, Sun, Palette } from '@lucide/vue'
import { homeItem, creationModes, sceneItems, assetTabs, assetItem, moreItem, advancedItems, accountItems, isAssetPath, isAdvancedPath } from '@/configs/navigation'
import { DsBrandLogo, DsNavigationDock, Button } from '@/components/design-system'
import { Sidebar } from '@/components/design-system/primitives/sidebar'
import TaskDockEntry from './TaskDockEntry.vue'
import { useHelp } from '@/composables/useHelp'
import { useAuthStore } from '@/stores/auth'
import { useThemeAccent } from '@/composables/useThemeAccent'
import { THEME_ACCENTS } from '@/types/appearance'
import { formatCredits } from '@/types/adapter'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/design-system/primitives/dropdown-menu'

const auth = useAuthStore()
const { appearance, saving: accentSaving, selectAccent } = useThemeAccent()
const router = useRouter()
const route = useRoute()
const { open: openHelp, available: helpAvailable } = useHelp()
const creditsLabel = computed(() => formatCredits(auth.user?.points ?? 0))
const creditsValue = computed(() => creditsLabel.value.replace(/\s*积分$/, ''))
const isActive = (path: string) => route.path === path || route.path.startsWith(path + '/')
// AI摄影、买家秀及其他工具统一收纳到「更多」，点击展开菜单。
const menuItems = computed(() => [
  { ...homeItem, active: isActive(homeItem.path) },
  ...creationModes.map(item => ({ ...item, active: isActive(item.path) })),
  ...sceneItems.map(item => ({ ...item, active: isActive(item.path) })),
  { ...assetItem, path: assetTabs[0]!.path, active: isAssetPath(route.path) },
  {
    ...moreItem, active: isAdvancedPath(route.path), menuOnly: true,
    children: advancedItems.map(item => ({ ...item, active: isActive(item.path) || (item.path === '/canvas-projects' && route.path.startsWith('/ai-canvas/')) })),
  },
])
function navigate(path: string) { router.push(path) }
function handleLogout() { auth.logout(); router.push('/login') }
function toggleColorMode() { appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark' }
</script>

<template>
  <Sidebar variant="dock" collapsible="none">
    <div class="ds-dock-brand">
      <Button variant="ghost" class="ds-brand-button" :aria-label="`${BRAND_NAME}，返回首页`" :title="`${BRAND_NAME} · ${BRAND_DOMAIN}`" @click="navigate('/home')"><DsBrandLogo /></Button>
    </div>
    <div class="ds-dock-content">
      <div class="ds-dock-stack">
        <DsNavigationDock :items="menuItems" @navigate="navigate" />
        <TaskDockEntry v-if="auth.user" />
      </div>
    </div>
    <div v-if="auth.user" class="ds-dock-account">
      <div class="ds-dock-credits" :aria-label="`剩余积分 ${creditsLabel}`">
        <span>剩余积分</span><strong>{{ creditsValue }}</strong>
      </div>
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
