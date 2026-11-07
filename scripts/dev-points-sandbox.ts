/** 持久的本地积分验收环境：独立 SQLite、独立图片目录、模拟上游，无付费调用。 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import sharp from 'sharp'
const root = path.resolve('.ui-test-output/points-sandbox')
fs.mkdirSync(root, { recursive: true })
fs.chmodSync(root, 0o700)
const jwtPath = path.join(root, 'jwt-secret')
if (!fs.existsSync(jwtPath)) fs.writeFileSync(jwtPath, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
Object.assign(process.env, {
  MOMO_DB_PATH: path.join(root, 'momo.db'), MOMO_UPLOADS_ROOT: path.join(root, 'uploads'),
  MOMO_THUMBNAILS_ROOT: path.join(root, 'thumbnails'), JWT_SECRET: fs.readFileSync(jwtPath, 'utf8').trim(),
  ENCRYPTION_KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
  OSS_ACCESS_KEY_ID: '', OSS_ACCESS_KEY_SECRET: '', OSS_BUCKET: '', OSS_RESULT_IMPORT_WORKER_URL: '',
  SMTP_HOST: '',
})
const { db } = await import('../server/src/db/index.js')
const { initSchema } = await import('../server/src/db/schema.js')
const { hashPassword } = await import('../server/src/utils/password.js')
initSchema()
const sandboxPassword = 'points-local-2026'
const copiedUsers = !!db.prepare("SELECT 1 FROM system_config WHERE key = 'points_sandbox_users_source'").get()
if (!copiedUsers) {
  // 兼容已创建的测试库：改名保留用户 ID、积分与历史流水。
  db.transaction(() => {
    const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get()
    const legacy = db.prepare("SELECT id FROM users WHERE username = 'points-admin' AND role = 'admin'").get() as { id: number } | undefined
    if (!admin && legacy) {
      db.prepare("UPDATE users SET username = 'admin', password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run(hashPassword('admin123'), legacy.id)
    } else if (!admin) {
      db.prepare("INSERT INTO users(username,password_hash,role,status,points) VALUES ('admin',?,'admin','active',0)")
        .run(hashPassword('admin123'))
    }
  })()
  for (const [username, role] of [['points-user', 'user']]) {
    if (!db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
      db.prepare('INSERT INTO users(username,password_hash,role,status,points) VALUES (?,?,?,\'active\',0)').run(username, hashPassword(sandboxPassword), role)
    }
  }
}
const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1024"><rect width="768" height="1024" fill="#eeeae4"/><rect x="64" y="240" width="640" height="480" rx="24" fill="#d6d0c6"/><text x="384" y="440" text-anchor="middle" font-family="sans-serif" font-size="40" fill="#333">LOCAL TEST</text><text x="384" y="520" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#555">Mock result - no paid API call</text></svg>')).png().toBuffer()
let origin = ''
const mock = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/result.png') { res.setHeader('content-type', 'image/png'); res.end(png); return }
    if (req.method === 'POST' && req.url === '/v1/images/generations') {
      const data = JSON.parse(body)
      res.end(JSON.stringify({ id: `mock-${String(data.prompt).includes('[fail]') ? 'fail' : 'ok'}-${Date.now()}` })); return
    }
    if (req.url?.startsWith('/v1/images/generations/')) {
      const id = req.url.split('/').pop()!, failed = id.includes('-fail-')
      const ready = Date.now() - Number(id.split('-').pop()) > 2500
      res.end(JSON.stringify({ status: ready ? (failed ? 'failed' : 'completed') : 'in_progress', progress: ready ? 100 : 40,
        ...(ready && failed ? { error: { code: 'MOCK_FAILED', message: '本地模拟失败，用于检查自动退款' } } : {}),
        result: { data: ready && !failed ? [{ url: `${origin}/result.png` }] : [] } })); return
    }
    if (req.url === '/v1/uploads/images') { res.end(JSON.stringify({ data: { url: `${origin}/result.png` } })); return }
    if (req.url === '/v1/models') { res.end(JSON.stringify({ data: [{ id: 'mock-local' }] })); return }
    if (req.url === '/v1/chat/completions') {
      res.end(JSON.stringify({ choices: [{ message: { content: '本地模拟文字回复，暂不扣积分。' } }] })); return
    }
    res.statusCode = 404; res.end('{}')
  })
})
mock.listen(0, '127.0.0.1'); await new Promise<void>(r => mock.once('listening', r))
origin = `http://127.0.0.1:${(mock.address() as any).port}`
const provider = db.prepare("SELECT id FROM api_providers WHERE code='toapis' LIMIT 1").get() as any
// 渠道始终使用本地模拟服务；用户可由显式的一次性线上只读复制提供。
db.prepare("UPDATE api_providers SET status='disabled'").run()
db.prepare("UPDATE api_providers SET status='active', name='本地模拟渠道', base_url=? WHERE id=?").run(origin, provider.id)
const modelCodes = ['gpt-image-2','gpt-image-2.5','gemini-3-pro-image-preview','gemini-3.1-flash-image-preview','gemini-nano-banana-2.1']
db.prepare("UPDATE ai_models SET status='disabled'").run()
db.prepare("UPDATE ai_models SET status='active', route_enabled=1 WHERE provider_id=? AND (supports_chat=1 OR logical_model_id IN (SELECT id FROM ai_logical_models WHERE code IN (?,?,?,?,?)))").run(provider.id, ...modelCodes)
const initialPrices: Record<string, Record<string, number>> = {
  'gpt-image-2': { '1K': 0.10, '2K': 0.15, '4K': 0.20 },
  'gpt-image-2.5': { '1K': 0.15, '2K': 0.25, '4K': 0.30 },
  'gemini-3-pro-image-preview': { '1K': 0.35, '2K': 0.42, '4K': 0.56 },
  'gemini-3.1-flash-image-preview': { '1K': 0.21, '2K': 0.28, '4K': 0.42 },
  'gemini-nano-banana-2.1': { '1K': 0.15, '2K': 0.20, '4K': 0.25 },
}
if (!db.prepare("SELECT 1 FROM system_config WHERE key='points_sandbox_prices_v1'").get()) {
  for (const [code, prices] of Object.entries(initialPrices)) db.prepare('UPDATE ai_logical_models SET sale_pricing=? WHERE code=?').run(JSON.stringify(prices),code)
  db.prepare("INSERT INTO system_config(key,value) VALUES('points_sandbox_prices_v1','done')").run()
}
if (!db.prepare('SELECT 1 FROM api_provider_keys WHERE provider_id=?').get(provider.id)) {
  db.prepare("INSERT INTO api_provider_keys(provider_id,name,encrypted_key,key_iv,key_tag,key_hint,priority,status) VALUES (?,'本地模拟 Key','sandbox-only-key','','','sandbox',1,'active')").run(provider.id)
}
db.close()
const backend = spawn(process.execPath, ['--import','tsx','server/src/index.ts'], { env: { ...process.env, PORT: '3007' }, stdio: ['ignore','pipe','pipe'] })
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5273','--strictPort'], { env: { ...process.env, MOMO_API_TARGET: 'http://127.0.0.1:3007' }, stdio: ['ignore','pipe','pipe'] })
const log = fs.createWriteStream(path.join(root,'services.log'), { flags: 'a' })
for (const child of [backend,frontend]) { child.stdout!.pipe(log,{end:false}); child.stderr!.pipe(log,{end:false}) }
console.log('本地积分测试环境： http://127.0.0.1:5273')
console.log('管理后台： http://127.0.0.1:5273/admin.html#/users')
if (copiedUsers) console.log('当前用户已从线上复制，请使用线上原账号密码登录；余额为复制时快照。')
else console.log(`测试管理员 admin / admin123；普通用户 points-user / ${sandboxPassword}`)
console.log('可在后台充值，再测试生图。提示词带 [fail] 可测试失败退款。')
console.log('此环境只调用本机模拟上游；真实业务库与服务器完全不变。Ctrl+C 停止，测试数据保留。')
let closing = false
function stop() {
  if (closing) return
  closing = true
  backend.kill('SIGTERM'); frontend.kill('SIGTERM'); mock.close()
  setTimeout(() => { backend.kill('SIGKILL'); frontend.kill('SIGKILL'); process.exit() }, 3000).unref()
}
for (const child of [backend,frontend]) child.on('exit', code => { if (!closing) { console.error(`测试服务退出：${code}，详见 ${path.join(root,'services.log')}`); stop() } })
process.on('SIGINT',stop); process.on('SIGTERM',stop)
