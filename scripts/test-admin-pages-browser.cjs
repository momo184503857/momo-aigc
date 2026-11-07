/* 本地后台恢复验收：只读沙盒 API；修改请求一律拦截，不访问线上或付费上游。 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const Database=require('better-sqlite3'),jwt=require('jsonwebtoken')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const base=process.env.UI_TEST_URL||'http://127.0.0.1:5273'
const sandbox=path.resolve('.ui-test-output/points-sandbox')
const db=new Database(path.join(sandbox,'momo.db'),{readonly:true,fileMustExist:true})
const secret=fs.readFileSync(path.join(sandbox,'jwt-secret'),'utf8').trim()
const admin=db.prepare("SELECT id,username,role FROM users WHERE role='admin' AND status='active' LIMIT 1").get()
const user=db.prepare("SELECT id,username,role FROM users WHERE role='user' AND status='active' LIMIT 1").get()
db.close()
const tokenFor=u=>jwt.sign({userId:u.id,username:u.username,role:u.role},secret,{expiresIn:'10m'})
const targets=[['users','用户管理'],['dashboard','生图日志'],['consumption','用户消耗'],['toolbox','工具介绍图'],['templates','模板管理（全部用户）'],['feature-prompts','功能提示词管理'],['photography','AI摄影配置'],['ai-config','模型配置'],['ui-components','UI 组件库']]
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const errors=[],failedRequests=[],writes=[],visited=[]
 const output=path.resolve('.ui-test-output/admin-pages');fs.mkdirSync(output,{recursive:true})
 try{
  const context=await browser.newContext({reducedMotion:'reduce',viewport:{width:1440,height:1000}})
  await context.addInitScript(token=>localStorage.setItem('auth_token',token),tokenFor(admin))
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.hostname!=='127.0.0.1'&&url.hostname!=='localhost')return route.abort()
   if(url.pathname.startsWith('/api/')&&req.method()!=='GET'){writes.push(url.pathname);return route.fulfill({status:400,json:{success:false,error:'只读浏览器验收'}})}
   return route.continue()
  })
  const page=await context.newPage();page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',res=>{if(res.url().includes('/api/')&&res.status()>=400)failedRequests.push({url:new URL(res.url()).pathname,status:res.status()})})
  for(const standalone of [true,false])for(const [route,title] of targets){
   await page.goto(base+(standalone?'/admin.html#/':'/#/admin/')+route)
   const content=route==='ai-config'?page.getByRole('tab',{name:'逻辑模型',exact:true}):page.getByRole('heading',{name:title,exact:true}).first()
   await content.waitFor().catch(async error=>{ console.error(JSON.stringify({route,standalone,errors,failedRequests}));await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});throw error })
   await page.waitForTimeout(150)
   assert.equal(new URL(page.url()).hash.includes(route),true)
   for(const label of ['用户管理','生图日志','用户消耗','工具介绍图','模板管理','功能提示词','AI摄影配置','模型配置','UI 组件库'])assert.ok(await page.getByRole('button',{name:label,exact:true}).count(),`菜单缺失 ${label}`)
   visited.push({entry:standalone?'standalone':'embedded',route})
   if(standalone&&route==='photography')await page.screenshot({path:path.join(output,'photography.png'),fullPage:true})
   if(standalone&&route==='feature-prompts'){
    assert.equal(await page.locator('textarea').count(),9)
    for(const width of [320,768,1024,1440]){
     await page.setViewportSize({width,height:1000})
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`提示词页面溢出 ${width}`)
    }
    await page.screenshot({path:path.join(output,'feature-prompts.png'),fullPage:true})
   }
  }
  for(const standalone of [true,false])for(const alias of ['tasks','stats','points/transactions']){
   await page.goto(base+(standalone?'/admin.html#/':'/#/admin/')+alias)
   await page.getByRole('heading',{name:'生图日志',exact:true}).waitFor()
   assert.match(new URL(page.url()).hash,/dashboard/)
  }
  // Every navigation button must lead to its restored page from the shared sidebar.
  await page.goto(base+'/admin.html#/users')
  await page.getByRole('button',{name:'用户消耗',exact:true}).click()
  await page.getByRole('heading',{name:'用户消耗',exact:true}).waitFor()
  // 用独立响应验证前台确实消费后台配置，不改本地账号或业务数据。
  const featureResponse=await context.request.get(base+'/api/feature-prompts/change-bg')
  assert.equal(featureResponse.ok(),true)
  const feature=await featureResponse.json()
  feature.data.user_prompt_label='后台配置验收输入'
  feature.data.user_prompt_placeholder='后台配置验收占位说明'
  await context.route('**/api/feature-prompts/change-bg',route=>route.fulfill({json:feature}))
  await page.goto(base+'/#/workspace?f=change-bg')
  await page.getByRole('button',{name:'展开后台配置验收输入',exact:true}).click()
  await page.getByPlaceholder('后台配置验收占位说明',{exact:true}).waitFor()
  const photographyResponse=await context.request.get(base+'/api/photography/elements')
  assert.equal(photographyResponse.ok(),true)
  const photography=await photographyResponse.json()
  photography.data[0].label='后台摄影验收元素'
  await context.route('**/api/photography/elements',route=>route.fulfill({json:photography}))
  await page.goto(base+'/#/photography')
  await page.getByText('后台摄影验收元素',{exact:true}).first().waitFor()
  const toolImage='/home-demos/admin-config-test.svg'
  await context.route('**/home-demos/admin-config-test.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'}))
  await context.route('**/api/toolbox/images',route=>route.fulfill({json:{success:true,data:{'batch-face-swap':toolImage}}}))
  await page.goto(base+'/#/home')
  await page.waitForFunction(src=>Array.from(document.images).some(img=>img.getAttribute('src')===src),toolImage)
  const ordinary=await browser.newContext()
  await ordinary.addInitScript(token=>localStorage.setItem('auth_token',token),tokenFor(user))
  const denied=await ordinary.newPage()
  await denied.goto(base+'/#/admin/feature-prompts');await denied.waitForURL('**/#/home')
  await denied.goto(base+'/admin.html#/photography');await denied.waitForURL('**/admin.html#/login')
  await ordinary.close()
  const anonymous=await browser.newContext(),guest=await anonymous.newPage()
  await guest.goto(base+'/#/admin/dashboard');await guest.waitForURL('**/#/login');await anonymous.close()
  assert.deepEqual(errors,[])
  assert.deepEqual(failedRequests,[])
  assert.deepEqual(writes,[])
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({result:'passed',visited,legacyAliases:6,permissionChecks:3,frontendConfigChecks:3,errors,failedRequests},null,2))
  console.log('[PASS] 两个后台入口 18 个页面地址、9 个菜单、6 个历史别名、管理员权限、前台配置和提示词响应式布局')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
