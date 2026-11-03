import type Database from 'better-sqlite3'

/** 生图调用方式：本地直连不落 Key；服务器中转才加密保存用户 Key。 */
export function initCallModeSchema(db: Database.Database): void {
  const add = (sql: string) => { try { db.exec(sql) } catch { /* column exists */ } }
  add(`ALTER TABLE users ADD COLUMN generation_call_mode TEXT NOT NULL DEFAULT 'client_direct'`)
  add(`ALTER TABLE generation_tasks ADD COLUMN user_relay INTEGER NOT NULL DEFAULT 0`)

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_relay_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_id INTEGER NOT NULL REFERENCES api_providers(id) ON DELETE CASCADE,
      encrypted_key TEXT NOT NULL,
      key_iv TEXT NOT NULL,
      key_tag TEXT NOT NULL,
      key_hint TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, provider_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_relay_keys_owner ON user_relay_keys(user_id);
  `)
}
