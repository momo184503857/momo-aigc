<script setup lang="ts">
import type { Component } from 'vue'
import DsThumbnail from './DsThumbnail.vue'
import { ArrowUpRight, ImageOff } from '@lucide/vue'
import { Button } from '../primitives/button'
/**
 * 工具 / 场景入口卡：4:3 介绍图 + 名称 + 两行说明。
 * 用户端整张卡可点击（发出 enter）；提供 actions 插槽时（后台配置）卡片不可点击，操作放在说明下方。
 * 无介绍图时：用户端显示主题色渐变底 + 线性图标（icon），后台显示「无图片介绍」以便配置。
 */
withDefaults(defineProps<{ title: string; description: string; imageUrl?: string; hoverImageUrl?: string; beforeLabel?: string; afterLabel?: string; disabled?: boolean; icon?: Component }>(), { imageUrl: '', disabled: false, beforeLabel: '换装前', afterLabel: '换装后' })
const emit = defineEmits<{ enter: [] }>()
</script>
<template>
  <article class="ds-tool-card" :data-disabled="disabled || undefined">
    <Button v-if="!$slots.actions" variant="ghost" class="ds-tool-card-hit" :disabled="disabled" :aria-label="disabled ? `${title}，敬请期待` : `进入${title}`" @click="emit('enter')">
      <span class="ds-tool-card-media" :data-empty="!imageUrl && !$slots.media" :data-demo="!!hoverImageUrl || undefined">
        <slot name="media">
          <template v-if="imageUrl && hoverImageUrl">
            <img :src="imageUrl" alt="" loading="lazy" decoding="async" />
            <span class="ds-tool-card-demo-reveal" aria-hidden="true"><img :src="hoverImageUrl" alt="" loading="lazy" decoding="async" /></span>
            <span class="ds-tool-card-demo-divider" aria-hidden="true"></span>
            <span class="ds-tool-card-demo-label ds-tool-card-demo-label-before" aria-hidden="true">{{ beforeLabel }}</span>
            <span class="ds-tool-card-demo-label ds-tool-card-demo-label-after" aria-hidden="true">{{ afterLabel }}</span>
          </template>
          <img v-else-if="imageUrl.startsWith('/home-demos/')" :src="imageUrl" alt="" loading="lazy" decoding="async" />
          <DsThumbnail v-else-if="imageUrl" :src="imageUrl" alt="" loading="lazy" />
          <component :is="icon || ImageOff" v-else aria-hidden="true" />
        </slot>
      </span>
      <span class="ds-tool-card-title">
        {{ title }}
        <span v-if="disabled" class="ds-tool-card-soon">敬请期待</span>
        <ArrowUpRight v-else aria-hidden="true" />
      </span>
      <span class="ds-tool-card-description">{{ description }}</span>
    </Button>
    <template v-else>
      <div class="ds-tool-card-media" :data-empty="!imageUrl && !$slots.media">
        <slot name="media">
          <DsThumbnail v-if="imageUrl" :src="imageUrl" :alt="`${title}介绍`" />
          <span v-else class="ds-tool-card-placeholder"><ImageOff aria-hidden="true" />无图片介绍</span>
        </slot>
      </div>
      <h3 class="ds-tool-card-title">{{ title }}</h3>
      <p class="ds-tool-card-description">{{ description }}</p>
      <div class="ds-tool-card-actions"><slot name="actions" /></div>
    </template>
  </article>
</template>
