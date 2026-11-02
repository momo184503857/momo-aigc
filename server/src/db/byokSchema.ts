import type Database from 'better-sqlite3'

/** 用户自带 Key：任务标记为浏览器直连，渠道配置壳不含任何密钥列。 */
export function initByokSchema(db: Database.Database): void {
  const add = (sql: string) => { try { db.exec(sql) } catch { /* column exists */ } }
  add(`ALTER TABLE generation_tasks ADD COLUMN client_direct INTEGER NOT NULL DEFAULT 0`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_channel_ref TEXT`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_key_ref TEXT`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_base_url TEXT`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_adapter TEXT`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_upstream_model TEXT`)
  add(`ALTER TABLE generation_tasks ADD COLUMN client_logical_code TEXT`)

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      base_url TEXT NOT NULL,
      adapter TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_user_channels_owner ON user_channels(user_id);

    CREATE TABLE IF NOT EXISTS user_channel_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES user_channels(id) ON DELETE CASCADE,
      model_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      logical_model_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(channel_id, model_id)
    );
  `)
}
