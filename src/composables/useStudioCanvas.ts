import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaQuery, useWindowSize } from '@vueuse/core'
import { isStudioPath } from '@/configs/navigation'
import { useTaskPanelStore } from '@/stores/taskPanel'

/** 结果画布最小宽度：保证图片墙至少两列、任务列表一行完整显示。 */
export const CANVAS_MIN_WIDTH = 440

/**
 * 创作页宽屏布局：左侧表单定宽，任务列表作为右侧常驻结果画布。
 * 窄屏（<1024px）与其他页面沿用浮动/并排任务面板。
 */
export function useStudioCanvas() {
  const route = useRoute()
  const taskPanel = useTaskPanelStore()
  const wideScreen = useMediaQuery('(min-width: 1024px)')
  const { width: viewportWidth } = useWindowSize()
  const canvasMode = computed(() => wideScreen.value && isStudioPath(route.path))
  /** 实际表单宽度：给画布至少留出 CANVAS_MIN_WIDTH。 */
  const composerWidth = computed(() => Math.max(320, Math.min(taskPanel.composerWidth, viewportWidth.value - 76 - CANVAS_MIN_WIDTH)))
  return { canvasMode, composerWidth }
}
