import { mergeConfig, type Plugin } from 'vite'
import { resolve, dirname } from 'node:path'
import base from '../vite.config.ts'

// Only this build substitutes desktop services. `npm run build` keeps the entire web graph unchanged.
const overrides: Record<string, string> = {
  'services/http': 'http.ts',
  'services/ossApi': 'ossApi.ts',
  'services/clientGeneration': 'clientGeneration.ts',
  'services/generationCallModeState': 'generationCallModeState.ts',
  'services/storedImageResolver': 'storedImageResolver.ts',
  'services/directUpstream': 'directUpstream.ts',
  'utils/imageDisplay': 'imageDisplay.ts',
  'utils/download': 'download.ts',
  'modules/design-canvas/services/designOpsApi': 'designOpsApi.ts',
  'components/GenerationCallModeSettings.vue': 'ImageStorageSettings.vue',
}
const desktopModules: Plugin = {
  name: 'desktop-image-services', enforce: 'pre',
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
    this.emitFile({ type: 'asset', fileName: 'desktop-modules.json',
      source: JSON.stringify([...this.getModuleIds()].filter(id => id.replace(/\\/g, '/').includes('/electron/renderer/')), null, 2) })
  },
}
export default mergeConfig(base, {
  plugins: [desktopModules],
  // The Electron document uses its native file server (47274); HMR connects straight to Vite.
  server: { hmr: { host: '127.0.0.1', clientPort: 5274 } },
  build: { outDir: resolve(__dirname, 'dist'), emptyOutDir: true },
})
