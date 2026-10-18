import type Database from 'better-sqlite3'

export function initImageRetentionSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS image_retention_assets (
      id TEXT PRIMARY KEY, url TEXT NOT NULL, storage_mode TEXT NOT NULL,
      bucket TEXT NOT NULL, endpoint TEXT NOT NULL, object_key TEXT NOT NULL,
      scope TEXT NOT NULL, stored_at INTEGER NOT NULL, last_used_at INTEGER,
      expires_at INTEGER NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0,
      upload_pending INTEGER NOT NULL DEFAULT 0, permanent INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
      deleted_at INTEGER, last_error TEXT NOT NULL DEFAULT '', delete_attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_image_retention_url ON image_retention_assets(url);
    CREATE INDEX IF NOT EXISTS idx_image_retention_due
      ON image_retention_assets(status, permanent, expires_at);
    CREATE TABLE IF NOT EXISTS image_retention_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, started_at INTEGER NOT NULL,
      finished_at INTEGER, summary TEXT NOT NULL DEFAULT '{}'
    );
  `)
}
