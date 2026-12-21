import type Database from 'better-sqlite3'

export function initVideoSchema(database: Database.Database): void {
  try { database.exec(`ALTER TABLE ai_models ADD COLUMN supports_video INTEGER NOT NULL DEFAULT 0`) } catch { /* column exists */ }
  database.exec(`
    CREATE TABLE IF NOT EXISTS video_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_no VARCHAR(64) NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      logical_model_id INTEGER REFERENCES ai_logical_models(id),
      channel_model_id INTEGER REFERENCES ai_models(id),
      channel_provider_id INTEGER REFERENCES api_providers(id),
      provider_code VARCHAR(50),
      provider_task_id VARCHAR(255),
      provider_key_id INTEGER,
      mode VARCHAR(20) NOT NULL DEFAULT 'text',
      prompt TEXT NOT NULL,
      resolution VARCHAR(20),
      ratio VARCHAR(20),
      duration INTEGER,
      audio INTEGER NOT NULL DEFAULT 1,
      prompt_expansion_mode VARCHAR(30),
      input_media TEXT,
      result_url TEXT,
      status VARCHAR(50) NOT NULL DEFAULT 'submitted',
      progress INTEGER,
      error_code VARCHAR(100),
      error_message TEXT,
      points_cost REAL NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMP NULL
    );
    CREATE INDEX IF NOT EXISTS idx_video_tasks_user ON video_tasks(user_id);
    CREATE INDEX IF NOT EXISTS idx_video_tasks_status ON video_tasks(status);
  `)
  try { database.exec(`ALTER TABLE video_tasks ADD COLUMN prompt_expansion_mode VARCHAR(30)`) } catch { /* column exists */ }
}
