<script setup lang="ts">
import { ref } from 'vue'
import { aiConfigApi, type ProviderRow, type ProviderKeyRow } from '@/services/aiConfigApi'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Label } from '@/components/design-system/primitives/label'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/design-system/primitives/table'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/design-system/primitives/dialog'
const props = defineProps<{ provider: ProviderRow }>()
const emit = defineEmits<{ changed: [] }>()
const { success, error, confirmDanger } = useUiFeedback()
const open = ref(false)
const editing = ref<ProviderKeyRow | null>(null)
const name = ref('')
const key = ref('')
const priority = ref(1)
const busy = ref(false)
function edit(row: ProviderKeyRow | null) {
  editing.value = row; name.value = row?.name || ''; key.value = ''
  priority.value = row?.priority ?? Math.max(0, ...props.provider.keys.map(k => k.priority)) + 1
  open.value = true
}
async function save() {
  busy.value = true
  try {
    if (editing.value) await aiConfigApi.updateKey(editing.value.id, { name: name.value, priority: priority.value, ...(key.value.trim() ? { key: key.value.trim() } : {}) })
    else await aiConfigApi.createKey({ provider_id: props.provider.id, name: name.value, key: key.value.trim(), priority: priority.value })
    key.value = ''; open.value = false; emit('changed'); success('平台 Key 已保存')
  } catch (e) { error(e, '保存失败') } finally { busy.value = false }
}
async function toggle(row: ProviderKeyRow) {
  try { await aiConfigApi.updateKey(row.id, { status: row.status === 'active' ? 'disabled' : 'active' }); emit('changed') }
  catch (e) { error(e, '更新失败') }
}
async function test(row: ProviderKeyRow) {
  try { const res = await aiConfigApi.testKey(row.id); res.data.data.ok ? success(res.data.data.message) : error(res.data.data.message) }
  catch (e) { error(e, '测试失败') }
}
async function remove(row: ProviderKeyRow) {
  try { await confirmDanger({ title: '删除平台 Key', message: '确定删除这把平台 Key 吗？存在未结束任务时服务端会拒绝删除。' }) } catch { return }
  try { await aiConfigApi.deleteKey(row.id); emit('changed') } catch (e) { error(e, '删除失败') }
}
</script>
<template>
  <section class="my-4 space-y-3">
    <div class="flex items-center justify-between gap-3"><h4 class="text-sm font-semibold">平台 Key</h4><Button variant="outline" size="sm" @click="edit(null)">新增 Key</Button></div>
    <p class="text-muted-foreground text-xs">按优先级选择启用的 Key。Key 仅供管理员维护，普通用户无需配置。</p>
    <Table aria-label="平台 Key 列表"><TableHeader><TableRow><TableHead>名称</TableHead><TableHead>Key</TableHead><TableHead>优先级</TableHead><TableHead>状态</TableHead><TableHead>操作</TableHead></TableRow></TableHeader><TableBody>
      <TableRow v-for="row in provider.keys" :key="row.id"><TableCell>{{ row.name }}</TableCell><TableCell>{{ row.key_hint }}</TableCell><TableCell>{{ row.priority }}</TableCell><TableCell>{{ row.status === 'active' ? '启用' : row.status === 'exhausted' ? '耗尽' : '停用' }}</TableCell><TableCell><div class="flex flex-wrap gap-2"><Button variant="ghost" size="sm" @click="edit(row)">编辑</Button><Button variant="ghost" size="sm" @click="toggle(row)">{{ row.status === 'active' ? '停用' : '启用' }}</Button><Button variant="ghost" size="sm" @click="test(row)">测试连接</Button><Button variant="destructive" size="sm" @click="remove(row)">删除</Button></div></TableCell></TableRow>
      <TableRow v-if="!provider.keys.length"><TableCell :colspan="5">暂无 Key，请添加平台 Key</TableCell></TableRow>
    </TableBody></Table>
    <Dialog v-model:open="open"><DialogContent><DialogHeader><DialogTitle>{{ editing ? '编辑平台 Key' : '新增平台 Key' }}</DialogTitle><DialogDescription>编辑时 Key 留空保留原值。</DialogDescription></DialogHeader><div class="space-y-3"><div class="space-y-2"><Label for="platform-key-name">名称</Label><Input id="platform-key-name" v-model="name" /></div><div class="space-y-2"><Label for="platform-key-value">API Key</Label><Input id="platform-key-value" v-model="key" type="password" autocomplete="off" /></div><div class="space-y-2"><Label for="platform-key-priority">优先级</Label><Input id="platform-key-priority" v-model.number="priority" type="number" min="1" step="1" /></div></div><DialogFooter><Button variant="outline" @click="open = false">取消</Button><Button :disabled="busy || (!editing && !key.trim())" @click="save">保存</Button></DialogFooter></DialogContent></Dialog>
  </section>
</template>
