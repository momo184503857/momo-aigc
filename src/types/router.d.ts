// RouteMeta 模块增强（必须是模块文件才能与 vue-router 原类型合并，而不是覆盖）
import 'vue-router'

declare module 'vue-router' {
  interface RouteMeta {
    /** 当前页面对应的帮助文档 key（helpRegistry 中的键） */
    helpKey?: string
    /** 视频等独立结果页不让出生图任务面板占住右侧 */
    hideTaskPanel?: boolean
    requiresAuth?: boolean
    requiresAdmin?: boolean
    /** 图片生成。关闭后隐藏入口并拒绝生图接口。 */
    requiresImage?: boolean
    /** 视频生成。与管理员角色无关。 */
    requiresVideo?: boolean
  }
}
