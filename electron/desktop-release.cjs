'use strict'

// Windows 安装包的公开版本清单。壳用这份 CJS；网站用 src/services/desktopRelease.ts，规则必须一致。
// 改这里时同步那份 TypeScript，并跑 npm run test:desktop-release。
// 不自动下载、不安装。清单无效或尚未发布时，调用方应显示「即将提供」或不提醒。

const DESKTOP_WINDOWS_MANIFEST_PATH = '/releases/desktop-windows.json'
const DESKTOP_WINDOWS_MANIFEST_URL = 'https://example.com/releases/desktop-windows.json'
const RELEASE_DIR = '/releases/windows/'
const PUBLIC_HOSTS = new Set(['example.com', 'www.example.com'])
const VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

function parseVersion(value) {
  if (typeof value !== 'string' || !VERSION_RE.test(value)) return null
  return value.split('.').map((part) => Number(part))
}

function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return null
  for (let index = 0; index < 3; index += 1) {
    if (a[index] > b[index]) return 1
    if (a[index] < b[index]) return -1
  }
  return 0
}

function cleanNotes(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

function normalizeDownloadUrl(value, manifestUrl) {
  if (typeof value !== 'string' || !value.trim()) return ''
  let base
  let url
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

function pendingView() {
  return { state: 'pending', version: '', downloadUrl: '', notes: '' }
}

function readRelease(raw, options = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.platform !== 'windows') return null
  if (raw.placeholder === true || raw.available !== true) return null
  if (!parseVersion(raw.version)) return null
  const downloadUrl = normalizeDownloadUrl(raw.downloadUrl, options.manifestUrl || DESKTOP_WINDOWS_MANIFEST_URL)
  if (!downloadUrl) return null
  return { version: raw.version, downloadUrl, notes: cleanNotes(raw.notes) }
}

function desktopDownloadView(raw, options) {
  const release = readRelease(raw, options)
  if (!release) return pendingView()
  return { state: 'ready', version: release.version, downloadUrl: release.downloadUrl, notes: release.notes }
}

function shouldRemindWindowsUpdate({ platform, installedVersion, manifest, manifestUrl, dismissedVersion }) {
  const unpublished = { remind: false, reason: 'unpublished', version: '', downloadUrl: '', notes: '' }
  if (platform !== 'win32') return { ...unpublished, reason: 'platform' }
  const view = desktopDownloadView(manifest, { manifestUrl })
  if (view.state !== 'ready') return unpublished
  const compared = compareVersions(view.version, installedVersion)
  const base = { remind: false, version: view.version, downloadUrl: view.downloadUrl, notes: view.notes }
  if (compared === null) return { ...base, reason: 'version' }
  if (compared <= 0) return { ...base, reason: 'current' }
  if (dismissedVersion && dismissedVersion === view.version) return { ...base, reason: 'dismissed' }
  return { ...base, remind: true, reason: 'newer' }
}

module.exports = {
  DESKTOP_WINDOWS_MANIFEST_PATH,
  DESKTOP_WINDOWS_MANIFEST_URL,
  compareVersions,
  desktopDownloadView,
  shouldRemindWindowsUpdate,
}
