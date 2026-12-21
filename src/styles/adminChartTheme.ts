import { computed } from 'vue'
import { useAppearanceStore } from '@/stores/appearance'

export interface AdminChartPalette {
  isDark: boolean
  accent: string
  accentSoftTop: string
  accentSoftBottom: string
  ok: string
  okSoftTop: string
  okSoftBottom: string
  danger: string
  dangerSoftTop: string
  dangerSoftBottom: string
  info: string
  infoSoftTop: string
  infoSoftBottom: string
  ink: string
  secondary: string
  muted: string
  axisLine: string
  splitLine: string
  surface: string
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
}

/**
 * 管理员后台专属图表配色（随明暗模式实时切换），不改动用户端共用色板。
 */
export function useAdminChartPalette() {
  const appearance = useAppearanceStore()

  return computed<AdminChartPalette>(() => {
    const isDark = appearance.mode === 'dark'
    if (isDark) {
      return {
        isDark: true,
        accent: '#f08249',
        accentSoftTop: 'rgba(240, 130, 73, 0.28)',
        accentSoftBottom: 'rgba(240, 130, 73, 0.01)',
        ok: '#34d399',
        okSoftTop: 'rgba(52, 211, 153, 0.22)',
        okSoftBottom: 'rgba(52, 211, 153, 0.01)',
        danger: '#fb7185',
        dangerSoftTop: 'rgba(251, 113, 133, 0.18)',
        dangerSoftBottom: 'rgba(251, 113, 133, 0.01)',
        info: '#60a5fa',
        infoSoftTop: 'rgba(96, 165, 250, 0.22)',
        infoSoftBottom: 'rgba(96, 165, 250, 0.01)',
        ink: '#f4f3ef',
        secondary: '#aba9a2',
        muted: '#7b7972',
        axisLine: 'rgba(255, 255, 255, 0.12)',
        splitLine: 'rgba(255, 255, 255, 0.06)',
        surface: '#121216',
        tooltipBg: 'rgba(23, 23, 28, 0.96)',
        tooltipBorder: 'rgba(255, 255, 255, 0.14)',
        tooltipText: '#f4f3ef',
      }
    }
    return {
      isDark: false,
      accent: '#c85a17',
      accentSoftTop: 'rgba(200, 90, 23, 0.20)',
      accentSoftBottom: 'rgba(200, 90, 23, 0.01)',
      ok: '#0f766e',
      okSoftTop: 'rgba(15, 118, 110, 0.16)',
      okSoftBottom: 'rgba(15, 118, 110, 0.01)',
      danger: '#be123c',
      dangerSoftTop: 'rgba(190, 18, 60, 0.12)',
      dangerSoftBottom: 'rgba(190, 18, 60, 0.01)',
      info: '#1d4ed8',
      infoSoftTop: 'rgba(29, 78, 216, 0.15)',
      infoSoftBottom: 'rgba(29, 78, 216, 0.01)',
      ink: '#141413',
      secondary: '#54524d',
      muted: '#7c7972',
      axisLine: 'rgba(20, 20, 19, 0.12)',
      splitLine: 'rgba(20, 20, 19, 0.06)',
      surface: '#ffffff',
      tooltipBg: 'rgba(20, 20, 19, 0.94)',
      tooltipBorder: 'rgba(255, 255, 255, 0.12)',
      tooltipText: '#f4f3ef',
    }
  })
}
