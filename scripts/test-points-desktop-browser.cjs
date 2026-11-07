/* 验证桌面构建保留 BYOK：模拟原生桥和远端 API，不访问真实账户或渠道。 */
const assert = require('node:assert/strict')
const express = require('express'), path = require('node:path'), fs = require('node:fs')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
;(async () => {
  const app = express(); app.use(express.static(path.resolve('electron/dist')))
  const server = app.listen(0,'127.0.0.1'); await new Promise(r => server.once('listening',r))
  const base = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch({channel:'chrome',headless:true})
  const requests = [], errors = []
  try {
    const context = await browser.newContext({reducedMotion:'reduce'})
    await context.addInitScript(() => {
      localStorage.setItem('auth_token','fixture.'+btoa(JSON.stringify({userId:1}))+'.test')
      const settings = {mode:'local',directory:'C:/test',defaultDirectory:'C:/test',pendingDirectory:'',warning:''}
      window.easyaiDesktop = {
        initialSettings:settings, getSettings:async()=>settings,
        getDownloadSettings:async()=>({directory:'C:/test',defaultDirectory:'C:/test',pending:0,warning:''}),
        onCloudMigrationFinished:()=>()=>{}, cloudMigrationStatus:async()=>({status:'idle',errors:[]}),
        api:async({path})=>({success:true,data:path==='/generations/summary'?{queued:0,generating:0,importing:0,active:0}:{records:[],total:0}}),
        request:async()=>{throw Error('不应访问上游')},
      }
    })
    await context.route('**/api/**',async route => {
      const url = new URL(route.request().url()); requests.push(url.pathname)
      let data = []
      if(url.pathname==='/api/me')data={id:1,username:'desktop-fixture',role:'user',points:999,generation_call_mode:'server_relay'}
      else if(url.pathname==='/api/models/catalog') {
        assert.equal(url.searchParams.has('billing'),false,'桌面必须保留旧目录价格单位')
        data = {models:url.searchParams.get('kind')==='text'?[]:[{id:1,modelId:'gpt-image-2',logicalCode:'gpt-image-2',displayName:'桌面测试模型',kind:'image',pricing:{'1K':3},capabilities:{resolutions:['1K'],aspectRatios:['1:1']},routes:[{channelRef:'platform-model:1',keyRef:'platform:2',adapter:'toapis',providerName:'TA',baseUrl:'https://fixture.invalid',upstreamModelId:'gpt-image-2'}]}],platform:[]}
      } else if(url.pathname==='/api/my/channels')data=[]
      return route.fulfill({json:{success:true,data}})
    })
    const page = await context.newPage(); page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(12000)
    await page.goto(base+'/#/settings')
    await page.getByRole('tab',{name:'API Key',exact:true}).waitFor()
    assert.equal(await page.getByRole('tab',{name:'我的积分',exact:true}).count(),0)
    await page.getByRole('heading',{name:'API Key',exact:true}).waitFor()
    assert.equal(requests.some(p=>p.startsWith('/api/points/')),false, JSON.stringify(requests))
    await page.goto(base+'/#/free-gen')
    await page.getByRole('combobox',{name:'渠道',exact:true}).waitFor()
    await page.getByText(/¥0\.11/).first().waitFor()
    assert.equal(await page.getByRole('button',{name:/生成图片.*积分/}).count(),0)
    assert.deepEqual(errors,[])
    fs.mkdirSync('.ui-test-output/points-browser',{recursive:true})
    fs.writeFileSync('.ui-test-output/points-browser/desktop-report.json',JSON.stringify({result:'passed',legacyCatalog:true,byokSettings:true,upstreamPriceCurrency:true,platformPointsRequests:false,errors},null,2))
    console.log('[PASS] 桌面构建保留本机 Key、渠道选择、ToAPIs 人民币报价；不请求平台积分余额')
  } finally {await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1})
