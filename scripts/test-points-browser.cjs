/* 积分页、充值、平台 Key 和售价交互。所有 API 都由浏览器夹具接管。 */
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5273'
const output = path.resolve('.ui-test-output/points-browser')
;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const writes = [], errors = [], outside = []
  let balance = 1
  const model = { id: 1, modelId: 'gpt-image-2', logicalCode: 'gpt-image-2', displayName: '测试模型', kind: 'image', pricing: { '1K': 0.1, '2K': 0.2 }, routes: [], capabilities: { resolutions: ['1K','2K'], aspectRatios: ['1:1'], maxReferenceImages: 14, maxPromptChars: 32000 } }
  const provider = { id: 2, code: 'toapis', name: '模拟平台', adapter: 'toapis', adapter_label: 'ToAPIs', status: 'active', base_url: 'http://fixture.invalid', keys: [{ id: 1, name: '测试 Key', key_hint: 'test***', priority: 1, status: 'active' }], models: [] }
  const logical = { id: 1, code: 'gpt-image-2', name: '测试模型', kind: 'image', status: 'active', salePricing: { '1K': 0.1, '2K': 0.2 }, defaultParams: { resolutions: ['1K', '2K'] }, modelCount: 1, routes: [{ channelModelId: 1, modelId: 'mock', modelName: 'mock', providerId: 2, providerName: '模拟平台', routePriority: 1, routeEnabled: true, hasActiveKey: true, providerStatus: 'active', modelStatus: 'active', costPricing: null }] }
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('auth_token', 'fixture'))
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== base && !url.protocol.startsWith('data')) { outside.push(req.url()); return route.abort() }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = []
    const body = req.postData() ? req.postDataJSON() : null
    if (req.method() !== 'GET') {
      writes.push({ method: req.method(), path: url.pathname, body })
      if (url.pathname === '/api/admin/users/1/points') { balance = Math.round((balance + body.amount) * 100) / 100; data = { balance } }
      else if (url.pathname === '/api/admin/ai-config/keys') data = { id: 2 }
      else if (url.pathname.includes('/logical-models/1')) data = logical
      else if (url.pathname === '/api/generations') return route.fulfill({ status: 402, json: { success: false, error: '模拟积分不足' } })
    } else if (url.pathname === '/api/me') data = { id: 1, username: 'fixture-admin', role: 'admin', points: balance }
    else if (url.pathname === '/api/points/me') data = { balance }
    else if (url.pathname === '/api/points/me/transactions') data = { records: [{ id: 1, amount: -10, balance_after: 0, reason: 'balance_reset', note: '历史余额清零', created_at: '2026-11-07 00:00:00' }], total: 1 }
    else if (url.pathname === '/api/models/catalog') {
      if (url.searchParams.get('kind') === 'image') assert.equal(url.searchParams.get('billing'), 'points')
      data = { models: url.searchParams.get('kind') === 'image' ? [model] : [], platform: [] }
    }
    else if (url.pathname === '/api/generations/summary') data = { queued: 0, generating: 0, importing: 0, active: 0 }
    else if (['/api/generations', '/api/tasks'].includes(url.pathname)) data = { records: [], total: 0 }
    else if (url.pathname === '/api/admin/users') data = { list: [{ id: 1, username: 'fixture-user', role: 'user', status: 'active', points: balance, submitted_count: 0, completed_count: 0, failed_count: 0 }], total: 1 }
    else if (url.pathname === '/api/admin/ai-config/providers') data = [provider]
    else if (url.pathname === '/api/admin/ai-config/adapters') data = [{ code: 'toapis', label: 'ToAPIs' }]
    else if (url.pathname === '/api/admin/ai-config/logical-models') data = [logical]
    else if (url.pathname === '/api/admin/ai-config/storage') data = { mode: 'direct', oss: {} }
    else if (url.pathname.includes('/templates')) data = { records: [], total: 0, tags: [] }
    return route.fulfill({ json: { success: true, data } })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.goto(base + '/#/settings')
    await page.getByRole('heading', { name: '我的积分', exact: true }).waitFor()
    assert.equal(await page.getByRole('tab', { name: 'API Key', exact: true }).count(), 0)
    await page.getByText('历史余额清零', { exact: true }).first().waitFor()
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 960 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `settings overflow ${width}`)
    }
    await page.waitForTimeout(350)
    await page.screenshot({ path: path.join(output, 'points-settings.png'), fullPage: true })
    await page.goto(base + '/#/free-gen')
    await page.getByRole('textbox', { name: '画面描述', exact: true }).fill('本地积分测试')
    await page.getByRole('button', { name: /生成图片.*0.10 积分/ }).waitFor()
    assert.equal(await page.getByRole('combobox', { name: '渠道', exact: true }).count(), 0)
    await page.getByRole('button', { name: /生成图片.*0.10 积分/ }).click()
    await page.getByText('模拟积分不足', { exact: false }).first().waitFor()
    await page.screenshot({ path: path.join(output, 'web-generation.png'), fullPage: true })
    await page.goto(base + '/admin.html#/users')
    await page.getByRole('button', { name: '充值／扣减积分', exact: true }).click()
    const pointsDialog = page.getByRole('dialog')
    const increaseAmount = pointsDialog.getByLabel('增加多少积分', { exact: true })
    const confirmIncrease = pointsDialog.getByRole('button', { name: '确认增加', exact: true })
    const pointsTooltip = page.locator('[data-slot="tooltip-content"]')
    assert.ok(await increaseAmount.evaluate(el => el === document.activeElement), '打开后直接输入数量，不自动展开说明')
    assert.equal(await pointsTooltip.count(), 0, '说明默认折叠到问号')
    await pointsDialog.getByRole('button', { name: '积分调整说明', exact: true }).hover()
    await pointsTooltip.waitFor()
    assert.ok((await pointsTooltip.innerText()).includes('选择增加或减少，再填写本次变动数量。1 积分＝1 元。'))
    await page.mouse.move(0, 0)
    await pointsTooltip.waitFor({ state: 'hidden' })
    await pointsDialog.getByRole('button', { name: '积分数量说明', exact: true }).focus()
    await pointsTooltip.waitFor()
    assert.ok((await pointsTooltip.innerText()).includes('填写大于 0 的数量，最多两位小数。减少数量不能超过当前余额。'))
    await increaseAmount.focus()
    await pointsTooltip.waitFor({ state: 'hidden' })
    assert.ok(await confirmIncrease.isDisabled(), '空数量不可提交')
    for (const invalid of ['0', '-1', '0.001', '1e100']) {
      await increaseAmount.fill(invalid)
      assert.ok(await confirmIncrease.isDisabled(), `非法数量不可提交：${invalid}`)
      await pointsDialog.getByRole('alert').waitFor()
    }
    assert.equal(writes.filter(w => w.path === '/api/admin/users/1/points').length, 0)
    await increaseAmount.fill('12.34')
    await pointsDialog.getByText('调整后余额：13.34 积分', { exact: true }).waitFor()
    await pointsDialog.getByLabel('备注', { exact: true }).fill('浏览器测试')
    await confirmIncrease.click()
    await pointsDialog.waitFor({ state: 'detached' })
    assert.deepEqual(writes.find(w => w.path === '/api/admin/users/1/points').body, { amount: 12.34, note: '浏览器测试' })
    assert.equal(balance, 13.34)
    await page.getByRole('button', { name: '充值／扣减积分', exact: true }).click()
    await pointsDialog.getByRole('radio', { name: '减少积分', exact: true }).click()
    const decreaseAmount = pointsDialog.getByLabel('减少多少积分', { exact: true })
    const confirmDecrease = pointsDialog.getByRole('button', { name: '确认减少', exact: true })
    await decreaseAmount.fill('13.35')
    await pointsDialog.getByText('减少数量不能超过当前余额', { exact: true }).waitFor()
    assert.ok(await confirmDecrease.isDisabled(), '余额不足不可提交')
    await decreaseAmount.fill('2.34')
    await pointsDialog.getByText('调整后余额：11.00 积分', { exact: true }).waitFor()
    await pointsDialog.getByLabel('备注', { exact: true }).fill('减少测试')
    await confirmDecrease.click()
    await pointsDialog.waitFor({ state: 'detached' })
    assert.deepEqual(writes.filter(w => w.path === '/api/admin/users/1/points').map(w => w.body), [
      { amount: 12.34, note: '浏览器测试' },
      { amount: -2.34, note: '减少测试' },
    ])
    assert.equal(balance, 11)
    await page.getByRole('button', { name: '充值／扣减积分', exact: true }).click()
    assert.ok(await pointsDialog.getByRole('radio', { name: '增加积分', exact: true }).isChecked(), '重新打开重置为增加')
    assert.equal(await pointsDialog.getByLabel('增加多少积分', { exact: true }).inputValue(), '')
    assert.equal(await pointsDialog.getByLabel('备注', { exact: true }).inputValue(), '')
    await pointsDialog.getByRole('radio', { name: '减少积分', exact: true }).click()
    await decreaseAmount.fill('11')
    await pointsDialog.getByText('调整后余额：0.00 积分', { exact: true }).waitFor()
    assert.ok(await confirmDecrease.isEnabled(), '允许余额恰好减至零')
    for (const width of [320, 768, 929, 1024, 1440]) {
      await page.setViewportSize({ width, height: 988 })
      const box = await pointsDialog.boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= width, `积分弹窗超出视口 ${width}`)
    }
    await page.screenshot({ path: path.join(output, 'admin-points-decrease.png'), fullPage: true })
    await pointsDialog.getByRole('button', { name: '取消', exact: true }).click()
    await page.screenshot({ path: path.join(output, 'admin-points.png'), fullPage: true })
    await page.goto(base + '/admin.html#/ai-config')
    await page.getByRole('tab', { name: '服务商与模型', exact: true }).click()
    await page.getByRole('button', { name: '新增 Key', exact: true }).click()
    await page.getByLabel('名称', { exact: true }).fill('模拟 Key')
    await page.getByLabel('API Key', { exact: true }).fill('test-browser-only-key')
    await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(writes.find(w => w.path === '/api/admin/ai-config/keys').body.key, 'test-browser-only-key', '管理员 Key 不能被通用请求拦截器剥掉')
    await page.getByRole('tab', { name: '逻辑模型', exact: true }).click()
    await page.getByRole('row').filter({ hasText: '测试模型' }).getByRole('button', { name: '编辑', exact: true }).click()
    await page.getByLabel('1K 积分售价', { exact: true }).fill('0.35')
    await page.getByRole('button', { name: '保存售价与路由', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(writes.find(w => w.method === 'PATCH' && w.path === '/api/admin/ai-config/logical-models/1').body.sale_pricing['1K'], 0.35)
    assert.deepEqual(errors, [])
    assert.deepEqual(outside, [])
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ result: 'passed', errors, writes: writes.map(w => ({ ...w, body: w.path.includes('/keys') ? { ...w.body, key: '[test value omitted]' } : w.body })) }, null, 2))
    console.log('[PASS] 网页积分／流水、320–1440px、无用户 Key／渠道、预计费用、402 提示、后台积分增减／预览／校验／Key／售价交互')
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
