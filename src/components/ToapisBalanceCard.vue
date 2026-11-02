<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { LoaderCircle, RefreshCw } from '@lucide/vue'
import { Button } from '@/components/design-system/primitives/button'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { fetchToapisBalance, type ToapisBalance } from '@/services/directUpstream'
import { getLocalKey } from '@/services/localChannelKeys'
import { BYOK_KEYS_EVENT, formatCreditsRmb, listKeyedToapisChannels, readSelectedChannelKey } from '@/services/userFacingChannels'
import { useModelCatalogStore } from '@/stores/modelCatalog'

const catalog = useModelCatalogStore()
const tick = ref(0)
const loading = ref(false)
const errorText = ref('')
const balance = ref<ToapisBalance | null>(null)

const target = computed(() => {
  void tick.value
  const routes = catalog.flatImageModels.flatMap((model) => model.routes || [])
  const keyed = listKeyedToapisChannels(routes, (keyRef) => !!getLocalKey(keyRef))
  const selected = readSelectedChannelKey()
  return keyed.find((channel) => channel.keyRef === selected) || keyed[0] || null
})

const remainLabel = computed(() => {
  if (!balance.value) return ''
  if (balance.value.unlimited) return '无限额度'
  if (balance.value.remainCredits === null) return '剩余积分未返回'
  return `剩余 ${formatCreditsRmb(balance.value.remainCredits)}`
})

const usedLabel = computed(() => {
  if (!balance.value || balance.value.usedCredits === null) return ''
  return `已用 ${formatCreditsRmb(balance.value.usedCredits)}`
})

async function refresh() {
  const current = target.value
  if (!current) {
    balance.value = null
    errorText.value = ''
    loading.value = false
    return
  }
  const apiKey = getLocalKey(current.keyRef)
  if (!apiKey) return
  loading.value = true
  errorText.value = ''
  try {
    balance.value = await fetchToapisBalance(current.baseUrl, apiKey)
  } catch (error) {
    balance.value = null
    errorText.value = error instanceof Error ? error.message : '查询余额失败'
  } finally {
    loading.value = false
  }
}

function onKeysChanged() {
  tick.value += 1
}

watch(target, () => { void refresh() })

onMounted(async () => {
  window.addEventListener(BYOK_KEYS_EVENT, onKeysChanged)
  await catalog.ensureLoaded()
  await refresh()
})
onUnmounted(() => window.removeEventListener(BYOK_KEYS_EVENT, onKeysChanged))
</script>

<template>
  <section class="mb-4 border bg-card p-4" :style="{ borderRadius: 'var(--ds-card-radius)' }" aria-label="ToAPIs 余额">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-sm font-semibold">ToAPIs 余额</h3>
        <p class="text-muted-foreground mt-1 text-sm">由浏览器直接向 ToAPIs 查询。Key 不会发到本服务器。1000 积分 = 35 元。</p>
      </div>
      <Button v-if="target" type="button" variant="outline" size="sm" :disabled="loading" @click="refresh">
        <LoaderCircle v-if="loading" class="animate-spin" />
        <RefreshCw v-else />
        刷新
      </Button>
    </div>

    <div v-if="!catalog.loaded" class="mt-3">
      <Skeleton class="h-5 w-48" />
    </div>
    <p v-else-if="!target" class="text-muted-foreground mt-3 text-sm">尚未填写 ToAPIs Key。填写后可在这里查看剩余积分和对应人民币。</p>
    <p v-else-if="loading && !balance" class="text-muted-foreground mt-3 flex items-center gap-2 text-sm">
      <LoaderCircle class="animate-spin" />
      正在查询 {{ target.label }}
    </p>
    <p v-else-if="errorText" class="text-destructive mt-3 text-sm">{{ errorText }}</p>
    <div v-else-if="balance" class="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
      <span class="font-medium">{{ target.label }}</span>
      <span>{{ remainLabel }}</span>
      <span v-if="usedLabel" class="text-muted-foreground">{{ usedLabel }}</span>
    </div>
  </section>
</template>
