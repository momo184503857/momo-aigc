/**
 * 验证 FC 结果导入 Worker 鉴权与 SSRF 防护，以及服务端 OSS 直传兜底行为。
 * 不访问公网，不写入真实密钥。
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { handler, validateSourceUrl } from '../workers/oss-result-import-worker.mjs'
import { importResultToOss } from '../server/src/utils/oss.js'

const origEnv = { ...process.env }

function makeFcEvent(bodyObj: Record<string, unknown>, headers: Record<string, string> = {}) {
  return Buffer.from(JSON.stringify({
    version: 'v1',
    rawPath: '/',
    headers,
    body: JSON.stringify(bodyObj),
  }))
}

try {
  // 1. 未配置 OSS_RESULT_IMPORT_WORKER_SECRET 时必须 fail-closed（500）
  delete process.env.OSS_RESULT_IMPORT_WORKER_SECRET
  const noEnvRes = await handler(makeFcEvent({
    taskId: 't1',
    userId: 1,
    sourceUrl: 'https://example.com/a.png',
    targetObjectKey: 'results/1/a.png',
  }))
  assert.equal(noEnvRes.statusCode, 500, '未配置密钥时应返回 500 拒绝服务')

  // 2. 配置密钥后，无密钥 / 错误密钥返回 401
  process.env.OSS_RESULT_IMPORT_WORKER_SECRET = 'fixture-worker-secret-test-value'
  process.env.OSS_BUCKET = 'fixture-bucket'
  process.env.OSS_ENDPOINT = 'oss-cn-hangzhou.aliyuncs.com'
  process.env.OSS_ACCESS_KEY_ID = 'fixture-ak'
  process.env.OSS_ACCESS_KEY_SECRET = 'fixture-sk'

  const missingSecretRes = await handler(makeFcEvent({
    taskId: 't1',
    userId: 1,
    sourceUrl: 'https://example.com/a.png',
    targetObjectKey: 'results/1/a.png',
  }))
  assert.equal(missingSecretRes.statusCode, 401, '缺少密钥应返回 401')

  const wrongSecretRes = await handler(makeFcEvent({
    taskId: 't1',
    userId: 1,
    sourceUrl: 'https://example.com/a.png',
    targetObjectKey: 'results/1/a.png',
    workerSecret: 'wrong-secret',
  }, { 'X-Worker-Secret': 'wrong-secret' }))
  assert.equal(wrongSecretRes.statusCode, 401, '错误密钥应返回 401')

  // 3. 正确密钥但路径越权 / SSRF 目标被拦截返回 400
  const badPrefixRes = await handler(makeFcEvent({
    taskId: 't1',
    userId: 1,
    sourceUrl: 'https://example.com/a.png',
    targetObjectKey: 'results/2/stolen.png',
    workerSecret: 'fixture-worker-secret-test-value',
  }))
  assert.equal(badPrefixRes.statusCode, 400, '跨用户前缀应被拒绝')

  const traversalRes = await handler(makeFcEvent({
    taskId: 't1',
    userId: 1,
    sourceUrl: 'https://example.com/a.png',
    targetObjectKey: 'results/1/../2/a.png',
  }, { 'x-worker-secret': 'fixture-worker-secret-test-value' }))
  assert.equal(traversalRes.statusCode, 400, '路径穿越应被拒绝')

  for (const badUrl of [
    'http://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1:3000/api/internal/monitor/health',
    'http://10.0.0.1/secret',
    'http://localhost/test',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(() => validateSourceUrl(badUrl), /sourceUrl/, `SSRF 地址应被拒绝: ${badUrl}`)
  }

  // 4. 验证 server/src/utils/oss.ts 调用 Worker 时正确传递 X-Worker-Secret 与 workerSecret
  let seenHeader = ''
  let seenBodySecret = ''
  const workerSrv = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      seenHeader = String(req.headers['x-worker-secret'] || '')
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      seenBodySecret = String(body.workerSecret || '')
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        success: true,
        objectKey: body.targetObjectKey,
        publicUrl: `https://fixture-bucket.oss-cn-hangzhou.aliyuncs.com/${body.targetObjectKey}`,
        contentType: 'image/png',
        sizeBytes: 12,
      }))
    })
  })
  await new Promise<void>((resolve) => workerSrv.listen(0, '127.0.0.1', () => resolve()))
  const workerPort = (workerSrv.address() as { port: number }).port
  try {
    const res = await importResultToOss({
      userId: 7,
      taskId: 'tsk_1',
      sourceUrl: 'https://example.com/result.png',
      targetObjectKey: 'results/7/2026/12/a.png',
    }, {
      bucket: 'fixture-bucket',
      endpoint: 'oss-cn-hangzhou.aliyuncs.com',
      accessKeyId: 'fixture-ak',
      accessKeySecret: 'fixture-sk',
      resultImportWorkerUrl: `http://127.0.0.1:${workerPort}`,
      resultImportWorkerSecret: 'fixture-worker-secret-test-value',
    })
    assert.equal(seenHeader, 'fixture-worker-secret-test-value')
    assert.equal(seenBodySecret, 'fixture-worker-secret-test-value')
    assert.equal(res.objectKey, 'results/7/2026/12/a.png')
  } finally {
    workerSrv.close()
  }

  // 5. 验证未配置 resultImportWorkerUrl 时走服务端直接下载 + OSS PUT 兜底
  const origFetch = globalThis.fetch
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let putUrl = ''
  let putLen = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === 'https://upstream.example.test/image.png') {
      return new Response(pngBytes, { status: 200, headers: { 'content-type': 'image/png' } })
    }
    if (init?.method === 'PUT' && url.startsWith('https://fixture-bucket.oss-cn-hangzhou.aliyuncs.com/results/7/')) {
      putUrl = url
      putLen = Buffer.isBuffer(init.body) ? init.body.length : 0
      return new Response('', { status: 200 })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  }) as typeof fetch
  try {
    const directRes = await importResultToOss({
      userId: 7,
      taskId: 'tsk_2',
      sourceUrl: 'https://upstream.example.test/image.png',
      targetObjectKey: 'results/7/2026/12/direct.png',
    }, {
      bucket: 'fixture-bucket',
      endpoint: 'oss-cn-hangzhou.aliyuncs.com',
      accessKeyId: 'fixture-ak',
      accessKeySecret: 'fixture-sk',
      resultImportWorkerUrl: '',
      resultImportWorkerSecret: '',
    })
    assert.ok(putUrl.includes('Signature='))
    assert.equal(putLen, pngBytes.length)
    assert.equal(directRes.publicUrl, 'https://fixture-bucket.oss-cn-hangzhou.aliyuncs.com/results/7/2026/12/direct.png')
    assert.equal(directRes.sizeBytes, pngBytes.length)
  } finally {
    globalThis.fetch = origFetch
  }

  console.log('FC Worker 鉴权/SSRF 与 OSS 服务端直传兜底测试全部通过。')
} finally {
  process.env = origEnv
}
