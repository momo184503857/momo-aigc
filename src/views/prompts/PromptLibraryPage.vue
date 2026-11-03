<script setup lang="ts">
defineOptions({ name: 'PromptLibraryPage' })
import { ref, onMounted } from 'vue'
import { Plus, Pencil, Trash2, Star, LoaderCircle, X } from '@lucide/vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
const { success, error, confirmDanger } = useUiFeedback()
import { promptLibraryApi } from '@/services/promptLibraryApi'
import type { PromptLibraryItem } from '@/services/promptLibraryApi'
import { usePromptLibrary } from '@/composables/usePromptLibrary'
import CreationModeNav from '@/components/CreationModeNav.vue'
import {
  Button, Input, Textarea, Badge, UiEmptyState, UiPagination,
  DsScrollPage as PageLayout, DsSearchInput, DsField, Skeleton,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/design-system'
import { ToggleGroup, ToggleGroupItem } from '@/components/design-system/primitives/toggle-group'

// 列表/筛选/分页/收藏 共享逻辑
const {
  loading, allTags, displayItems, total,
  keyword, activeTag, onlyFavorites, page, pageSize,
  load, toggleFavorite,
} = usePromptLibrary({ pageSize: 12 })

const ALL_TAGS = '__all__'
function selectTag(value: unknown) { activeTag.value = !value || value === ALL_TAGS ? undefined : String(value) }

const dialogVisible = ref(false)
const isEditing = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const formErrors = ref<{ name?: string; content?: string }>({})

const form = ref({ name: '', content: '', tags: [] as string[] })
const tagInput = ref('')

async function loadList() {
  await load()
}

function openCreate() {
  isEditing.value = false
  editingId.value = null
  form.value = { name: '', content: '', tags: [] }
  tagInput.value = ''
  formErrors.value = {}
  dialogVisible.value = true
}

function openEdit(item: PromptLibraryItem) {
  isEditing.value = true
  editingId.value = item.id
  form.value = { name: item.name, content: item.content, tags: [...item.tags] }
  tagInput.value = ''
  formErrors.value = {}
  dialogVisible.value = true
}

function addTagFromInput() {
  const t = tagInput.value.trim()
  if (!t) return
  if (!form.value.tags.includes(t)) form.value.tags = [...form.value.tags, t]
  tagInput.value = ''
}

function removeTag(tag: string) {
  form.value.tags = form.value.tags.filter((t) => t !== tag)
}

function validate(): boolean {
  const errs: { name?: string; content?: string } = {}
  if (!form.value.name.trim()) errs.name = '请输入名称'
  if (!form.value.content.trim()) errs.content = '请输入内容'
  formErrors.value = errs
  return Object.keys(errs).length === 0
}

async function handleSave() {
  if (saving.value || !validate()) return

  saving.value = true
  try {
    if (isEditing.value && editingId.value) {
      await promptLibraryApi.update(editingId.value, form.value)
      success('已更新')
    } else {
      await promptLibraryApi.create(form.value)
      success('已创建')
    }
    dialogVisible.value = false
    await loadList()
  } catch (e: any) {
    error(e.response?.data?.error || e.message || '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleDelete(item: PromptLibraryItem) {
  try {
    await confirmDanger({ title: '确认删除', message: `确定删除「${item.name}」吗？`, confirmText: '删除', cancelText: '取消' })
  } catch { return }
  try {
    await promptLibraryApi.delete(item.id)
    success('已删除')
    await loadList()
  } catch (e: any) {
    error(e.message || '删除失败')
  }
}

onMounted(loadList)
</script>

<template>
  <PageLayout show-heading>
    <template #header>
      <h1>我的资产</h1>
      <p>把常用的画面描述存在这里；自由生图时点「从提示词库选择」即可一键带入</p>
    </template>
    <template #extra><Button @click="openCreate"><Plus />新建提示词</Button></template>
    <template #filters>
      <CreationModeNav />
      <div class="w-72 max-w-full"><DsSearchInput v-model="keyword" aria-label="搜索提示词" placeholder="搜索标题和正文" /></div>
      <Button size="sm" :variant="onlyFavorites ? 'secondary' : 'ghost'" :aria-pressed="onlyFavorites" @click="onlyFavorites = !onlyFavorites">
        <Star :class="{ 'fill-current': onlyFavorites }" />只看收藏
      </Button>
      <ToggleGroup v-if="allTags.length" type="single" :spacing="1" sliding-indicator class="ds-pill-toggle" aria-label="标签筛选" :model-value="activeTag || ALL_TAGS" @update:model-value="selectTag">
        <ToggleGroupItem :value="ALL_TAGS">全部</ToggleGroupItem>
        <ToggleGroupItem v-for="tag in allTags" :key="tag" :value="tag">{{ tag }}</ToggleGroupItem>
      </ToggleGroup>
    </template>

    <div v-if="loading" role="status" aria-label="正在加载提示词" class="ds-text-card-grid"><Skeleton v-for="n in 6" :key="n" class="ds-card-shape h-44" /></div>
    <UiEmptyState v-else-if="!displayItems.length" :title="keyword || activeTag || onlyFavorites ? '没有符合条件的提示词' : '还没有提示词'" :description="keyword || activeTag || onlyFavorites ? '换个关键词或标签试试。' : '把常用的画面描述保存下来，生成时一键带入。'">
      <Button v-if="!keyword && !activeTag && !onlyFavorites" variant="outline" @click="openCreate"><Plus />新建提示词</Button>
    </UiEmptyState>
    <ul v-else class="ds-text-card-grid">
      <li v-for="item in displayItems" :key="item.id" class="ds-text-card">
        <div class="ds-text-card-head">
          <h2 class="ds-text-card-title" :title="item.name">{{ item.name }}</h2>
          <Button size="icon-sm" variant="ghost" class="ds-text-card-star" :data-active="item.is_starred || undefined" :aria-label="`${item.is_starred ? '取消收藏' : '收藏'}${item.name}`" :aria-pressed="item.is_starred" @click="toggleFavorite(item)"><Star :class="{ 'fill-current': item.is_starred }" /></Button>
        </div>
        <p class="ds-text-card-body">{{ item.content }}</p>
        <div v-if="item.tags?.length || Object.values(item.segments || {}).some(Boolean)" class="ds-text-card-tags">
          <Badge v-if="Object.values(item.segments || {}).some(Boolean)" variant="success">结构化</Badge>
          <Badge v-for="tag in item.tags" :key="tag" variant="secondary">{{ tag }}</Badge>
        </div>
        <div class="ds-text-card-actions">
          <Button size="sm" variant="ghost" @click="openEdit(item)"><Pencil />编辑</Button>
          <Button size="icon-sm" variant="ghost" class="ds-text-card-delete" :aria-label="`删除${item.name}`" title="删除" @click="handleDelete(item)"><Trash2 /></Button>
        </div>
      </li>
    </ul>
    <template v-if="total > pageSize" #footer>
      <UiPagination v-model:current-page="page" :page-size="pageSize" :page-sizes="[pageSize]" :total="total" />
    </template>
    <Dialog :open="dialogVisible" @update:open="(v: boolean) => { if (!saving) dialogVisible = v }">
      <DialogContent class="sm:max-w-4xl" @pointer-down-outside.prevent>
        <DialogHeader><DialogTitle>{{ isEditing ? '编辑提示词' : '新建提示词' }}</DialogTitle><DialogDescription>设置标签、名称和提示词内容。</DialogDescription></DialogHeader>
        <form id="prompt-edit-form" class="ds-stack" @submit.prevent="handleSave">
          <DsField v-slot="field" label="标签">
            <div class="ds-row">
              <Badge v-for="tag in form.tags" :key="tag" variant="secondary" class="gap-0.5 pr-0.5">{{ tag }}<Button size="icon-xs" variant="ghost" :disabled="saving" :aria-label="`移除标签${tag}`" @click="removeTag(tag)"><X /></Button></Badge>
              <Input :id="field.id" v-model="tagInput" :aria-describedby="field.describedby" placeholder="输入标签后回车" :disabled="saving" list="prompt-tag-options" @keydown.enter.prevent="addTagFromInput" />
              <datalist id="prompt-tag-options"><option v-for="tag in allTags" :key="tag" :value="tag" /></datalist>
            </div>
          </DsField>
          <DsField v-slot="field" label="名称" required :error="formErrors.name">
            <Input :id="field.id" v-model="form.name" :aria-describedby="field.describedby" :aria-invalid="field.invalid" :disabled="saving" placeholder="提示词名称" maxlength="100" />
          </DsField>
          <DsField v-slot="field" label="内容" required :error="formErrors.content">
            <Textarea :id="field.id" v-model="form.content" :aria-describedby="field.describedby" :aria-invalid="field.invalid" :disabled="saving" :rows="6" placeholder="请输入提示词内容" />
          </DsField>
        </form>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="dialogVisible = false">取消</Button>
          <Button type="submit" form="prompt-edit-form" :disabled="saving" :aria-busy="saving"><LoaderCircle v-if="saving" class="animate-spin" />保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </PageLayout>
</template>
