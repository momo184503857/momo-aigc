/** Desktop-only additions to shared task views. Fail if a shared source anchor changes. */
export function transformDesktopTaskUi(source: string, id: string): string | null {
  let changes: Array<[string, string]>
  if (id.endsWith('/src/components/TaskPanel.vue')) {
    changes = [
      ['X, Columns2, PictureInPicture2, GripVertical, SlidersHorizontal', 'X, Columns2, PictureInPicture2, GripVertical, SlidersHorizontal, RefreshCw'],
      ['        <div class="task-panel-header-right">', `        <Button size="sm" variant="ghost" aria-label="刷新任务记录" title="刷新任务记录"
          :disabled="tm.loading.value || tm.loadingMore.value" @click="tm.refreshHistory()">
          <RefreshCw :class="{ 'animate-spin': tm.loading.value || tm.loadingMore.value }" />刷新
        </Button>
        <div class="task-panel-header-right">`],
    ]
  } else if (id.endsWith('/src/views/results/ResultsPage.vue')) {
    changes = [
      ["import { getUserPrompt } from '@/utils/userPrompt'", "import { getUserPrompt } from '@/utils/userPrompt'\nimport DesktopHistoryRefresh from '/electron/renderer/DesktopHistoryRefresh.vue'"],
      ['async function loadResults() {\n  loading.value = tasks.value.length === 0', 'let desktopResultsRequest = 0\nasync function refreshImportedResults() {\n  detailCache.clear()\n  await loadResults()\n}\nasync function loadResults() {\n  const request = ++desktopResultsRequest\n  loading.value = true'],
      ['    tasks.value = res.data.data?.records || []', '    if (request !== desktopResultsRequest) return\n    tasks.value = res.data.data?.records || []'],
      ["    console.error('Load results error:', e)", "    if (request !== desktopResultsRequest) return\n    console.error('Load results error:', e)"],
      ['    loading.value = false\n  }\n}\n\nfunction toggleBulkMode', '    if (request === desktopResultsRequest) loading.value = false\n  }\n}\n\nfunction toggleBulkMode'],
      ['  <PageLayout show-heading>', '  <DesktopHistoryRefresh @refresh="refreshImportedResults" />\n  <PageLayout show-heading>'],
    ]
  } else return null
  source = source.replaceAll('\r\n', '\n')
  for (const [before, after] of changes) {
    if (!source.includes(before)) throw new Error(`桌面任务页面结构已改变，请更新转换规则：${id}`)
    source = source.replace(before, after)
  }
  return source
}
