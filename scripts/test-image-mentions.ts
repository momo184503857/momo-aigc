import assert from 'node:assert/strict'
import test from 'node:test'
import {
  blocksToPrompt,
  promptForImageAdapter as clientPromptForAdapter,
  promptToBlocks,
  retargetMentions,
} from '../src/utils/imageMentionPrompt.ts'
import { promptForImageAdapter as serverPromptForAdapter } from '../server/src/utils/imageMentionPrompt.ts'

const images = [{ id: 'person' }, { id: 'clothes' }, { id: 'scene' }]
const sample = '用 @图片1 的人穿 @图片2 的衣服'

test('chips bind to files and renumber with the attachment order', () => {
  const blocks = promptToBlocks(sample, images)
  assert.deepEqual(blocks.map((block) => block.type === 'mention' ? block.imageId : block.text), [
    '用 ',
    'person',
    ' 的人穿 ',
    'clothes',
    ' 的衣服',
  ])
  assert.equal(blocksToPrompt(blocks, images), sample)
  assert.equal(blocksToPrompt(blocks, [{ id: 'clothes' }, { id: 'person' }, { id: 'scene' }]), '用 @图片2 的人穿 @图片1 的衣服')
})

test('removing an attachment drops its chip and does not leave the old number on another file', () => {
  const blocks = promptToBlocks(sample, images)
  const left = [{ id: 'clothes' }, { id: 'scene' }]
  assert.equal(blocksToPrompt(retargetMentions(blocks, left), left), '用  的人穿 @图片1 的衣服')
})

test('a literal @ and an out-of-range label stay text', () => {
  const prompt = '联系 a@b.com，再看 @图片9 和 @'
  assert.deepEqual(promptToBlocks(prompt, images), [{ type: 'text', text: prompt }])
  assert.equal(blocksToPrompt(promptToBlocks('@图片1', []), []), '@图片1')
})

test('providers receive order-aligned labels, never asset ids', () => {
  const cases = [
    ['toapis', 2, sample],
    ['openai_image', 2, sample],
    ['gemini_image', 2, sample],
    ['volcengine_image', 2, '用 图一 的人穿 图二 的衣服'],
    ['volcengine_image', 0, sample],
    ['volcengine_image', 1, '用 图一 的人穿 @图片2 的衣服'],
    ['volcengine_image', 14, '图十 与 图十四'],
    ['minimax_image', 2, '用 图1 的人穿 图2 的衣服'],
    ['minimax_image', 0, sample],
    ['minimax_image', 1, '用 图1 的人穿 @图片2 的衣服'],
    ['minimax_image', 16, '图10 与 图16'],
  ] as const
  for (const [adapter, count, expected] of cases) {
    const prompt = adapter === 'volcengine_image' && count === 14
      ? '@图片10 与 @图片14'
      : adapter === 'minimax_image' && count === 16
        ? '@图片10 与 @图片16'
        : sample
    assert.equal(clientPromptForAdapter(prompt, adapter, count), expected, adapter)
    assert.equal(serverPromptForAdapter(prompt, adapter, count), expected, `server ${adapter}`)
  }
  assert.equal(serverPromptForAdapter('将图一的衣服换成图二的', 'volcengine_image', 2), '将图一的衣服换成图二的')
})
