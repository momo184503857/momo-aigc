import type { Component } from 'vue'
import { PenLine, Sparkles, Camera, ShoppingBag, Wrench, Workflow, LayoutTemplate, BookOpen, Image, Settings, Users, Blocks, FolderOpen, Bot, House } from '@lucide/vue'
export interface NavigationItem { path: string; title: string; icon: Component; componentName: string }
const item = (path: string, title: string, icon: Component, componentName: string): NavigationItem => ({ path, title, icon, componentName })
/** 一级创作入口：面向服饰卖家按「要出什么图」平铺，不再藏在悬停菜单里。 */
export const homeItem = item('/home','首页',House,'Home')
export const freeGenItem = item('/free-gen','自由生图',PenLine,'FreeGen')
export const photographyItem = item('/photography','AI摄影',Camera,'Photography')
export const buyerShowItem = item('/buyer-show','买家秀',ShoppingBag,'BuyerShow')
export const creationModes = [
 freeGenItem, item('/workspace','快速生图',Sparkles,'Workspace'),
]
export const promptLibraryItem = item('/prompts','提示词库',BookOpen,'PromptLibraryPage')
export const templatesItem = item('/templates','模板图库',LayoutTemplate,'TemplatesPage')
export const accountItems = [item('/settings','个人设置',Settings,'UserSettings')]
export const canvasItem = item('/canvas-projects','AI画布',Workflow,'CanvasProjects')
export const designItem = item('/design','生图智能体',Bot,'DesignProjects')
export const resultsItem = item('/results','生图记录',Image,'ResultsPage')
export const assetItem = item('/assets','我的资产',FolderOpen,'Assets')
/** 批量、图片、AI摄影和买家秀通过首页卡片进入，详情页继续高亮首页。 */
export const isHomePath = (path: string) => path === homeItem.path || path === '/toolbox' || path.startsWith('/toolbox/')
  || [photographyItem, buyerShowItem].some(entry => path === entry.path || path.startsWith(entry.path + '/'))
/** 两个独立入口：AI画布在前，生图智能体在后。 */
export const designItems = [canvasItem, designItem]
export const assetTabs = [resultsItem,templatesItem,promptLibraryItem].map(entry => ({...entry, legacyPath:entry.path, path:`/assets${entry.path}`}))
export const isAssetPath = (path: string) => path === '/assets' || assetTabs.some(entry => path === entry.path || path === entry.legacyPath)
export const adminSections = [
 {title:'用户与运行',items:[item('/admin/users','用户管理',Users,'AdminUsers')]},
 {title:'系统与规范',items:[item('/admin/ai-config','模型配置',Settings,'AdminAiConfig'),item('/admin/ui-components','UI 组件库',Blocks,'AdminUiComponents')]},
]
/** 已撤下的后台入口及历史别名统一返回用户管理。 */
export const retiredAdminPaths = ['dashboard', 'consumption', 'toolbox', 'templates', 'feature-prompts', 'photography', 'tasks', 'stats', 'points/transactions']
const detailItems = [item('/toolbox/batch-clothes-swap','批量换姿势',Wrench,'BatchClothesSwapPage'),item('/toolbox/batch-pose-swap','批量换衣服',Wrench,'BatchPoseSwapPage'),item('/toolbox/batch-spreadsheet','表格批量生图',Wrench,'BatchSpreadsheetPage'),item('/toolbox/batch-face-swap','批量换脸',Wrench,'BatchFaceSwapPage')]
export const navigationItems = [item('/toolbox/remove-red','图片去红',Wrench,'ImageRemoveRedPage'),...detailItems,homeItem,...creationModes,photographyItem,buyerShowItem,...designItems,templatesItem,promptLibraryItem,...accountItems,resultsItem,...adminSections.flatMap(s=>s.items)]
export const routeMetaMap = Object.fromEntries(navigationItems.map(i=>[i.path,i]))
/** 创作工作台：左侧表单 + 右侧结果画布（任务列表常驻）。结果在页内表格展示的买家秀、表格批量不在此列，使用 DsWorkbench。 */
export const studioPaths = ['/workspace', '/free-gen', '/photography', '/toolbox/batch-clothes-swap', '/toolbox/batch-pose-swap', '/toolbox/batch-face-swap']
export const isStudioPath = (path: string) => studioPaths.some(p => path === p || path.startsWith(p + '/'))
export const isCreationPath = (path: string) => creationModes.some(i=>path===i.path || path.startsWith(i.path+'/'))
export const canonicalAdminPath = (path: string) => path.startsWith('/admin/') ? path : `/admin${path}`
