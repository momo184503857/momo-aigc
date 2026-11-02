import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import Database from 'better-sqlite3'
import { createImageRetention, IMAGE_RETENTION_MS, identifyImage, imageUrls } from '../server/src/utils/imageRetention.js'
import { liveImageUrls, resultWasCleared } from '../src/utils/visibleImages.ts'
import { ImageReferenceGate } from '../server/src/utils/imageReferenceGate.js'
import { createRetentionStorage } from '../server/src/utils/retentionStorage.js'
import type { StorageConfig } from '../server/src/utils/storageConfig.js'

const cfg: StorageConfig = { mode: 'direct', oss: { bucket: 'test-bucket', endpoint: 'oss-cn-hangzhou.aliyuncs.com', accessKeyId: '', accessKeySecret: '', resultImportWorkerUrl: '' } }
const uuid = (name: string) => { const h=crypto.createHash('md5').update(name).digest('hex'); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}` }
const url = (name: string, scope = 'inputs') => `/api/files/${scope}/1/2026/10/${uuid(name)}.png`
let time = Date.UTC(2026,9,18)
function fixture() {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE template_images(id INTEGER PRIMARY KEY, public_url TEXT, status TEXT);
    CREATE TABLE buyer_show_materials(id INTEGER PRIMARY KEY, public_url TEXT, status TEXT);
    CREATE TABLE canvas_projects(id INTEGER PRIMARY KEY, workflow_data TEXT);
    CREATE TABLE design_projects(id INTEGER PRIMARY KEY, canvas_data TEXT);
    CREATE TABLE design_messages(id INTEGER PRIMARY KEY, attachments TEXT, actions TEXT);
    CREATE TABLE system_config(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE generation_tasks(id INTEGER PRIMARY KEY,status TEXT,input_image_urls TEXT,result_image_urls TEXT,supplementary_images TEXT);
  `)
  const files = new Map<string, { url: string; storedAt: number; size: number }>()
  const removed: string[] = []
  let fail = false
  const gate = new ImageReferenceGate()
  const service = createImageRetention({ db, config: () => cfg, gate, now: () => time, io: {
    async *inventory() { yield* files.values() },
    async remove(asset) { if (fail) throw new Error('network uncertain'); removed.push(asset.url); const bytes = files.get(asset.url)?.size ?? 0; files.delete(asset.url); return bytes },
  } })
  function add(name: string, scope = 'inputs') { const u = url(name,scope); files.set(u, { url:u, storedAt:time, size:7 }); service.remember(u, { size:7 }); return u }
  return { db, service, files, removed, gate, add, setFail: (value: boolean) => { fail=value } }
}
{
  const f=fixture(), u=f.add('reuse')
  time+=IMAGE_RETENTION_MS-1; await f.service.run(); assert.equal(f.removed.length,0)
  f.service.touch([u]); const used=time
  time+=IMAGE_RETENTION_MS-1; await f.service.run(); assert.equal(f.removed.length,0)
  // A view / status projection never renews the deadline.
  f.service.decorateTask({input_image_urls:[u],result_image_urls:[u]}); assert.equal(f.service.asset(u)?.last_used_at,used)
  time++; const result=await f.service.run(); assert.equal('deleted' in result && result.deleted,1)
  assert.throws(()=>f.service.touch([u]), /已过期/)
  const row=f.service.decorateTask({input_image_urls:[u],result_image_urls:[u],supplementaryImages:[{url:u}]})
  assert.deepEqual(row.result_image_urls,[]); assert.equal((row as any).expired_input_count,2)
  assert.equal(resultWasCleared(row), true)
  assert.deepEqual(liveImageUrls(['', '  ', 'https://cdn.example/a.png']), ['https://cdn.example/a.png'])
  assert.equal(resultWasCleared({ result_image_urls: ['https://cdn.example/a.png'], expired_result_count: 1 }), false)
  assert.throws(()=>f.service.remember(u),/已过期/); f.db.close()
}
{
  const f=fixture(), permanent=f.add('template-prefix','templates'), cross=f.add('template-cross'), material=f.add('material'), canvas=f.add('canvas'), design=f.add('design'), chat=f.add('chat'), active=f.add('active'), free=f.add('free')
  f.db.prepare('INSERT INTO template_images VALUES(1,?,?)').run(cross,'deleted')
  f.db.prepare('INSERT INTO buyer_show_materials VALUES(1,?,?)').run(material,'active')
  f.db.prepare('INSERT INTO canvas_projects VALUES(1,?)').run(JSON.stringify({nodes:[{config:{src:canvas}}]}))
  f.db.prepare('INSERT INTO design_projects VALUES(1,?)').run(JSON.stringify({elements:[{src:design}]}))
  f.db.prepare('INSERT INTO design_messages VALUES(1,?,?)').run(JSON.stringify([{url:chat}]),'{}')
  f.db.prepare('INSERT INTO generation_tasks VALUES(1,?,?,?,?)').run('in_progress',JSON.stringify([active]),'[]','[]')
  // Persist template protection before the template row disappears.
  await f.service.run(); f.db.prepare('DELETE FROM template_images').run()
  time+=IMAGE_RETENTION_MS; await f.service.run()
  assert.deepEqual(f.removed,[free]); assert.equal(f.service.asset(cross)?.permanent,1)
  for(const u of [permanent,cross,material,canvas,design,chat,active]) assert.equal(f.service.asset(u)?.status,'active')
  f.db.prepare("UPDATE buyer_show_materials SET status='deleted'").run()
  f.db.prepare("UPDATE generation_tasks SET status='completed'").run()
  await f.service.run(); assert(f.removed.includes(material)); assert(f.removed.includes(active)); f.db.close()
}
{
  const f=fixture(), u=url('historic'); f.files.set(u,{url:u,storedAt:time-IMAGE_RETENTION_MS*10,size:20})
  await f.service.run(); assert.equal(f.removed.length,0)
  const expiry=f.service.asset(u)!.expires_at
  time+=86400000; await f.service.run(); assert.equal(f.service.asset(u)?.expires_at,expiry)
  time=expiry; await f.service.run(); assert.equal(f.removed.length,1);f.db.close()
}
{
  const f=fixture(), u=f.add('failure'); time+=IMAGE_RETENTION_MS; f.setFail(true)
  await f.service.run(); assert.equal(f.service.asset(u)?.status,'deleting'); assert.throws(()=>f.service.touch([u]),/清理处理中/)
  f.setFail(false); await f.service.run(); assert.equal(f.service.asset(u)?.status,'deleted');f.db.close()
}
{
  const f=fixture(), u=f.add('concurrent'); time+=IMAGE_RETENTION_MS
  const release=await f.gate.enter();const run=await f.service.run();assert('busy' in run&&run.busy);assert.equal(f.removed.length,0)
  f.service.touch([u]);release();await f.service.run();assert.equal(f.removed.length,0)
  const write=f.gate.tryCleanup()!;assert(write)
  let entered=false;const pending=f.gate.reference(async()=>{entered=true;f.service.touch([u])})
  await Promise.resolve();assert.equal(entered,false);write();assert.equal(f.gate.tryCleanup(),undefined);await pending;assert(entered);f.db.close()
}
{
  const f=fixture();f.add('malformed');time+=IMAGE_RETENTION_MS
  f.db.prepare('INSERT INTO canvas_projects VALUES(1,?)').run('{broken')
  const run=await f.service.run();assert('error' in run&&run.error.includes('格式异常'));assert.equal(f.removed.length,0);f.db.close()
}
{
  assert.equal(identifyImage('https://other-bucket.oss-cn-hangzhou.aliyuncs.com/inputs/a.png',cfg),undefined)
  assert.equal(identifyImage('/api/files/inputs/%2e%2e/secret',cfg),undefined)
  assert.equal(identifyImage('/api/files/templates/../inputs/a.png',cfg),undefined)
  const oss='https://test-bucket.oss-cn-hangzhou.aliyuncs.com/results/1/a.png?x=1'
  assert.equal(identifyImage(oss,cfg)?.url,oss.split('?')[0])
  assert(imageUrls(JSON.stringify({nested:JSON.stringify({url:oss})}),cfg).some(u=>identifyImage(u,cfg)?.scope==='results'))
}
{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'momo-retention-')); const uploads=path.join(root,'uploads'),thumbs=path.join(root,'thumbs')
  const key=`results/1/2026/10/${uuid('local')}.png`, file=path.join(uploads,key)
  await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,'image')
  const stat=await fs.stat(file),digest=crypto.createHash('sha256').update(key).digest('hex'),thumb=path.join(thumbs,'v1',digest.slice(0,2),digest+'.webp')
  await fs.mkdir(path.dirname(thumb),{recursive:true});await fs.writeFile(thumb,'thumbnail')
  const io=createRetentionStorage(()=>({...cfg,oss:{...cfg.oss,bucket:''}}),uploads,thumbs),inventory=[]
  for await(const item of io.inventory())inventory.push(item)
  assert.equal(inventory.length,1)
  const asset={...identifyImage('/api/files/'+key,cfg)!,stored_at:stat.mtimeMs,expires_at:0,last_used_at:null,size_bytes:5,permanent:0,status:'active'}
  assert.equal(await io.remove(asset),5);await assert.rejects(fs.access(file));await assert.rejects(fs.access(thumb));assert.equal(await io.remove(asset),0)
  await assert.rejects(io.remove({...asset,scope:'templates'}),/禁止/)
  await fs.rm(root,{recursive:true,force:true})
}
console.log('图片保留回归通过：15天边界、复用延期、历史观察、模板永久保护、素材/两种画布/附件、运行中任务、失败重试、并发门禁、过期投影和本地原图/缩略图清理。')
{
  const f=fixture(),u=url('pending')
  f.service.remember(u,{pending:true});time+=10000;f.service.confirmUpload(u)
  const expiry=f.service.asset(u)!.expires_at
  time+=10000;f.service.confirmUpload(u);assert.equal(f.service.asset(u)?.expires_at,expiry,'重复上传回执不能无限延期')
  const lastUse=f.service.asset(u)?.last_used_at
  assert.throws(f.db.transaction(()=>{f.service.touch([u]);throw new Error('rollback')}),/rollback/)
  assert.equal(f.service.asset(u)?.last_used_at,lastUse);assert.equal(f.service.asset(u)?.expires_at,expiry)
  f.db.close()
}
{
  const originalFetch=globalThis.fetch, seen:Array<{method:string;url:string}>=[]
  const ossCfg={...cfg,mode:'oss' as const,oss:{...cfg.oss,accessKeyId:'fixture-id',accessKeySecret:'fixture-secret'}}
  const key=`results/1/2026/10/${uuid('oss')}.png`, modified=new Date(time).toUTCString()
  globalThis.fetch=async(input,init)=>{
    const request=new URL(String(input)),method=init?.method||'GET';seen.push({method,url:request.toString()})
    const headers=init?.headers as Record<string,string>
    assert.match(headers.Authorization,/^OSS4-HMAC-SHA256 /);assert(!request.toString().includes('fixture-secret'))
    if(request.searchParams.has('versioning')) return new Response('<VersioningConfiguration/>')
    if(method==='HEAD') return new Response(null,{headers:{'Content-Length':'6','Last-Modified':modified}})
    if(method==='DELETE') return new Response(null,{status:204})
    const entry=request.searchParams.get('prefix')==='results/'?`<Contents><Key>${encodeURIComponent(key)}</Key><Size>6</Size><LastModified>${new Date(time).toISOString()}</LastModified></Contents>`:''
    return new Response(`<ListBucketResult>${entry}<IsTruncated>false</IsTruncated></ListBucketResult>`)
  }
  try{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'momo-oss-retention-')),io=createRetentionStorage(()=>ossCfg,path.join(root,'uploads'),path.join(root,'thumbnails'))
    const rows=[];for await(const row of io.inventory())rows.push(row);assert.equal(rows.length,1)
    const asset={...identifyImage(rows[0].url,ossCfg)!,stored_at:time,expires_at:0,last_used_at:null,size_bytes:6,permanent:0,status:'active'}
    assert.equal(await io.remove(asset),6)
    assert.equal(seen.filter(r=>r.method==='DELETE').length,1)
    await assert.rejects(io.remove({...asset,bucket:'other-bucket'}),/配置已变化/)
    assert.equal(seen.filter(r=>r.method==='DELETE').length,1)
    await fs.rm(root,{recursive:true,force:true})
  }finally{globalThis.fetch=originalFetch}
}
console.log('追加回归通过：上传回执幂等、受理事务回滚、模拟 OSS V4 清单/HEAD/DELETE 与跨 Bucket 保护。')
{
  const f=fixture()
  for(let i=0;i<205;i++)f.add('batch-'+i)
  const unknown='/api/files/inputs/shared-business/custom.png'
  f.files.set(unknown,{url:unknown,storedAt:time,size:99});f.service.remember(unknown,{size:99})
  time+=IMAGE_RETENTION_MS
  const first=await f.service.run();assert('deleted'in first&&first.deleted===200)
  const next=await f.service.run();assert('deleted'in next&&next.deleted===5)
  assert.equal(f.service.asset(unknown)?.status,'active','非统一生图路径不得自动删除')
  f.db.close()
}
{
  const f=fixture(), oldConfig={...cfg,oss:{...cfg.oss}},u=`https://${cfg.oss.bucket}.${cfg.oss.endpoint}${url('bucket-change').slice('/api/files'.length)}`
  f.service.remember(u);time+=IMAGE_RETENTION_MS
  cfg.oss.bucket='changed-bucket'
  const result=await f.service.run();assert('deleted'in result&&result.deleted===0)
  const id=f.db.prepare('SELECT id FROM image_retention_assets WHERE url=?').get(u) as {id:string}
  f.db.prepare("UPDATE image_retention_assets SET status='deleted' WHERE id=?").run(id.id)
  assert.throws(()=>f.service.assertAvailable([u]),/已过期/,'切换配置后仍须拦截历史已删地址')
  cfg.oss.bucket=oldConfig.oss.bucket;f.db.close()
}
console.log('安全边界通过：每轮200个、非标准路径保留、配置切换后跳过旧Bucket并保留删除状态。')
