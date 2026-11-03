/** 行级余额回归：只使用内存 Key 与模拟上游，不请求真实服务。 */
import assert from 'node:assert/strict'
import { beforeEach, test, type TestContext } from 'node:test'
import { effectScope, nextTick, ref } from 'vue'

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
})

const { useToapisKeyBalances } = await import('../src/composables/useToapisKeyBalances')
const { setLocalKey, clearLocalKey } = await import('../src/services/localChannelKeys')
const { setGenerationPrefs } = await import('../src/services/generationCallModeState')
const { authApi } = await import('../src/services/authApi')
const { formatRmbFromCredits } = await import('../src/services/userFacingChannels')

beforeEach(() => {
  storage.clear()
  setGenerationPrefs(null)
})

function tracker(t: TestContext, count = 2) {
  const channels = ref(Array.from({ length: count }, (_, i) => ({ keyRef: `platform:${i + 1}`, baseUrl: `https://channel-${i + 1}.invalid` })))
  const scope = effectScope()
  const result = scope.run(() => useToapisKeyBalances(channels))!
  t.after(() => scope.stop())
  return { ...result, channels, scope }
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve))
const response = (credits: number | null, unlimited = false) => Response.json({ remain_credits: credits, used_credits: 0, unlimited_quota: unlimited })
function deferred() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}
const authorization = (init?: RequestInit) => new Headers(init?.headers).get('authorization')

test('each row uses its own Key and leaves unconfigured rows empty', async t => {
  setLocalKey('platform:1', 'fixture-first-key')
  setLocalKey('platform:2', 'fixture-second-key')
  storage.set('momo.byok.channel', 'platform:1')
  const calls: Array<{ url: string; key: string | null }> = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const key = authorization(init)
    calls.push({ url: String(url), key })
    return response(key === 'Bearer fixture-first-key' ? 100 : 200)
  })
  const { balances } = tracker(t, 3)
  await settle()
  assert.equal(calls.length, 2)
  assert.deepEqual(calls.map(call => call.url), ['https://channel-1.invalid/v1/balance', 'https://channel-2.invalid/v1/balance'])
  assert.equal(balances.value['platform:1'].balance?.remainCredits, 100)
  assert.equal(balances.value['platform:2'].balance?.remainCredits, 200)
  assert.equal(balances.value['platform:3'].status, 'empty')
})

test('replacing a Key prevents an older result from overwriting the new balance', async t => {
  setLocalKey('platform:1', 'fixture-old-key')
  const old = deferred(), current = deferred()
  t.mock.method(globalThis, 'fetch', (_url, init) => authorization(init) === 'Bearer fixture-old-key' ? old.promise : current.promise)
  const { balances } = tracker(t, 1)
  setLocalKey('platform:1', 'fixture-new-key')
  await nextTick()
  current.resolve(response(20))
  await settle()
  old.resolve(response(999))
  await settle()
  assert.equal(balances.value['platform:1'].balance?.remainCredits, 20)
})

test('deleting a Key clears its balance and ignores a pending response', async t => {
  setLocalKey('platform:1', 'fixture-delete-key')
  const pending = deferred()
  t.mock.method(globalThis, 'fetch', () => pending.promise)
  const { balances } = tracker(t, 1)
  clearLocalKey('platform:1')
  await nextTick()
  assert.equal(balances.value['platform:1'].status, 'empty')
  pending.resolve(response(999))
  await settle()
  assert.deepEqual(balances.value['platform:1'], { status: 'empty', balance: null })
})

test('relay mode queries each provider through the server and ignores client responses', async t => {
  setLocalKey('platform:1', 'fixture-client-key')
  const client = deferred()
  const fetchMock = t.mock.method(globalThis, 'fetch', () => client.promise)
  const providers: number[] = []
  t.mock.method(authApi, 'relayBalance', async providerId => {
    providers.push(providerId)
    return { data: { success: true, data: { unlimited: false, remainCredits: providerId * 1000, usedCredits: 0, creditsPerUsd: null } } }
  })
  const { balances } = tracker(t)
  setGenerationPrefs({ generation_call_mode: 'server_relay', server_key_refs: ['platform:1', 'platform:2'] })
  await settle()
  assert.deepEqual(providers, [1, 2])
  assert.equal(fetchMock.mock.callCount(), 1)
  assert.equal(balances.value['platform:1'].balance?.remainCredits, 1000)
  assert.equal(balances.value['platform:2'].balance?.remainCredits, 2000)
  client.resolve(response(999))
  await settle()
  assert.equal(balances.value['platform:1'].balance?.remainCredits, 1000)
})

test('errors are isolated per row and zero, unlimited, and missing balances stay distinct', async t => {
  for (let i = 1; i <= 4; i++) setLocalKey(`platform:${i}`, `fixture-state-${i}`)
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('channel-1.')) return Response.json({ error: { message: 'fixture failure' } }, { status: 500 })
    if (String(url).includes('channel-2.')) return response(0)
    if (String(url).includes('channel-3.')) return response(null, true)
    return response(null)
  })
  const { balances } = tracker(t, 4)
  await settle()
  assert.deepEqual(balances.value['platform:1'], { status: 'error', balance: null })
  assert.equal(balances.value['platform:2'].status, 'ready')
  assert.equal(formatRmbFromCredits(balances.value['platform:2'].balance!.remainCredits!), '¥0.00')
  assert.equal(balances.value['platform:3'].balance?.unlimited, true)
  assert.equal(balances.value['platform:4'].balance?.remainCredits, null)
})

test('refreshing one row leaves other rows intact and stops updating after disposal', async t => {
  setLocalKey('platform:1', 'fixture-refresh-first')
  setLocalKey('platform:2', 'fixture-refresh-second')
  const pending = deferred()
  let firstCalls = 0, secondCalls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (authorization(init) === 'Bearer fixture-refresh-second') { secondCalls++; return response(200) }
    firstCalls++
    return firstCalls === 1 ? response(100) : pending.promise
  })
  const { balances, refresh, scope } = tracker(t)
  await settle()
  const refreshPromise = refresh('platform:1')
  assert.equal(balances.value['platform:1'].status, 'loading')
  assert.equal(balances.value['platform:2'].balance?.remainCredits, 200)
  assert.equal(secondCalls, 1)
  scope.stop()
  pending.resolve(response(999))
  await refreshPromise
  assert.equal(balances.value['platform:1'].status, 'loading')
  assert.equal(firstCalls, 2)
})
