// 与 electron/desktop-release.cjs 同一套规则。网站不能直接 import 那个 CJS 文件（Vite 开发服务解析不了具名导出）。
// 改规则时两处一起改，并跑 npm run test:desktop-release。

export const DESKTOP_WINDOWS_MANIFEST_PATH = '/releases/desktop-windows.json'
export const DESKTOP_WINDOWS_MANIFEST_URL = 'https://example.com/releases/desktop-windows.json'

const RELEASE_DIR = '/releases/windows/'
const PUBLIC_HOSTS = new Set(['example.com', 'www.example.com'])
const VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

export interface DesktopDownloadView {
  state: 'pending' | 'ready'
  version: string
  downloadUrl: string
  notes: string
}

export interface WindowsUpdateDecision {
  remind: boolean
  reason: string
  version: string
  downloadUrl: string
  notes: string
}

interface ReleaseRecord {
  platform?: unknown
  placeholder?: unknown
  available?: unknown
  version?: unknown
  downloadUrl?: unknown
  notes?: unknown
}

function isRecord(raw: unknown): raw is ReleaseRecord {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw)
}

function parseVersion(value: unknown): number[] | null {
  if (typeof value !== 'string' || !VERSION_RE.test(value)) return null
  return value.split('.').map((part) => Number(part))
}

export function compareVersions(left: string, right: string): -1 | 0 | 1 | null {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return null
  for (let index = 0; index < 3; index += 1) {
    if (a[index]! > b[index]!) return 1
    if (a[index]! < b[index]!) return -1
  }
  return 0
}

function cleanNotes(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

function normalizeDownloadUrl(value: unknown, manifestUrl: string): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  let base: URL
  let url: URL
  try {
    base = new URL(manifestUrl)
    url = new URL(value.trim(), base)
  } catch {
    return ''
  }
  if (url.username || url.password || url.search || url.hash) return ''
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.protocol === 'https:') {
    if (url.port && url.port !== '443') return ''
  } else if (!(url.protocol === 'http:' && base.protocol === 'http:' && url.origin === base.origin)) {
    return ''
  }
  const host = url.hostname.toLowerCase()
  if (!loopback && !PUBLIC_HOSTS.has(host) && host !== base.hostname.toLowerCase()) return ''
  if (!url.pathname.startsWith(RELEASE_DIR)) return ''
  const name = url.pathname.slice(RELEASE_DIR.length)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) return ''
  return url.toString()
}

function pendingView(): DesktopDownloadView {
  return { state: 'pending', version: '', downloadUrl: '', notes: '' }
}

function readRelease(raw: unknown, manifestUrl?: string) {
  if (!isRecord(raw)) return null
  if (raw.platform !== 'windows') return null
  if (raw.placeholder === true || raw.available !== true) return null
  if (typeof raw.version !== 'string' || !parseVersion(raw.version)) return null
  const downloadUrl = normalizeDownloadUrl(raw.downloadUrl, manifestUrl || DESKTOP_WINDOWS_MANIFEST_URL)
  if (!downloadUrl) return null
  return { version: raw.version, downloadUrl, notes: cleanNotes(raw.notes) }
}

export function desktopDownloadView(raw: unknown, options?: { manifestUrl?: string }): DesktopDownloadView {
  const release = readRelease(raw, options?.manifestUrl)
  if (!release) return pendingView()
  return { state: 'ready', version: release.version, downloadUrl: release.downloadUrl, notes: release.notes }
}

export function shouldRemindWindowsUpdate(input: {
  platform: string
  installedVersion: string
  manifest: unknown
  manifestUrl?: string
  dismissedVersion?: string
}): WindowsUpdateDecision {
  const unpublished: WindowsUpdateDecision = { remind: false, reason: 'unpublished', version: '', downloadUrl: '', notes: '' }
  if (input.platform !== 'win32') return { ...unpublished, reason: 'platform' }
  const view = desktopDownloadView(input.manifest, { manifestUrl: input.manifestUrl })
  if (view.state !== 'ready') return unpublished
  const compared = compareVersions(view.version, input.installedVersion)
  const base: WindowsUpdateDecision = { remind: false, reason: 'unpublished', version: view.version, downloadUrl: view.downloadUrl, notes: view.notes }
  if (compared === null) return { ...base, reason: 'version' }
  if (compared <= 0) return { ...base, reason: 'current' }
  if (input.dismissedVersion && input.dismissedVersion === view.version) return { ...base, reason: 'dismissed' }
  return { ...base, remind: true, reason: 'newer' }
}
