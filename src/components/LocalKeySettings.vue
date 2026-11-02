<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Eye, EyeOff, LoaderCircle, Pencil, Plus, Trash2 } from '@lucide/vue'
import { DsField } from '@/components/design-system'
import { Badge } from '@/components/design-system/primitives/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/design-system/primitives/select'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { UiEmptyState } from '@/components/design-system'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/design-system/primitives/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/design-system/primitives/table'
import { useUiFeedback } from '@/composables/useUiFeedback'
import http from '@/services/http'
import { clearLocalKey, getLocalKey, hasLocalKey, maskLocalKey, setLocalKey } from '@/services/localChannelKeys'
import { testUpstreamKey } from '@/services/directUpstream'
import { useModelCatalogStore } from '@/stores/modelCatalog'

interface RouteCard {
  keyRef: string
  providerName: string
  baseUrl: string
  adapter: string
  models: string[]
}

interface MineChannel {
  id: number
  name: string
  baseUrl: string
  adapter: string
  keyRef: string
  models: Array<{ id: number; upstreamModelId: string; displayName: string; logicalModelId: number }>
}

interface KeyRow {
  keyRef: string
  name: string
  source: 'platform' | 'mine'
  adapter: string
  baseUrl: string
  detail: string
  channelId?: number
  upstreamModelId: string
  logicalModelId: string
}

const catalog = useModelCatalogStore()
const { success, warning, error, confirmDanger } = useUiFeedback()
const testing = ref<string | null>(null)
const mine = ref<MineChannel[]>([])
const loading = ref(true)
const saving = ref(false)
const keysVersion = ref(0)
const dialogOpen = ref(false)
const dialogMode = ref<'create' | 'edit'>('create')
const editing = ref<KeyRow | null>(null)
const revealDraft = ref(false)
const channelForm = ref({
  name: '',
  baseUrl: '',
  adapter: 'openai_image',
  upstreamModelId: '',
  logicalModelId: '',
  keyDraft: '',
})

const platformCards = computed<RouteCard[]>(() => {
  const map = new Map<string, RouteCard>()
  for (const model of catalog.flatImageModels) {
    for (const route of model.routes || []) {
      if (!route.keyRef.startsWith('platform:')) continue
      const existing = map.get(route.keyRef)
      if (existing) {
        if (!existing.models.includes(model.displayName)) existing.models.push(model.displayName)
      } else {
        map.set(route.keyRef, {
          keyRef: route.keyRef,
          providerName: route.providerName,
          baseUrl: route.baseUrl,
          adapter: route.adapter,
          models: [model.displayName],
        })
      }
    }
  }
  return [...map.values()]
})

const logicalOptions = computed(() => catalog.flatImageModels.filter((model) => model.id > 0))

const rows = computed<KeyRow[]>(() => {
  void keysVersion.value
  const platform = platformCards.value.map((card): KeyRow => ({
    keyRef: card.keyRef,
    name: card.providerName,
    source: 'platform',
    adapter: card.adapter,
    baseUrl: card.baseUrl,
    detail: card.models.join('、'),
    upstreamModelId: '',
    logicalModelId: '',
  }))
  const custom = mine.value.map((channel): KeyRow => ({
    keyRef: channel.keyRef,
    name: channel.name,
    source: 'mine',
    adapter: channel.adapter,
    baseUrl: channel.baseUrl,
    detail: channel.models.map((model) => model.upstreamModelId).join('、'),
    channelId: channel.id,
    upstreamModelId: channel.models[0]?.upstreamModelId || '',
    logicalModelId: channel.models[0]?.logicalModelId ? String(channel.models[0].logicalModelId) : '',
  }))
  return [...platform, ...custom]
})

const dialogTitle = computed(() => {
  if (dialogMode.value === 'create') return '添加渠道'
  if (editing.value?.source === 'platform') return '编辑 API Key'
  return '编辑渠道'
})

const keyHelp = computed(() => {
  if (dialogMode.value === 'create') return '可选。渠道创建成功后才写入这台浏览器，不会随渠道配置提交。'
  if (editing.value?.source === 'platform') return '粘贴后保存。测试由浏览器直接请求上游。'
  return '留空则不更改已保存的 Key。测试由浏览器直接请求上游。'
})

function adapterLabel(adapter: string) {
  return adapter === 'toapis' ? 'ToAPIs' : 'OpenAI 兼容'
}

function keySaved(keyRef: string) {
  void keysVersion.value
  return hasLocalKey(keyRef)
}

function savedLabel(keyRef: string) {
  void keysVersion.value
  return hasLocalKey(keyRef) ? maskLocalKey(keyRef) : '未填写'
}

async function loadMine() {
  try {
    const res = await http.get('/my/channels')
    mine.value = Array.isArray(res.data.data) ? res.data.data : []
  } catch {
    mine.value = []
  }
}

onMounted(async () => {
  try {
    await catalog.ensureLoaded()
    await loadMine()
  } finally {
    loading.value = false
  }
})

function blankForm() {
  channelForm.value = {
    name: '',
    baseUrl: '',
    adapter: 'openai_image',
    upstreamModelId: '',
    logicalModelId: '',
    keyDraft: '',
  }
  revealDraft.value = false
}

function openCreate() {
  dialogMode.value = 'create'
  editing.value = null
  blankForm()
  dialogOpen.value = true
}

function openEdit(row: KeyRow) {
  dialogMode.value = 'edit'
  editing.value = row
  revealDraft.value = false
  channelForm.value = {
    name: row.name,
    baseUrl: row.baseUrl,
    adapter: row.adapter === 'toapis' ? 'toapis' : 'openai_image',
    upstreamModelId: row.upstreamModelId,
    logicalModelId: row.logicalModelId,
    keyDraft: '',
  }
  dialogOpen.value = true
}

function channelPayload() {
  return {
    name: channelForm.value.name.trim(),
    baseUrl: channelForm.value.baseUrl.trim(),
    adapter: channelForm.value.adapter,
    models: [{
      upstreamModelId: channelForm.value.upstreamModelId.trim(),
      logicalModelId: Number(channelForm.value.logicalModelId),
      displayName: '',
    }],
  }
}

async function submitDialog() {
  const draft = channelForm.value.keyDraft.trim()
  if (dialogMode.value === 'edit' && editing.value?.source === 'platform') {
    if (!draft) { warning('请先粘贴 API Key'); return }
    setLocalKey(editing.value.keyRef, draft)
    keysVersion.value++
    success('Key 已保存在这台浏览器')
    dialogOpen.value = false
    return
  }

  const payload = channelPayload()
  const model = payload.models[0]
  if (!payload.name || !payload.baseUrl || !model.upstreamModelId || !model.logicalModelId) {
    warning('请填写渠道名称、Base URL、上游模型名，并选择对应的站内模型')
    return
  }

  saving.value = true
  try {
    let keyRef = editing.value?.keyRef || ''
    if (dialogMode.value === 'create') {
      const res = await http.post('/my/channels', payload)
      keyRef = res.data?.data?.keyRef || ''
    } else if (editing.value?.channelId) {
      await http.patch(`/my/channels/${editing.value.channelId}`, payload)
    }
    if (draft && keyRef) setLocalKey(keyRef, draft)
    keysVersion.value++
    await loadMine()
    await catalog.refresh()
    if (draft && !keyRef) warning('渠道已保存，但没有拿到本机 Key 引用，请再打开编辑保存 Key')
    else success(draft ? '渠道已保存。Key 只写在这台浏览器。' : '渠道已保存。Key 不会上传，可稍后在编辑里填写。')
    dialogOpen.value = false
  } catch (e: any) {
    error(e?.response?.data?.error || '保存渠道失败')
  } finally {
    saving.value = false
  }
}

async function testCurrent() {
  const draft = channelForm.value.keyDraft.trim()
  const keyRef = editing.value?.keyRef || ''
  const baseUrl = channelForm.value.baseUrl.trim()
  const apiKey = draft || (keyRef ? getLocalKey(keyRef) : '')
  if (!apiKey) { warning('请先填写或保存 Key'); return }
  if (!baseUrl) { warning('请先填写 Base URL'); return }
  testing.value = keyRef || 'draft'
  try {
    const result = await testUpstreamKey(baseUrl, apiKey)
    if (result.ok) success(result.message)
    else warning(result.message)
  } finally {
    testing.value = null
  }
}

function clearEditingKey() {
  const keyRef = editing.value?.keyRef
  if (!keyRef || !hasLocalKey(keyRef)) return
  clearLocalKey(keyRef)
  channelForm.value.keyDraft = ''
  keysVersion.value++
  success('已从这台浏览器删除 Key')
}

async function removeChannel(id: number, keyRef: string) {
  try {
    await http.delete(`/my/channels/${id}`)
    clearLocalKey(keyRef)
    keysVersion.value++
    await loadMine()
    await catalog.refresh()
    success('已删除自建渠道')
  } catch (e: any) {
    error(e?.response?.data?.error || '删除失败')
  }
}

async function deleteRow(row: KeyRow) {
  try {
    if (row.source === 'platform') {
      await confirmDanger({
        title: '删除本机 Key',
        message: `确定从这台浏览器删除「${row.name}」的 API Key 吗？平台渠道会保留。`,
        confirmText: '删除',
      })
    } else {
      await confirmDanger({
        title: '删除渠道',
        message: `确定删除自建渠道「${row.name}」吗？本机 Key 会一并清除。Key 不会上传。`,
        confirmText: '删除',
      })
    }
  } catch {
    return
  }
  if (row.source === 'platform') {
    clearLocalKey(row.keyRef)
    keysVersion.value++
    success('已从这台浏览器删除 Key')
    return
  }
  if (row.channelId) await removeChannel(row.channelId, row.keyRef)
}
</script>

<template>
  <div>
    <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-sm font-semibold">API Key</h3>
        <p class="text-muted-foreground mt-1 max-w-2xl text-sm">
          Key 只保存在这台浏览器的本地存储，不会写入服务器、数据库或请求日志。生图费用由你的上游账号承担。
        </p>
      </div>
      <Button type="button" class="shrink-0" @click="openCreate">
        <Plus />
        添加渠道
      </Button>
    </div>

    <div class="overflow-hidden border bg-card" :style="{ borderRadius: 'var(--ds-card-radius)' }">
      <Table aria-label="API Key 列表">
        <TableHeader>
          <TableRow>
            <TableHead>渠道</TableHead>
            <TableHead class="w-28">Key</TableHead>
            <TableHead class="whitespace-nowrap text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="loading">
            <TableRow v-for="i in 3" :key="`sk-${i}`">
              <TableCell :colspan="3"><Skeleton class="h-5 w-full" /></TableCell>
            </TableRow>
          </template>
          <template v-else>
            <TableRow v-for="row in rows" :key="row.keyRef">
              <TableCell class="w-full max-w-0 whitespace-normal">
                <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span class="font-medium">{{ row.name }}</span>
                  <Badge :variant="row.source === 'mine' ? 'outline' : 'secondary'">
                    {{ row.source === 'mine' ? '自建' : '平台' }}
                  </Badge>
                  <Badge variant="secondary">{{ adapterLabel(row.adapter) }}</Badge>
                </div>
                <p class="text-muted-foreground mt-0.5 truncate text-sm" :title="`${row.baseUrl}${row.detail ? ' · ' + row.detail : ''}`">
                  {{ row.baseUrl }}<template v-if="row.detail"> · {{ row.detail }}</template>
                </p>
              </TableCell>
              <TableCell>
                <Badge :variant="keySaved(row.keyRef) ? 'success' : 'warning'">
                  {{ savedLabel(row.keyRef) }}
                </Badge>
              </TableCell>
              <TableCell class="whitespace-nowrap text-right">
                <div class="flex items-center justify-end gap-1">
                  <Button type="button" variant="ghost" size="sm" @click="openEdit(row)">
                    <Pencil />
                    编辑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="text-destructive hover:text-destructive"
                    :disabled="row.source === 'platform' && !keySaved(row.keyRef)"
                    :title="row.source === 'platform' && !keySaved(row.keyRef) ? '还没有保存在本机的 Key' : row.source === 'platform' ? '删除本机 Key' : '删除自建渠道'"
                    @click="deleteRow(row)"
                  >
                    <Trash2 />
                    删除
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            <TableEmpty v-if="!rows.length" :colspan="3">
              <UiEmptyState
                title="还没有可管理的渠道"
                description="管理员尚未开放平台渠道时，可以添加自己的 OpenAI 兼容或 ToAPIs 渠道。Key 只保存在这台浏览器。"
              >
                <Button type="button" @click="openCreate">
                  <Plus />
                  添加渠道
                </Button>
              </UiEmptyState>
            </TableEmpty>
          </template>
        </TableBody>
      </Table>
    </div>

    <Dialog :open="dialogOpen" @update:open="(open: boolean) => (dialogOpen = open)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{{ dialogTitle }}</DialogTitle>
          <DialogDescription>
            渠道名称和地址可以保存到账号。API Key 只写入这台浏览器，不会提交到服务器。
          </DialogDescription>
        </DialogHeader>

        <div class="grid max-h-[60vh] gap-4 overflow-y-auto">
          <dl v-if="editing?.source === 'platform'" class="grid gap-2 text-sm">
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-muted-foreground shrink-0">渠道</dt>
              <dd class="min-w-0 truncate font-medium">{{ editing.name }}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-muted-foreground shrink-0">地址</dt>
              <dd class="min-w-0 truncate">{{ editing.baseUrl }}</dd>
            </div>
            <div v-if="editing.detail" class="flex items-baseline justify-between gap-3">
              <dt class="text-muted-foreground shrink-0">模型</dt>
              <dd class="min-w-0 truncate">{{ editing.detail }}</dd>
            </div>
          </dl>

          <template v-else>
            <DsField label="名称" required>
              <template #default="{ id, describedby, invalid }">
                <Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="channelForm.name" placeholder="例如我的中转" />
              </template>
            </DsField>
            <DsField label="Base URL" required help="不要在这里填写 Key。">
              <template #default="{ id, describedby, invalid }">
                <Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="channelForm.baseUrl" placeholder="https://example.com" />
              </template>
            </DsField>
            <DsField label="协议">
              <template #default>
                <div class="flex flex-wrap gap-2">
                  <Button type="button" :variant="channelForm.adapter === 'openai_image' ? 'default' : 'outline'" @click="channelForm.adapter = 'openai_image'">OpenAI 兼容生图</Button>
                  <Button type="button" :variant="channelForm.adapter === 'toapis' ? 'default' : 'outline'" @click="channelForm.adapter = 'toapis'">ToAPIs</Button>
                </div>
              </template>
            </DsField>
            <DsField label="上游模型名" required>
              <template #default="{ id, describedby, invalid }">
                <Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="channelForm.upstreamModelId" placeholder="gpt-image-2" />
              </template>
            </DsField>
            <DsField label="对应站内模型" required>
              <template #default="{ id, describedby, invalid }">
                <Select v-model="channelForm.logicalModelId">
                  <SelectTrigger :id="id" :aria-describedby="describedby" :aria-invalid="invalid">
                    <SelectValue placeholder="请选择站内模型" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem v-for="model in logicalOptions" :key="model.id" :value="String(model.id)">{{ model.displayName }}</SelectItem>
                  </SelectContent>
                </Select>
              </template>
            </DsField>
          </template>

          <DsField label="API Key" :help="keyHelp">
            <template #default="{ id, describedby, invalid }">
              <p v-if="editing && keySaved(editing.keyRef)" class="text-muted-foreground text-sm">
                当前：{{ savedLabel(editing.keyRef) }}
              </p>
              <div class="relative">
                <Input
                  :id="id"
                  :aria-describedby="describedby"
                  :aria-invalid="invalid"
                  v-model="channelForm.keyDraft"
                  :type="revealDraft ? 'text' : 'password'"
                  autocomplete="off"
                  spellcheck="false"
                  :placeholder="dialogMode === 'create' ? '可选，只存在本机' : '只存在本机'"
                />
                <Button
                  variant="ghost"
                  type="button"
                  class="absolute top-1/2 right-2.5 -translate-y-1/2"
                  :title="revealDraft ? '隐藏' : '显示'"
                  @click="revealDraft = !revealDraft"
                >
                  <EyeOff v-if="revealDraft" class="size-4" />
                  <Eye v-else class="size-4" />
                </Button>
              </div>
              <Button
                v-if="editing && keySaved(editing.keyRef)"
                type="button"
                variant="ghost"
                class="justify-self-start text-destructive hover:text-destructive"
                @click="clearEditingKey"
              >
                清除本机 Key
              </Button>
            </template>
          </DsField>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="dialogOpen = false">取消</Button>
          <Button type="button" variant="outline" :disabled="testing !== null" @click="testCurrent">
            <LoaderCircle v-if="testing !== null" class="animate-spin" />
            测试连接
          </Button>
          <Button type="button" :disabled="saving" @click="submitDialog">
            <LoaderCircle v-if="saving" class="animate-spin" />
            {{ dialogMode === 'create' ? '保存渠道' : '保存' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
