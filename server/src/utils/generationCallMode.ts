import { db } from '../db/index.js'
import { decryptKey, encryptKey, maskKey } from './crypto.js'
import { ProviderContextError } from './channelModel.js'
import type { ProviderRuntimeConfig } from '../providers/types.js'

export const CALL_MODE_CLIENT = 'client_direct'
export const CALL_MODE_SERVER = 'server_relay'
export type GenerationCallMode = typeof CALL_MODE_CLIENT | typeof CALL_MODE_SERVER

export const MISSING_SERVER_KEY = '请先在个人设置保存服务器 Key'

export interface GenerationPrefs {
  generation_call_mode: GenerationCallMode
  server_key_refs: string[]
  server_key_hints: Record<string, string>
  /** 已切回本地直连，但这把 Key 还要给未结束的中转任务轮询用。 */
  relay_tasks_holding_key?: number
}

export function normalizeCallMode(value: unknown): GenerationCallMode | null {
  return value === CALL_MODE_CLIENT || value === CALL_MODE_SERVER ? value : null
}

export function providerIdFromKeyRef(keyRef: string): number | null {
  const match = /^platform:(\d+)$/.exec(keyRef.trim())
  if (!match) return null
  const id = Number(match[1])
  return Number.isInteger(id) && id > 0 ? id : null
}

export function keyRefForProvider(providerId: number): string {
  return `platform:${providerId}`
}

/** 未结束的服务器中转任务。终态只有 completed / failed，转存中的 importing 也算还在用 Key。 */
function countActiveUserRelayTasks(userId: number, providerId?: number): number {
  const row = (providerId
    ? db.prepare(`
        SELECT COUNT(*) AS c FROM generation_tasks
        WHERE user_id = ?
          AND COALESCE(user_relay, 0) = 1
          AND status NOT IN ('completed', 'failed')
          AND (channel_provider_id = ? OR channel_provider_id IS NULL)
      `).get(userId, providerId)
    : db.prepare(`
        SELECT COUNT(*) AS c FROM generation_tasks
        WHERE user_id = ?
          AND COALESCE(user_relay, 0) = 1
          AND status NOT IN ('completed', 'failed')
      `).get(userId)) as { c: number } | undefined
  return Number(row?.c) || 0
}

function listRelayKeyRefs(userId: number): Pick<GenerationPrefs, 'server_key_refs' | 'server_key_hints'> {
  const keys = db.prepare(`SELECT provider_id, key_hint FROM user_relay_keys WHERE user_id = ? ORDER BY provider_id ASC`).all(userId) as Array<{ provider_id: number; key_hint: string }>
  const server_key_hints: Record<string, string> = {}
  const server_key_refs = keys.map((key) => {
    const ref = keyRefForProvider(key.provider_id)
    if (key.key_hint) server_key_hints[ref] = key.key_hint
    return ref
  })
  return { server_key_refs, server_key_hints }
}

/**
 * 本地直连不保留空闲的服务器 Key。
 * 账号上还有未结束的 user_relay 任务时留下，下一轮轮询和补派发仍要解密这把 Key。
 * 返回仍被这些任务占住的数量；为 0 且当前是本地直连时会删掉 Key。
 */
export function releaseIdleRelayKeys(userId: number): number {
  const active = countActiveUserRelayTasks(userId)
  if (active === 0 && readCallMode(userId) === CALL_MODE_CLIENT) {
    db.prepare(`DELETE FROM user_relay_keys WHERE user_id = ?`).run(userId)
  }
  return active
}

/** 本地直连在没有未结束中转任务时清掉残留 Key。有任务则保留，并告诉调用方还占着几条。 */
export function readGenerationPrefs(userId: number): GenerationPrefs {
  const mode = readCallMode(userId)
  if (mode === CALL_MODE_CLIENT) {
    const holding = releaseIdleRelayKeys(userId)
    if (holding > 0) {
      return {
        generation_call_mode: CALL_MODE_CLIENT,
        ...listRelayKeyRefs(userId),
        relay_tasks_holding_key: holding,
      }
    }
    return { generation_call_mode: CALL_MODE_CLIENT, server_key_refs: [], server_key_hints: {} }
  }
  return { generation_call_mode: CALL_MODE_SERVER, ...listRelayKeyRefs(userId) }
}

export function readCallMode(userId: number): GenerationCallMode {
  const row = db.prepare(`SELECT generation_call_mode FROM users WHERE id = ?`).get(userId) as { generation_call_mode?: string } | undefined
  return normalizeCallMode(row?.generation_call_mode) || CALL_MODE_CLIENT
}

export function setCallMode(userId: number, mode: GenerationCallMode): GenerationPrefs {
  db.transaction(() => {
    db.prepare(`UPDATE users SET generation_call_mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(mode, userId)
    // 新任务立刻走本地直连；未结束的中转任务还要 Key，空闲时才删。
    if (mode === CALL_MODE_CLIENT) releaseIdleRelayKeys(userId)
  })()
  return readGenerationPrefs(userId)
}

export function redactSecretText(message: string, secret?: string): string {
  let out = String(message || '').replace(/Bearer\s+\S+/gi, 'Bearer ***').replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-***')
  if (secret && secret.length >= 6) out = out.split(secret).join('***')
  return out.slice(0, 500)
}

interface ToapisProvider {
  id: number
  name: string
  base_url: string
  adapter: string
  status: string
  code: string
}

export function loadToapisProvider(providerId: number): ToapisProvider {
  const row = db.prepare(`
    SELECT id, code, name, base_url, adapter, status FROM api_providers WHERE id = ?
  `).get(providerId) as ToapisProvider | undefined
  if (!row || row.status !== 'active' || row.adapter !== 'toapis') {
    throw Object.assign(new Error('当前只开放平台 ToAPIs'), { status: 400 })
  }
  return row
}

function loadRelayKeyRow(userId: number, providerId: number) {
  return db.prepare(`
    SELECT encrypted_key, key_iv, key_tag, key_hint FROM user_relay_keys WHERE user_id = ? AND provider_id = ?
  `).get(userId, providerId) as { encrypted_key: string; key_iv: string; key_tag: string; key_hint: string } | undefined
}

export function userHasRelayKey(userId: number, providerId?: number): boolean {
  if (providerId) return !!loadRelayKeyRow(userId, providerId)
  const row = db.prepare(`SELECT 1 FROM user_relay_keys WHERE user_id = ? LIMIT 1`).get(userId)
  return !!row
}

function decryptRelayKey(row: { encrypted_key: string; key_iv: string; key_tag: string }): string {
  try {
    const plain = decryptKey({ ciphertext: row.encrypted_key, iv: row.key_iv, tag: row.key_tag }).trim()
    if (!plain) throw new Error('empty')
    return plain
  } catch {
    throw Object.assign(new Error('服务器 Key 无法读取，请在个人设置重新保存'), { status: 400 })
  }
}

export function readRelayKey(userId: number, providerId: number): string {
  const row = loadRelayKeyRow(userId, providerId)
  if (!row) throw Object.assign(new Error(MISSING_SERVER_KEY), { status: 400 })
  return decryptRelayKey(row)
}

export function saveRelayKey(userId: number, providerId: number, apiKey: string): GenerationPrefs {
  const plain = apiKey.trim()
  if (!plain || plain.length > 2000 || /[\r\n]/.test(plain)) {
    throw Object.assign(new Error('请填写有效的 API Key'), { status: 400 })
  }
  loadToapisProvider(providerId)
  const encrypted = encryptKey(plain)
  const hint = maskKey(plain)
  db.transaction(() => {
    const mode = db.prepare(`SELECT generation_call_mode FROM users WHERE id = ?`).get(userId) as { generation_call_mode?: string } | undefined
    if (normalizeCallMode(mode?.generation_call_mode) !== CALL_MODE_SERVER) {
      throw Object.assign(new Error('当前是本地直连，Key 不会保存到服务器'), { status: 400 })
    }
    db.prepare(`
      INSERT INTO user_relay_keys (user_id, provider_id, encrypted_key, key_iv, key_tag, key_hint, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, provider_id) DO UPDATE SET
        encrypted_key = excluded.encrypted_key,
        key_iv = excluded.key_iv,
        key_tag = excluded.key_tag,
        key_hint = excluded.key_hint,
        updated_at = CURRENT_TIMESTAMP
    `).run(userId, providerId, encrypted.ciphertext, encrypted.iv, encrypted.tag, hint)
  })()
  return readGenerationPrefs(userId)
}

export function deleteRelayKey(userId: number, providerId: number): GenerationPrefs {
  const active = countActiveUserRelayTasks(userId, providerId)
  if (active > 0) {
    throw Object.assign(
      new Error(`还有 ${active} 个服务器中转任务未结束，Key 会等它们完成后再删除`),
      { status: 409 },
    )
  }
  db.prepare(`DELETE FROM user_relay_keys WHERE user_id = ? AND provider_id = ?`).run(userId, providerId)
  return readGenerationPrefs(userId)
}

export function resolveUserRelayContext(userId: number, providerId: number): { config: ProviderRuntimeConfig } {
  let provider: ToapisProvider
  try {
    provider = loadToapisProvider(providerId)
  } catch (error) {
    throw new ProviderContextError(error instanceof Error ? error.message : '渠道不可用', 400)
  }
  let apiKey = ''
  try {
    apiKey = readRelayKey(userId, providerId)
  } catch (error) {
    throw new ProviderContextError(error instanceof Error ? error.message : MISSING_SERVER_KEY, 400)
  }
  return {
    config: {
      providerId: provider.id,
      code: provider.code,
      name: provider.name,
      baseUrl: provider.base_url,
      apiKey,
      providerTaskKind: 'image',
    },
  }
}

const FALLBACK_BASES = ['https://toapis.cn', 'https://toapis.com']

function candidateBases(primary: string): string[] {
  return [...new Set([primary, ...FALLBACK_BASES]
    .filter((base) => /^https?:\/\//i.test(base))
    .map((base) => base.replace(/\/+$/, '')))]
}

async function toapisGet(baseUrl: string, path: string, apiKey: string): Promise<any> {
  let last = '上游暂时无法连接'
  for (const base of candidateBases(baseUrl)) {
    try {
      const res = await fetch(`${base}${path}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(20_000),
      })
      const text = await res.text()
      let json: any = null
      try { json = text ? JSON.parse(text) : null } catch { /* 非 JSON */ }
      if (res.status === 401 || res.status === 403) {
        throw Object.assign(new Error('上游拒绝了这把 Key'), { status: 400 })
      }
      if (!res.ok) {
        const message = json?.message || json?.error?.message || `连接失败（HTTP ${res.status}）`
        throw Object.assign(new Error(redactSecretText(message, apiKey)), { status: 502 })
      }
      return json
    } catch (error) {
      if ((error as { status?: number }).status) throw error
      last = '上游暂时无法连接'
    }
  }
  throw Object.assign(new Error(last), { status: 502 })
}

export async function testRelayKey(userId: number, providerId: number, draft?: string): Promise<{ ok: boolean; message: string }> {
  const mode = readCallMode(userId)
  if (mode !== CALL_MODE_SERVER) throw Object.assign(new Error('当前是本地直连，不会用服务器测试 Key'), { status: 400 })
  const provider = loadToapisProvider(providerId)
  const apiKey = draft?.trim() ? draft.trim() : readRelayKey(userId, providerId)
  if (draft?.trim() && (apiKey.length > 2000 || /[\r\n]/.test(apiKey))) {
    throw Object.assign(new Error('请填写有效的 API Key'), { status: 400 })
  }
  await toapisGet(provider.base_url, '/v1/models', apiKey)
  return { ok: true, message: '连接成功' }
}

export async function queryRelayBalance(userId: number, providerId: number) {
  const mode = readCallMode(userId)
  if (mode !== CALL_MODE_SERVER) throw Object.assign(new Error('当前是本地直连，余额由浏览器直接查询'), { status: 400 })
  const provider = loadToapisProvider(providerId)
  const apiKey = readRelayKey(userId, providerId)
  const json = await toapisGet(provider.base_url, '/v1/balance', apiKey)
  if (json?.success === false || json?.error) {
    throw Object.assign(new Error(redactSecretText(json?.message || json?.error?.message || '查询余额失败', apiKey)), { status: 502 })
  }
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    unlimited: json?.unlimited_quota === true,
    remainCredits: num(json?.remain_credits),
    usedCredits: num(json?.used_credits),
    creditsPerUsd: num(json?.credits_per_usd),
  }
}
