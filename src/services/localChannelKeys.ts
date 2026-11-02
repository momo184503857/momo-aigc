/**
 * 用户 API Key 只放在本机 localStorage。
 * 不要把返回值写进日志、请求体或任何发往本服务器的调用。
 */
import { BYOK_KEYS_EVENT } from '@/services/userFacingChannels'

const STORAGE_KEY = 'momo.byok.v1'

function notifyKeysChanged() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(BYOK_KEYS_EVENT))
}

interface StoredKey {
  apiKey: string
  updatedAt: string
}

function readAll(): Record<string, StoredKey> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, StoredKey>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(map: Record<string, StoredKey>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
}

export function getLocalKey(keyRef: string): string | null {
  const value = readAll()[keyRef]?.apiKey
  return value && value.trim() ? value.trim() : null
}

export function hasLocalKey(keyRef: string): boolean {
  return !!getLocalKey(keyRef)
}

export function setLocalKey(keyRef: string, apiKey: string) {
  const trimmed = apiKey.trim()
  if (!trimmed) {
    clearLocalKey(keyRef)
    return
  }
  const map = readAll()
  map[keyRef] = { apiKey: trimmed, updatedAt: new Date().toISOString() }
  writeAll(map)
  notifyKeysChanged()
}

export function clearLocalKey(keyRef: string) {
  const map = readAll()
  delete map[keyRef]
  writeAll(map)
  notifyKeysChanged()
}

export function maskLocalKey(keyRef: string): string {
  const value = getLocalKey(keyRef)
  if (!value) return ''
  if (value.length <= 8) return '已保存'
  return `${value.slice(0, 3)}…${value.slice(-4)}`
}
