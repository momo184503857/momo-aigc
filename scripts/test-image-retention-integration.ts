/** Isolated real Express/SQLite/Vite/browser acceptance. All upstream traffic is
 * served by a loopback mock; no production files, keys or paid APIs are used. */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import Database from 'better-sqlite3'
import jwt from 'jsonwebtoken'
import sharp from 'sharp'
import { createServer } from 'vite'
import { createImageRetention } from '../server/src/utils/imageRetention.js'
import { createRetentionStorage } from '../server/src/utils/retentionStorage.js'
import type { StorageConfig } from '../server/src/utils/storageConfig.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
const freePort=()=>new Promise<number>(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=(s.address() as net.AddressInfo).port;s.close(()=>resolve(p))})})
const root=await fs.mkdtemp(path.join(os.tmpdir(),'momo-retention-api-')),dbPath=path.join(root,'momo.db'),uploads=path.join(root,'uploads'),thumbs=path.join(root,'thumbs')
const output=path.resolve('.ui-test-output/retention');await fs.mkdir(output,{recursive:true})
const appLog=createWriteStream(path.join(output,'api.log')),secret='retention-isolated-test-'+Date.now()
const png=await sharp({create:{width:48,height:48,channels:4,background:'#34b38d'}}).png().toBuffer()
let upstreamCalls=0
const mock=http.createServer((req,res)=>{if(req.method==='POST'&&['/v1/images/generations','/v1/images/edits'].includes(req.url || '')){upstreamCalls++;req.resume();req.on('end',()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{b64_json:png.toString('base64')}]}))})}else{res.statusCode=404;res.end()}})
const mockPort=await freePort();await new Promise<void>(resolve=>mock.listen(mockPort,'127.0.0.1',resolve))
const appPort=await freePort(),base=`http://127.0.0.1:${appPort}`
const child=spawn(process.execPath,['--import','tsx','server/src/index.ts'],{env:{...process.env,PORT:String(appPort),MOMO_DB_PATH:dbPath,MOMO_UPLOADS_ROOT:uploads,MOMO_THUMBNAILS_ROOT:thumbs,JWT_SECRET:secret,OSS_BUCKET:'',OSS_ACCESS_KEY_ID:'',OSS_ACCESS_KEY_SECRET:'',OSS_RESULT_IMPORT_WORKER_URL:'',ENCRYPTION_KEY:'fixture-encryption'},stdio:['ignore',appLog,appLog]})
let db: Database.Database|undefined,vite: Awaited<ReturnType<typeof createServer>>|undefined,browser:any
try{
  let ready=false
  for(let i=0;i<150;i++){try{if((await fetch(base+'/api/me')).status===401){ready=true;break}}catch{}await sleep(100)}
  assert(ready,'隔离后端未启动')
  db=new Database(dbPath);db.pragma('foreign_keys=ON')
  const uid=Number(db.prepare("INSERT INTO users(username,password_hash,role,status,points) VALUES('retention-fixture','unused-test-hash','admin','active',100)").run().lastInsertRowid)
  const token=jwt.sign({userId:uid,username:'retention-fixture',role:'admin'},secret,{expiresIn:'1h'})
  const userToken=jwt.sign({userId:uid,username:'retention-fixture',role:'user'},secret,{expiresIn:'1h'})
  const api=async(method:string,route:string,body?:unknown,auth=token)=>{const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${auth}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,body:await r.json() as any}}
  const cfg:StorageConfig={mode:'direct',oss:{bucket:'',endpoint:'oss-cn-hangzhou.aliyuncs.com',accessKeyId:'',accessKeySecret:'',resultImportWorkerUrl:''}}
  db.prepare("INSERT OR REPLACE INTO system_config(key,value) VALUES('storage_config',?)").run(JSON.stringify(cfg))
  const service=createImageRetention({db,config:()=>cfg,io:createRetentionStorage(()=>cfg,uploads,thumbs)})
  async function file(name:string,days=16,scope='inputs'){
    const key=`${scope}/${uid}/2026/10/${randomUUID()}.png`,abs=path.join(uploads,key),storedAt=Date.now()-days*86400000
    await fs.mkdir(path.dirname(abs),{recursive:true});await fs.writeFile(abs,png);await fs.utimes(abs,storedAt/1000,storedAt/1000)
    const url='/api/files/'+key;service.remember(url,{storedAt,size:png.length});return url
  }
  const expiredResult=await file('expired-result',16,'results'),expiredInput=await file('expired-input'),reuse=await file('reuse',14),template=await file('template-cross'),prefixTemplate=await file('permanent-unreferenced',16,'templates'),material=await file('material'),canvas=await file('canvas'),design=await file('design')
  db.prepare('INSERT INTO template_images(user_id,public_url,oss_bucket,oss_object_key,status) VALUES(?,?,?,?,?)').run(uid,template,'local',template.slice(11),'deleted')
  db.prepare('INSERT INTO buyer_show_materials(public_url,oss_bucket,oss_object_key,created_by,prompt) VALUES(?,?,?,?,?)').run(material,'local',material.slice(11),uid,'fixture')
  db.prepare('INSERT INTO canvas_projects(user_id,workflow_data) VALUES(?,?)').run(uid,JSON.stringify({nodes:[{data:{image:canvas}}]}))
  db.prepare('INSERT INTO design_projects(user_id,canvas_data) VALUES(?,?)').run(uid,JSON.stringify({elements:[{src:design}]}))
  const taskId=Number(db.prepare(`INSERT INTO generation_tasks(user_id,toapis_task_id,task_no,model,prompt,user_prompt,status,input_image_urls,result_image_urls,created_at) VALUES(?,'retention-fixture','gen-retention-expired','gpt-image-2','fixture','图片保留验收','completed',?,?,?)`).run(uid,JSON.stringify([expiredInput]),JSON.stringify([expiredResult]),new Date(Date.now()-16*86400000).toISOString()).lastInsertRowid)
  const run=await service.run();assert('deleted'in run&&run.deleted===2,JSON.stringify(run))
  for(const url of[template,prefixTemplate,material,canvas,design]) assert.equal((await fetch(base+url)).status,200)
  assert.equal((await fetch(base+expiredResult)).status,410)
  assert.equal((await fetch(base+expiredResult.replace('/api/files/','/api/thumbnails/v1/'))).status,410)
  const detail=await api('GET',`/api/tasks/${taskId}`);assert.equal(detail.body.data.expired_result_count,1);assert.equal(detail.body.data.expired_input_count,1);assert.deepEqual(detail.body.data.result_image_urls,[])
  assert.equal((await api('POST',`/api/generations/${taskId}/reimport`)).status,410)
  assert.equal((await api('POST','/api/generations',{refImageUrls:[expiredInput]})).status,410)
  assert.equal((await api('POST','/api/templates',{public_url:expiredInput})).status,410)
  assert.equal(db.prepare('SELECT points FROM users WHERE id=?').get(uid)!.points,100);assert.equal(upstreamCalls,0)
  assert.equal((await api('GET','/api/admin/image-retention',undefined,'')).status,401)
  assert.equal((await api('GET','/api/admin/image-retention',undefined,userToken)).status,403)
  assert.equal((await api('GET','/api/admin/image-retention')).status,200)
  // Exercise real orchestration and billing through a local mock channel.
  db.prepare('UPDATE ai_models SET status=\'disabled\' WHERE supports_image_gen=1').run()
  const logical=db.prepare("SELECT id FROM ai_logical_models WHERE code='gpt-image-2'").get() as {id:number}
  db.prepare('UPDATE ai_logical_models SET sale_pricing=? WHERE id=?').run(JSON.stringify({'1K':2.5,'2K':3,'4K':4}),logical.id)
  const provider=Number(db.prepare("INSERT INTO api_providers(code,name,base_url,adapter,status) VALUES('retention-fixture','Retention fixture',?,'openai_image','active')").run(`http://127.0.0.1:${mockPort}`).lastInsertRowid)
  db.prepare("INSERT INTO api_provider_keys(provider_id,name,encrypted_key,key_iv,key_tag,key_hint,priority,status) VALUES(?,'fixture','fixture-key','','','fixture',1,'active')").run(provider)
  db.prepare("INSERT INTO ai_models(provider_id,model_id,display_name,supports_vision,supports_image_gen,logical_model_id,cost_pricing,status) VALUES(?,'fixture','Fixture',1,1,?,?,'active')").run(provider,logical.id,JSON.stringify({'1K':1}))
  const submit=await api('POST','/api/generations',{logicalModelId:logical.id,prompt:'retention reuse fixture',aspectRatio:'1:1',resolution:'1K',refImageUrls:[reuse]})
  assert.equal(submit.status,200,JSON.stringify(submit.body));const generated=submit.body.data.tasks[0].id
  let generatedState:any
  for(let i=0;i<100;i++){generatedState=(await api('GET',`/api/generations/${generated}/status`)).body.data;if(generatedState.status==='completed'||generatedState.status==='failed')break;await sleep(100)}
  assert.equal(generatedState.status,'completed',JSON.stringify(generatedState));assert.equal(upstreamCalls,1)
  assert.equal(db.prepare('SELECT points FROM users WHERE id=?').get(uid)!.points,97.5)
  assert(service.asset(reuse)!.expires_at>Date.now()+14.99*86400000)
  assert(service.asset(generatedState.resultUrls[0]),'生成结果必须登记台账')
  assert.equal((await api('GET','/api/admin/image-retention/preview')).body.data.count,0)
  const vitePort=await freePort()
  vite=await createServer({server:{port:vitePort,strictPort:true,host:'127.0.0.1',proxy:{'/api':{target:base,changeOrigin:true}}}});await vite.listen()
  browser=await chromium.launch({channel:'chrome',headless:true})
  const context=await browser.newContext({viewport:{width:1440,height:1000}})
  await context.addInitScript((value:string)=>localStorage.setItem('auth_token',value),token)
  const page=await context.newPage();page.setDefaultTimeout(20000)
  const errors:string[]=[];page.on('pageerror',(error:Error)=>errors.push(error.message))
  await page.goto(`http://127.0.0.1:${vitePort}/#/free-gen`)
  await page.getByRole('button',{name:/打开任务面板/}).click()
  const expired=page.locator('article.ds-result-tile').filter({hasText:'图片已过期并清理'}).first()
  await expired.waitFor().catch(async(error:Error)=>{await page.screenshot({path:path.join(output,'failure.png')});console.error((await page.locator('body').innerText()).slice(-2500));throw error});assert.equal(await expired.locator('.animate-spin').count(),0)
  assert.equal(await expired.locator('.ds-result-placeholder').evaluate(el=>getComputedStyle(el).animationName),'none')
  assert(await expired.getByRole('button',{name:'下载',exact:true}).isDisabled())
  await expired.hover()
  await expired.getByRole('button',{name:'详情',exact:true}).click()
  await page.getByText('1 张结果图片已过期并清理',{exact:true}).waitFor()
  await page.getByText('1 张参考图片已过期，继续生图前请重新上传',{exact:true}).waitFor()
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished))})
  await page.screenshot({path:path.join(output,'expired-detail-desktop.png')})
  await page.setViewportSize({width:320,height:800})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'移动视口不应横向溢出')
  await page.screenshot({path:path.join(output,'expired-detail-mobile.png')})
  await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.deepEqual(errors,[])
  console.log('真实隔离接口与浏览器验收通过：过期410、恢复拦截、管理员权限、模板/素材/画布保留、真实受理复用延期与单次扣费、图片墙过期占位/禁下载、详情提示、320px及Escape。未调用付费上游。')
}finally{
  if(browser)await browser.close();if(vite)await vite.close();db?.close();child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)resolve(null);else{child.once('exit',resolve);setTimeout(()=>{child.kill('SIGKILL');resolve(null)},3000).unref()}});mock.close();appLog.end();await fs.rm(root,{recursive:true,force:true})
}
