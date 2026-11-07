import type Database from 'better-sqlite3'
import { FEATURE_PROMPTS, PHOTOGRAPHY_ELEMENTS } from '../configs/generationPrompts.js'

/** 恢复后台配置时只补空内容；不覆盖已有编辑，后续重启也不重置管理员保存的空值。 */
export function initEditableGenerationPrompts(db: Database.Database): void {
  const key = 'migration_editable_generation_prompts_v1'
  if (db.prepare('SELECT value FROM system_config WHERE key = ?').get(key)) return
  db.transaction(() => {
    const insertFeature = db.prepare('INSERT OR IGNORE INTO feature_prompts(feature_id,system_prompt,user_prompt_label,user_prompt_placeholder) VALUES (?,?,?,?)')
    const fillFeature = db.prepare(`UPDATE feature_prompts SET system_prompt = ?
      WHERE feature_id = ? AND TRIM(COALESCE(system_prompt, '')) = ''`)
    for (const f of FEATURE_PROMPTS) {
      insertFeature.run(f.feature_id,f.system_prompt,f.user_prompt_label,f.user_prompt_placeholder)
      fillFeature.run(f.system_prompt, f.feature_id)
    }
    const insertElement = db.prepare('INSERT OR IGNORE INTO photography_elements(name,label,max_images,sort_order) VALUES (?,?,?,?)')
    const insertPrompt = db.prepare('INSERT OR IGNORE INTO photography_element_prompts(element_id,model_id,system_prompt) VALUES (?,?,?)')
    const fillPrompt = db.prepare("UPDATE photography_element_prompts SET system_prompt = ? WHERE element_id = ? AND model_id = ? AND TRIM(system_prompt) = ''")
    const logical = db.prepare("SELECT code FROM ai_logical_models WHERE kind='image' AND status='active' AND deleted_at IS NULL").all() as Array<{code:string}>
    for (const e of PHOTOGRAPHY_ELEMENTS) {
      insertElement.run(e.name,e.label,e.max_images,e.sort_order)
      const row = db.prepare('SELECT id FROM photography_elements WHERE name=?').get(e.name) as {id:number}
      const existing = Object.values(e.prompts)
      const common = new Set(existing).size === 1 ? existing[0] : ''
      for (const code of new Set([...Object.keys(e.prompts), ...logical.map(m=>m.code)])) {
        const prompt = e.prompts[code] ?? common
        insertPrompt.run(row.id,code,prompt)
        fillPrompt.run(prompt,row.id,code)
      }
    }
    db.prepare('INSERT INTO system_config(key,value) VALUES (?,?)').run(key,'done')
  })()
}
