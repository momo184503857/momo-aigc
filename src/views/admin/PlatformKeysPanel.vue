<script setup lang="ts">
import { ref } from 'vue'
import { KeyRound, Plus } from '@lucide/vue'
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
  editing.value = row
  name.value = row?.name || ''
  key.value = ''
  priority.value = row?.priority ?? Math.max(0, ...props.provider.keys.map((k) => k.priority)) + 1
  open.value = true
}

async function save() {
  busy.value = true
  try {
    if (editing.value) {
      await aiConfigApi.updateKey(editing.value.id, {
        name: name.value,
        priority: priority.value,
        ...(key.value.trim() ? { key: key.value.trim() } : {}),
      })
    } else {
      await aiConfigApi.createKey({
        provider_id: props.provider.id,
        name: name.value,
        key: key.value.trim(),
        priority: priority.value,
      })
    }
    key.value = ''
    open.value = false
    emit('changed')
    success('平台 Key 已保存')
  } catch (e) {
    error(e, '保存失败')
  } finally {
    busy.value = false
  }
}

async function toggle(row: ProviderKeyRow) {
  try {
    await aiConfigApi.updateKey(row.id, { status: row.status === 'active' ? 'disabled' : 'active' })
    emit('changed')
  } catch (e) {
    error(e, '更新失败')
  }
}

async function test(row: ProviderKeyRow) {
  try {
    const res = await aiConfigApi.testKey(row.id)
    res.data.data.ok ? success(res.data.data.message) : error(res.data.data.message)
  } catch (e) {
    error(e, '测试失败')
  }
}

async function remove(row: ProviderKeyRow) {
  try {
    await confirmDanger({ title: '删除平台 Key', message: '确定删除这把平台 Key 吗？存在未结束任务时服务端会拒绝删除。' })
  } catch { return }
  try {
    await aiConfigApi.deleteKey(row.id)
    emit('changed')
  } catch (e) {
    error(e, '删除失败')
  }
}
</script>

<template>
  <section class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <KeyRound class="size-4 text-muted-foreground" />
          <h3 class="ac-surface-title">平台 Key 池</h3>
        </div>
        <p class="ac-surface-sub">按优先级（小者优先）调用启用中的 Key，普通用户不可见。</p>
      </div>
      <Button variant="outline" size="sm" @click="edit(null)">
        <Plus class="size-3.5" />
        新增 Key
      </Button>
    </div>

    <div class="ac-surface overflow-hidden">
      <div class="ac-table-wrap">
        <Table aria-label="平台 Key 列表">
          <TableHeader>
            <TableRow>
              <TableHead class="pl-4">名称</TableHead>
              <TableHead>Key 摘要</TableHead>
              <TableHead class="w-20">优先级</TableHead>
              <TableHead class="w-24">状态</TableHead>
              <TableHead class="pr-4 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="row in provider.keys" :key="row.id">
              <TableCell class="pl-4 font-medium">{{ row.name }}</TableCell>
              <TableCell class="ac-mono text-xs text-muted-foreground">{{ row.key_hint }}</TableCell>
              <TableCell class="ac-mono text-xs">#{{ row.priority }}</TableCell>
              <TableCell>
                <span class="ac-pill" :class="row.status === 'active' ? 'is-ok' : row.status === 'exhausted' ? 'is-warn' : ''">
                  {{ row.status === 'active' ? '启用' : row.status === 'exhausted' ? '耗尽' : '停用' }}
                </span>
              </TableCell>
              <TableCell class="pr-4 text-right">
                <div class="inline-flex flex-wrap justify-end gap-1">
                  <Button variant="ghost" size="xs" @click="test(row)">测速</Button>
                  <Button variant="ghost" size="xs" @click="edit(row)">编辑</Button>
                  <Button variant="ghost" size="xs" @click="toggle(row)">{{ row.status === 'active' ? '停用' : '启用' }}</Button>
                  <Button variant="ghost" size="xs" class="text-destructive hover:text-destructive" @click="remove(row)">删除</Button>
                </div>
              </TableCell>
            </TableRow>
            <TableRow v-if="!provider.keys.length">
              <TableCell :colspan="5" class="py-8 text-center text-xs text-muted-foreground">暂无 Key，请点击右上角添加平台 Key</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>

    <Dialog v-model:open="open">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{{ editing ? '编辑平台 Key' : '新增平台 Key' }}</DialogTitle>
          <DialogDescription>编辑时 API Key 留空则保留原值。</DialogDescription>
        </DialogHeader>
        <div class="space-y-4">
          <div class="space-y-1.5">
            <Label for="platform-key-name">名称</Label>
            <Input id="platform-key-name" v-model="name" placeholder="如：主力 Key" />
          </div>
          <div class="space-y-1.5">
            <Label for="platform-key-value">API Key</Label>
            <Input id="platform-key-value" v-model="key" type="password" autocomplete="off" placeholder="sk-..." />
          </div>
          <div class="space-y-1.5">
            <Label for="platform-key-priority">优先级（数字越小越优先）</Label>
            <Input id="platform-key-priority" v-model.number="priority" type="number" min="1" step="1" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="open = false">取消</Button>
          <Button :disabled="busy || (!editing && !key.trim())" @click="save">保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
</template>
