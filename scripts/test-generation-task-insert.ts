import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import {
  CLIENT_DIRECT_GENERATION_INSERT_SQL,
  assertGenerationInsertAligned,
  clientDirectGenerationInsertArgs,
  describeGenerationInsert,
  type ClientDirectGenerationInsert,
} from '../server/src/utils/generationTaskInsert.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const routeSource = fs.readFileSync(path.join(root, 'server/src/routes/generations.ts'), 'utf8')

const { columns, values } = describeGenerationInsert(CLIENT_DIRECT_GENERATION_INSERT_SQL)
const directIndex = columns.indexOf('client_direct')
assert.equal(directIndex, columns.indexOf('logical_model_id') + 1)
assert.equal(values[directIndex], '1', 'client_direct 必须是字面量 1，不能再占一个占位符')
assert.equal(columns.at(-1), 'channel_model_id')
assert.equal(values.at(-1), '?')
assert.equal(values[columns.indexOf('toapis_task_id')], "''")
assert.equal(values[columns.indexOf('suite_id')], '?')
assert.equal(values[columns.indexOf('point_index')], '?')

const sample: ClientDirectGenerationInsert = {
  taskNo: 'gen-test-1',
  userId: 42,
  clientBusinessId: 'biz-9',
  model: 'logical-code',
  prompt: 'a cat',
  size: '1:1',
  resolution: '2K',
  aspectRatio: '1:1',
  templateImageIdsJson: '["t1"]',
  inputImageUrlsJson: '["https://example.com/a.png"]',
  featureId: 'free-gen',
  userPrompt: 'a cat',
  supplementaryImagesJson: '[{"name":"ref","url":"https://example.com/s.png"}]',
  promptSegmentsJson: '{"style":"x"}',
  negativePrompt: 'blur',
  suiteId: 7,
  pointIndex: 0,
  logicalModelId: 11,
  channelRef: 'platform-model:5',
  keyRef: 'platform:8',
  baseUrl: 'https://toapis.com',
  adapter: 'toapis',
  upstreamModel: 'gpt-image-2',
  logicalCode: 'logical-code',
  channelModelId: 5,
}
const args = clientDirectGenerationInsertArgs(sample)
assert.equal(columns.length, values.length)
assert.equal(values.filter((value) => value === '?').length, args.length)
assert.equal(columns.length, 33)
assert.equal(args.length, 25)
assertGenerationInsertAligned(CLIENT_DIRECT_GENERATION_INSERT_SQL, args.length)

const db = new Database(':memory:')
db.exec(`
  CREATE TABLE generation_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_no TEXT,
    user_id INTEGER NOT NULL,
    toapis_task_id TEXT NOT NULL,
    client_business_id TEXT,
    model TEXT NOT NULL,
    prompt TEXT NOT NULL,
    size TEXT,
    resolution TEXT,
    aspect_ratio TEXT,
    n INTEGER NOT NULL DEFAULT 1,
    template_image_ids TEXT,
    input_image_urls TEXT,
    result_image_urls TEXT,
    status TEXT NOT NULL DEFAULT 'submitted',
    progress INTEGER,
    feature_id TEXT,
    user_prompt TEXT DEFAULT '',
    user_prompt_source TEXT DEFAULT '',
    points_cost REAL NOT NULL DEFAULT 0,
    points_balance_after REAL,
    supplementary_images TEXT DEFAULT '[]',
    prompt_segments TEXT DEFAULT '{}',
    negative_prompt TEXT DEFAULT '',
    suite_id INTEGER,
    point_index INTEGER,
    logical_model_id INTEGER,
    client_direct INTEGER NOT NULL DEFAULT 0,
    client_channel_ref TEXT,
    client_key_ref TEXT,
    client_base_url TEXT,
    client_adapter TEXT,
    client_upstream_model TEXT,
    client_logical_code TEXT,
    channel_model_id INTEGER,
    provider_task_id TEXT,
    remark TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`)

const insert = db.prepare(CLIENT_DIRECT_GENERATION_INSERT_SQL)
assert.doesNotThrow(() => insert.run(...args))
const nullable = clientDirectGenerationInsertArgs({
  ...sample,
  taskNo: 'gen-test-nulls',
  clientBusinessId: null,
  templateImageIdsJson: null,
  featureId: null,
  userPrompt: '',
  negativePrompt: '',
  suiteId: null,
  pointIndex: null,
  logicalCode: null,
  channelModelId: null,
})
assert.doesNotThrow(() => insert.run(...nullable))

const row = db.prepare(`SELECT * FROM generation_tasks WHERE task_no = ?`).get('gen-test-1') as Record<string, unknown>
assert.equal(row.toapis_task_id, '')
assert.equal(row.client_business_id, 'biz-9')
assert.equal(row.model, 'logical-code')
assert.equal(row.prompt, 'a cat')
assert.equal(row.size, '1:1')
assert.equal(row.resolution, '2K')
assert.equal(row.aspect_ratio, '1:1')
assert.equal(row.n, 1)
assert.equal(row.template_image_ids, '["t1"]')
assert.equal(row.input_image_urls, '["https://example.com/a.png"]')
assert.equal(row.status, 'submitted')
assert.equal(row.progress, 0)
assert.equal(row.feature_id, 'free-gen')
assert.equal(row.user_prompt, 'a cat')
assert.equal(row.user_prompt_source, 'user')
assert.equal(row.points_cost, 0)
assert.equal(row.points_balance_after, null)
assert.equal(row.supplementary_images, '[{"name":"ref","url":"https://example.com/s.png"}]')
assert.equal(row.prompt_segments, '{"style":"x"}')
assert.equal(row.negative_prompt, 'blur')
assert.equal(row.suite_id, 7)
assert.equal(row.point_index, 0)
assert.equal(row.logical_model_id, 11)
assert.equal(row.client_direct, 1)
assert.equal(row.client_channel_ref, 'platform-model:5')
assert.equal(row.client_key_ref, 'platform:8')
assert.equal(row.client_base_url, 'https://toapis.com')
assert.equal(row.client_adapter, 'toapis')
assert.equal(row.client_upstream_model, 'gpt-image-2')
assert.equal(row.client_logical_code, 'logical-code')
assert.equal(row.channel_model_id, 5)
assert.equal(row.remark, '')
assert.equal(typeof row.created_at, 'string')

const empty = db.prepare(`SELECT * FROM generation_tasks WHERE task_no = ?`).get('gen-test-nulls') as Record<string, unknown>
assert.equal(empty.client_business_id, null)
assert.equal(empty.template_image_ids, null)
assert.equal(empty.feature_id, null)
assert.equal(empty.suite_id, null)
assert.equal(empty.point_index, null)
assert.equal(empty.client_logical_code, null)
assert.equal(empty.channel_model_id, null)
assert.equal(empty.client_direct, 1)
assert.equal(empty.user_prompt_source, 'user')

const broken = CLIENT_DIRECT_GENERATION_INSERT_SQL.replace(
  '?, ?, ?, 1, ?, ?',
  '?, ?, ?, ?, 1, ?, ?',
)
assert.throws(() => db.prepare(broken), /34 values for 33 columns/)
db.close()

assert.match(routeSource, /CLIENT_DIRECT_GENERATION_INSERT_SQL/)
assert.match(routeSource, /clientDirectGenerationInsertArgs\(/)
assert.doesNotMatch(routeSource, /INSERT\s+INTO\s+generation_tasks/)

const writes = auditGenerationTaskWrites(routeSource)
const mentioned = routeSource.match(/UPDATE\s+generation_tasks|INSERT\s+INTO\s+generation_tasks/g) || []
assert.equal(writes.length, mentioned.length)
assert.ok(writes.length >= 17, `expected the route file to keep its generation_tasks updates, found ${writes.length}`)

function auditGenerationTaskWrites(source: string): string[] {
  const checked: string[] = []
  for (const template of templateLiterals(source)) {
    if (!/INSERT\s+INTO\s+generation_tasks|UPDATE\s+generation_tasks/i.test(template.sql)) continue
    const after = source.slice(template.end)
    const chained = after.match(/^\s*\)\s*\.(?:run|get|all)\s*\(/)
    assert.ok(chained, `generation_tasks write is not executed:\n${template.sql}`)
    const argStart = template.end + chained![0].length
    const callArgs = splitCallArgs(source.slice(argStart))
    const placeholders = countPlaceholders(template.sql)
    assert.equal(
      placeholders,
      callArgs.length,
      `${placeholders} placeholders but ${callArgs.length} args:\n${template.sql}`,
    )
    if (/INSERT\s+INTO\s+generation_tasks/i.test(template.sql)) {
      const described = describeGenerationInsert(template.sql)
      assert.equal(described.columns.length, described.values.length, template.sql)
    }
    checked.push(template.sql)
  }
  return checked
}

function templateLiterals(source: string): Array<{ sql: string; end: number }> {
  const found: Array<{ sql: string; end: number }> = []
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== '`') continue
    const end = skipTemplate(source, i)
    found.push({ sql: source.slice(i + 1, end - 1), end })
    i = end - 1
  }
  return found
}

function skipTemplate(source: string, open: number): number {
  let i = open + 1
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '`') return i + 1
    if (ch === '$' && source[i + 1] === '{') {
      i += 2
      let depth = 1
      while (i < source.length && depth > 0) {
        if (source[i] === '`') {
          i = skipTemplate(source, i)
          continue
        }
        if (source[i] === "'" || source[i] === '"') {
          const quote = source[i]
          i++
          while (i < source.length && source[i] !== quote) {
            if (source[i] === '\\') i += 2
            else i++
          }
          i++
          continue
        }
        if (source[i] === '{') depth++
        else if (source[i] === '}') depth--
        if (depth > 0) i++
        else i++
      }
      continue
    }
    i++
  }
  throw new Error('unterminated template literal')
}

function countPlaceholders(sql: string): number {
  return (sql.replace(/'(?:''|[^'])*'/g, "''").match(/\?/g) || []).length
}

function splitCallArgs(source: string): string[] {
  const args: string[] = []
  let depth = 0
  let current = ''
  let quote: "'" | '"' | '`' | null = null
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      current += ch
      if (ch === '\\') {
        current += source[i + 1] ?? ''
        i++
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      current += ch
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++
      current += ch
      continue
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0 && ch === ')') {
        if (current.trim()) args.push(current.trim())
        return args
      }
      depth--
      current += ch
      continue
    }
    if (ch === ',' && depth === 0) {
      args.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  throw new Error(`unterminated call: ${source.slice(0, 80)}`)
}
