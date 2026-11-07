import { mergeConfig, type Plugin } from 'vite'
import { resolve, dirname } from 'node:path'
import base from '../vite.config.ts'
import { transformDesktopTaskUi } from './task-ui-transform'
import { transformDesktopBalanceMenu } from './balance-menu-transform'

// Only this build substitutes desktop services. `npm run build` keeps the entire web graph unchanged.
const overrides: Record<string, string> = {
  'composables/useTaskManager': 'useTaskManager.ts',
  'services/http': 'http.ts',
  'services/ossApi': 'ossApi.ts',
  'services/clientGeneration': 'clientGeneration.ts',
  'services/generationCallModeState': 'generationCallModeState.ts',
  'services/storedImageResolver': 'storedImageResolver.ts',
  'services/directUpstream': 'directUpstream.ts',
  'utils/imageDisplay': 'imageDisplay.ts',
  'utils/download': 'download.ts',
  'modules/design-canvas/services/designOpsApi': 'designOpsApi.ts',
}
const settingsPage = resolve(__dirname, '../src/views/user/UserSettingsPage.vue').replace(/\\/g, '/')
const desktopModules: Plugin = {
  name: 'desktop-image-services', enforce: 'pre',
  transform(source, id) {
    const balance = transformDesktopBalanceMenu(source, id.replace(/\\/g, '/'))
    if (balance !== null) return { code: balance, map: null }
    const tasks = transformDesktopTaskUi(source, id.replace(/\\/g, '/'))
    if (tasks !== null) return { code: tasks, map: null }
    if (id.replace(/\\/g, '/') !== settingsPage) return null
    // Add a desktop-only settings section while keeping the website's source unchanged.
    const changes = [
      ["import GenerationCallModeSettings from '@/components/GenerationCallModeSettings.vue'", "import ImageStorageSettings from '/electron/renderer/ImageStorageSettings.vue'\nimport DownloadSettings from '/electron/renderer/DownloadSettings.vue'\nimport { FolderOpen, FolderDown } from '@lucide/vue'"],
      ["{ id: 'client', title: '桌面版', icon: Monitor },", "{ id: 'storage', title: '存储管理', icon: FolderOpen },\n  { id: 'downloads', title: '下载文件夹', icon: FolderDown },\n  { id: 'client', title: '桌面版', icon: Monitor },"],
      ['        <GenerationCallModeSettings v-if="!pointsBilling" />', ''],
      ['      <TabsContent value="client"', '      <TabsContent value="storage" class="min-w-0"><ImageStorageSettings /></TabsContent>\n      <TabsContent value="downloads" class="min-w-0"><DownloadSettings /></TabsContent>\n\n      <TabsContent value="client"'],
    ]
    for (const [before, after] of changes) {
      if (!source.includes(before!)) this.error('桌面设置页面结构已改变，请更新桌面转换规则')
      source = source.replace(before!, after!)
    }
    return { code: source, map: null }
  },
  resolveId(source, importer) {
    // Desktop implementations can explicitly import the original web module for delegation.
    if (importer?.replace(/\\/g, '/').includes('/electron/renderer/') && source.startsWith('../../src/')) return null
    const file = source.startsWith('@/') ? resolve(__dirname, '../src', source.slice(2))
      : source.startsWith('.') && importer ? resolve(dirname(importer.split('?')[0]!), source) : source
    for (const [name, replacement] of Object.entries(overrides)) {
      const target = resolve(__dirname, '../src', name)
      const normalized = file.replace(/\\/g, '/')
      const expected = target.replace(/\\/g, '/')
      if (normalized === expected || normalized === `${expected}.ts`) return resolve(__dirname, 'renderer', replacement)
    }
    return null
  },
  generateBundle() {
    const modules = [...this.getModuleIds()].map(id => id.replace(/\\/g, '/'))
    for (const replacement of Object.values(overrides)) {
      if (!modules.some(id => id.endsWith(`/electron/renderer/${replacement}`))) this.error(`桌面构建没有替换模块：${replacement}`)
    }
    if (!modules.some(id => id.endsWith('/electron/renderer/ImageStorageSettings.vue'))) this.error('桌面构建未包含存储管理')
    if (!modules.some(id => id.endsWith('/electron/renderer/DownloadSettings.vue'))) this.error('桌面构建未包含下载文件夹设置')
    this.emitFile({ type: 'asset', fileName: 'desktop-modules.json',
      source: JSON.stringify([...this.getModuleIds()].filter(id => id.replace(/\\/g, '/').includes('/electron/renderer/')), null, 2) })
  },
}
export default mergeConfig(base, {
  define: { __MOMO_DESKTOP__: true },
  plugins: [desktopModules],
  // The Electron document uses its native file server (47274); HMR connects straight to Vite.
  server: { hmr: { host: '127.0.0.1', clientPort: 5274 } },
  build: { outDir: resolve(__dirname, 'dist'), emptyOutDir: true },
})
