import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaQuery, useWindowSize } from '@vueuse/core'
import { isStudioPath } from '@/configs/navigation'
import { TASK_PANEL_MIN_WIDTH, useTaskPanelStore } from '@/stores/taskPanel'

/** 快速生图常驻功能导航宽度，独立于可拖动的表单宽度。 */
export const FEATURE_NAV_WIDTH = 128

/**
 * 创作页宽屏并排布局：左侧表单定宽，任务列表作为右侧结果画布。
 * 窄屏（<1024px）与其他页面沿用浮动/并排任务面板。
 */
export function useStudioCanvas() {
  const route = useRoute()
  const taskPanel = useTaskPanelStore()
  const wideScreen = useMediaQuery('(min-width: 1024px)')
  const { width: viewportWidth } = useWindowSize()
  const canvasMode = computed(() => wideScreen.value && isStudioPath(route.path) && taskPanel.isSideBySide)
  const featureNavWidth = computed(() => route.path === '/workspace' ? FEATURE_NAV_WIDTH : 0)
  // 主菜单宽 76px；浮动面板另留 12px 的右侧间距。
  const availableWidth = computed(() => Math.max(TASK_PANEL_MIN_WIDTH, viewportWidth.value - 76))
  const maxComposerWidth = computed(() => availableWidth.value - TASK_PANEL_MIN_WIDTH)
  const composerWidth = computed(() => Math.max(0, Math.min(taskPanel.composerWidth + featureNavWidth.value, maxComposerWidth.value)))
  const maxPanelWidth = computed(() => Math.max(TASK_PANEL_MIN_WIDTH, availableWidth.value - 12))
  const panelWidth = computed(() => Math.min(taskPanel.panelWidth, maxPanelWidth.value))
  function setComposerWidth(width: number) {
    taskPanel.setComposerWidth(Math.max(0, Math.min(width, maxComposerWidth.value)) - featureNavWidth.value)
  }
  return { canvasMode, composerWidth, maxComposerWidth, setComposerWidth, maxPanelWidth, panelWidth }
}
