import http from '@/services/http'
import { generationApi } from '@/services/generationApi'
import { ossApi } from '@/services/ossApi'
import { getLocalKey } from '@/services/localChannelKeys'
import {
  pollToapis,
  submitOpenAiImage,
  submitToapis,
  UpstreamError,
  type DirectRef,
} from '@/services/directUpstream'
import type { SubmitTaskParams, SubmitTaskResult } from '@/services/imageGeneration'

export interface ClientRoute {
  keyRef: string
  channelRef: string
  providerName: string
  baseUrl: string
  adapter: string
  upstreamModelId: string
  logicalCode: string | null
}

export interface ClientTaskSnapshot {
  clientDirect?: boolean
  status: string
  taskId?: number
  providerTaskId?: string | null
  keyRef?: string | null
  baseUrl?: string | null
  adapter?: string | null
  upstreamModel?: string | null
  logicalCode?: string | null
  aspectRatio?: string | null
  resolution?: string | null
  resultUrls?: string[]
  progress?: number
  errorMessage?: string
}

const locks = new Map<number, Promise<void>>()

function withLock(taskId: number, fn: () => Promise<void>): Promise<void> {
  const existing = locks.get(taskId)
  if (existing) return existing
  const pending = fn().finally(() => { locks.delete(taskId) })
  locks.set(taskId, pending)
  return pending
}

function missingKeyMessage(routes: ClientRoute[]): string {
  const names = [...new Set(routes.map((route) => route.providerName))].join('、') || '可用渠道'
  return `还没有可用的本地 API Key。请打开「个人设置」，为${names}填写你自己的 Key。Key 只保存在这台浏览器，不会上传到服务器。生图费用由你的上游账号承担。`
}

function pickRoute(routes: ClientRoute[]): ClientRoute {
  const usable = routes.filter((route) => route.adapter === 'toapis' || route.adapter === 'openai_image')
  if (!usable.length) {
    throw new Error('当前模型的渠道协议还不能在浏览器直连。请让管理员配置 ToAPIs 或 OpenAI 兼容生图渠道，或在个人设置添加自己的渠道。')
  }
  const keyed = usable.filter((route) => getLocalKey(route.keyRef))
  if (!keyed.length) throw new Error(missingKeyMessage(usable))
  return keyed[0]
}

async function loadRoute(logicalModelId: number): Promise<ClientRoute> {
  const res = await http.get('/models/catalog', { params: { kind: 'image' } })
  const models = (res.data?.data?.models || []) as Array<{ id: number; routes?: ClientRoute[] }>
  const model = models.find((item) => item.id === logicalModelId)
  if (!model) throw new Error('请先选择模型。若列表为空，请联系管理员配置渠道与模型。')
  return pickRoute(model.routes || [])
}

async function storeResultBlob(blob: Blob, filename: string): Promise<string> {
  const file = new File([blob], filename, { type: blob.type || 'image/png' })
  return (await ossApi.upload(file, 'results')).publicUrl
}

async function archiveOutputs(taskId: number, outputs: Array<{ url?: string; blob?: Blob }>): Promise<void> {
  const stored: string[] = []
  for (const [index, output] of outputs.entries()) {
    if (output.blob) {
      stored.push(await storeResultBlob(output.blob, `result-${index + 1}.png`))
      continue
    }
    if (!output.url) continue
    try {
      const res = await fetch(output.url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      stored.push(await storeResultBlob(await res.blob(), `result-${index + 1}.png`))
    } catch {
      try {
        const imported = await ossApi.importResult(String(taskId), output.url)
        stored.push(imported.publicUrl)
      } catch {
        throw new Error('上游已出图，但浏览器被跨域拦住，服务器代下载结果图也失败。Key 没有发到本服务器。')
      }
    }
  }
  if (!stored.length) throw new Error('上游完成了任务，但没有可存档的图片')
  await generationApi.clientComplete(taskId, stored)
}

async function runUpstream(taskId: number, route: ClientRoute, params: SubmitTaskParams, refs: DirectRef[]) {
  const apiKey = getLocalKey(route.keyRef)
  if (!apiKey) throw new Error(missingKeyMessage([route]))
  if (route.adapter === 'toapis') {
    const submitted = await submitToapis({
      baseUrl: route.baseUrl,
      apiKey,
      logicalCode: route.logicalCode,
      model: route.upstreamModelId,
      prompt: params.prompt.trim(),
      aspectRatio: params.size,
      resolution: params.resolution,
      refs,
    })
    await generationApi.clientProgress(taskId, {
      providerTaskId: submitted.providerTaskId,
      progress: 5,
    })
    return
  }
  const images = await submitOpenAiImage({
    baseUrl: route.baseUrl,
    apiKey,
    model: route.upstreamModelId,
    prompt: params.prompt.trim(),
    aspectRatio: params.size,
    resolution: params.resolution,
    refs,
  })
  await archiveOutputs(taskId, images)
}

export async function orchestrateSubmit(
  params: SubmitTaskParams,
  refs: DirectRef[],
  inputImageUrls: string[],
  supplementaryImages: Array<{ name: string; url: string }>,
): Promise<SubmitTaskResult> {
  const route = await loadRoute(params.logicalModelId)
  const res = await generationApi.submit({
    logicalModelId: params.logicalModelId,
    prompt: params.prompt.trim(),
    userPrompt: params.userPrompt,
    systemPrompt: params.systemPrompt,
    aspectRatio: params.size,
    resolution: params.resolution,
    n: params.n,
    refImageUrls: inputImageUrls,
    featureId: params.featureId,
    supplementaryImages,
    promptSegments: params.promptSegments,
    negativePrompt: params.negativePrompt,
    suiteId: params.suiteId,
    pointIndex: params.pointIndex,
    clientBusinessId: params.clientBusinessId,
    channelRef: route.channelRef,
  })
  const tasks = res.data.data.tasks
  for (const task of tasks) {
    try {
      await withLock(task.id, () => runUpstream(task.id, route, params, refs))
    } catch (error) {
      const message = error instanceof Error ? error.message : '生成失败'
      await generationApi.clientFail(task.id, message).catch(() => undefined)
      throw error instanceof Error ? error : new Error(message)
    }
  }
  const first = tasks[0]
  return {
    taskNo: first?.taskNo ?? '',
    dbTaskId: first?.id ?? 0,
    tasks,
    inputImageUrls,
    supplementaryImages,
  }
}

export function advanceClientTask(snapshot: ClientTaskSnapshot): Promise<void> {
  const taskId = Number(snapshot.taskId)
  if (!snapshot.clientDirect || !taskId) return Promise.resolve()
  if (snapshot.status === 'completed' || snapshot.status === 'failed') return Promise.resolve()
  if (snapshot.adapter !== 'toapis' || !snapshot.providerTaskId || !snapshot.baseUrl || !snapshot.keyRef) {
    return Promise.resolve()
  }
  return withLock(taskId, async () => {
    const apiKey = getLocalKey(snapshot.keyRef!)
    if (!apiKey) {
      await generationApi.clientFail(taskId, '本机没有该渠道的 API Key，无法继续查询上游。请到个人设置重新填写。Key 不会上传到服务器。')
      return
    }
    const polled = await pollToapis(snapshot.baseUrl!, apiKey, snapshot.providerTaskId!)
    if (polled.status === 'completed') {
      await archiveOutputs(taskId, polled.resultUrls.map((url) => ({ url })))
      return
    }
    if (polled.status === 'failed') {
      await generationApi.clientFail(taskId, polled.errorMessage || '上游生成失败', 'UPSTREAM_ERROR')
      return
    }
    await generationApi.clientProgress(taskId, { progress: polled.progress, providerTaskId: snapshot.providerTaskId || undefined })
  }).catch(async (error) => {
    if (error instanceof UpstreamError && error.cors) throw error
    const message = error instanceof Error ? error.message : '查询上游失败'
    await generationApi.clientFail(taskId, message).catch(() => undefined)
  })
}
