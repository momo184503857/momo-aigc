<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Eye, EyeOff, LoaderCircle, Pencil, RefreshCw, Trash2 } from '@lucide/vue'
import FieldHint from '@/components/FieldHint.vue'
import { DsField } from '@/components/design-system'
import { Badge } from '@/components/design-system/primitives/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/design-system/primitives/select'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Label } from '@/components/design-system/primitives/label'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { UiEmptyState } from '@/components/design-system'
import {
  Dialog,
  DialogContent,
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
import { authApi } from '@/services/authApi'
import { generationCallMode, hasServerKey, providerIdFromKeyRef, serverKeyHints } from '@/services/generationCallModeState'
import { clearLocalKey, getLocalKey, hasLocalKey, maskLocalKey, setLocalKey } from '@/services/localChannelKeys'
import { useAuthStore } from '@/stores/auth'
import { testUpstreamKey } from '@/services/directUpstream'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { useToapisKeyBalances } from '@/composables/useToapisKeyBalances'
import { formatRmbFromCredits } from '@/services/userFacingChannels'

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
const auth = useAuthStore()
const { success, warning, error, confirmDanger } = useUiFeedback()
const serverRelay = computed(() => generationCallMode.value === 'server_relay')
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
      if (route.adapter !== 'toapis' || !route.keyRef.startsWith('platform:')) continue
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
  return platform
})

const { balances: keyBalances, refresh: refreshKeyBalance } = useToapisKeyBalances(rows)

function balanceLabel(keyRef: string): string {
  const state = keyBalances.value[keyRef]
  if (!state || state.status === 'empty') return '—'
  if (state.status === 'loading') return '查询中…'
  if (state.status === 'error') return '查询失败'
  if (state.balance?.unlimited) return '无限额度'
  const credits = state.balance?.remainCredits
  return credits === null || credits === undefined ? '未返回' : formatRmbFromCredits(credits)
}

const dialogTitle = computed(() => {
  if (dialogMode.value === 'create') return '添加渠道'
  if (editing.value?.source === 'platform') return '编辑 API Key'
  return '编辑渠道'
})

const keyHelp = computed(() => {
  if (serverRelay.value && editing.value?.source === 'platform') return '粘贴后保存到服务器。测试由服务器请求上游。'
  if (dialogMode.value === 'create') return '可选。渠道创建成功后才写入这台浏览器，不会随渠道配置提交。'
  if (editing.value?.source === 'platform') return '粘贴后保存。测试由浏览器直接请求上游。'
  return '留空则不更改已保存的 Key。测试由浏览器直接请求上游。'
})

const clearKeyLabel = computed(() => serverRelay.value ? '删除服务器 Key' : '清除本机 Key')

function adapterLabel(adapter: string) {
  return adapter === 'toapis' ? 'ToAPIs' : 'OpenAI 兼容'
}

function keySaved(keyRef: string) {
  void keysVersion.value
  void serverKeyHints.value
  return serverRelay.value ? hasServerKey(keyRef) : hasLocalKey(keyRef)
}

function savedLabel(keyRef: string) {
  void keysVersion.value
  void serverKeyHints.value
  if (serverRelay.value) return hasServerKey(keyRef) ? (serverKeyHints.value[keyRef] || '已保存') : '未填写'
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
    if (serverRelay.value) {
      const providerId = providerIdFromKeyRef(editing.value.keyRef)
      if (!providerId) { warning('当前只开放平台 ToAPIs'); return }
      saving.value = true
      try {
        const res = await authApi.saveRelayKey(providerId, draft)
        auth.applyGenerationPrefs(res.data.data)
        keysVersion.value++
        success('Key 已保存在服务器')
        dialogOpen.value = false
      } catch (e: any) {
        error(e?.response?.data?.error || '保存失败')
      } finally {
        saving.value = false
      }
      return
    }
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
  testing.value = keyRef || 'draft'
  try {
    if (serverRelay.value && editing.value?.source === 'platform') {
      const providerId = providerIdFromKeyRef(keyRef)
      if (!providerId) { warning('当前只开放平台 ToAPIs'); return }
      if (!draft && !hasServerKey(keyRef)) { warning('请先填写或保存 Key'); return }
      const res = await authApi.testRelayKey(providerId, draft || undefined)
      if (res.data.data.ok) success(res.data.data.message)
      else warning(res.data.data.message)
      return
    }
    const apiKey = draft || (keyRef ? getLocalKey(keyRef) : '')
    if (!apiKey) { warning('请先填写或保存 Key'); return }
    if (!baseUrl) { warning('请先填写 Base URL'); return }
    const result = await testUpstreamKey(baseUrl, apiKey)
    if (result.ok) success(result.message)
    else warning(result.message)
  } catch (e: any) {
    warning(e?.response?.data?.error || '连接失败')
  } finally {
    testing.value = null
  }
}

async function clearEditingKey() {
  const keyRef = editing.value?.keyRef
  if (!keyRef || !keySaved(keyRef)) return
  if (serverRelay.value) {
    const providerId = providerIdFromKeyRef(keyRef)
    if (!providerId) return
    try {
      await confirmDanger({
        title: '删除服务器 Key',
        message: '确定从服务器删除这把 API Key 吗？平台渠道会保留。其它页面如果还有未结束的中转任务，服务器会拒绝删除，避免那些任务丢掉 Key。',
        confirmText: '删除',
      })
    } catch {
      return
    }
    try {
      const res = await authApi.deleteRelayKey(providerId)
      auth.applyGenerationPrefs(res.data.data)
      channelForm.value.keyDraft = ''
      keysVersion.value++
      success('已删除服务器 Key')
    } catch (e: any) {
      error(e?.response?.data?.error || '删除失败')
    }
    return
  }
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
        title: serverRelay.value ? '删除服务器 Key' : '删除本机 Key',
        message: serverRelay.value
          ? `确定从服务器删除「${row.name}」的 API Key 吗？平台渠道会保留。如果还有未结束的中转任务，会拒绝删除。`
          : `确定从这台浏览器删除「${row.name}」的 API Key 吗？平台渠道会保留。`,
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
    if (serverRelay.value) {
      const providerId = providerIdFromKeyRef(row.keyRef)
      if (!providerId) return
      try {
        const res = await authApi.deleteRelayKey(providerId)
        auth.applyGenerationPrefs(res.data.data)
        keysVersion.value++
        success('已删除服务器 Key')
      } catch (e: any) {
        error(e?.response?.data?.error || '删除失败')
      }
      return
    }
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
    <div class="mb-3 flex items-center gap-1">
      <h3 class="text-sm font-semibold">API Key</h3>
      <FieldHint label="API Key">{{ serverRelay ? '当前只开放平台 ToAPIs。Key 保存在服务器，浏览器只访问本站。' : '当前只开放平台 ToAPIs。Key 只保存在这台浏览器，不会写入服务器。生图费用由你的 ToAPIs 账号承担。' }}</FieldHint>
    </div>

    <div class="overflow-hidden border bg-card" :style="{ borderRadius: 'var(--ds-card-radius)' }">
      <Table aria-label="API Key 列表">
        <TableHeader>
          <TableRow>
            <TableHead>渠道</TableHead>
            <TableHead class="w-28">Key</TableHead>
            <TableHead class="whitespace-nowrap">
              <div class="flex items-center gap-1">
                余额
                <FieldHint label="Key 余额">每行显示对应 Key 的余额，金额为人民币。点击刷新图标重新查询。</FieldHint>
              </div>
            </TableHead>
            <TableHead class="whitespace-nowrap text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="loading">
            <TableRow v-for="i in 3" :key="`sk-${i}`">
              <TableCell :colspan="4"><Skeleton class="h-5 w-full" /></TableCell>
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
              </TableCell>
              <TableCell>
                <Badge :variant="keySaved(row.keyRef) ? 'success' : 'warning'">
                  {{ savedLabel(row.keyRef) }}
                </Badge>
              </TableCell>
              <TableCell class="whitespace-nowrap">
                <div class="flex items-center gap-2">
                  <span role="status" class="shrink-0 whitespace-nowrap tabular-nums" :class="keyBalances[row.keyRef]?.status === 'error' ? 'text-muted-foreground' : 'font-medium'" :title="keyBalances[row.keyRef]?.status === 'error' ? '查询失败，请点击刷新重试' : undefined">{{ balanceLabel(row.keyRef) }}</span>
                  <Button type="button" variant="ghost" size="icon-sm" :aria-label="`刷新${row.name}余额`" :disabled="!keySaved(row.keyRef) || keyBalances[row.keyRef]?.status === 'loading'" :aria-busy="keyBalances[row.keyRef]?.status === 'loading'" @click="refreshKeyBalance(row.keyRef)">
                    <LoaderCircle v-if="keyBalances[row.keyRef]?.status === 'loading'" class="animate-spin" />
                    <RefreshCw v-else />
                  </Button>
                </div>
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
                    :title="row.source === 'platform' && !keySaved(row.keyRef) ? (serverRelay ? '还没有保存在服务器的 Key' : '还没有保存在本机的 Key') : row.source === 'platform' ? (serverRelay ? '删除服务器 Key' : '删除本机 Key') : '删除自建渠道'"
                    @click="deleteRow(row)"
                  >
                    <Trash2 />
                    删除
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            <TableEmpty v-if="!rows.length" :colspan="4">
              <UiEmptyState title="还没有 ToAPIs 渠道" />
            </TableEmpty>
          </template>
        </TableBody>
      </Table>
    </div>

    <Dialog :open="dialogOpen" @update:open="(open: boolean) => (dialogOpen = open)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-1">
            {{ dialogTitle }}
            <FieldHint label="API Key">{{ serverRelay ? 'Key 会加密保存在服务器，只用于服务器中转。' : '渠道名称和地址可以保存到账号。API Key 只写入这台浏览器，不会提交到服务器。' }}</FieldHint>
          </DialogTitle>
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
            <DsField label="Base URL" required>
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

          <div class="grid gap-2">
            <div class="flex items-center gap-1">
              <Label for="local-api-key">API Key</Label>
              <FieldHint label="API Key">{{ keyHelp }}</FieldHint>
            </div>
            <p v-if="editing && keySaved(editing.keyRef)" class="text-muted-foreground text-sm">
              当前：{{ savedLabel(editing.keyRef) }}
            </p>
              <div class="relative">
                <Input
                  id="local-api-key"
                  v-model="channelForm.keyDraft"
                  :type="revealDraft ? 'text' : 'password'"
                  autocomplete="off"
                  spellcheck="false"
                  :placeholder="serverRelay ? '只保存在服务器' : (dialogMode === 'create' ? '可选，只存在本机' : '只存在本机')"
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
                {{ clearKeyLabel }}
              </Button>
          </div>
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
