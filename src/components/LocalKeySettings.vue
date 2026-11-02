<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Key, LoaderCircle, Trash2 } from '@lucide/vue'
import { DsField, DsSection } from '@/components/design-system'
import { Badge } from '@/components/design-system/primitives/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/design-system/primitives/select'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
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

const catalog = useModelCatalogStore()
const { success, warning, error } = useUiFeedback()
const drafts = ref<Record<string, string>>({})
const revealed = ref<Record<string, boolean>>({})
const testing = ref<string | null>(null)
const mine = ref<MineChannel[]>([])
const saving = ref(false)
const form = ref({
  name: '',
  baseUrl: '',
  adapter: 'openai_image',
  upstreamModelId: '',
  logicalModelId: '',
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

async function loadMine() {
  const res = await http.get('/my/channels')
  mine.value = res.data.data || []
}

onMounted(async () => {
  await catalog.ensureLoaded()
  await loadMine().catch(() => { mine.value = [] })
})

function savedLabel(keyRef: string) {
  return hasLocalKey(keyRef) ? maskLocalKey(keyRef) : '未填写'
}

async function saveKey(keyRef: string) {
  const value = (drafts.value[keyRef] || '').trim()
  if (!value) { warning('请先粘贴 API Key'); return }
  setLocalKey(keyRef, value)
  drafts.value[keyRef] = ''
  success('Key 已保存在这台浏览器')
}

function removeKey(keyRef: string) {
  clearLocalKey(keyRef)
  drafts.value[keyRef] = ''
  success('已从这台浏览器删除 Key')
}

async function testKey(keyRef: string, baseUrl: string) {
  const apiKey = (drafts.value[keyRef] || '').trim() || getLocalKey(keyRef)
  if (!apiKey) { warning('请先填写或保存 Key'); return }
  testing.value = keyRef
  try {
    const result = await testUpstreamKey(baseUrl, apiKey)
    if (result.ok) success(result.message)
    else warning(result.message)
  } finally {
    testing.value = null
  }
}

async function createChannel() {
  if (!form.value.name.trim() || !form.value.baseUrl.trim() || !form.value.upstreamModelId.trim() || !form.value.logicalModelId) {
    warning('请填写渠道名称、Base URL、上游模型名，并选择对应的站内模型')
    return
  }
  saving.value = true
  try {
    await http.post('/my/channels', {
      name: form.value.name.trim(),
      baseUrl: form.value.baseUrl.trim(),
      adapter: form.value.adapter,
      models: [{
        upstreamModelId: form.value.upstreamModelId.trim(),
        logicalModelId: Number(form.value.logicalModelId),
        displayName: '',
      }],
    })
    form.value = { name: '', baseUrl: '', adapter: form.value.adapter, upstreamModelId: '', logicalModelId: '' }
    await loadMine()
    await catalog.refresh()
    success('渠道已保存。Key 请填在下面，不会上传。')
  } catch (e: any) {
    error(e?.response?.data?.error || '保存渠道失败')
  } finally {
    saving.value = false
  }
}

async function removeChannel(id: number, keyRef: string) {
  try {
    await http.delete(`/my/channels/${id}`)
    clearLocalKey(keyRef)
    await loadMine()
    await catalog.refresh()
    success('已删除自建渠道')
  } catch (e: any) {
    error(e?.response?.data?.error || '删除失败')
  }
}
</script>

<template>
  <DsSection title="API Key" description="Key 只保存在这台浏览器的本地存储，不会写入服务器、数据库或请求日志。生图费用由你的上游账号承担。">
    <div v-if="!platformCards.length && !mine.length" class="ds-caption">管理员还没有可直连的生图渠道。你仍可以在下面添加自己的 OpenAI 兼容渠道。</div>
    <article v-for="card in platformCards" :key="card.keyRef" class="ds-stack">
      <div class="ds-detail-heading">
        <h3 class="ds-heading">{{ card.providerName }}</h3>
        <Badge variant="secondary">{{ card.adapter === 'toapis' ? 'ToAPIs' : 'OpenAI 兼容' }}</Badge>
        <Badge :variant="hasLocalKey(card.keyRef) ? 'success' : 'warning'">{{ savedLabel(card.keyRef) }}</Badge>
      </div>
      <p class="ds-caption">{{ card.baseUrl }} · {{ card.models.join('、') }}</p>
      <DsField label="API Key" help="粘贴后点保存。测试会由浏览器直接请求上游。">
        <template #default="{ id, describedby, invalid }">
          <Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="drafts[card.keyRef]" :type="revealed[card.keyRef] ? 'text' : 'password'" autocomplete="off" spellcheck="false" placeholder="只存在本机" />
        </template>
      </DsField>
      <div class="ds-row">
        <Button type="button" @click="saveKey(card.keyRef)"><Key />保存到本机</Button>
        <Button type="button" variant="outline" :disabled="testing === card.keyRef" @click="testKey(card.keyRef, card.baseUrl)">
          <LoaderCircle v-if="testing === card.keyRef" class="animate-spin" />
          测试连接
        </Button>
        <Button type="button" variant="ghost" @click="revealed[card.keyRef] = !revealed[card.keyRef]">{{ revealed[card.keyRef] ? '隐藏' : '显示' }}</Button>
        <Button type="button" variant="ghost" :disabled="!hasLocalKey(card.keyRef)" @click="removeKey(card.keyRef)">清除</Button>
      </div>
    </article>

    <article v-for="channel in mine" :key="channel.id" class="ds-stack">
      <div class="ds-detail-heading">
        <h3 class="ds-heading">{{ channel.name }}</h3>
        <Badge variant="outline">自建</Badge>
        <Badge :variant="hasLocalKey(channel.keyRef) ? 'success' : 'warning'">{{ savedLabel(channel.keyRef) }}</Badge>
      </div>
      <p class="ds-caption">{{ channel.baseUrl }} · {{ channel.models.map(model => model.upstreamModelId).join('、') }}</p>
      <DsField label="API Key">
        <template #default="{ id, describedby, invalid }">
          <Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="drafts[channel.keyRef]" type="password" autocomplete="off" spellcheck="false" placeholder="只存在本机" />
        </template>
      </DsField>
      <div class="ds-row">
        <Button type="button" @click="saveKey(channel.keyRef)"><Key />保存到本机</Button>
        <Button type="button" variant="outline" :disabled="testing === channel.keyRef" @click="testKey(channel.keyRef, channel.baseUrl)">测试连接</Button>
        <Button type="button" variant="ghost" @click="removeKey(channel.keyRef)">清除 Key</Button>
        <Button type="button" variant="destructive" @click="removeChannel(channel.id, channel.keyRef)"><Trash2 />删除渠道</Button>
      </div>
    </article>

    <div class="ds-stack">
      <h3 class="ds-heading">添加自己的渠道</h3>
      <DsField label="名称" required>
        <template #default="{ id, describedby, invalid }"><Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="form.name" placeholder="例如我的中转" /></template>
      </DsField>
      <DsField label="Base URL" required help="不要在这里填写 Key。">
        <template #default="{ id, describedby, invalid }"><Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="form.baseUrl" placeholder="https://example.com" /></template>
      </DsField>
      <DsField label="协议">
        <template #default>
          <div class="ds-row">
            <Button type="button" :variant="form.adapter === 'openai_image' ? 'default' : 'outline'" @click="form.adapter = 'openai_image'">OpenAI 兼容生图</Button>
            <Button type="button" :variant="form.adapter === 'toapis' ? 'default' : 'outline'" @click="form.adapter = 'toapis'">ToAPIs</Button>
          </div>
        </template>
      </DsField>
      <DsField label="上游模型名" required>
        <template #default="{ id, describedby, invalid }"><Input :id="id" :aria-describedby="describedby" :aria-invalid="invalid" v-model="form.upstreamModelId" placeholder="gpt-image-2" /></template>
      </DsField>
      <DsField label="对应站内模型" required>
        <template #default="{ id, describedby, invalid }">
          <Select v-model="form.logicalModelId">
            <SelectTrigger :id="id" :aria-describedby="describedby" :aria-invalid="invalid"><SelectValue placeholder="请选择站内模型" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="model in logicalOptions" :key="model.id" :value="String(model.id)">{{ model.displayName }}</SelectItem>
            </SelectContent>
          </Select>
        </template>
      </DsField>
      <Button type="button" :disabled="saving" @click="createChannel">{{ saving ? '保存中' : '保存渠道配置' }}</Button>
    </div>
  </DsSection>
</template>
