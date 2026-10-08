import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getUserPrompt } from '../src/utils/userPrompt.js'
import { toCachedTaskRecord } from '../src/services/taskListCache.js'
import { taskListSelect } from '../server/src/utils/taskList.js'
import Database from 'better-sqlite3'

test('generated prompt never substitutes for absent user input', () => {
  for (const feature_id of [undefined, 'free-gen', 'clothes-swap', 'ai-photography', 'suite-gen']) {
    const task = { feature_id, prompt: 'SYSTEM_SECRET', user_prompt: '' }
    assert.equal(getUserPrompt(task), '')
    assert.equal(getUserPrompt({ ...task, user_prompt: 'USER_INPUT' }), 'USER_INPUT')
  }
  assert.equal(getUserPrompt({}), '')
})

test('legacy canvas records fail closed until user-input provenance is explicit', () => {
  const task = { feature_id: 'design-canvas', user_prompt: 'AI_GENERATED_SECRET' }
  assert.equal(getUserPrompt(task), '')
  assert.equal(getUserPrompt({ ...task, user_prompt_source: 'user', user_prompt: 'USER_INPUT' }), 'USER_INPUT')
})

test('refresh cache preserves user input and provenance without persisting execution prompt', () => {
  const task = { id: 1, model: 'image2', resolution: '1K', aspectRatio: '1:1', status: 'completed', created_at: '2026-10-08', feature_id: 'design-canvas', user_prompt_source: 'user', user_prompt: 'USER_INPUT', prompt: 'SYSTEM_SECRET' }
  const cached = toCachedTaskRecord(task)!
  assert.equal(getUserPrompt(cached), 'USER_INPUT')
  assert.equal(cached.prompt, '')
  assert.ok(!JSON.stringify(cached).includes('SYSTEM_SECRET'))
})

test('list SQL carries original user input even when model prompt exceeds list limit', () => {
  const db = new Database(':memory:')
  try {
    const select = taskListSelect('t')
    const columns = [...new Set([...select.matchAll(/t\.(\w+)/g)].map(m => m[1]))]
    db.exec(`CREATE TABLE generation_tasks (${columns.map(c => `${c} TEXT`).join(', ')})`)
    const input = 'USER_INPUT'.repeat(100)
    db.prepare('INSERT INTO generation_tasks (prompt, user_prompt, user_prompt_source) VALUES (?, ?, ?)').run('SYSTEM_SECRET'.repeat(100), input, 'user')
    const row = db.prepare(`SELECT ${select} FROM generation_tasks t`).get() as { user_prompt: string; user_prompt_source: string }
    assert.equal(row.user_prompt, input)
    assert.equal(row.user_prompt_source, 'user')
  } finally { db.close() }
})
