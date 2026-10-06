<script setup lang="ts">
import { computed } from 'vue'
import { Check, Circle, CircleDot, ImageOff, LoaderCircle, Type } from '@lucide/vue'
import { Button } from '@/components/design-system'
import { thumbnailUrl } from '@/utils/imageDisplay'
import type { AgentAction } from '../services/agentApi'
import type { UiMessage } from '../stores/designAgentStore'
import { useDesignCanvasStore } from '../stores/designCanvasStore'

/** 单条对话：用户消息（含参考图）或 Agent 回复（计划 + 动作任务卡 + 建议） */
const props = defineProps<{ message: UiMessage; showSuggestions: boolean }>()
const emit = defineEmits<{ focus: [ids: string[]]; suggest: [text: string] }>()
const canvas = useDesignCanvasStore()

const plan = computed(() => props.message.actions?.plan ?? [])
const actions = computed(() => props.message.actions?.actions ?? [])
const suggestions = computed(() => (props.showSuggestions ? props.message.actions?.suggestions ?? [] : []))

function thumb(url?: string) {
  return url ? thumbnailUrl(url, window.location.origin) ?? url : ''
}

/** 任务卡里的图片按画布元素实时显示（生成中 / 完成 / 失败 / 已删除） */
function tiles(action: AgentAction) {
  return (action.result?.elementIds ?? []).map((id) => {
    const el = canvas.byId.get(id)
    if (!el) return { id, state: 'removed' as const }
    if (el.meta?.status === 'pending') return { id, state: 'pending' as const }
    if (el.meta?.status === 'failed' || !el.src) return { id, state: 'failed' as const, error: el.meta?.error }
    return { id, state: 'done' as const, src: thumb(el.src) }
  })
}

function actionTitle(action: AgentAction) {
  if (action.type === 'generate_image') return `生成 · ${action.label}${action.count > 1 ? ` ×${action.count}` : ''}`
  if (action.type === 'edit_image') return `改图 · ${action.label}`
  return `添加文字`
}

/** 已持久化为 running 的动作（如中途刷新）按画布元素的实际状态显示 */
function liveStatus(action: AgentAction) {
  const status = action.result?.status
  if (status !== 'running' || action.type === 'add_text') return status
  const states = tiles(action).map((t) => t.state)
  if (states.some((s) => s === 'pending')) return 'running'
  const done = states.filter((s) => s === 'done').length
  return done === states.length ? 'completed' : done > 0 ? 'partial' : 'failed'
}

function statusText(action: AgentAction) {
  switch (liveStatus(action)) {
    case 'running': return '进行中'
    case 'completed': return '已完成'
    case 'partial': return '部分完成'
    case 'failed': return action.result?.error || '失败'
    case 'skipped': return '已停止'
    default: return '未执行'
  }
}
</script>

<template>
  <div v-if="message.role === 'user'" class="agent-msg agent-msg--user">
    <div v-if="message.attachments.length" class="agent-msg__refs">
      <Button v-for="a in message.attachments" :key="a.id" variant="ghost" class="agent-msg__ref" :title="a.name" :aria-label="`定位参考图 ${a.name || ''}`" @click="emit('focus', [a.id])">
        <img :src="thumb(a.url)" alt="">
      </Button>
    </div>
    <p class="agent-msg__bubble">{{ message.content }}</p>
  </div>

  <div v-else-if="message.role === 'assistant'" class="agent-msg agent-msg--assistant" :class="{ 'is-error': message.actions?.error }">
    <p class="agent-msg__text">{{ message.content }}</p>

    <ol v-if="plan.length" class="agent-msg__plan" aria-label="执行计划">
      <li v-for="(p, i) in plan" :key="i" :data-status="p.status">
        <Check v-if="p.status === 'done'" class="size-3.5" />
        <CircleDot v-else-if="p.status === 'doing'" class="size-3.5" />
        <Circle v-else class="size-3.5" />
        <span>{{ p.title }}</span>
      </li>
    </ol>

    <div v-for="action in actions" :key="action.id" class="agent-msg__action" :data-status="liveStatus(action) || 'idle'">
      <header>
        <Type v-if="action.type === 'add_text'" class="size-3.5" />
        <span class="agent-msg__action-title">{{ actionTitle(action) }}</span>
        <span class="agent-msg__action-status" :title="statusText(action)">
          <LoaderCircle v-if="liveStatus(action) === 'running'" class="size-3 animate-spin" />
          {{ statusText(action) }}
        </span>
      </header>
      <p v-if="action.type === 'add_text'" class="agent-msg__quote">「{{ action.text }}」</p>
      <div v-else-if="action.result?.elementIds.length" class="agent-msg__tiles">
        <Button
          v-for="t in tiles(action)"
          :key="t.id"
          variant="ghost"
          class="agent-msg__tile"
          :data-state="t.state"
          :disabled="t.state === 'removed'"
          :title="t.state === 'failed' ? t.error : t.state === 'removed' ? '已从画布删除' : '在画布中定位'"
          @click="emit('focus', [t.id])"
        >
          <img v-if="t.state === 'done'" :src="t.src" alt="">
          <LoaderCircle v-else-if="t.state === 'pending'" class="size-4 animate-spin" />
          <ImageOff v-else class="size-4" />
        </Button>
      </div>
      <details v-if="action.type !== 'add_text'" class="agent-msg__prompt">
        <summary>提示词</summary>
        <p>{{ action.type === 'generate_image' ? action.prompt : action.instruction }}</p>
      </details>
    </div>

    <div v-if="suggestions.length" class="agent-msg__suggestions">
      <Button v-for="s in suggestions" :key="s" variant="outline" size="xs" @click="emit('suggest', s)">{{ s }}</Button>
    </div>
    <span v-if="message.actions?.model" class="agent-msg__model ds-caption">{{ message.actions.model }}</span>
  </div>
</template>

<style scoped>
.agent-msg {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: var(--ds-font-body, 14px);
  line-height: 1.6;
}

.agent-msg--user { align-items: flex-end; }

.agent-msg__bubble {
  max-width: 88%;
  margin: 0;
  padding: 8px 12px;
  border-radius: 14px 14px 4px 14px;
  background: var(--muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.agent-msg__refs {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}

.agent-msg__ref {
  width: 40px;
  height: 40px;
  padding: 0;
}

.agent-msg__refs img {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--border);
}

.agent-msg__text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.agent-msg--assistant.is-error .agent-msg__text { color: var(--destructive); }

.agent-msg__plan {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--muted);
  list-style: none;
  font-size: var(--ds-font-small, 12px);
}

.agent-msg__plan li {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted-foreground);
}

.agent-msg__plan li[data-status='doing'] { color: var(--foreground); font-weight: 600; }
.agent-msg__plan li[data-status='done'] { color: var(--foreground); }
.agent-msg__plan li[data-status='done'] svg { color: var(--primary); }

.agent-msg__action {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 12px;
}

.agent-msg__action header {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--ds-font-small, 12px);
}

.agent-msg__action-title {
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.agent-msg__action-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 50%;
  margin-left: auto;
  overflow: hidden;
  color: var(--muted-foreground);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.agent-msg__action[data-status='failed'] .agent-msg__action-status { color: var(--destructive); }

.agent-msg__tiles {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.agent-msg__tile {
  display: grid;
  width: auto;
  height: auto;
  padding: 0;
  place-items: center;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 8px;
  background: var(--muted);
  color: var(--muted-foreground);
}

.agent-msg__tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.agent-msg__tile[data-state='failed'] { color: var(--destructive); }

.agent-msg__quote {
  margin: 0;
  color: var(--muted-foreground);
  font-size: var(--ds-font-small, 12px);
}

.agent-msg__prompt {
  font-size: var(--ds-font-small, 12px);
  color: var(--muted-foreground);
}

.agent-msg__prompt summary { cursor: pointer; }
.agent-msg__prompt p { margin: 4px 0 0; white-space: pre-wrap; }

.agent-msg__suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}


.agent-msg__model { align-self: flex-start; }
</style>
