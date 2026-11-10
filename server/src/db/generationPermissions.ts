/** 图片 / 视频使用权限。SQLite 用 0/1，接口给前端布尔值。 */

export function migrateGenerationPermissions(database: { exec: (sql: string) => void }): void {
  try { database.exec(`ALTER TABLE users ADD COLUMN image_enabled INTEGER NOT NULL DEFAULT 1`) } catch { /* column already exists */ }
  try { database.exec(`ALTER TABLE users ADD COLUMN video_enabled INTEGER NOT NULL DEFAULT 0`) } catch { /* column already exists */ }
}

export function generationFlags(row: { image_enabled?: number | boolean | null; video_enabled?: number | boolean | null } | null | undefined) {
  return {
    image_enabled: row == null || row.image_enabled == null ? true : !!row.image_enabled,
    video_enabled: !!row?.video_enabled,
  }
}
