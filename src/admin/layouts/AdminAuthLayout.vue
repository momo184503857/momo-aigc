<script setup lang="ts">
import { Moon, Sun } from '@lucide/vue'
import { BRAND_NAME } from '@/configs/branding'
import { useAppearanceStore } from '@/stores/appearance'
import { Button } from '@/components/design-system/primitives/button'

const appearance = useAppearanceStore()
function toggleMode() {
  appearance.mode = appearance.mode === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <div class="ac-auth-shell">
    <section class="ac-auth-showcase" aria-hidden="true">
      <div class="ac-auth-grid-bg" />

      <div class="relative z-10 flex items-center gap-3">
        <div class="ac-brand-mark">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M5 7.5L12 3.5L19 7.5V16.5L12 20.5L5 16.5V7.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            <path d="M12 3.5V12M12 12L19 7.5M12 12L5 7.5" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
            <circle cx="12" cy="12" r="2.2" fill="currentColor" />
          </svg>
        </div>
        <div>
          <div class="ac-brand-title">{{ BRAND_NAME }}</div>
          <div class="ac-brand-sub">
            <span class="ac-live-dot" />
            SUPER ADMIN CONSOLE
          </div>
        </div>
      </div>

      <div class="ac-auth-headline">
        <div class="ac-page-eyebrow">PRECISION CONTROL PLANE</div>
        <h1>以工业级精度，掌控每一条模型路由与算力消耗。</h1>
        <p>统一治理账号权限、平台积分流水、多渠道模型路由与存储基础设施，让每一次生成都清晰可追溯。</p>
      </div>

      <div class="ac-auth-pillars">
        <div class="ac-auth-pillar">
          <div class="ac-auth-pillar-k">01 · ACCESS</div>
          <div class="ac-auth-pillar-v">账号与能力矩阵</div>
        </div>
        <div class="ac-auth-pillar">
          <div class="ac-auth-pillar-k">02 · TELEMETRY</div>
          <div class="ac-auth-pillar-v">实时流水与消耗</div>
        </div>
        <div class="ac-auth-pillar">
          <div class="ac-auth-pillar-k">03 · ROUTING</div>
          <div class="ac-auth-pillar-v">多模型路由编排</div>
        </div>
      </div>
    </section>

    <section class="ac-auth-stage relative">
      <div class="absolute top-5 right-5">
        <Button
          variant="ghost"
          size="icon-sm"
          class="ac-icon-btn"
          :aria-label="appearance.mode === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
          @click="toggleMode"
        >
          <Sun v-if="appearance.mode === 'dark'" class="size-4" />
          <Moon v-else class="size-4" />
        </Button>
      </div>
      <div class="ac-auth-card">
        <router-view />
      </div>
    </section>
  </div>
</template>
