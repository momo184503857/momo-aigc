import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaQuery, useWindowSize } from '@vueuse/core'
import { isStudioPath } from '@/configs/navigation'
import { useTaskPanelStore } from '@/stores/taskPanel'

/** 结果画布最小宽度：保证图片墙至少两列、任务列表一行完整显示。 */
export const CANVAS_MIN_WIDTH = 440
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
  /** 实际创作区宽度包含功能导航，给画布至少留出 CANVAS_MIN_WIDTH。 */
  const composerWidth = computed(() => Math.max(320 + featureNavWidth.value, Math.min(taskPanel.composerWidth + featureNavWidth.value, viewportWidth.value - 76 - CANVAS_MIN_WIDTH)))
  return { canvasMode, composerWidth, featureNavWidth }
}
