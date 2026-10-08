import fs from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
execFileSync(process.execPath,['scripts/verify-design-system.mjs'],{stdio:'inherit'})
// 主题按职责拆分在 theme/ 下，入口 theme.css 只做导入；检查时合并全部样式。
const themeDir='src/components/design-system/theme'
const css=[fs.readFileSync('src/components/design-system/theme.css','utf8'),...fs.readdirSync(themeDir).filter(f=>f.endsWith('.css')).sort().map(f=>fs.readFileSync(themeDir+'/'+f,'utf8'))].join('\n')
assert(!/:root\s*\{/.test(css),'主题不得改变根节点')
assert(css.includes('prefers-reduced-motion'))
assert(!/(--[\w-]+):\s*var\(\1\)/.test(css), '主题变量不得自引用')
function luminance(hex){const v=hex.replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return v[0]*.2126+v[1]*.7152+v[2]*.0722}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
// 正文辅助色、链接色在页面底与卡片底上均需 ≥4.5:1（浅色 #f7f7f5/#ffffff，深色卡片 #1b1a18）。
for(const [text,bg] of [['#66625b','#f7f7f5'],['#66625b','#ffffff'],['#aaa39a','#1b1a18'],['#aaa39a','#121110'],['#974000','#ffffff'],['#ffb66e','#1b1a18']])assert(contrast(text,bg)>=4.5,`${text}/${bg} 对比不足`)
// 主操作：墨黑底白字（浅色）与浅底墨字（深色）。
assert(css.includes('--primary: var(--ds-ink);') && css.includes('--primary-foreground: var(--ds-white);'), '浅色主操作须为墨黑底白字')
for(const [text,bg] of [['#ffffff','#17150f'],['#17150f','#f3efe9']]) assert(contrast(text,bg)>=7, `主操作 ${text}/${bg} 对比不足`)
// 主题色（--ds-brand）只做点缀（导航指示、图标），按非文本 3:1；链接与浅底文字按 4.5:1。
const accentPalettes = {
 orange: { brand:'#eb6600', lightLink:'#974000', lightBg:'#fff1e4', lightText:'#a34400', darkBg:'#3a2918', darkText:'#ffb66e' },
 blue: { brand:'#2563eb', lightLink:'#1d4ed8', lightBg:'#e5edfd', lightText:'#1e40af', darkBg:'#172554', darkText:'#93c5fd' },
 violet: { brand:'#7c3aed', lightLink:'#6d28d9', lightBg:'#efeafd', lightText:'#5b21b6', darkBg:'#2e1065', darkText:'#c4b5fd' },
 rose: { brand:'#db2777', lightLink:'#be185d', lightBg:'#fce7f3', lightText:'#9d174d', darkBg:'#500724', darkText:'#f9a8d4' },
 cyan: { brand:'#0e7490', lightLink:'#0e7490', lightBg:'#dff6fb', lightText:'#155e75', darkBg:'#083344', darkText:'#67e8f9' },
}
for(const [name,palette] of Object.entries(accentPalettes)) {
 if (name !== 'orange') assert(css.includes(`[data-accent='${name}']`), `${name} 主题缺少 CSS Token`)
 assert(css.includes(palette.brand) && css.includes(palette.lightLink) && css.includes(palette.lightBg), `${name} 主题 Token 与测试不一致`)
 assert(contrast(palette.brand,'#ffffff')>=3, `${name} 主题色在白底上不足 3:1`)
 for(const [text,bg] of [[palette.lightLink,'#ffffff'],[palette.lightText,palette.lightBg],[palette.darkText,palette.darkBg],[palette.darkText,'#1b1a18']]) assert(contrast(text,bg)>=4.5,`${name} ${text}/${bg} 对比不足`)
}
// 玫红须与危险色区分（2026-10-08 由 #be123c 调整为品红 #db2777）。
assert(!css.includes("--ds-brand: #b42318") && accentPalettes.rose.brand !== '#b42318' && accentPalettes.rose.brand !== '#be123c', '玫红主题色不得与危险色混淆')
assert(fs.readFileSync('src/components/design-system/DsThemeProvider.vue','utf8').includes(':data-accent="accent"'), '主题容器必须暴露 data-accent')
console.log('五套主题色的语义 Token 与明暗对比度检查通过。')
const user=fs.readFileSync('src/router/index.ts','utf8')
assert(/path: '\/admin\/ui-components'[\s\S]{0,250}requiresAdmin: true/.test(user))
const admin=fs.readFileSync('src/admin/router/index.ts','utf8');assert(admin.includes("alias: '/admin/ui-components'"));assert(admin.includes('if (!auth.isAdmin)'))
console.log('主题隔离、核心对比度、登记完整性与路由权限静态测试通过。浏览器交互另行验证。')

// 任务面板不能盖住 Portal 中的公共弹窗或其遮罩。
const taskPanel = fs.readFileSync('src/components/TaskPanel.vue', 'utf8')
const panelZ = Number(taskPanel.match(/\.task-panel\s*\{[^}]*z-index:\s*(\d+)/)?.[1])
const backdropZ = Number(taskPanel.match(/\.task-panel-backdrop\s*\{[^}]*z-index:\s*(\d+)/)?.[1])
const dialogOverlay = fs.readFileSync('src/components/design-system/primitives/dialog/DialogOverlay.vue', 'utf8')
const dialogContent = fs.readFileSync('src/components/design-system/primitives/dialog/DialogContent.vue', 'utf8')
const overlayZ = Number(dialogOverlay.match(/\bz-(\d+)\b/)?.[1])
const dialogZ = Number(dialogContent.match(/\bz-(\d+)\b/)?.[1])
assert(backdropZ < panelZ && panelZ < overlayZ && panelZ < dialogZ, '任务面板及其遮罩必须低于公共弹窗层')
console.log('任务面板与公共弹窗层级回归检查通过。')

const linkedPanel = fs.readFileSync('src/components/design-system/composites/DsLinkedPanel.vue', 'utf8')
assert(linkedPanel.includes('aria-hidden="true"'), '关联面板尖角必须是装饰元素')
assert(linkedPanel.includes('anchorOffset?: number') && linkedPanel.includes('name="actions"'), '关联面板须提供通用锚点与动作插槽')
assert(css.includes('left: clamp(var(--ds-space-6), var(--ds-linked-anchor)'), '关联面板尖角必须限制在容器宽度内')
assert(!linkedPanel.includes('HoverCard') && !linkedPanel.includes('Teleport'), '关联面板必须常驻在文档流内')
console.log('关联气泡面板契约与边界检查通过。')

// 品牌橙不再作为主操作实底，白字配亮橙的对比度例外随之取消。
assert(!/--primary:\s*var\(--ds-orange\)/.test(css), '品牌橙不得作为主操作实底')
console.log('墨黑主操作与品牌点缀色契约通过。')
