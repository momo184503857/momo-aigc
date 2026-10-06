<script setup lang="ts">
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/design-system'

/** 快捷键说明（按 ? 打开） */
const open = defineModel<boolean>('open', { required: true })

const GROUPS = [
  {
    title: '工具',
    items: [['选择', 'V'], ['抓手（按住空格临时切换）', 'H / 空格'], ['画板', 'F'], ['矩形', 'R'], ['椭圆', 'O'], ['直线', 'L'], ['箭头', 'Shift + L'], ['画笔', 'P'], ['文字', 'T']],
  },
  {
    title: '视图',
    items: [['平移', '滚轮 / 中键拖动'], ['缩放', 'Ctrl + 滚轮 / 触控板捏合'], ['放大 / 缩小', 'Ctrl + = / Ctrl + -'], ['100%', 'Ctrl + 0'], ['适应画布', 'Shift + 1'], ['缩放到选中', 'Shift + 2']],
  },
  {
    title: '编辑',
    items: [['撤销 / 重做', 'Ctrl + Z / Ctrl + Shift + Z'], ['复制 / 剪切 / 粘贴', 'Ctrl + C / X / V'], ['创建副本', 'Ctrl + D'], ['全选', 'Ctrl + A'], ['删除', 'Delete'], ['微移（按住 Shift 移 10px）', '方向键'], ['编组 / 取消编组', 'Ctrl + G / Ctrl + Shift + G'], ['上移 / 下移一层', 'Ctrl + ] / Ctrl + ['], ['置顶 / 置底', 'Ctrl + Shift + ] / ['], ['锁定 / 隐藏', 'Ctrl + Shift + L / H'], ['导出 PNG', 'Ctrl + Shift + E'], ['拖动时暂停吸附', '按住 Alt'], ['退出编辑 / 取消选择', 'Esc']],
  },
]
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>快捷键</DialogTitle>
        <DialogDescription>macOS 上用 ⌘ 代替 Ctrl</DialogDescription>
      </DialogHeader>
      <div class="design-shortcuts">
        <section v-for="g in GROUPS" :key="g.title">
          <h3 class="ds-heading">{{ g.title }}</h3>
          <dl>
            <template v-for="[label, keys] in g.items" :key="label">
              <dt>{{ label }}</dt>
              <dd><kbd>{{ keys }}</kbd></dd>
            </template>
          </dl>
        </section>
      </div>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.design-shortcuts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 24px;
  max-height: 60vh;
  overflow-y: auto;
}

.design-shortcuts h3 { margin: 0 0 8px; }

.design-shortcuts dl {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 12px;
  margin: 0;
  font-size: var(--ds-font-small, 12px);
}

.design-shortcuts dd { margin: 0; text-align: right; }

.design-shortcuts kbd {
  padding: 1px 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--muted);
  font-family: inherit;
  white-space: nowrap;
}
</style>
