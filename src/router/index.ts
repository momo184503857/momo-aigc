import { createRouter, createWebHashHistory } from 'vue-router'
import { BRAND_NAME } from '@/configs/branding'
import { routeMetaMap } from '@/configs/navigation'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    // 已移除功能的历史链接统一回到首页，不再加载旧页面。
    { path: '/:pathMatch(.*)*', redirect: '/home' },
    ...(import.meta.env.DEV ? [{
      path: '/prototype/create',
      name: 'CreationPrototype',
      component: () => import('@/prototype/CreationPrototype.vue'),
      meta: { prototype: true, title: `${BRAND_NAME} · 创作原型` },
    }] : []),
    {
      path: '/login',
      name: 'Login',
      component: () => import('@/views/login/LoginPage.vue'),
      meta: { guest: true },
    },
    {
      path: '/register',
      name: 'Register',
      component: () => import('@/views/login/RegisterPage.vue'),
      meta: { guest: true },
    },
    {
      path: '/forgot-password',
      name: 'ForgotPassword',
      component: () => import('@/views/login/ForgotPasswordPage.vue'),
      meta: { guest: true },
    },
    {
      path: '/',
      redirect: '/home',
    },
    {
      path: '/home',
      name: 'Home',
      component: () => import('@/views/home/HomePage.vue'),
      meta: { title: '首页', requiresAuth: true },
    },
    {
      path: '/free-gen',
      name: 'FreeGen',
      component: () => import('@/views/free-gen/FreeGenPage.vue'),
      meta: { title: '自由生图', requiresAuth: true },
    },
    {
      path: '/workspace',
      name: 'Workspace',
      component: () => import('@/views/workspace/WorkspacePage.vue'),
      meta: { title: '快速生图', requiresAuth: true },
    },
    { path: '/assets', redirect: '/assets/results' },
    { path: '/image-tools', redirect: '/toolbox' },
    { path: '/image-tools/remove-red', redirect: '/toolbox/remove-red' },
    {
      path: '/toolbox/remove-red',
      name: 'ImageRemoveRed',
      component: () => import('@/views/tools/ImageRemoveRedPage.vue'),
      meta: { title: '图片去红', requiresAuth: true },
    },
    {
      path: '/templates',
      alias: '/assets/templates',
      name: 'Templates',
      component: () => import('@/views/templates/TemplatesPage.vue'),
      meta: { title: '模板图库', requiresAuth: true },
    },
    {
      path: '/results',
      alias: '/assets/results',
      name: 'Results',
      component: () => import('@/views/results/ResultsPage.vue'),
      meta: { title: '生图结果', requiresAuth: true },
    },

    {
      path: '/prompts',
      alias: '/assets/prompts',
      name: 'PromptLibrary',
      component: () => import('@/views/prompts/PromptLibraryPage.vue'),
      meta: { title: '提示词库', requiresAuth: true },
    },
    {
      path: '/canvas-projects',
      name: 'CanvasProjects',
      component: () => import('@/views/canvas/ProjectsPage.vue'),
      meta: { title: 'AI画布', requiresAuth: true },
    },
    {
      path: '/design',
      name: 'DesignProjects',
      component: () => import('@/modules/design-canvas/views/DesignProjectsPage.vue'),
      meta: { title: 'AI设计', requiresAuth: true },
    },
    {
      path: '/design/:projectId(\\d+)',
      name: 'DesignEditor',
      component: () => import('@/modules/design-canvas/views/DesignEditorPage.vue'),
      // immersive：全屏编辑器，不渲染主框架侧栏
      meta: { title: 'AI设计', requiresAuth: true, hideInMenu: true, immersive: true },
    },
    {
      path: '/photography',
      name: 'Photography',
      component: () => import('@/views/photography/PhotographyPage.vue'),
      meta: { title: 'AI摄影', requiresAuth: true },
    },

    {
      path: '/toolbox',
      name: 'Toolbox',
      component: () => import('@/views/tools/ToolboxPage.vue'),
      meta: { title: 'AI工具箱', requiresAuth: true },
    },
    {
      path: '/buyer-show',
      name: 'BuyerShow',
      component: () => import('@/views/buyer-show/BuyerShowPage.vue'),
      meta: { title: 'AI买家秀', requiresAuth: true },
    },
    {
      path: '/settings',
      name: 'UserSettings',
      component: () => import('@/views/user/UserSettingsPage.vue'),
      meta: { title: '个人设置', requiresAuth: true },
    },
    {
      path: '/my-quota',
      name: 'MyQuota',
      component: () => import('@/views/user/MyQuotaPage.vue'),
      meta: { title: '我的积分', requiresAuth: true },
    },
    {
      path: '/my-consumption',
      name: 'MyConsumption',
      component: () => import('@/views/user/MyConsumptionPage.vue'),
      meta: { title: '我的消耗', requiresAuth: true },
    },
    {
      path: '/pricing',
      name: 'Pricing',
      component: () => import('@/views/user/PricingPage.vue'),
      meta: { title: '计费说明', requiresAuth: true },
    },
    {
      path: '/toolbox/batch-clothes-swap',
      name: 'BatchClothesSwap',
      component: () => import('@/views/tools/BatchClothesSwapPage.vue'),
      meta: { title: '批量换姿势', requiresAuth: true },
    },
    {
      path: '/toolbox/batch-pose-swap',
      name: 'BatchPoseSwap',
      component: () => import('@/views/tools/BatchPoseSwapPage.vue'),
      meta: { title: '批量换衣服', requiresAuth: true },
    },
    {
      path: '/toolbox/batch-spreadsheet',
      name: 'BatchSpreadsheet',
      component: () => import('@/views/tools/BatchSpreadsheetPage.vue'),
      meta: { title: '表格批量生图', requiresAuth: true },
    },
    {
      path: '/toolbox/batch-face-swap',
      name: 'BatchFaceSwap',
      component: () => import('@/views/tools/BatchFaceSwapPage.vue'),
      meta: { title: '批量换脸', requiresAuth: true },
    },
    {
      path: '/ai-canvas/:projectId',
      name: 'AICanvas',
      component: () => import('@/views/canvas/AICanvasPage.vue'),
      meta: { title: 'AI画布', requiresAuth: true, hideInMenu: true },
    },
    {
      path: '/admin',
      redirect: '/admin/users',
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    { path: '/admin/toolbox', name: 'AdminToolbox', component: () => import('@/views/admin/AdminToolbox.vue'), meta: { title: '工具介绍图', requiresAuth: true, requiresAdmin: true } },
    {
      path: '/admin/ui-components',
      name: 'AdminUiComponents',
      component: () => import('@/views/admin/AdminUiComponents.vue'),
      meta: { title: 'UI 组件库', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/users',
      name: 'AdminUsers',
      component: () => import('@/views/admin/AdminUsers.vue'),
      meta: { title: '用户管理', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/consumption',
      name: 'AdminConsumption',
      component: () => import('@/views/admin/AdminConsumption.vue'),
      meta: { title: '用户消耗', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/dashboard',
      name: 'AdminDashboard',
      component: () => import('@/views/admin/AdminDashboard.vue'),
      meta: { title: '生图日志', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/tasks',
      redirect: '/admin/dashboard',
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/stats',
      redirect: '/admin/dashboard',
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/points/transactions',
      redirect: '/admin/dashboard',
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/templates',
      name: 'AdminTemplates',
      component: () => import('@/views/admin/AdminTemplates.vue'),
      meta: { title: '模板管理', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/feature-prompts',
      name: 'AdminFeaturePrompts',
      component: () => import('@/views/admin/AdminFeaturePrompts.vue'),
      meta: { title: '功能提示词', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/photography',
      name: 'AdminPhotography',
      component: () => import('@/views/admin/AdminPhotography.vue'),
      meta: { title: 'AI摄影配置', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/ai-config',
      name: 'AdminAiConfig',
      component: () => import('@/views/admin/AdminAiConfig.vue'),
      meta: { title: '模型配置', requiresAuth: true, requiresAdmin: true },
    },
    {
      path: '/admin/points',
      redirect: '/admin/users',
      meta: { requiresAuth: true, requiresAdmin: true },
    },
  ],
})

for (const route of router.getRoutes()) { if (routeMetaMap[route.path]) route.meta.title = routeMetaMap[route.path].title }

const APP_TITLE = BRAND_NAME
const ADMIN_TITLE = `${BRAND_NAME} · 管理后台`

router.afterEach((to) => {
  if (import.meta.env.DEV && to.meta.prototype) {
    document.title = `${BRAND_NAME} · 创作原型`
    return
  }
  document.title = to.path.startsWith('/admin/') || to.path === '/admin' ? ADMIN_TITLE : APP_TITLE
})

router.beforeEach(async (to, _from, next) => {
  // Local-only design prototype: never fetch a user or touch an existing session.
  if (import.meta.env.DEV && to.meta.prototype) {
    next()
    return
  }
  const auth = useAuthStore()

  // Fetch user on first load if token exists
  if (auth.token && !auth.user) {
    const ok = await auth.fetchUser()
    if (!ok && to.meta.requiresAuth) {
      next('/login')
      return
    }
  }

  if (to.meta.guest) {
    if (auth.isLoggedIn) {
      next('/home')
      return
    }
    next()
    return
  }

  if (to.meta.requiresAuth && !auth.isLoggedIn) {
    next('/login')
    return
  }

  if (to.meta.requiresAdmin && !auth.isAdmin) {
    next('/home')
    return
  }

  next()
})

export default router
