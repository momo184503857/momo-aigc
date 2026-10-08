import type { Component } from 'vue'
import { PenLine, Sparkles, Camera, ShoppingBag, Wrench, Workflow, LayoutTemplate, BookOpen, Image, Coins, TrendingUp, Wallet, Settings, Users, ScrollText, Blocks, FolderOpen, Brush, House, Ellipsis } from '@lucide/vue'
export interface NavigationItem { path: string; title: string; icon: Component; componentName: string }
const item = (path: string, title: string, icon: Component, componentName: string): NavigationItem => ({ path, title, icon, componentName })
/** 一级创作入口：面向服饰卖家按「要出什么图」平铺，不再藏在悬停菜单里。 */
export const homeItem = item('/home','首页',House,'Home')
export const freeGenItem = item('/free-gen','自由生图',PenLine,'FreeGen')
export const photographyItem = item('/photography','AI摄影',Camera,'Photography')
export const buyerShowItem = item('/buyer-show','买家秀',ShoppingBag,'BuyerShow')
export const toolboxItem = item('/toolbox','批量工具',Wrench,'ToolboxPage')
export const creationModes = [
 item('/workspace','快速生图',Sparkles,'Workspace'), freeGenItem,
]
export const promptLibraryItem = item('/prompts','提示词库',BookOpen,'PromptLibraryPage')
export const templatesItem = item('/templates','模板图库',LayoutTemplate,'TemplatesPage')
export const accountItems = [item('/settings','个人设置',Settings,'UserSettings'),item('/my-quota','我的积分',Coins,'MyQuota'),item('/my-consumption','我的消耗',TrendingUp,'MyConsumption'),item('/pricing','计费说明',Wallet,'Pricing')]
export const canvasItem = item('/canvas-projects','AI画布',Workflow,'CanvasProjects')
export const designItem = item('/design','AI设计',Brush,'DesignProjects')
export const resultsItem = item('/results','生图记录',Image,'ResultsPage')
export const assetItem = item('/assets','我的作品',FolderOpen,'Assets')
export const moreItem = item('/more','更多',Ellipsis,'More')
/** 一级场景入口：与首页主场景一致（AI摄影、买家秀、批量工具）。 */
export const sceneItems = [photographyItem, buyerShowItem, toolboxItem]
/** 「更多」：使用频率较低或流程较重的工具，不占一级主位；点击只展开菜单。 */
export const advancedItems = [designItem, canvasItem, promptLibraryItem]
export const isAdvancedPath = (path: string) => advancedItems.some(entry => path === entry.path || path.startsWith(entry.path + '/'))
  || path.startsWith('/ai-canvas/') || path === '/assets/prompts'
export const assetTabs = [resultsItem,templatesItem].map(entry => ({...entry, legacyPath:entry.path, path:`/assets${entry.path}`}))
export const isAssetPath = (path: string) => path === '/assets' || assetTabs.some(entry => path === entry.path || path === entry.legacyPath)
export const adminSections = [
 {title:'用户与运行',items:[item('/admin/users','用户管理',Users,'AdminUsers'),item('/admin/dashboard','生图日志',ScrollText,'AdminDashboard'),item('/admin/consumption','用户消耗',TrendingUp,'AdminConsumption')]},
 {title:'内容与素材',items:[item('/admin/toolbox','工具介绍图',Wrench,'AdminToolbox'),item('/admin/templates','模板管理',LayoutTemplate,'AdminTemplates'),item('/admin/feature-prompts','功能提示词',PenLine,'AdminFeaturePrompts'),item('/admin/photography','AI摄影配置',Camera,'AdminPhotography')]},
 {title:'系统与规范',items:[item('/admin/ai-config','模型配置',Settings,'AdminAiConfig'),item('/admin/ui-components','UI 组件库',Blocks,'AdminUiComponents')]},
]
const detailItems = [item('/toolbox/batch-clothes-swap','批量换姿势',Wrench,'BatchClothesSwapPage'),item('/toolbox/batch-pose-swap','批量换衣服',Wrench,'BatchPoseSwapPage'),item('/toolbox/batch-spreadsheet','表格批量生图',Wrench,'BatchSpreadsheetPage'),item('/toolbox/batch-face-swap','批量换脸',Wrench,'BatchFaceSwapPage')]
export const navigationItems = [item('/toolbox/remove-red','图片去红',Wrench,'ImageRemoveRedPage'),...detailItems,homeItem,...creationModes,...sceneItems,...advancedItems,templatesItem,...accountItems,resultsItem,...adminSections.flatMap(s=>s.items)]
export const routeMetaMap = Object.fromEntries(navigationItems.map(i=>[i.path,i]))
/** 创作工作台：左侧表单 + 右侧结果画布（任务列表常驻）。结果在页内表格展示的买家秀、表格批量不在此列，使用 DsWorkbench。 */
export const studioPaths = ['/workspace', '/free-gen', '/photography', '/toolbox/batch-clothes-swap', '/toolbox/batch-pose-swap', '/toolbox/batch-face-swap']
export const isStudioPath = (path: string) => studioPaths.some(p => path === p || path.startsWith(p + '/'))
export const isCreationPath = (path: string) => creationModes.some(i=>path===i.path || path.startsWith(i.path+'/'))
export const canonicalAdminPath = (path: string) => path.startsWith('/admin/') ? path : `/admin${path}`
