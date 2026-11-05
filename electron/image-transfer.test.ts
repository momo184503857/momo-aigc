import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelImageTransfer, registerChannelImageTransfer } from './renderer/channels/imageTransfer'
import { toapisImageBody } from './renderer/channels/toapisModels'
import { downloadFilename } from './renderer/download'

const file = new File(['image-bytes'], 'a.png', { type: 'image/png' })
test('local ToAPIs references use multipart upload once per file, preserve order and avoid OSS', async () => {
  const calls: string[] = []
  const fetch: typeof globalThis.fetch = async (url, init) => {
    calls.push(String(url))
    assert.equal(String(url), 'https://toapis.cn/v1/uploads/images')
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-only-key')
    const form = init?.body as FormData
    assert.equal(await (form.get('file') as File).text(), 'image-bytes')
    assert.equal(form.get('purpose'), 'generation')
    return Response.json({ success: true, data: { url: 'https://files.toapis.com/a.png' } })
  }
  const context = { baseUrl: 'https://toapis.cn/v1', apiKey: 'test-only-key', model: 'gpt-image-2', fetch }
  const urls = await channelImageTransfer('toapis').prepareReferences([{ file }, { file }], context)
  assert.deepEqual(urls, ['https://files.toapis.com/a.png', 'https://files.toapis.com/a.png'])
  assert.equal(calls.length, 1)
})
test('model reference limits and unsupported upload types fail before generation', async () => {
  const context = { baseUrl: 'https://toapis.cn', apiKey: 'test-only-key', model: 'gemini-3-pro-image-preview',
    fetch: (async () => { throw new Error('unexpected request') }) as typeof fetch }
  await assert.rejects(channelImageTransfer('toapis').prepareReferences(Array(7).fill({ file }), context), /6 张/)
  await assert.rejects(channelImageTransfer('toapis').prepareReferences([{ file: new File(['text'], 'a.svg', { type: 'image/svg+xml' }) }], context), /仅支持/)
  await assert.rejects(channelImageTransfer('toapis').prepareReferences([{ file: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }) }], context), /10MB/)
})
test('GPT and Gemini request bodies follow their own reference contracts', () => {
  const input = { model: 'gpt-image-2', logicalCode: 'gpt-image-2', prompt: 'a', aspectRatio: '3:4', resolution: '2K', imageUrls: ['https://files.toapis.com/a.png'] }
  const gpt = toapisImageBody(input)
  assert.deepEqual(gpt.reference_images, input.imageUrls); assert.equal(gpt.resolution, '2k'); assert.equal(gpt.quality, undefined)
  const gemini = toapisImageBody({ ...input, model: 'gemini-3-pro-image-preview', logicalCode: 'gemini-3-pro' })
  assert.deepEqual(gemini.image_urls, input.imageUrls); assert.deepEqual(gemini.metadata, { resolution: '2K' }); assert.equal(gemini.reference_images, undefined)
  assert.equal(toapisImageBody({ ...input, model: 'gpt-image-2.5-flare', logicalCode: 'gpt-image-2.5' }).quality, 'high')
  assert.equal(toapisImageBody({ ...input, model: 'gpt-image-2.5-flare-vip', logicalCode: 'gpt-image-2.5' }).quality, 'max')
})
test('result download belongs to the channel adapter; adding another channel does not change storage', async () => {
  registerChannelImageTransfer('test-channel', {
    prepareReferences: async () => ['channel-specific-reference'],
    download: async () => new Blob(['custom-result']),
  })
  assert.equal(await (await channelImageTransfer('test-channel').download('https://channel.example/result', { fetch })).text(), 'custom-result')
  const result = await channelImageTransfer('toapis').download('https://files.toapis.com/result.png', { fetch: async () => new Response('result') })
  assert.equal(await result.text(), 'result')
  assert.throws(() => channelImageTransfer('missing-channel'), /尚未实现/)
})
test('manual image exports preserve the actual original format despite fixed PNG names in shared UI', () => {
  assert.equal(downloadFilename('task.png', 'image/webp'), 'task.webp')
  assert.equal(downloadFilename('task', 'image/jpeg'), 'task.jpg')
  assert.equal(downloadFilename('task.jpeg', 'image/png'), 'task.png')
  assert.equal(downloadFilename('batch.zip', 'application/zip'), 'batch.zip')
})
