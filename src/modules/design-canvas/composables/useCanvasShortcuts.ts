import { onBeforeUnmount, onMounted } from 'vue'
import { useDesignCanvasStore } from '../stores/designCanvasStore'
import type { CanvasTool } from '../types'

export interface ShortcutHandlers {
  /** 优先处理 Esc（如退出编辑会话），返回 true 表示已处理 */
  escape?(): boolean
  zoomIn(): void
  zoomOut(): void
  zoomTo(scale: number): void
  fit(): void
  fitSelection(): void
  exportSelection(): void
  help?(): void
}

const TOOL_KEYS: Record<string, CanvasTool> = {
  v: 'select', h: 'hand', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', p: 'pen', t: 'text',
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

/** 画布快捷键（输入框内不生效；浮层打开时由浮层自身拦截按键） */
export function useCanvasShortcuts(handlers: ShortcutHandlers) {
  const store = useDesignCanvasStore()
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null

  function nudge(dx: number, dy: number) {
    const list = store.selectedElements.filter((e) => !e.locked)
    if (list.length === 0) return
    // 连续方向键只记一次撤销点
    if (!nudgeTimer) store.checkpoint()
    else clearTimeout(nudgeTimer)
    nudgeTimer = setTimeout(() => { nudgeTimer = null }, 600)
    list.forEach((e) => { e.x += dx; e.y += dy })
    store.markDirty()
  }

  function onKeyDown(evt: KeyboardEvent) {
    if (isTyping(evt.target) || store.editingTextId) return
    const mod = evt.ctrlKey || evt.metaKey
    const key = evt.key.toLowerCase()

    if (mod) {
      const handled = (() => {
        switch (key) {
          case 'z': evt.shiftKey ? store.redo() : store.undo(); return true
          case 'y': store.redo(); return true
          case 'c': store.copySelected(); return true
          case 'x': store.cutSelected(); return true
          case 'd': store.duplicateSelected(); return true
          case 'a': store.selectAll(); return true
          case 'g': evt.shiftKey ? store.ungroup() : store.group(); return true
          case ']': store.reorder(evt.shiftKey ? 'front' : 'forward'); return true
          case '[': store.reorder(evt.shiftKey ? 'back' : 'backward'); return true
          case 'l': if (evt.shiftKey) { store.toggleLock(); return true } return false
          case 'h': if (evt.shiftKey) { store.toggleHidden(); return true } return false
          case 'e': if (evt.shiftKey) { handlers.exportSelection(); return true } return false
          case '0': handlers.zoomTo(1); return true
          case '=': case '+': handlers.zoomIn(); return true
          case '-': handlers.zoomOut(); return true
          default: return false
        }
      })()
      if (handled) evt.preventDefault()
      return
    }

    if (evt.shiftKey && (evt.code === 'Digit1' || evt.code === 'Digit2')) {
      evt.preventDefault()
      evt.code === 'Digit1' ? handlers.fit() : handlers.fitSelection()
      return
    }
    if (evt.altKey) return
    if (evt.key === '?') { handlers.help?.(); return }

    switch (evt.key) {
      case 'Delete':
      case 'Backspace':
        evt.preventDefault()
        store.removeSelected()
        return
      case 'Escape':
        if (handlers.escape?.()) return
        if (store.tool !== 'select') store.tool = 'select'
        else store.clearSelection()
        return
      case 'ArrowLeft': evt.preventDefault(); nudge(evt.shiftKey ? -10 : -1, 0); return
      case 'ArrowRight': evt.preventDefault(); nudge(evt.shiftKey ? 10 : 1, 0); return
      case 'ArrowUp': evt.preventDefault(); nudge(0, evt.shiftKey ? -10 : -1); return
      case 'ArrowDown': evt.preventDefault(); nudge(0, evt.shiftKey ? 10 : 1); return
    }

    if (key === 'l' && evt.shiftKey) { store.tool = 'arrow'; return }
    const tool = TOOL_KEYS[key]
    if (tool && !evt.shiftKey) store.tool = tool
  }

  onMounted(() => window.addEventListener('keydown', onKeyDown))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown)
    if (nudgeTimer) clearTimeout(nudgeTimer)
  })
}
