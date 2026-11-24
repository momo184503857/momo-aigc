import { pointsBilling } from '@/services/billingMode'
import http from '@/services/http'
import { generationApi } from '@/services/generationApi'
import {
  ClientReportError,
  CLIENT_REPORT_RECOVERY_ATTEMPTS,
  isClientReportError,
  progressLostMessage,
  rememberPendingReport,
  reportLostMessage,
} from '@/services/clientReport'
import { ossApi } from '@/services/ossApi'
import { getLocalKey } from '@/services/localChannelKeys'
import { hasServerKey } from '@/services/generationCallModeState'
import { pickToapisRoute, readSelectedChannelKey } from '@/services/userFacingChannels'
import {
  pollToapis,
  submitOpenAiImage,
  submitToapis,
  UpstreamError,
  type DirectRef,
} from '@/services/directUpstream'
import type { SubmitTaskParams, SubmitTaskResult } from '@/services/imageGeneration'
import { promptForImageAdapter } from '@/utils/imageMentionPrompt'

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

async function loadRoute(logicalModelId: number, channelKeyRef?: string | null, mode: 'client' | 'server' = 'client'): Promise<ClientRoute> {
  const res = await http.get('/models/catalog', { params: { kind: 'image' } })
  const models = (res.data?.data?.models || []) as Array<{ id: number; routes?: ClientRoute[] }>
  const model = models.find((item) => item.id === logicalModelId)
  if (!model) throw new Error('请先选择模型。若列表为空，请联系管理员配置渠道与模型。')
  const routes = model.routes || []
  if (!routes.some((route) => route.adapter === 'toapis' && route.keyRef.startsWith('platform:'))) {
    throw new Error('当前模型还没有可直连的 ToAPIs 渠道。请联系管理员配置平台 ToAPIs。')
  }
  const hasKey = mode === 'server' ? hasServerKey : (keyRef: string) => !!getLocalKey(keyRef)
  return pickToapisRoute(routes, hasKey, channelKeyRef, mode)
}

function submitResult(
  tasks: Array<{ id: number; taskNo: string; status: string }>,
  inputImageUrls: string[],
  supplementaryImages: Array<{ name: string; url: string }>,
): SubmitTaskResult {
  const first = tasks[0]
  return {
    taskNo: first?.taskNo ?? '',
    dbTaskId: first?.id ?? 0,
    tasks,
    inputImageUrls,
    supplementaryImages,
  }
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
  if (!apiKey) throw new Error('本机没有该渠道的 API Key。请到个人设置重新填写。Key 不会上传到服务器。')
  const prompt = promptForImageAdapter(params.prompt.trim(), route.adapter, refs.length)
  if (route.adapter === 'toapis') {
    const submitted = await submitToapis({
      baseUrl: route.baseUrl,
      apiKey,
      logicalCode: route.logicalCode,
      model: route.upstreamModelId,
      prompt,
      aspectRatio: params.size,
      resolution: params.resolution,
      refs,
    })
    try {
      await generationApi.clientProgress(taskId, {
        providerTaskId: submitted.providerTaskId,
        progress: 5,
      })
    } catch {
      throw new ClientReportError(progressLostMessage(submitted.providerTaskId), {
        taskId,
        providerTaskId: submitted.providerTaskId,
        code: 'CLIENT_PROGRESS_LOST',
      })
    }
    return
  }
  const images = await submitOpenAiImage({
    baseUrl: route.baseUrl,
    apiKey,
    model: route.upstreamModelId,
    prompt,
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
  if (pointsBilling) return orchestrateServerSubmit(params, inputImageUrls, supplementaryImages)
  const route = await loadRoute(params.logicalModelId, params.channelKeyRef || readSelectedChannelKey(), 'client')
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
    quality: params.quality,
    complexity: params.complexity,
    suiteId: params.suiteId,
    pointIndex: params.pointIndex,
    clientBusinessId: params.clientBusinessId,
    channelRef: route.channelRef,
  })
  const tasks = res.data.data.tasks
  if (res.data.data.callMode === 'server_relay') return submitResult(tasks, inputImageUrls, supplementaryImages)
  for (const task of tasks) {
    try {
      await withLock(task.id, () => runUpstream(task.id, route, params, refs))
    } catch (error) {
      const report = isClientReportError(error) ? error : null
      if (report) {
        report.taskId = task.id
        report.taskNo = task.taskNo
      }
      const message = report?.message || (error instanceof Error ? error.message : '生成失败')
      const code = report?.code || 'UPSTREAM_ERROR'
      let reported = false
      try {
        await generationApi.clientFail(task.id, message, code)
        reported = true
      } catch { /* 失败回报也 502 时，留给超时清扫把任务标失败 */ }
      if (report) {
        rememberPendingReport(task.id, {
          message: report.message,
          providerTaskId: report.providerTaskId,
          attemptsLeft: report.providerTaskId ? CLIENT_REPORT_RECOVERY_ATTEMPTS : 0,
        })
        throw report
      }
      if (!reported) {
        const lost = new ClientReportError(reportLostMessage(message), {
          taskId: task.id,
          taskNo: task.taskNo,
          code: 'CLIENT_REPORT_LOST',
        })
        rememberPendingReport(task.id, { message: lost.message, attemptsLeft: 0 })
        throw lost
      }
      throw error instanceof Error ? error : new Error(message)
    }
  }
  return submitResult(tasks, inputImageUrls, supplementaryImages)
}

export async function orchestrateServerSubmit(
  params: SubmitTaskParams,
  inputImageUrls: string[],
  supplementaryImages: Array<{ name: string; url: string }>,
): Promise<SubmitTaskResult> {
  const route = pointsBilling ? null : await loadRoute(params.logicalModelId, params.channelKeyRef || readSelectedChannelKey(), 'server')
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
    quality: params.quality,
    complexity: params.complexity,
    suiteId: params.suiteId,
    pointIndex: params.pointIndex,
    clientBusinessId: params.clientBusinessId,
    channelRef: route?.channelRef,
  })
  const tasks = res.data.data.tasks
  if (res.data.data.callMode === 'client_direct') {
    const message = '调用方式已改为本地直连，请刷新后再试'
    for (const task of tasks) {
      try { await generationApi.clientFail(task.id, message, 'CALL_MODE_CHANGED') } catch { /* 任务可能尚未落成直连 */ }
    }
    throw new Error(message)
  }
  return submitResult(tasks, inputImageUrls, supplementaryImages)
}

export function advanceClientTask(snapshot: ClientTaskSnapshot): Promise<void> {
  if (pointsBilling) return Promise.resolve()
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
