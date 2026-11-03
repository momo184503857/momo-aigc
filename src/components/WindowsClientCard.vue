<script setup lang="ts">
import { computed } from 'vue'
import FieldHint from '@/components/FieldHint.vue'
import { Button } from '@/components/design-system/primitives/button'
import { Skeleton } from '@/components/design-system/primitives/skeleton'
import { useDesktopWindowsRelease } from '@/composables/useDesktopWindowsRelease'

withDefaults(defineProps<{ variant?: 'card' | 'link' }>(), { variant: 'card' })

const { loading, view } = useDesktopWindowsRelease()
const hint = computed(() => view.value.notes || '安装包只是现有网页的窗口。Key 仍留在这台电脑。')
</script>

<template>
  <a
    v-if="variant === 'link' && !loading && view.state === 'ready'"
    class="ds-link"
    :href="view.downloadUrl"
    target="_blank"
    rel="noopener noreferrer"
    :title="`版本 ${view.version}`"
  >Windows 客户端 {{ view.version }}</a>

  <section
    v-else-if="variant === 'card'"
    class="border bg-card p-4"
    :style="{ borderRadius: 'var(--ds-card-radius)' }"
    aria-label="Windows 客户端"
  >
    <div class="flex items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-1">
        <h3 class="text-sm font-semibold">Windows 客户端</h3>
        <FieldHint label="Windows 客户端">{{ hint }}</FieldHint>
      </div>
      <Skeleton v-if="loading" class="h-8 w-16" />
      <Button
        v-else-if="view.state === 'ready'"
        as="a"
        :href="view.downloadUrl"
        target="_blank"
        rel="noopener noreferrer"
      >下载</Button>
      <span v-else class="text-muted-foreground text-sm">即将提供</span>
    </div>
    <p v-if="!loading && view.state === 'ready'" class="text-muted-foreground mt-2 text-sm tabular-nums">版本 {{ view.version }}</p>
  </section>
</template>
