/** 表格批量生图打包下载：文件名去重，以及 zip 内保留原图字节（缓存 / 代理，不转码）。 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import JSZip from 'jszip'
import { allocateZipEntryName, downloadItemsAsZip } from '../src/utils/imageZip.ts'
import { downloadUrl, fetchOriginalImage } from '../src/utils/download.ts'

const OSS = 'https://demo-bucket.oss-cn-hangzhou.aliyuncs.com/results/a.png'
const OSS_SIGN = `${OSS}?x-oss-signature=fixture-signature-value`
const TOKEN = 'fixture-auth-token'

interface SavedFile {
  filename: string
  blob: Blob
}

function installBrowser(saved: SavedFile[]) {
  const blobs = new Map<string, Blob>()
  let seq = 0
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (key === 'auth_token' ? TOKEN : null),
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { href: 'http://127.0.0.1:5273/' },
      open: () => null,
    },
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body: { appendChild() {}, removeChild() {} },
      createElement() {
        const el = {
          href: '',
          download: '',
          click() {
            const blob = blobs.get(el.href)
            if (blob) saved.push({ filename: el.download, blob })
          },
        }
        return el
      },
    },
  })
  URL.createObjectURL = (blob: Blob) => {
    const id = `blob:fixture-${++seq}`
    blobs.set(id, blob)
    return id
  }
  URL.revokeObjectURL = () => {}
}

describe('spreadsheet zip download', { concurrency: 1 }, () => {
test('zip entry names follow the spreadsheet column and dedupe', () => {
  const used = new Set<string>()
  assert.equal(allocateZipEntryName('示例_01', 'image/png', used), '示例_01.png')
  assert.equal(allocateZipEntryName('示例_01', 'image/png', used), '示例_01_2.png')
  assert.equal(allocateZipEntryName('示例_01', 'image/jpeg', used), '示例_01.jpg')
  assert.equal(allocateZipEntryName('示例_01', 'image/png', used), '示例_01_3.png')
  assert.equal(allocateZipEntryName('封面.jpg', 'image/png', used), '封面.jpg')
  assert.equal(allocateZipEntryName('封面.JPG', 'image/jpeg', used), '封面_2.JPG')
  assert.equal(allocateZipEntryName('a/b:c*?', 'image/webp', used), 'a_b_c__.webp')
  assert.equal(allocateZipEntryName('', 'image/gif', used), 'image.gif')
  assert.equal(allocateZipEntryName('   ', 'image/png', used), 'image.png')
  assert.equal(allocateZipEntryName('..', 'image/png', used), 'image_2.png')
})

test('zip stores original bytes from cache, then proxy, and skips urls that are not stored', async () => {
  const saved: SavedFile[] = []
  installBrowser(saved)
  const png = Uint8Array.from([137, 80, 78, 71, 1, 2, 3, 255])
  const jpeg = Uint8Array.from([255, 216, 255, 224, 9, 8, 7])
  const calls: { url: string; cache?: string; auth?: string }[] = []
  const logs: string[] = []
  const originalLog = console.log
  console.log = (...args: unknown[]) => {
    logs.push(args.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(' '))
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    calls.push({ url, cache: init?.cache, auth: headers.get('Authorization') ?? undefined })
    if (url === OSS) {
      return new Response(png, { status: 200, headers: { 'content-type': 'image/png', 'X-Cache': 'HIT' } })
    }
    if (url === OSS_SIGN) return new Response('miss', { status: 404 })
    if (url === '/api/proxy/image') {
      const body = JSON.parse(String(init?.body))
      assert.equal(body.url, OSS_SIGN)
      assert.equal(init?.method, 'POST')
      return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } })
    }
    return new Response('no', { status: 500 })
  }) as typeof fetch

  try {
    const count = await downloadItemsAsZip([
      { url: OSS, filename: '示例_01' },
      { url: OSS_SIGN, filename: '示例_01' },
      { url: 'https://example.com/not-stored.png', filename: '外来图' },
      { url: OSS, filename: '示例_01' },
    ], '表格批量生图_2026-11-10')

    assert.equal(count, 3)
    assert.equal(saved.length, 1)
    assert.equal(saved[0].filename, '表格批量生图_2026-11-10.zip')
    assert.equal(calls.some((call) => call.url === 'https://example.com/not-stored.png'), false)
    assert.equal(calls.filter((call) => call.url === OSS).every((call) => call.cache === 'force-cache'), true)
    const proxy = calls.find((call) => call.url === '/api/proxy/image')
    assert.ok(proxy)
    assert.equal(proxy.auth, `Bearer ${TOKEN}`)

    const packed = await JSZip.loadAsync(await saved[0].blob.arrayBuffer())
    const names = Object.keys(packed.files).sort()
    assert.deepEqual(names, ['示例_01.jpg', '示例_01.png', '示例_01_2.png'])
    assert.deepEqual(Array.from(await packed.file('示例_01.png')!.async('uint8array')), Array.from(png))
    assert.deepEqual(Array.from(await packed.file('示例_01_2.png')!.async('uint8array')), Array.from(png))
    assert.deepEqual(Array.from(await packed.file('示例_01.jpg')!.async('uint8array')), Array.from(jpeg))

    const dumped = logs.join('\n')
    assert.equal(dumped.includes(TOKEN), false)
    assert.equal(dumped.includes('fixture-signature-value'), false)
  } finally {
    console.log = originalLog
  }
})

test('nothing downloadable does not save a zip', async () => {
  const saved: SavedFile[] = []
  installBrowser(saved)
  globalThis.fetch = (async () => new Response('no', { status: 500 })) as typeof fetch
  const count = await downloadItemsAsZip([
    { url: 'https://cdn.example.com/a.png', filename: 'a' },
  ], '空.zip')
  assert.equal(count, 0)
  assert.equal(saved.length, 0)
})

test('single-file download still uses cache bytes and rejects urls that are not stored', async () => {
  const saved: SavedFile[] = []
  installBrowser(saved)
  const png = Uint8Array.from([1, 2, 3, 4])
  let proxyCalls = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/proxy/image') proxyCalls++
    assert.equal(init?.cache, 'force-cache')
    return new Response(png, { status: 200, headers: { 'content-type': 'image/png', 'X-Cache': 'HIT' } })
  }) as typeof fetch

  await assert.rejects(() => downloadUrl('https://example.com/pending.png', 'pending'), /尚未转存完成/)
  assert.equal(saved.length, 0)

  await downloadUrl(OSS, '直接下载')
  assert.equal(proxyCalls, 0)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].filename, '直接下载')
  assert.deepEqual(Array.from(new Uint8Array(await saved[0].blob.arrayBuffer())), Array.from(png))
  assert.equal(await fetchOriginalImage('https://example.com/pending.png'), null)
})
})
