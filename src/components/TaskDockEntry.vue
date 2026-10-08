<script setup lang="ts">
import { computed } from 'vue'
import { Clock3, ListTodo, LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { useTaskManager } from '@/composables/useTaskManager'
import { useTaskPanelStore } from '@/stores/taskPanel'
import { useStudioCanvas } from '@/composables/useStudioCanvas'

const taskPanel = useTaskPanelStore()
const tm = useTaskManager()
const { canvasMode } = useStudioCanvas()
const panelOpen = computed(() => canvasMode.value || !taskPanel.isCollapsed)

const pendingCount = computed(() => Math.max(tm.taskSummary.value.active, tm.activeTaskCount.value))
const stage = computed(() => {
  const summary = tm.taskSummary.value
  if (!pendingCount.value) return { key: 'idle', label: '暂无待完成' }
  if (summary.importing > 0 || tm.tasks.value.some(t => t.status === 'importing')) {
    return { key: 'importing', label: '结果处理中' }
  }
  if (summary.generating > 0 || tm.tasks.value.some(t => t.status === 'in_progress')) {
    return { key: 'generating', label: '生成中' }
  }
  return { key: 'queued', label: '排队中' }
})

function togglePanel() {
  // 创作页结果画布常驻：入口只负责回到最新结果。
  if (canvasMode.value) {
    document.querySelectorAll('.task-panel.canvas .task-panel-body, .task-panel.canvas .ds-results-scroll').forEach(el => el.scrollTo({ top: 0, behavior: 'smooth' }))
    return
  }
  if (taskPanel.isCollapsed) taskPanel.togglePanel()
  else taskPanel.collapse()
}
</script>

<template>
  <div class="task-dock-card">
    <Button
      type="button"
      variant="ghost"
      class="task-dock-trigger"
      :aria-label="`${canvasMode ? '回到最新结果' : taskPanel.isCollapsed ? '打开任务面板' : '收起任务面板'}，${pendingCount ? `待完成 ${pendingCount} 个` : '暂无待完成任务'}`"
      :aria-expanded="panelOpen"
      :data-active="pendingCount > 0"
      :data-open="panelOpen"
      @click="togglePanel"
    >
      <span class="task-dock-icon" :class="{ 'task-dock-icon-active': pendingCount > 0 }">
        <Clock3 v-if="stage.key === 'queued'" aria-hidden="true" />
        <LoaderCircle v-else-if="pendingCount > 0" class="animate-spin" aria-hidden="true" />
        <ListTodo v-else aria-hidden="true" />
        <span v-if="pendingCount > 0" class="task-dock-pulse" aria-hidden="true" />
      </span>
      <span class="task-dock-title">任务</span>
      <Transition name="task-dock-status" mode="out-in">
        <span :key="stage.key" class="task-dock-status" :data-idle="stage.key === 'idle'" aria-live="polite">{{ stage.label }}</span>
      </Transition>
      <Transition name="task-dock-count">
        <span v-if="pendingCount > 0" class="task-dock-count" aria-hidden="true">{{ pendingCount > 99 ? '99+' : pendingCount }}</span>
      </Transition>
    </Button>
  </div>
</template>

<style scoped>
/* 与导航轨同一视觉：无外框，图标 + 小字；有待完成任务时显示品牌色计数。 */
.task-dock-card { width: 100%; padding-top: var(--ds-space-2); border-top: 1px solid var(--border); }
.task-dock-card .task-dock-trigger {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: auto;
  min-height: 58px;
  gap: 3px;
  padding: var(--ds-space-2) 0;
  border-radius: 14px;
  color: var(--muted-foreground);
  font-size: 11.5px;
  white-space: normal;
}
.task-dock-card .task-dock-trigger:hover { background: var(--ds-field); color: var(--foreground); }
.task-dock-card .task-dock-trigger[data-open='true'] { background: var(--card); color: var(--foreground); box-shadow: var(--ds-shadow); }
.task-dock-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
}
.task-dock-icon > svg { width: 21px; height: 21px; stroke-width: 1.7; }
.task-dock-icon-active { color: var(--ds-brand); }
.task-dock-pulse {
  position: absolute;
  top: -2px;
  right: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ds-brand);
  box-shadow: 0 0 0 2px var(--background);
  animation: task-dock-pulse 1.6s ease-in-out infinite;
}
.task-dock-title { font-weight: 500; }
.task-dock-status { font-size: 11px; line-height: 1.2; white-space: nowrap; color: var(--ds-brand); }
.task-dock-status[data-idle='true'] { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.task-dock-count {
  position: absolute;
  top: 2px;
  right: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding-inline: 4px;
  border-radius: 999px;
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.task-dock-status-enter-active, .task-dock-status-leave-active,
.task-dock-count-enter-active, .task-dock-count-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.task-dock-status-enter-from, .task-dock-status-leave-to { opacity: 0; transform: translateY(4px); }
.task-dock-count-enter-from, .task-dock-count-leave-to { opacity: 0; transform: scale(.7); }
@keyframes task-dock-pulse { 50% { opacity: .45; transform: scale(.75); } }
@media (prefers-reduced-motion: reduce) {
  .task-dock-pulse { animation: none; }
  .task-dock-status-enter-active, .task-dock-status-leave-active,
  .task-dock-count-enter-active, .task-dock-count-leave-active { transition: none; }
}
</style>
