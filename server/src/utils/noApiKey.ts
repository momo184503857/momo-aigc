/** 拒绝把用户 API Key 写进本服务。只检查顶层字段，避免误伤提示词正文。 */
const SECRET_FIELDS = new Set(['key', 'apikey', 'api_key', 'authorization', 'secret', 'access_token', 'x_api_key'])

export function findSecretField(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  for (const [name, value] of Object.entries(body as Record<string, unknown>)) {
    const norm = name.toLowerCase().replace(/-/g, '_')
    if (!SECRET_FIELDS.has(norm)) continue
    if (value == null) continue
    if (typeof value === 'string' && value.trim() === '') continue
    return name
  }
  return null
}
