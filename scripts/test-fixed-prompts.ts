import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Server } from 'node:http'
import express from 'express'
import { FEATURE_CONFIGS } from '../src/configs/featureConfig'
import { FEATURE_PROMPTS, PHOTOGRAPHY_ELEMENTS } from '../server/src/configs/generationPrompts'
import { featurePromptsRouter } from '../server/src/routes/featurePrompts'
import { photographyRouter } from '../server/src/routes/photography'

// 独立只读服务，不初始化数据库，不连接生产环境或生图渠道。
let server: Server
let origin: string
before(async () => {
  const app = express()
  app.use('/feature-prompts', featurePromptsRouter)
  app.use('/photography', photographyRouter)
  server = await new Promise<Server>(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  origin = `http://127.0.0.1:${address.port}`
})
after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
})

test('快速生图全部功能在无数据库的只读接口中有对应提示词', async () => {
  const quickFeatures = Object.values(FEATURE_CONFIGS)
    .filter(feature => !['canvas', 'design-canvas', 'ai-photography'].includes(feature.id))
  assert.equal(FEATURE_PROMPTS.length, quickFeatures.length)
  assert.equal(new Set(FEATURE_PROMPTS.map(prompt => prompt.feature_id)).size, FEATURE_PROMPTS.length)
  for (const feature of quickFeatures) {
    const response = await fetch(`${origin}/feature-prompts/${feature.id}`)
    assert.equal(response.status, 200)
    const { success, data } = await response.json()
    assert.equal(success, true)
    assert.equal(data.feature_id, feature.id)
    assert(data.system_prompt.trim().length > 0, feature.id)
    assert.equal(typeof data.user_prompt_label, 'string')
    assert.equal(typeof data.user_prompt_placeholder, 'string')
  }
})

test('未知功能不会取到其他功能或原型属性作为提示词', async () => {
  for (const featureId of ['missing', 'toString', '__proto__']) {
    const response = await fetch(`${origin}/feature-prompts/${featureId}`)
    assert.deepEqual(await response.json(), { success: true, data: null })
  }
})

test('摄影接口无需数据库，保留生产元素顺序、上传上限和各模型提示词', async () => {
  const response = await fetch(`${origin}/photography/elements`)
  const { success, data } = await response.json()
  assert.equal(response.status, 200)
  assert.equal(success, true)
  assert.deepEqual(data, PHOTOGRAPHY_ELEMENTS)
  assert.deepEqual(data.map((element: { name: string }) => element.name), ['pose', 'face', 'clothes', 'accessory', 'background'])
  assert.equal(data.find((element: { name: string }) => element.name === 'accessory').max_images, 2)
  assert.equal(new Set(data.map((element: { id: number }) => element.id)).size, data.length)
  for (const element of PHOTOGRAPHY_ELEMENTS) {
    assert.equal(element.status, 'active')
    assert.equal(element.max_images > 0, true)
    assert.equal(Object.keys(element.prompts).length, 4)
    for (const prompt of Object.values(element.prompts)) assert(prompt.trim().length > 0, element.name)
  }
})
