export interface ToapisImageRequest {
  logicalCode: string | null
  model: string
  prompt: string
  aspectRatio: string
  resolution: string
  imageUrls: string[]
}

// The upload endpoint is shared; reference fields/resolution/quality belong to model contracts.
export function toapisImageBody(input: ToapisImageRequest): Record<string, unknown> {
  const { model, prompt, aspectRatio, imageUrls } = input
  const gpt = /gpt-image-2/.test(model) || input.logicalCode?.startsWith('gpt-image-2')
  const body: Record<string, unknown> = { model, prompt, n: 1, size: aspectRatio }
  if (gpt) {
    body.resolution = input.resolution.toLowerCase()
    body.response_format = 'url'
    if (imageUrls.length) body.reference_images = imageUrls
    // Ordinary 2.5 fixes quality=high; VIP/official support max. GPT-2 has no quality setting.
    if (/gpt-image-2\.5/.test(model) || input.logicalCode === 'gpt-image-2.5') {
      body.quality = /vip|official/.test(model) ? 'max' : 'high'
    }
  } else {
    body.metadata = { resolution: input.resolution.toUpperCase() }
    if (imageUrls.length) body.image_urls = imageUrls
  }
  return body
}
