'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  DESKTOP_WINDOWS_MANIFEST_PATH,
  DESKTOP_WINDOWS_MANIFEST_URL,
  compareVersions,
  desktopDownloadView,
  shouldRemindWindowsUpdate,
} = require('./desktop-release.cjs')
const {
  readDismissedVersion,
  reminderGate,
  runWindowsDesktopUpdateReminder,
} = require('./desktop-update.cjs')

const readyManifest = {
  platform: 'windows',
  available: true,
  version: '1.2.0',
  downloadUrl: 'https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe',
  notes: '修复启动',
  publishedAt: '2026-11-03T00:00:00.000Z',
}

test('version compare is numeric', () => {
  assert.equal(compareVersions('1.0.10', '1.0.9'), 1)
  assert.equal(compareVersions('1.2.0', '1.10.0'), -1)
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
  assert.equal(compareVersions('1.0', '1.0.0'), null)
  assert.equal(compareVersions('01.0.0', '1.0.0'), null)
})

test('unpublished, placeholder, and bad urls stay pending', () => {
  const pending = { state: 'pending', version: '', downloadUrl: '', notes: '' }
  assert.deepEqual(desktopDownloadView(null), pending)
  assert.deepEqual(desktopDownloadView({ platform: 'windows', available: false, version: '1.0.0', downloadUrl: '' }), pending)
  assert.deepEqual(desktopDownloadView({
    ...readyManifest,
    placeholder: true,
    available: true,
    version: '9.0.0',
  }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, downloadUrl: 'https://evil.example/releases/windows/EasyAI-Setup-1.2.0.exe' }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, downloadUrl: 'javascript:alert(1)' }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, downloadUrl: 'https://example.com/releases/windows/../secret.exe' }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, downloadUrl: 'https://example.com/api/secret' }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, version: '1.2' }), pending)
  assert.deepEqual(desktopDownloadView({ ...readyManifest, platform: 'mac' }), pending)
})

test('ready manifest exposes the public installer url and a short note', () => {
  assert.deepEqual(desktopDownloadView(readyManifest), {
    state: 'ready',
    version: '1.2.0',
    downloadUrl: 'https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe',
    notes: '修复启动',
  })
  assert.equal(
    desktopDownloadView({ ...readyManifest, downloadUrl: '/releases/windows/EasyAI-Setup-1.2.0.exe' }).downloadUrl,
    'https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe',
  )
  const longNote = desktopDownloadView({ ...readyManifest, notes: `${'注'.repeat(200)}<script>` })
  assert.equal(longNote.notes.length, 80)
  assert.equal(longNote.notes.includes('<'), false)
})

test('reminder is windows-only and once per newer version', () => {
  const remind = (extra = {}) => shouldRemindWindowsUpdate({
    platform: 'win32',
    installedVersion: '1.0.0',
    manifest: readyManifest,
    dismissedVersion: '',
    ...extra,
  })
  assert.equal(remind().remind, true)
  assert.equal(remind().reason, 'newer')
  assert.equal(remind({ platform: 'linux' }).reason, 'platform')
  assert.equal(remind({ installedVersion: '1.2.0' }).reason, 'current')
  assert.equal(remind({ installedVersion: '1.3.0' }).reason, 'current')
  assert.equal(remind({ dismissedVersion: '1.2.0' }).reason, 'dismissed')
  assert.equal(remind({ manifest: { ...readyManifest, available: false } }).reason, 'unpublished')
  assert.equal(DESKTOP_WINDOWS_MANIFEST_PATH, '/releases/desktop-windows.json')
  assert.equal(DESKTOP_WINDOWS_MANIFEST_URL, 'https://example.com/releases/desktop-windows.json')
})

test('repo placeholder is not a download and not an update', () => {
  const file = path.join(__dirname, '..', 'public', 'releases', 'desktop-windows.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(manifest.placeholder, true)
  assert.equal(manifest.available, false)
  assert.equal(manifest.platform, 'windows')
  assert.equal(desktopDownloadView(manifest).state, 'pending')
  assert.equal(shouldRemindWindowsUpdate({
    platform: 'win32',
    installedVersion: '1.0.0',
    manifest,
  }).remind, false)
})

test('packaged shell includes the checker, and only a packaged Windows app reminds', () => {
  const pkg = require('./package.json')
  for (const name of ['main.cjs', 'preload.cjs', 'shell-server.cjs', 'desktop-release.cjs', 'desktop-update.cjs']) {
    assert.equal(pkg.build.files.includes(name), true, name)
  }
  assert.equal(reminderGate({ platform: 'linux', packaged: true, updateEnv: undefined }), 'platform')
  assert.equal(reminderGate({ platform: 'win32', packaged: false, updateEnv: undefined }), 'unpackaged')
  assert.equal(reminderGate({ platform: 'win32', packaged: true, updateEnv: '0' }), 'disabled')
  assert.equal(reminderGate({ platform: 'win32', packaged: false, updateEnv: '1' }), '')
  assert.equal(reminderGate({ platform: 'win32', packaged: true, updateEnv: undefined }), '')
})

test('dialog opens the installer once, and a failed open does not dismiss', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-update-'))
  const dismissedFile = path.join(dir, 'windows-update-dismissed.json')
  const calls = []
  const run = (openExternal) => runWindowsDesktopUpdateReminder({
    platform: 'win32',
    packaged: true,
    installedVersion: '1.0.0',
    manifestUrl: 'https://example.com/releases/desktop-windows.json',
    dismissedFile,
    fetchImpl: async (url) => {
      calls.push(url)
      return { ok: true, json: async () => readyManifest }
    },
    showDialog: async () => 'download',
    openExternal,
  })

  const opened = []
  const first = await run(async (url) => { opened.push(url) })
  assert.equal(first.choice, 'download')
  assert.deepEqual(opened, ['https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe'])
  assert.equal(readDismissedVersion(dismissedFile), '1.2.0')
  assert.match(calls[0], /^https:\/\/easyai\.center\/releases\/desktop-windows\.json\?t=\d+$/)

  calls.length = 0
  const second = await run(async () => { throw new Error('should not open again') })
  assert.equal(second.reason, 'dismissed')
  assert.equal(second.remind, false)

  fs.rmSync(dismissedFile)
  await assert.rejects(run(async () => { throw new Error('browser failed') }), /browser failed/)
  assert.equal(readDismissedVersion(dismissedFile), '')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('later dismisses without opening, and fetch failures stay quiet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easyai-update-'))
  const dismissedFile = path.join(dir, 'nested', 'windows-update-dismissed.json')
  const opened = []
  const later = await runWindowsDesktopUpdateReminder({
    platform: 'win32',
    packaged: true,
    installedVersion: '1.0.0',
    manifestUrl: 'https://example.com/releases/desktop-windows.json',
    dismissedFile,
    fetchImpl: async () => ({ ok: true, json: async () => readyManifest }),
    showDialog: async () => 'later',
    openExternal: async (url) => { opened.push(url) },
  })
  assert.equal(later.choice, 'later')
  assert.deepEqual(opened, [])
  assert.equal(readDismissedVersion(dismissedFile), '1.2.0')

  const missing = await runWindowsDesktopUpdateReminder({
    platform: 'win32',
    packaged: true,
    installedVersion: '1.0.0',
    manifestUrl: 'https://example.com/releases/desktop-windows.json',
    dismissedFile,
    fetchImpl: async () => ({ ok: false, json: async () => readyManifest }),
    showDialog: async () => { throw new Error('should not dialog') },
    openExternal: async () => { throw new Error('should not open') },
  })
  assert.equal(missing.reason, 'unpublished')

  const offline = await runWindowsDesktopUpdateReminder({
    platform: 'linux',
    packaged: true,
    installedVersion: '1.0.0',
    manifestUrl: 'https://example.com/releases/desktop-windows.json',
    dismissedFile,
    fetchImpl: async () => { throw new Error('offline') },
    showDialog: async () => 'download',
    openExternal: async () => {},
  })
  assert.equal(offline.reason, 'platform')
  fs.rmSync(dir, { recursive: true, force: true })
})
