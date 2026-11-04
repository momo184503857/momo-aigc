import { imageTransfer } from './imageTransfer'
import { generationApi } from '@/services/generationApi'
import type { ChannelDownloadContext } from './channels/imageTransfer'

/** The single result-IO entry point; orchestration doesn't download or upload image bytes. */
export async function archiveTaskOutputs(taskId: number, outputs: Array<{ url?: string; blob?: Blob }>, channel = 'toapis', context: Omit<ChannelDownloadContext, 'fetch'> = {}) {
  const stored: string[] = []
  for (const [index, output] of outputs.entries()) {
    if (output.blob) {
      stored.push((await imageTransfer.save(new File([output.blob], `result-${index + 1}.png`, { type: output.blob.type || 'image/png' }), 'results')).publicUrl)
    } else if (output.url) {
      stored.push((await imageTransfer.importResult(String(taskId), output.url, channel, context)).publicUrl)
    }
  }
  if (!stored.length) throw new Error('上游完成了任务，但没有可保存的图片')
  await generationApi.clientComplete(taskId, stored)
}
