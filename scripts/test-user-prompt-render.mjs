import { createServer } from 'vite'
import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { renderToString } from 'vue/server-renderer'
import assert from 'node:assert/strict'
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
try {
  const { default: TaskList } = await server.ssrLoadModule('/src/components/TaskList.vue')
  const task = { id: 1, model: 'image2', prompt: 'SECRET_SYSTEM_PROMPT_abc', user_prompt: 'USER_INPUT_xyz', resolution: '1K', aspectRatio: '1:1', status: 'completed', progress: 100, result_image_urls: [], input_image_urls: [], template_image_ids: [], error_message: '', created_at: '2026-10-08', completed_at: null, feature_id: 'clothes-swap' }
  for (const viewMode of ['list', 'grid']) {
    for (const user_prompt of [task.user_prompt, '', '   ']) {
      const app = createSSRApp(TaskList, { tasks: [{ ...task, user_prompt }], viewMode })
      app.use(createPinia())
      const html = await renderToString(app)
      assert.ok(!html.includes(task.prompt), `${viewMode}: system prompt leaked`)
      assert.ok(!html.includes('（无提示词）'))
      if (user_prompt.trim()) {
        assert.ok(html.includes(user_prompt))
      } else {
        assert.ok(!html.includes('class="task-prompt"'))
        assert.ok(!html.includes('class="grid-info-row prompt-row"'))
        assert.ok(!html.includes('复制提示词'))
      }
    }
  }
  console.log('TaskList SSR: list/grid and empty-user-input checks passed')
} finally { await server.close() }
