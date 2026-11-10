/* 自由生图 @ 引用：选择器、芯片、删除后重编号、提交时的 prompt 与参考图顺序。 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5273'
const output = process.env.UI_TEST_OUTPUT || path.resolve('.ui-test-output/free-gen-mentions')
const models = [{
  id: 1,
  modelId: 'gpt-image-2',
  displayName: 'image2',
  logicalCode: 'gpt-image-2',
  kind: 'image',
  pricing: { '1K': 0.1 },
  capabilities: { resolutions: ['1K'], aspectRatios: ['1:1'], maxReferenceImages: 9, maxPromptChars: 32000 },
}]

async function png(file, color) {
  await sharp({ create: { width: 160, height: 160, channels: 3, background: color } }).png().toFile(file)
}

;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const person = path.join(output, 'person.png')
  const clothes = path.join(output, 'clothes.png')
  const scene = path.join(output, 'scene.png')
  await png(person, { r: 214, g: 92, b: 74 })
  await png(clothes, { r: 46, g: 92, b: 176 })
  await png(scene, { r: 72, g: 148, b: 96 })

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('auth_token', 'ui-fixture'))
  const writes = []
  let uploadCount = 0
  await context.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() !== 'GET') {
      writes.push({ url: url.pathname, body: req.postData() && !url.pathname.endsWith('/upload') ? req.postDataJSON() : null })
    }
    let data = {}
    if (url.pathname === '/api/me') {
      data = { id: 1, username: '验收用户', role: 'user', points: 100, theme_color: 'orange', generation_call_mode: 'server_relay', server_key_refs: [], server_key_hints: {} }
    } else if (url.pathname === '/api/models/catalog') {
      data = { models: url.searchParams.get('kind') === 'text' ? [] : models, platform: [] }
    } else if (url.pathname === '/api/generations/summary') {
      data = { active: 0 }
    } else if (url.pathname === '/api/points/me') {
      data = { balance: 100 }
    } else if (url.pathname === '/api/generations') {
      data = req.method() === 'GET'
        ? { records: [], total: 0, page: 1, pageSize: 20 }
        : { tasks: [{ id: 1, taskNo: 'gen-mention', status: 'submitted' }], inputImageUrls: ['/api/files/person.png', '/api/files/clothes.png'], callMode: 'server_relay', billingMode: 'points', balance: 99.9, totalCost: 0.1 }
    } else if (url.pathname === '/api/oss/mode') {
      data = { mode: 'direct', ossHost: '' }
    } else if (url.pathname === '/api/oss/upload') {
      const names = ['clothes', 'scene']
      const name = names[uploadCount] || `image-${uploadCount + 1}`
      uploadCount += 1
      data = { objectKey: name, publicUrl: `/api/files/${name}.png`, ossBucket: 'local' }
    }
    await route.fulfill({ json: { success: true, data } })
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(10000)
  await page.goto(`${base}/#/free-gen`)
  const prompt = page.getByRole('textbox', { name: '画面描述', exact: true })
  await prompt.waitFor()
  await page.getByRole('button', { name: '画面描述说明', exact: true }).focus()
  const hint = page.locator('[data-slot="tooltip-content"]')
  await hint.waitFor()
  assert.match(await hint.innerText(), /输入 @ 选择已上传的参考图/)

  await prompt.click()
  await page.keyboard.type('@')
  const menu = page.getByRole('listbox', { name: '参考图' })
  await menu.waitFor()
  assert.equal(await menu.getByRole('option').count(), 0)
  assert.match(await menu.innerText(), /还没有参考图/)
  await page.keyboard.press('Escape')
  await page.keyboard.type('邮箱')
  assert.equal(await promptText(prompt), '@邮箱')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  assert.equal(await promptText(prompt), '')

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /添加参考图/ }).click()
  await (await chooser).setFiles([person, clothes])
  await page.getByRole('button', { name: '预览person.png', exact: true }).waitFor()
  await page.getByRole('button', { name: '预览clothes.png', exact: true }).waitFor()

  await prompt.click()
  await page.keyboard.type('用 @')
  await menu.waitFor()
  assert.equal(await menu.getByRole('option').count(), 2)
  await page.screenshot({ path: path.join(output, 'mention-picker.png') })
  await menu.getByRole('option', { name: /@图片1/ }).click()
  await page.keyboard.type(' 的人穿 @')
  await menu.getByRole('option', { name: /@图片2/ }).click()
  await page.keyboard.type(' 的衣服')
  assert.equal(await prompt.locator('.ds-mention-chip').count(), 2)
  assert.equal(await promptText(prompt), '用 @图片1 的人穿 @图片2 的衣服')
  await page.screenshot({ path: path.join(output, 'mention-chips.png') })

  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  assert.equal(await prompt.locator('.ds-mention-chip').count(), 1, '退格应整颗删掉衣服芯片')
  await page.keyboard.type('@')
  await menu.getByRole('option', { name: /@图片2/ }).click()
  await page.keyboard.type(' 的衣服')
  assert.equal(await promptText(prompt), '用 @图片1 的人穿 @图片2 的衣服')

  await page.getByRole('button', { name: '删除person.png', exact: true }).click()
  await page.getByRole('button', { name: '预览person.png', exact: true }).waitFor({ state: 'detached' })
  assert.equal(await prompt.locator('.ds-mention-chip').count(), 1)
  assert.equal(await promptText(prompt), '用  的人穿 @图片1 的衣服')

  const chooserAgain = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /添加参考图/ }).click()
  await (await chooserAgain).setFiles([scene])
  await page.getByRole('button', { name: '预览scene.png', exact: true }).waitFor()
  assert.equal(await promptText(prompt), '用  的人穿 @图片1 的衣服', '新图排在后面，已有芯片仍指向原来的衣服')

  await prompt.click()
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('用 @')
  await menu.getByRole('option', { name: /@图片1/ }).click()
  await page.keyboard.type(' 的人穿 @')
  await menu.getByRole('option', { name: /@图片2/ }).click()
  await page.keyboard.type(' 的衣服')
  assert.deepEqual(await prompt.locator('.ds-mention-chip').allInnerTexts(), ['@图片1', '@图片2'])
  const chipFor = await prompt.locator('.ds-mention-chip').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-mention-id')))
  assert.equal(new Set(chipFor).size, 2)

  const generate = page.getByRole('button', { name: /生成图片/ })
  await generate.click()
  for (let i = 0; i < 50 && !writes.some((item) => item.url === '/api/generations' && item.body); i++) {
    await page.waitForTimeout(100)
  }
  const submitted = writes.find((item) => item.url === '/api/generations' && item.body)
  assert.ok(submitted, '应提交生图请求')
  assert.equal(submitted.body.prompt, '用 @图片1 的人穿 @图片2 的衣服')
  assert.deepEqual(submitted.body.refImageUrls, ['/api/files/clothes.png', '/api/files/scene.png'])
  assert.equal(errors.length, 0, errors.join('\n'))
  await browser.close()
  console.log('自由生图 @ 引用验收通过')
})().catch((error) => {
  console.error(error)
  process.exit(1)
})

async function promptText(prompt) {
  return prompt.evaluate((el) => (el.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' '))
}
