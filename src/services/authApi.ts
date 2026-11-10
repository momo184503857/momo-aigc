import http from './http'
import type { ThemeAccent } from '@/types/appearance'
import type { GenerationCallMode, GenerationPrefs } from '@/services/generationCallModeState'

export interface UserInfo {
  id: number
  username: string
  email?: string
  nickname?: string
  role: string
  points: number
  image_enabled?: boolean
  video_enabled?: boolean
  theme_color?: ThemeAccent
  generation_call_mode?: GenerationCallMode
  server_key_refs?: string[]
  server_key_hints?: Record<string, string>
  relay_tasks_holding_key?: number
}

export interface LoginResponse {
  token: string
  user: UserInfo
}

export type CodePurpose = 'register' | 'login' | 'reset_password'

export const authApi = {
  login(account: string, password: string) {
    return http.post<{ success: boolean; data: LoginResponse }>('/auth/login', { account, password })
  },
  logout() {
    return http.post('/auth/logout')
  },
  me() {
    return http.get<{ success: boolean; data: UserInfo }>('/me')
  },
  sendCode(email: string, purpose: CodePurpose) {
    return http.post('/auth/send-code', { email, purpose })
  },
  register(email: string, code: string, password: string) {
    return http.post<{ success: boolean; data: LoginResponse }>('/auth/register', { email, code, password })
  },
  loginCode(email: string, code: string) {
    return http.post<{ success: boolean; data: LoginResponse }>('/auth/login-code', { email, code })
  },
  resetPassword(email: string, code: string, newPassword: string) {
    return http.post('/auth/reset-password', { email, code, new_password: newPassword })
  },
  updateProfile(nickname: string) {
    return http.put('/me/profile', { nickname })
  },
  updatePassword(oldPassword: string, newPassword: string) {
    return http.put('/me/password', { old_password: oldPassword, new_password: newPassword })
  },
  sendBindCode(email: string) {
    return http.post('/me/send-bind-code', { email })
  },
  bindEmail(email: string, code: string) {
    return http.put<{ success: boolean; data: { email: string } }>('/me/bind-email', { email, code })
  },
  updateAppearance(themeColor: ThemeAccent) {
    return http.put<{ success: boolean; data: { theme_color: ThemeAccent } }>('/me/appearance', { theme_color: themeColor })
  },
  updateGenerationMode(mode: GenerationCallMode) {
    return http.put<{ success: boolean; data: GenerationPrefs }>('/me/generation-mode', { mode })
  },
  saveRelayKey(providerId: number, apiKey: string) {
    return http.put<{ success: boolean; data: GenerationPrefs }>(`/me/relay-keys/${providerId}`, { apiKey })
  },
  deleteRelayKey(providerId: number) {
    return http.delete<{ success: boolean; data: GenerationPrefs }>(`/me/relay-keys/${providerId}`)
  },
  testRelayKey(providerId: number, apiKey?: string) {
    return http.post<{ success: boolean; data: { ok: boolean; message: string } }>(`/me/relay-keys/${providerId}/test`, apiKey ? { apiKey } : {})
  },
  relayBalance(providerId: number) {
    return http.get<{ success: boolean; data: { unlimited: boolean; remainCredits: number | null; usedCredits: number | null; creditsPerUsd: number | null } }>(`/me/relay-keys/${providerId}/balance`)
  },
}
