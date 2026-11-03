/**
 * 浏览器直连任务落库。
 *
 * 列清单与 VALUES 按行对齐。`client_direct` 固定写字面量 1（BYOK），
 * 不要再给它加占位符。`toapis_task_id` 停写，固定空串。
 * `channel_model_id` 来自 resolveClientChannel，与 suite_id / point_index 一起写入。
 */
export const CLIENT_DIRECT_GENERATION_INSERT_SQL = `
INSERT INTO generation_tasks (
  task_no, user_id, toapis_task_id, client_business_id, model, prompt, size, resolution, aspect_ratio, n,
  template_image_ids, input_image_urls, status, progress, feature_id, user_prompt, user_prompt_source,
  points_cost, points_balance_after, supplementary_images, prompt_segments, negative_prompt,
  suite_id, point_index, logical_model_id, client_direct, client_channel_ref, client_key_ref,
  client_base_url, client_adapter, client_upstream_model, client_logical_code, channel_model_id
) VALUES (
  ?, ?, '', ?, ?, ?, ?, ?, ?, 1,
  ?, ?, 'submitted', 0, ?, ?, 'user',
  0, NULL, ?, ?, ?,
  ?, ?, ?, 1, ?, ?,
  ?, ?, ?, ?, ?
)`.trim()

export interface ClientDirectGenerationInsert {
  taskNo: string
  userId: number
  clientBusinessId: string | number | null
  model: string
  prompt: string
  size: string
  resolution: string
  aspectRatio: string
  templateImageIdsJson: string | null
  inputImageUrlsJson: string
  featureId: string | number | null
  userPrompt: string
  supplementaryImagesJson: string
  promptSegmentsJson: string
  negativePrompt: string
  suiteId: number | null
  pointIndex: number | null
  logicalModelId: number
  channelRef: string
  keyRef: string
  baseUrl: string
  adapter: string
  upstreamModel: string
  logicalCode: string | null
  channelModelId: number | null
}

export type SqlBind = string | number | bigint | Buffer | null

/** 解析 INSERT 的列清单与 VALUES 项。字符串字面量里不能含逗号。 */
export function describeGenerationInsert(sql: string): { columns: string[]; values: string[] } {
  const columnsMatch = sql.match(/INSERT\s+INTO\s+generation_tasks\s*\(([\s\S]*?)\)\s*VALUES\s*\(/i)
  const valuesMatch = sql.match(/VALUES\s*\(([\s\S]*)\)\s*$/i)
  if (!columnsMatch || !valuesMatch) {
    throw new Error('generation_tasks INSERT 无法解析列或 VALUES')
  }
  return {
    columns: splitSqlList(columnsMatch[1]),
    values: splitSqlList(valuesMatch[1]),
  }
}

export function clientDirectGenerationInsertArgs(fields: ClientDirectGenerationInsert): SqlBind[] {
  const args: SqlBind[] = [
    fields.taskNo,
    fields.userId,
    fields.clientBusinessId,
    fields.model,
    fields.prompt,
    fields.size,
    fields.resolution,
    fields.aspectRatio,
    fields.templateImageIdsJson,
    fields.inputImageUrlsJson,
    fields.featureId,
    fields.userPrompt,
    fields.supplementaryImagesJson,
    fields.promptSegmentsJson,
    fields.negativePrompt,
    fields.suiteId,
    fields.pointIndex,
    fields.logicalModelId,
    fields.channelRef,
    fields.keyRef,
    fields.baseUrl,
    fields.adapter,
    fields.upstreamModel,
    fields.logicalCode,
    fields.channelModelId,
  ]
  assertGenerationInsertAligned(CLIENT_DIRECT_GENERATION_INSERT_SQL, args.length)
  return args
}

/**
 * 服务器中转任务。浏览器不直连上游。
 * client_direct 固定 0，user_relay 固定 1，不扣积分。
 */
export const SERVER_RELAY_GENERATION_INSERT_SQL = `
INSERT INTO generation_tasks (
  task_no, user_id, toapis_task_id, client_business_id, model, prompt, size, resolution, aspect_ratio, n,
  template_image_ids, input_image_urls, status, progress, feature_id, user_prompt, user_prompt_source,
  points_cost, points_balance_after, supplementary_images, prompt_segments, negative_prompt,
  suite_id, point_index, logical_model_id, client_direct, user_relay, channel_model_id, channel_provider_id
) VALUES (
  ?, ?, '', ?, ?, ?, ?, ?, ?, 1,
  ?, ?, 'submitted', 0, ?, ?, 'user',
  0, NULL, ?, ?, ?,
  ?, ?, ?, 0, 1, ?, ?
)`.trim()

export interface ServerRelayGenerationInsert {
  taskNo: string
  userId: number
  clientBusinessId: string | number | null
  model: string
  prompt: string
  size: string
  resolution: string
  aspectRatio: string
  templateImageIdsJson: string | null
  inputImageUrlsJson: string
  featureId: string | number | null
  userPrompt: string
  supplementaryImagesJson: string
  promptSegmentsJson: string
  negativePrompt: string
  suiteId: number | null
  pointIndex: number | null
  logicalModelId: number
  channelModelId: number
  channelProviderId: number
}

export function serverRelayGenerationInsertArgs(fields: ServerRelayGenerationInsert): SqlBind[] {
  const args: SqlBind[] = [
    fields.taskNo,
    fields.userId,
    fields.clientBusinessId,
    fields.model,
    fields.prompt,
    fields.size,
    fields.resolution,
    fields.aspectRatio,
    fields.templateImageIdsJson,
    fields.inputImageUrlsJson,
    fields.featureId,
    fields.userPrompt,
    fields.supplementaryImagesJson,
    fields.promptSegmentsJson,
    fields.negativePrompt,
    fields.suiteId,
    fields.pointIndex,
    fields.logicalModelId,
    fields.channelModelId,
    fields.channelProviderId,
  ]
  assertGenerationInsertAligned(SERVER_RELAY_GENERATION_INSERT_SQL, args.length)
  return args
}

export function assertGenerationInsertAligned(sql: string, argCount: number): void {
  const { columns, values } = describeGenerationInsert(sql)
  const placeholders = values.filter((value) => value === '?').length
  if (columns.length !== values.length || placeholders !== argCount) {
    throw new Error(
      `generation_tasks INSERT 列/值/参数不一致: ${columns.length} columns, ${values.length} values, ${placeholders} placeholders, ${argCount} args`,
    )
  }
}

function splitSqlList(body: string): string[] {
  const parts = body.split(',').map((part) => part.trim())
  if (parts.some((part) => part.length === 0)) {
    throw new Error('generation_tasks INSERT 列表含空项')
  }
  return parts
}
