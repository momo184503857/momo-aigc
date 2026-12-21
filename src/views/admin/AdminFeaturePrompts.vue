<script setup lang="ts">
defineOptions({ name: 'AdminFeaturePrompts' })
import { computed, onMounted, ref } from 'vue'
import { Check, Code2, LoaderCircle, Save } from '@lucide/vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { featurePromptApi } from '@/services/featurePromptApi'
import type { FeaturePromptItem } from '@/services/featurePromptApi'
import { FEATURE_CONFIGS } from '@/configs/featureConfig'
import { Button } from '@/components/design-system/primitives/button'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { Textarea } from '@/components/design-system/primitives/textarea'

const { success, info, error } = useUiFeedback()

const categoryGroups = [
  { name: '常用功能', featureIds: ['change-clothes', 'change-bg', 'change-face'] },
  { name: '商品素材', featureIds: ['detail-pic', 'fabric-pic', 'flat-pic', '3d-pic'] },
  { name: '模特资产', featureIds: ['model-gen', 'three-view'] },
]

interface PromptRow {
  id: number
  feature_id: string
  system_prompt: string
  _dirty: boolean
}

interface FeatureBlock {
  featureId: string
  label: string
  description: string
  prompt: PromptRow | null
}

interface CategoryBlock {
  name: string
  features: FeatureBlock[]
}

const categories = ref<CategoryBlock[]>([])
const loading = ref(false)
const saving = ref(false)
const activeFeatureId = ref('change-clothes')

const dirtyCount = computed(() =>
  categories.value.reduce((n, cat) => n + cat.features.reduce((m, f) => m + (f.prompt?._dirty ? 1 : 0), 0), 0),
)

const totalCount = computed(() => categories.value.reduce((n, cat) => n + cat.features.length, 0))
const configuredCount = computed(() =>
  categories.value.reduce((n, cat) => n + cat.features.reduce((m, f) => m + (f.prompt ? 1 : 0), 0), 0),
)

function markDirty(feat: FeatureBlock) {
  if (feat.prompt) feat.prompt._dirty = true
}

function hasPlaceholder(text: string): boolean {
  return text.includes('{user_prompt}')
}

function insertPlaceholder(feat: FeatureBlock) {
  if (!feat.prompt) return
  const base = feat.prompt.system_prompt
  feat.prompt.system_prompt = base ? `${base.trimEnd()}\n{user_prompt}` : '{user_prompt}'
  feat.prompt._dirty = true
}

function jumpToFeature(featureId: string) {
  activeFeatureId.value = featureId
  const el = document.getElementById(`prompt-card-${featureId}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function load() {
  loading.value = true
  try {
    const res = await featurePromptApi.listAll()
    const items: FeaturePromptItem[] = res.data.data || []
    const byFeature = new Map<string, FeaturePromptItem>()
    items.forEach((item) => byFeature.set(item.feature_id, item))

    categories.value = categoryGroups.map((cat) => ({
      name: cat.name,
      features: cat.featureIds.map((fid) => {
        const row = byFeature.get(fid)
        return {
          featureId: fid,
          label: FEATURE_CONFIGS[fid]?.label || fid,
          description: FEATURE_CONFIGS[fid]?.description || '',
          prompt: row
            ? { id: row.id, feature_id: row.feature_id, system_prompt: row.system_prompt, _dirty: false }
            : null,
        }
      }),
    }))
  } catch {
    error('加载失败')
  } finally {
    loading.value = false
  }
}

async function saveAll() {
  const dirty: PromptRow[] = []
  categories.value.forEach((cat) =>
    cat.features.forEach((f) => {
      if (f.prompt?._dirty) dirty.push(f.prompt)
    }),
  )
  if (dirty.length === 0) {
    info('没有需要保存的修改')
    return
  }
  saving.value = true
  let ok = 0
  for (const p of dirty) {
    try {
      await featurePromptApi.update(p.id, { system_prompt: p.system_prompt })
      p._dirty = false
      ok++
    } catch { /* 单条失败不阻断其余保存 */ }
  }
  saving.value = false
  if (ok > 0) success(`已保存 ${ok} 条提示词`)
  if (ok < dirty.length) error(`${dirty.length - ok} 条保存失败`)
}

onMounted(() => load())
</script>

<template>
  <div class="ac-container">
    <header class="ac-page-head">
      <div>
        <div class="ac-page-eyebrow">PROMPT WORKBENCH</div>
        <h1 class="ac-page-title">功能提示词管理</h1>
        <p class="ac-page-desc">
          每个快速生图场景对应一条系统提示词，对全部生图模型生效；使用 <code class="ac-mono">{user_prompt}</code> 注入用户补充描述。
        </p>
      </div>
      <div class="ac-head-actions">
        <span v-if="dirtyCount > 0" class="ac-pill is-warn">{{ dirtyCount }} 处未保存</span>
        <span v-else class="ac-pill is-ok">已配置 {{ configuredCount }} / {{ totalCount }}</span>
        <Button :disabled="saving || dirtyCount === 0" @click="saveAll">
          <LoaderCircle v-if="saving" class="animate-spin" />
          <Save v-else />
          {{ dirtyCount ? `保存修改（${dirtyCount}）` : '保存修改' }}
        </Button>
      </div>
    </header>

    <div v-if="loading" class="ac-prompt-studio">
      <Skeleton class="h-80 w-full" />
      <div class="space-y-4">
        <Skeleton v-for="i in 3" :key="i" class="h-52 w-full" />
      </div>
    </div>

    <div v-else class="ac-prompt-studio">
      <!-- Left Quick-Jump Workbench Rail -->
      <aside class="ac-prompt-rail" aria-label="功能目录">
        <div v-for="cat in categories" :key="cat.name">
          <div class="ac-prompt-cat-title">{{ cat.name }} · {{ cat.features.length }}</div>
          <div class="flex flex-col gap-1">
            <Button
              v-for="feat in cat.features"
              :key="feat.featureId"
              variant="ghost"
              class="ac-prompt-nav-btn h-auto justify-between"
              :class="{ 'is-selected': activeFeatureId === feat.featureId }"
              @click="jumpToFeature(feat.featureId)"
            >
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium">{{ feat.label }}</span>
                <span class="ac-mono block truncate text-xs text-muted-foreground">{{ feat.featureId }}</span>
              </span>
              <span v-if="feat.prompt?._dirty" class="ac-pill is-warn no-dot">改</span>
              <Check v-else-if="feat.prompt" class="size-3.5 shrink-0 text-muted-foreground" />
            </Button>
          </div>
        </div>
      </aside>

      <!-- Right Prompt Cards Stream -->
      <div class="flex min-w-0 flex-col gap-5">
        <template v-for="cat in categories" :key="cat.name">
          <div
            v-for="feat in cat.features"
            :id="`prompt-card-${feat.featureId}`"
            :key="feat.featureId"
            class="ac-prompt-editor-card"
            @focusin="activeFeatureId = feat.featureId"
          >
            <div class="ac-surface-head">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="ac-surface-title">{{ feat.label }}</h2>
                  <span class="ac-pill no-dot ac-mono">{{ feat.featureId }}</span>
                  <span class="ac-pill no-dot">{{ cat.name }}</span>
                  <span v-if="feat.prompt?._dirty" class="ac-pill is-warn">未保存</span>
                </div>
                <p v-if="feat.description" class="ac-surface-sub">{{ feat.description }}</p>
              </div>
              <div v-if="feat.prompt" class="flex flex-wrap items-center gap-2">
                <span
                  class="ac-pill"
                  :class="hasPlaceholder(feat.prompt.system_prompt) ? 'is-ok' : 'is-warn'"
                >
                  {{ hasPlaceholder(feat.prompt.system_prompt) ? '含 {user_prompt}' : '无占位符' }}
                </span>
                <Button
                  v-if="!hasPlaceholder(feat.prompt.system_prompt)"
                  variant="outline"
                  size="xs"
                  @click="insertPlaceholder(feat)"
                >
                  <Code2 class="size-3.5" />
                  插入占位符
                </Button>
              </div>
            </div>

            <div class="ac-prompt-editor-body">
              <Textarea
                v-if="feat.prompt"
                v-model="feat.prompt.system_prompt"
                :rows="6"
                class="ac-prompt-textarea"
                placeholder="输入该功能的系统提示词..."
                @input="markDirty(feat)"
              />
              <p v-else class="text-sm text-muted-foreground">该功能尚未初始化提示词</p>
            </div>

            <div v-if="feat.prompt" class="ac-prompt-footer">
              <span class="ac-mono text-xs text-muted-foreground">
                {{ feat.prompt.system_prompt.length }} 字符 · {{ feat.prompt.system_prompt.split('\n').length }} 行
              </span>
              <Button
                v-if="feat.prompt._dirty"
                size="xs"
                :disabled="saving"
                @click="saveAll"
              >
                <LoaderCircle v-if="saving" class="animate-spin" />
                保存修改
              </Button>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
