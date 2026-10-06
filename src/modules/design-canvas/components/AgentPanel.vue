<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Bot, LoaderCircle, Sparkles } from '@lucide/vue'
import { Button, Select, SelectContent, SelectItem, SelectTrigger, Tabs, TabsList, TabsTrigger } from '@/components/design-system'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useDesignAgentStore } from '../stores/designAgentStore'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import AgentMessage from './AgentMessage.vue'
import PromptComposer from './PromptComposer.vue'

/** 右侧面板：设计助手（Agent 对话）与直接生图两种模式 */
const props = defineProps<{ generating: boolean }>()
const emit = defineEmits<{
  generate: [payload: { text: string; count: number; refIds: string[] }]
  focus: [ids: string[]]
}>()

const agent = useDesignAgentStore()
const canvas = useDesignCanvasStore()
const catalog = useModelCatalogStore()
const mode = ref<'agent' | 'generate'>('agent')
const scroller = ref<HTMLElement | null>(null)

const textModels = computed(() => catalog.flatTextModels)
const textModel = computed(() => textModels.value.find((m) => m.id === canvas.settings.textModelId) ?? textModels.value[0])
const visible = computed(() => agent.messages.filter((m) => m.role !== 'tool'))
const lastAssistantId = computed(() => [...visible.value].reverse().find((m) => m.role === 'assistant')?.id)

const EXAMPLES = [
  '为一款夏日冰咖啡做一套 3 张风格统一的小红书海报',
  '设计一个极简风格的咖啡品牌 Logo，提供 4 个方向',
  '把选中的商品图换成海边度假场景',
]

function send(payload: { text: string; refIds: string[] }) {
  if (!canvas.projectId) return
  void agent.send(canvas.projectId, payload.text, payload.refIds, textModel.value?.id)
}

function onSubmit(payload: { text: string; count: number; refIds: string[] }) {
  if (mode.value === 'agent') send(payload)
  else emit('generate', payload)
}

function suggest(text: string) {
  send({ text, refIds: canvas.selectedImages.map((e) => e.id) })
}

function scrollToBottom() {
  nextTick(() => { if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight })
}

watch(() => [visible.value.length, agent.running], scrollToBottom)
watch(() => canvas.projectId, (id) => { if (id) void agent.loadHistory(id).then(scrollToBottom) }, { immediate: true })
</script>

<template>
  <section class="agent-panel" aria-label="AI 设计助手">
    <header class="agent-panel__header">
      <Tabs v-model="mode">
        <TabsList>
          <TabsTrigger value="agent"><Bot />设计助手</TabsTrigger>
          <TabsTrigger value="generate"><Sparkles />直接生图</TabsTrigger>
        </TabsList>
      </Tabs>
      <Select
        v-if="mode === 'agent' && textModels.length"
        :model-value="textModel ? String(textModel.id) : ''"
        @update:model-value="canvas.saveSettings({ textModelId: Number($event) })"
      >
        <SelectTrigger size="sm" class="agent-panel__model" aria-label="助手使用的文字模型">
          <span class="truncate">{{ textModel?.displayName }}</span>
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          <SelectItem v-for="m in textModels" :key="m.id" :value="String(m.id)">{{ m.displayName }}</SelectItem>
        </SelectContent>
      </Select>
    </header>

    <div ref="scroller" class="agent-panel__messages">
      <template v-if="mode === 'agent'">
        <div v-if="agent.loadingHistory" class="agent-panel__hint"><LoaderCircle class="size-4 animate-spin" /></div>
        <div v-else-if="visible.length === 0" class="agent-panel__intro">
          <Bot class="size-6" />
          <p class="ds-heading">告诉我你想设计什么</p>
          <p class="ds-caption">我会拆解需求、生成图片并排到画布上。选中画布中的图片，可以让我基于它修改或延展。</p>
          <Button v-for="e in EXAMPLES" :key="e" variant="outline" class="agent-panel__example" :disabled="agent.running" @click="suggest(e)">{{ e }}</Button>
        </div>
        <AgentMessage
          v-for="m in visible"
          :key="m.id"
          :message="m"
          :show-suggestions="m.id === lastAssistantId && !agent.running"
          @focus="emit('focus', $event)"
          @suggest="suggest"
        />
        <div v-if="agent.running" class="agent-panel__thinking ds-caption">
          <LoaderCircle class="size-3.5 animate-spin" />设计助手工作中…
        </div>
        <p v-if="agent.error" class="agent-panel__error">{{ agent.error }}</p>
      </template>
      <p v-else class="ds-caption">生成结果会自动排到画布上；选中画布上的图片即可作为参考图，对它进行改图、延展或衍生。</p>
    </div>

    <PromptComposer
      :mode="mode"
      :busy="mode === 'agent' ? agent.running : props.generating"
      @submit="onSubmit"
      @stop="agent.stop()"
    />
  </section>
</template>

<style scoped>
.agent-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-height: 0;
}

.agent-panel__header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-panel__model {
  max-width: 140px;
  margin-left: auto;
}

.agent-panel__messages {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
  padding-right: 2px;
}

.agent-panel__intro {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 4px;
  color: var(--muted-foreground);
}

.agent-panel__intro .ds-heading { color: var(--foreground); }

.agent-panel__example {
  width: 100%;
  height: auto;
  justify-content: flex-start;
  white-space: normal;
  text-align: left;
}

.agent-panel__hint,
.agent-panel__thinking {
  display: flex;
  align-items: center;
  gap: 6px;
}

.agent-panel__hint { justify-content: center; padding: 24px; }

.agent-panel__error {
  margin: 0;
  color: var(--destructive);
  font-size: var(--ds-font-small, 12px);
}
</style>
