import type Database from 'better-sqlite3'

/** 生图、视频及 Sunburst 使用权限。SQLite 用 0/1，接口给前端布尔值。 */
export function migrateGenerationPermissions(database: Pick<Database.Database, 'exec' | 'prepare'>): void {
  try { database.exec(`ALTER TABLE users ADD COLUMN image_enabled INTEGER NOT NULL DEFAULT 1`) } catch { /* column already exists */ }
  try { database.exec(`ALTER TABLE users ADD COLUMN video_enabled INTEGER NOT NULL DEFAULT 0`) } catch { /* column already exists */ }
  const sunburst = database.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'sunburst_enabled'").get()
  if (!sunburst) database.exec('ALTER TABLE users ADD COLUMN sunburst_enabled INTEGER NOT NULL DEFAULT 0')
}

type GenerationFlagsRow = Partial<Record<'image_enabled' | 'video_enabled' | 'sunburst_enabled', number | boolean | null>>

export function generationFlags(row: GenerationFlagsRow | null | undefined) {
  return {
    image_enabled: row == null || row.image_enabled == null ? true : !!row.image_enabled,
    video_enabled: !!row?.video_enabled,
    sunburst_enabled: !!row?.sunburst_enabled,
  }
}
