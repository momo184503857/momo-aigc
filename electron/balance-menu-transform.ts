/** Keep the shared balance calculation; add the requested menu only to desktop builds. */
export function transformDesktopBalanceMenu(source: string, id: string): string | null {
  if (!id.endsWith('/src/components/SidebarToapisBalance.vue')) return null
  const before = "import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/design-system/primitives/tooltip'"
  if (!source.includes(before) || !source.includes('@click="refresh"') || !source.includes('<template>')) {
    throw new Error('余额入口结构已改变，请更新桌面菜单转换规则')
  }
  source = source.replace(before, `import { useRouter } from 'vue-router'
import { Key, RefreshCw } from '@lucide/vue'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/design-system/primitives/dropdown-menu'
const router = useRouter()`)
  return source.replace(/<template>[\s\S]*<\/template>/, `<template>
  <DropdownMenu v-if="figure">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="sm" class="ds-dock-credits h-auto whitespace-normal px-1"
        :aria-label="figure.label + '，余额菜单'" :title="figure.hint" :aria-busy="loading">
        <strong>{{ figure.text }}</strong>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="right" align="end" :side-offset="12" class="w-36" aria-label="余额菜单">
      <DropdownMenuItem :disabled="loading" @select="refresh">
        <RefreshCw :class="{ 'animate-spin': loading }" />刷新
      </DropdownMenuItem>
      <DropdownMenuItem @select="router.push({ path: '/settings', query: { section: 'keys' } })">
        <Key />管理 Key
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>`)
}
