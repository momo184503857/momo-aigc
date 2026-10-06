<script setup lang="ts">
import { onActivated, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Copy, Ellipsis, LoaderCircle, Pencil, Plus, Sparkles, Trash2 } from '@lucide/vue'
import {
  Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
  DsScrollPage as PageLayout, Skeleton, UiEmptyState,
} from '@/components/design-system'
import { promptDialog, useUiFeedback } from '@/composables/useUiFeedback'
import { thumbnailUrl } from '@/utils/imageDisplay'
import { toBJDate } from '@/utils/datetime'
import { designApi } from '../services/designApi'
import type { DesignProjectSummary } from '../types'

defineOptions({ name: 'DesignProjects' })

const router = useRouter()
const feedback = useUiFeedback()
const projects = ref<DesignProjectSummary[]>([])
const loading = ref(true)
const creating = ref(false)

async function loadProjects() {
  try {
    projects.value = await designApi.listProjects()
  } catch (err) {
    feedback.error(err, '加载项目失败')
  } finally {
    loading.value = false
  }
}

async function createProject() {
  creating.value = true
  try {
    const project = await designApi.createProject()
    router.push(`/design/${project.id}`)
  } catch (err) {
    feedback.error(err, '创建项目失败')
  } finally {
    creating.value = false
  }
}

async function renameProject(project: DesignProjectSummary) {
  try {
    const { value } = await promptDialog('', '重命名项目', { inputValue: project.name, confirmText: '保存' })
    const name = value.trim()
    if (!name || name === project.name) return
    await designApi.updateProject(project.id, { name })
    project.name = name
  } catch (err) {
    if (err instanceof Error && err.message === 'cancel') return
    feedback.error(err, '重命名失败')
  }
}

async function duplicateProject(project: DesignProjectSummary) {
  try {
    await designApi.duplicateProject(project.id)
    feedback.success('已创建副本')
    await loadProjects()
  } catch (err) {
    feedback.error(err, '复制失败')
  }
}

async function deleteProject(project: DesignProjectSummary) {
  try {
    await feedback.confirmDanger({ message: `确定删除「${project.name}」吗？画布与对话记录将一并删除，且不可恢复。`, confirmText: '删除' })
  } catch { return }
  try {
    await designApi.deleteProject(project.id)
    projects.value = projects.value.filter((p) => p.id !== project.id)
    feedback.success('项目已删除')
  } catch (err) {
    feedback.error(err, '删除失败')
  }
}

function cover(project: DesignProjectSummary) {
  return project.thumbnail ? thumbnailUrl(project.thumbnail, window.location.origin) ?? project.thumbnail : ''
}

function formatTime(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  return days < 30 ? `${days} 天前` : toBJDate(iso)
}

onMounted(loadProjects)
onActivated(loadProjects)
</script>

<template>
  <PageLayout>
    <template #actions>
      <Button :disabled="creating" @click="createProject">
        <LoaderCircle v-if="creating" class="animate-spin" /><Plus v-else />新建设计
      </Button>
    </template>

    <div v-if="loading" class="design-projects">
      <div v-for="i in 4" :key="i" class="flex flex-col gap-2">
        <Skeleton class="aspect-[4/3] w-full rounded-xl" />
        <Skeleton class="h-4 w-2/3" />
      </div>
    </div>

    <UiEmptyState v-else-if="projects.length === 0" title="还没有设计项目，点击「新建设计」，用一句话开始你的第一张设计。" />

    <div v-else class="design-projects">
      <Button variant="outline" class="design-project design-project--new" :disabled="creating" @click="createProject">
        <span class="design-project__cover"><Plus class="size-6" /></span>
        <span class="design-project__name">新建设计</span>
      </Button>
      <div v-for="project in projects" :key="project.id" class="design-project">
        <RouterLink class="design-project__open" :to="`/design/${project.id}`" :aria-label="`打开 ${project.name}`">
          <span class="design-project__cover">
            <img v-if="cover(project)" :src="cover(project)" alt="" loading="lazy">
            <Sparkles v-else class="size-6" />
          </span>
          <span class="design-project__name">{{ project.name }}</span>
          <span class="design-project__meta ds-caption">
            {{ formatTime(project.updated_at) }}<template v-if="project.element_count"> · {{ project.element_count }} 个元素</template>
          </span>
        </RouterLink>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="secondary" size="icon-sm" class="design-project__more" aria-label="更多操作"><Ellipsis /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @select="renameProject(project)"><Pencil />重命名</DropdownMenuItem>
            <DropdownMenuItem @select="duplicateProject(project)"><Copy />创建副本</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" @select="deleteProject(project)"><Trash2 />删除</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
.design-projects {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 20px;
}

.design-project {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  text-align: left;
}

.design-project__open {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  text-align: left;
}

.design-project__cover {
  display: grid;
  place-items: center;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--muted);
  color: var(--muted-foreground);
  transition: box-shadow 0.2s, transform 0.2s;
}

.design-project__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.design-project:hover .design-project__cover {
  box-shadow: var(--ds-shadow);
  transform: translateY(-2px);
}

.design-project--new {
  width: 100%;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  height: auto;
  padding: 0;
  border: none;
  background: transparent;
  white-space: normal;
}

.design-project--new .design-project__cover {
  border-style: dashed;
  background: transparent;
}

.design-project__name {
  overflow: hidden;
  font-size: var(--ds-font-body, 14px);
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.design-project__more {
  position: absolute;
  top: 8px;
  right: 8px;
  opacity: 0;
}

.design-project:hover .design-project__more,
.design-project__more[aria-expanded='true'],
.design-project__more:focus-visible {
  opacity: 1;
}

@media (hover: none) {
  .design-project__more { opacity: 1; }
}
</style>
