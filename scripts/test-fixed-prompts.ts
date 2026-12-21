import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import { FEATURE_PROMPTS, PHOTOGRAPHY_ELEMENTS } from '../server/src/configs/generationPrompts.js'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-admin-content-'))
process.env.MOMO_DB_PATH = path.join(root, 'test.db')
process.env.JWT_SECRET = 'isolated-admin-content-test-only'
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { signToken } = await import('../server/src/utils/jwt.js')
const { featurePromptsRouter, adminFeaturePromptsRouter } = await import('../server/src/routes/featurePrompts.js')
const { photographyRouter } = await import('../server/src/routes/photography.js')
const { adminStatsRouter } = await import('../server/src/routes/admin/stats.js')
initSchema()
const admin = signToken({userId:1,username:'fixture-admin',role:'admin'})
const user = signToken({userId:2,username:'fixture-user',role:'user'})
const app = express(); app.use(express.json())
app.use('/feature-prompts',featurePromptsRouter); app.use('/admin/feature-prompts',adminFeaturePromptsRouter)
app.use('/photography',photographyRouter)
app.use('/admin/stats',adminStatsRouter)
const server = app.listen(0,'127.0.0.1')
await new Promise<void>(resolve=>server.once('listening',resolve))
const origin = `http://127.0.0.1:${(server.address() as any).port}`
async function api(method:string,url:string,body?:unknown,token='') {
  const response = await fetch(origin+url,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)})
  return {status:response.status,data:(await response.json() as any).data}
}
after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve())); db.close();fs.rmSync(root,{recursive:true,force:true})})

test('没有任务时生图日志统计返回数字零',async()=>{
  const response=await api('GET','/admin/stats/summary',undefined,admin)
  assert.equal(response.status,200)
  for(const field of ['total_tasks','total_completed','total_failed','total_points_consumed','active_users']) assert.equal(response.data[field],0,field)
})

test('功能提示词接口仅管理员可编辑，用户和匿名请求不能修改配置',async()=>{
  assert.equal((await api('GET','/admin/feature-prompts')).status,401)
  assert.equal((await api('GET','/admin/feature-prompts',undefined,user)).status,403)
  assert.equal((await api('GET','/admin/feature-prompts',undefined,admin)).status,200)
  assert.equal((await api('PATCH','/admin/feature-prompts/1',{system_prompt:'blocked'},user)).status,403)
})
test('内置快照只补空配置，功能编辑后公共接口立即生效，空值和自定义值重启均保留',async()=>{
  const initial = (await api('GET','/admin/feature-prompts',undefined,admin)).data
  for(const f of FEATURE_PROMPTS) assert.equal(initial.find((row:any)=>row.feature_id===f.feature_id).system_prompt,f.system_prompt)
  const row = initial.find((r:any)=>r.feature_id==='change-bg')
  assert.equal((await api('PATCH',`/admin/feature-prompts/${row.id}`,{system_prompt:123},admin)).status,400)
  assert.equal((await api('PATCH',`/admin/feature-prompts/${row.id}`,{system_prompt:'后台编辑的提示词 {user_prompt}'},admin)).status,200)
  assert.equal((await api('GET','/feature-prompts/change-bg')).data.system_prompt,'后台编辑的提示词 {user_prompt}')
  initSchema()
  assert.equal((await api('GET','/feature-prompts/change-bg')).data.system_prompt,'后台编辑的提示词 {user_prompt}')
  await api('PATCH',`/admin/feature-prompts/${row.id}`,{system_prompt:''},admin)
  initSchema()
  assert.equal((await api('GET','/feature-prompts/change-bg')).data.system_prompt,'')
  for(const id of ['missing','toString','__proto__']) assert.equal((await api('GET',`/feature-prompts/${id}`)).data,null)
})
test('前台摄影元素公共读取仍正常返回默认配置',async()=>{
  const visible=(await api('GET','/photography/elements')).data
  assert.equal(visible.length,PHOTOGRAPHY_ELEMENTS.length)
  assert.ok(visible[0].prompts['gpt-image-2'].length)
})
