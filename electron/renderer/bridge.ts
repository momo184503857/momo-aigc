export interface DesktopStorageSettings {
  mode: 'local'; directory: string; defaultDirectory: string; pendingDirectory: string; warning: string
}
export interface DesktopDownloadSettings {
  directory: string; defaultDirectory: string; pending: number; warning: string
}
export interface CloudMigrationState {
  id?: string
  status: 'idle' | 'reading' | 'importing' | 'completed' | 'partial' | 'failed' | 'cancelled'
  phase: string; current: string; total: number; processed: number; error: string
  prompts: { added: number; skipped: number; failed: number }
  templates: { added: number; skipped: number; failed: number }
  generations: { added: number; skipped: number; failed: number }
  missingImages: number
  activeRecords: number
  errors: Array<{ kind: 'prompts' | 'templates' | 'generations'; name: string; message: string }>
}
interface NativeResponse { status: number; headers: Record<string, string>; bytes: Uint8Array }
export interface DesktopBridge {
  initialSettings: DesktopStorageSettings
  getSettings(): Promise<DesktopStorageSettings>
  getDownloadSettings(): Promise<DesktopDownloadSettings>
  selectDownloadFolder(): Promise<DesktopDownloadSettings>
  openDownloadFolder(): Promise<void>
  retryDownloadCopies(): Promise<DesktopDownloadSettings>
  saveDownloads(files: Array<{ filename: string; mime?: string; bytes: Uint8Array }>): Promise<{ saved: number; folder: string }>
  migrateFolder(): Promise<DesktopStorageSettings>
  restartMigration(): Promise<void>
  startCloudMigration(input: { owner: string; token: string; prompts: boolean; templates: boolean; generations: boolean }): Promise<CloudMigrationState>
  cloudMigrationStatus(owner: string): Promise<CloudMigrationState>
  cancelCloudMigration(owner: string): Promise<CloudMigrationState>
  onCloudMigrationFinished(callback: (result: { owner: string; state: CloudMigrationState }) => void): () => void
  saveImage(input: { owner: string; bytes: Uint8Array; scope: string }): Promise<{ objectKey: string; publicUrl: string; ossBucket: string }>
  api(input: { owner: string; method: string; path: string; data?: unknown; params?: unknown }): Promise<any>
  request(input: { url: string; method: string; headers: Record<string, string>; body?: Uint8Array; timeout?: number }): Promise<NativeResponse>
  openFolder(): Promise<void>
}
declare global { interface Window { easyaiDesktop?: DesktopBridge } }

export function desktopBridge(): DesktopBridge {
  const bridge = window.easyaiDesktop
  if (!bridge?.initialSettings) throw new Error('此功能需要新版桌面程序，请重新安装桌面版')
  return bridge
}
export function desktopOwner(): string {
  try {
    const token = localStorage.getItem('auth_token') || ''
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')))
    return String(payload.userId)
  } catch { throw new Error('请先登录桌面版') }
}

/** A desktop transport. No CORS bypass on the website and no business-server image proxy. */
export const desktopFetch: typeof fetch = async (input, init) => {
  const address = input instanceof Request ? input.url : String(input)
  const url = new URL(address, window.location.href)
  if (url.origin === window.location.origin || !/^https?:$/.test(url.protocol)) return window.fetch(input, init)
  init?.signal?.throwIfAborted()
  const request = new Request(url, init)
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : new Uint8Array(await request.arrayBuffer())
  const result = await desktopBridge().request({ url: url.href, method: request.method,
    headers: Object.fromEntries(request.headers), body, timeout: 600_000 })
  init?.signal?.throwIfAborted()
  return new Response([204, 205, 304].includes(result.status) ? null : result.bytes, { status: result.status, headers: result.headers })
}
