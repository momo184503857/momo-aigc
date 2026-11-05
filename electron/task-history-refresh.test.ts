import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { createHistoryRefresher, onImportedHistory } from './renderer/taskHistoryRefresh'
import type { CloudMigrationState } from './renderer/bridge'
import { transformDesktopTaskUi } from './task-ui-transform'

test('refresh waits out a stale in-flight cached request before reading imported history', async () => {
  let finishOld!: () => void, calls = 0, loaded = false
  const old = new Promise<void>(resolve => { finishOld = resolve })
  const refresh = createHistoryRefresher(async () => {
    calls++
    if (calls === 1) await old
    else loaded = true
  }, () => !loaded)
  const pending = refresh()
  assert.equal(calls, 1); assert.equal(loaded, false)
  finishOld(); await pending
  assert.equal(calls, 2); assert.equal(loaded, true)
})

test('an import completing during a refresh queues a further read instead of losing its update', async () => {
  let finish!: () => void, calls = 0
  const first = new Promise<void>(resolve => { finish = resolve })
  const refresh = createHistoryRefresher(async () => { if (++calls === 1) await first }, () => false)
  const pending = refresh()
  assert.equal(refresh(), pending)
  finish(); await pending
  assert.equal(calls, 2)
  await refresh(); assert.equal(calls, 3)
})

test('native completion refreshes both mounted views and clears caches only for the current account with new history', () => {
  const values = new Map<string, string>([
    ['auth_token', 'e30.' + Buffer.from(JSON.stringify({ userId: 7 })).toString('base64url') + '.fixture'],
    ['momo_task_list_cache_v1:panel:7', 'old panel'], ['momo_task_list_cache_v1:results:7', 'old assets'], ['unrelated', 'keep'],
  ])
  let native!: (value: { owner: string; state: CloudMigrationState }) => void, subscriptions = 0, disconnected = 0
  const previousWindow = globalThis.window, previousStorage = globalThis.localStorage
  Object.assign(globalThis, { localStorage: { get length() { return values.size }, key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null, removeItem: (key: string) => values.delete(key) },
  window: { easyaiDesktop: { initialSettings: {}, onCloudMigrationFinished: (callback: typeof native) => {
    subscriptions++; native = callback; return () => { disconnected++ }
  } } } })
  let panel = 0, assets = 0
  const offPanel = onImportedHistory(() => { panel++ }), offAssets = onImportedHistory(() => { assets++ })
  try {
    const state = { status: 'completed', generations: { added: 1 } } as CloudMigrationState
    native({ owner: '8', state }); assert.equal(panel, 0); assert.equal(values.size, 4)
    native({ owner: '7', state: { ...state, status: 'importing' } }); assert.equal(panel, 0)
    native({ owner: '7', state }); assert.equal(panel, 1); assert.equal(assets, 1)
    assert.equal(values.size, 2); assert.equal(values.get('unrelated'), 'keep'); assert.equal(subscriptions, 1)
    native({ owner: '7', state: { ...state, generations: { added: 0, skipped: 1, failed: 0 } } }); assert.equal(panel, 1)
    offAssets(); native({ owner: '7', state: { ...state, status: 'cancelled' } })
    assert.equal(panel, 2); assert.equal(assets, 1)
  } finally {
    offPanel(); offAssets()
    Object.assign(globalThis, { window: previousWindow, localStorage: previousStorage })
  }
  assert.equal(disconnected, 1)
})

test('desktop task views compile with a refresh button and a KeepAlive history subscriber; web sources remain untouched', () => {
  for (const relative of ['src/components/TaskPanel.vue', 'src/views/results/ResultsPage.vue']) {
    const file = path.resolve(relative), original = fs.readFileSync(file, 'utf8')
    const source = transformDesktopTaskUi(original, file.replaceAll('\\', '/'))!
    assert.notEqual(source, original)
    const { descriptor, errors } = parse(source, { filename: file })
    assert.deepEqual(errors, [])
    const script = compileScript(descriptor, { id: 'desktop-refresh-test' })
    const compiled = compileTemplate({ source: descriptor.template!.content, filename: file, id: 'desktop-refresh-test',
      compilerOptions: { bindingMetadata: script.bindings } })
    assert.deepEqual(compiled.errors, [])
    if (relative.includes('TaskPanel')) {
      assert.match(source, /aria-label="刷新任务记录"/); assert.match(source, /@click="tm.refreshHistory\(\)"/)
    } else {
      assert.match(source, /DesktopHistoryRefresh @refresh="refreshImportedResults"/)
      assert.match(source, /if \(request !== desktopResultsRequest\) return/)
    }
    assert.equal(fs.readFileSync(file, 'utf8'), original)
  }
  assert.equal(transformDesktopTaskUi('web source', '/src/views/home/HomePage.vue'), null)
})
