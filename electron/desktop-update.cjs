'use strict'

// 已安装的 Windows 壳对照公开清单。只有打包后的 win32 进程会提醒。
// 同一版本点过「下载」或「稍后」后不再弹。不下载安装包到本地，只打开链接。

const fs = require('node:fs')
const path = require('node:path')
const { shouldRemindWindowsUpdate } = require('./desktop-release.cjs')

function freshManifestUrl(manifestUrl) {
  const url = new URL(manifestUrl)
  url.searchParams.set('t', String(Date.now()))
  return url.toString()
}

function readDismissedVersion(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return typeof parsed.version === 'string' ? parsed.version : ''
  } catch {
    return ''
  }
}

function writeDismissedVersion(file, version) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ version }))
  fs.renameSync(temporary, file)
}

async function fetchManifest(manifestUrl, fetchImpl) {
  const response = await fetchImpl(freshManifestUrl(manifestUrl), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  })
  if (!response || response.ok !== true) return null
  return response.json()
}

function reminderGate({ platform, packaged, updateEnv }) {
  if (platform !== 'win32') return 'platform'
  if (updateEnv === '0') return 'disabled'
  if (updateEnv !== '1' && !packaged) return 'unpackaged'
  return ''
}

async function runWindowsDesktopUpdateReminder({
  platform,
  packaged,
  updateEnv,
  installedVersion,
  manifestUrl,
  dismissedFile,
  fetchImpl,
  showDialog,
  openExternal,
}) {
  const blocked = reminderGate({ platform, packaged, updateEnv })
  if (blocked) return { remind: false, reason: blocked, version: '', downloadUrl: '', notes: '' }
  let manifest = null
  try {
    manifest = await fetchManifest(manifestUrl, fetchImpl)
  } catch {
    return { remind: false, reason: 'fetch', version: '', downloadUrl: '', notes: '' }
  }
  const decision = shouldRemindWindowsUpdate({
    platform,
    installedVersion,
    manifest,
    manifestUrl,
    dismissedVersion: readDismissedVersion(dismissedFile),
  })
  if (!decision.remind) return decision
  const choice = await showDialog({
    version: decision.version,
    notes: decision.notes,
    downloadUrl: decision.downloadUrl,
  })
  if (choice === 'download') await openExternal(decision.downloadUrl)
  writeDismissedVersion(dismissedFile, decision.version)
  return { ...decision, choice: choice === 'download' ? 'download' : 'later' }
}

module.exports = {
  freshManifestUrl,
  readDismissedVersion,
  writeDismissedVersion,
  reminderGate,
  runWindowsDesktopUpdateReminder,
}
