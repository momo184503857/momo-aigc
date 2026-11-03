/** 网站 TypeScript 与 Electron CJS 必须对同一份清单得出同一结果。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  DESKTOP_WINDOWS_MANIFEST_PATH,
  compareVersions,
  desktopDownloadView,
  shouldRemindWindowsUpdate,
} from '../src/services/desktopRelease.ts'

const require = createRequire(import.meta.url)
const shell = require('../electron/desktop-release.cjs') as {
  compareVersions: typeof compareVersions
  desktopDownloadView: typeof desktopDownloadView
  shouldRemindWindowsUpdate: typeof shouldRemindWindowsUpdate
}

const ready = {
  platform: 'windows',
  available: true,
  version: '1.2.0',
  downloadUrl: 'https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe',
  notes: '修复启动',
}

const manifests = [
  null,
  ready,
  { ...ready, downloadUrl: '/releases/windows/EasyAI-Setup-1.2.0.exe' },
  { ...ready, placeholder: true, version: '9.0.0' },
  { ...ready, available: false },
  { ...ready, downloadUrl: 'https://evil.example/releases/windows/EasyAI-Setup-1.2.0.exe' },
  { ...ready, downloadUrl: 'https://example.com/releases/windows/../secret.exe' },
  { ...ready, downloadUrl: 'javascript:alert(1)' },
  { ...ready, notes: `${'注'.repeat(200)}<script>` },
  { ...ready, version: '1.2' },
  { ...ready, platform: 'mac' },
]

test('website and shell parse the same manifests', () => {
  assert.equal(DESKTOP_WINDOWS_MANIFEST_PATH, '/releases/desktop-windows.json')
  assert.equal(compareVersions('1.0.10', '1.0.9'), 1)
  assert.equal(compareVersions('1.0.10', '1.0.9'), shell.compareVersions('1.0.10', '1.0.9'))
  assert.equal(compareVersions('1.2.0', '1.10.0'), shell.compareVersions('1.2.0', '1.10.0'))
  for (const manifest of manifests) {
    assert.deepEqual(desktopDownloadView(manifest), shell.desktopDownloadView(manifest))
  }
  assert.equal(desktopDownloadView(ready).state, 'ready')
  assert.equal(desktopDownloadView(ready).downloadUrl, 'https://example.com/releases/windows/EasyAI-Setup-1.2.0.exe')
  const decisions = [
    { platform: 'win32', installedVersion: '1.0.0', manifest: ready, dismissedVersion: '' },
    { platform: 'linux', installedVersion: '1.0.0', manifest: ready, dismissedVersion: '' },
    { platform: 'win32', installedVersion: '1.2.0', manifest: ready, dismissedVersion: '' },
    { platform: 'win32', installedVersion: '1.0.0', manifest: ready, dismissedVersion: '1.2.0' },
    { platform: 'win32', installedVersion: '1.0.0', manifest: { ...ready, available: false }, dismissedVersion: '' },
  ]
  for (const decision of decisions) {
    assert.deepEqual(shouldRemindWindowsUpdate(decision), shell.shouldRemindWindowsUpdate(decision))
  }
  assert.equal(shouldRemindWindowsUpdate(decisions[0]!).remind, true)
  assert.equal(shouldRemindWindowsUpdate(decisions[1]!).remind, false)
})

test('checked-in manifest is an explicit unpublished sample', () => {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'releases', 'desktop-windows.json')
  const sample = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(sample.platform, 'windows')
  assert.equal(sample.placeholder, true)
  assert.equal(sample.available, false)
  assert.equal(typeof sample.version, 'string')
  assert.equal(typeof sample.downloadUrl, 'string')
  assert.equal(desktopDownloadView(sample).state, 'pending')
  assert.equal(shell.desktopDownloadView(sample).state, 'pending')
})
