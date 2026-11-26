<script setup lang="ts">
defineOptions({ name: 'AdminUsers' })
import { formatCredits } from '@/types/adapter'
import { computed, onMounted, ref } from 'vue'
import {
  Eye,
  EyeOff,
  LoaderCircle,
  RefreshCw,
  Search,
  UserRoundPlus,
} from '@lucide/vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
const { success, warning, error, confirmDanger } = useUiFeedback()
import { adminApi } from '@/services/adminApi'
import { aiConfigApi, type LogicalModelRow } from '@/services/aiConfigApi'
import { useModelCatalogStore } from '@/stores/modelCatalog'
import { SUNBURST_MODEL } from '../../../server/src/providers/sunburstOptions'
import { toBJMinute } from '@/utils/datetime'
import { BasicPage } from '@/components/global-layout'
import FieldHint from '@/components/FieldHint.vue'
import { DataTableColumnHeader, DataTableLoading, DataTablePagination, DataTableToolbar } from '@/components/data-table'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { Label } from '@/components/design-system/primitives/label'
import { Badge } from '@/components/design-system/primitives/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/design-system/primitives/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/design-system/primitives/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/design-system/primitives/radio-group'
import { Switch } from '@/components/design-system/primitives/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/design-system/primitives/table'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/design-system/primitives/empty'

interface UserItem {
  id: number
  points: number
  username: string
  email: string | null
  nickname: string | null
  role: string
  status: string
  submitted_count: number
  completed_count: number
  failed_count: number
  last_submitted_at: string | null
  last_login_at: string | null
  last_active_at: string | null
  created_at: string
  admin_note: string | null
  image_enabled: boolean
  video_enabled: boolean
}

const users = ref<UserItem[]>([])
const loading = ref(false)
const searchQuery = ref('')
const statusFilter = ref('active')
// 分页状态
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
// 后端排序状态；初始不排序，沿用后端默认顺序
const sortField = ref<string>('')
const sortOrder = ref<'asc' | 'desc'>('asc')

// reka SelectItem 不接受空字符串 value，用哨兵值表示「全部」（替代原 clearable）
const ALL_STATUS = '__all__'
/** 页面默认状态筛选：进入页面只看正常用户，重置也回到这里 */
const DEFAULT_STATUS = 'active'

/** 可排序表头交给 DataTableColumnHeader 的显式方向，替代原来「点表头循环」的隐式状态机 */
function applySort(key: string, order: 'asc' | 'desc' | null) {
  if (!order) {
    sortField.value = ''
    sortOrder.value = 'asc'
  } else {
    sortField.value = key
    sortOrder.value = order
  }
  reloadFromFirstPage()
}

// Create dialog
const createVisible = ref(false)
const createUsername = ref('')
const createPassword = ref('')
const createImage = ref(true)
const createVideo = ref(false)
const showCreatePassword = ref(false)
const createLoading = ref(false)

// Edit dialog
const editVisible = ref(false)
const editUser = ref<UserItem | null>(null)
const editStatus = ref('')
const editRole = ref('')
const editNote = ref('')
const editImage = ref(true)
const editVideo = ref(false)
const editLoading = ref(false)
const permissionBusy = ref('')

async function loadUsers() {
  loading.value = true
  try {
    const params: any = {
      page: page.value,
      pageSize: pageSize.value,
    }
    if (searchQuery.value) params.search = searchQuery.value
    if (statusFilter.value) params.status = statusFilter.value
    if (sortField.value) {
      params.sort = sortField.value
      params.order = sortOrder.value
    }
    const res = await adminApi.listUsers(params)
    users.value = (res.data.data.list || []).map((row: UserItem) => ({
      ...row,
      image_enabled: !!row.image_enabled,
      video_enabled: !!row.video_enabled,
    }))
    total.value = res.data.data.total || 0
    // 若当前页已超出总页数（如搜索后数据变少），回退到最后一页
    const maxPage = Math.max(1, Math.ceil(total.value / pageSize.value))
    if (page.value > maxPage) {
      page.value = maxPage
      return loadUsers()
    }
  } catch {
    error('加载用户列表失败')
  } finally {
    loading.value = false
  }
}

// 筛选条件变化时回到第 1 页再查询
function reloadFromFirstPage() {
  page.value = 1
  loadUsers()
}

// 还原 el-input 的 @change 语义：记住上次已提交的搜索词，失焦时仅在值有变化才重查
const committedSearch = ref('')

function commitSearch() {
  if (searchQuery.value === committedSearch.value) return
  committedSearch.value = searchQuery.value
  reloadFromFirstPage()
}

const isFiltered = computed(
  () => searchQuery.value.trim() !== '' || statusFilter.value !== DEFAULT_STATUS || !!sortField.value,
)

function resetFilters() {
  searchQuery.value = ''
  committedSearch.value = ''
  statusFilter.value = DEFAULT_STATUS
  sortField.value = ''
  sortOrder.value = 'asc'
  reloadFromFirstPage()
}

function openCreate() {
  createUsername.value = ''
  createPassword.value = ''
  createImage.value = true
  createVideo.value = false
  showCreatePassword.value = false
  createVisible.value = true
}

async function handleCreate() {
  if (!createUsername.value || !createPassword.value) {
    warning('请输入用户名和密码')
    return
  }
  createLoading.value = true
  try {
    await adminApi.createUser(createUsername.value, createPassword.value, {
      image_enabled: createImage.value,
      video_enabled: createVideo.value,
    })
    success('创建成功')
    createVisible.value = false
    createUsername.value = ''
    createPassword.value = ''
    createImage.value = true
    createVideo.value = false
    await loadUsers()
  } catch (e: any) {
    error(e.response?.data?.error || '创建失败')
  } finally {
    createLoading.value = false
  }
}

async function setPermission(row: UserItem, key: 'image_enabled' | 'video_enabled', value: boolean) {
  if (row[key] === value) return
  const token = `${row.id}:${key}`
  const previous = row[key]
  row[key] = value
  permissionBusy.value = token
  try {
    await adminApi.updateUser(row.id, { [key]: value })
  } catch (e: any) {
    row[key] = previous
    error(e.response?.data?.error || '保存权限失败')
  } finally {
    if (permissionBusy.value === token) permissionBusy.value = ''
  }
}

async function handleToggleStatus(user: UserItem) {
  const newStatus = user.status === 'active' ? 'disabled' : 'active'
  const action = newStatus === 'disabled' ? '禁用' : '启用'
  try {
    await confirmDanger({ title: `确认${action}`, message: `确定${action}用户 "${user.username}" 吗？` })
    await adminApi.updateUserStatus(user.id, newStatus)
    success(`已${action}`)
    await loadUsers()
  } catch { /* cancelled */ }
}

function openEdit(user: UserItem) {
  editUser.value = user
  editStatus.value = user.status
  editRole.value = user.role
  editNote.value = user.admin_note || ''
  editImage.value = !!user.image_enabled
  editVideo.value = !!user.video_enabled
  editVisible.value = true
}

async function handleEdit() {
  editLoading.value = true
  try {
    await adminApi.updateUser(editUser.value!.id, {
      status: editStatus.value,
      role: editRole.value,
      note: editNote.value,
      image_enabled: editImage.value,
      video_enabled: editVideo.value,
    })
    success('保存成功')
    editVisible.value = false
    await loadUsers()
  } catch (e: any) {
    error(e.response?.data?.error || '保存失败')
  } finally {
    editLoading.value = false
  }
}

/** 状态Chip：沿用 reference 的浅色调 outline Badge，而非整块红/绿实底 */
const statusChip: Record<string, string> = {
  active: 'border-teal-200 bg-teal-100/30 text-teal-900',
  disabled: 'border-neutral-300 bg-neutral-300/40',
}

const pointsUser = ref<UserItem | null>(null)
const pointsDirection = ref<'increase' | 'decrease'>('increase')
const pointsAmount = ref<number | string>('')
const pointsAmountInput = ref<InstanceType<typeof Input> | null>(null)
const pointsNote = ref('')
const pointsBusy = ref(false)
const pointsQuantity = computed(() => Number(pointsAmount.value))
const pointsQuantityCents = computed(() => Math.round(pointsQuantity.value * 100))
const pointsNextCents = computed(() => Math.round((pointsUser.value?.points || 0) * 100)
  + (pointsDirection.value === 'increase' ? 1 : -1) * pointsQuantityCents.value)
const pointsAmountError = computed(() => {
  if (pointsAmount.value === '') return ''
  if (!Number.isFinite(pointsQuantity.value) || pointsQuantity.value <= 0) return '请输入大于 0 的积分数量'
  if (!Number.isSafeInteger(pointsQuantityCents.value) || !Number.isSafeInteger(pointsNextCents.value)) return '积分数量超出有效范围'
  if (Math.abs(pointsQuantity.value * 100 - pointsQuantityCents.value) >= 0.000001) return '积分数量最多保留两位小数'
  if (pointsNextCents.value < 0) return '减少数量不能超过当前余额'
  return ''
})
const pointsNextBalance = computed(() => pointsAmount.value === '' || pointsAmountError.value
  ? null : pointsNextCents.value / 100)
const canAdjustPoints = computed(() => !!pointsUser.value && !pointsBusy.value
  && pointsAmount.value !== '' && !pointsAmountError.value)

function openPoints(row: UserItem) {
  pointsUser.value = row
  pointsDirection.value = 'increase'
  pointsAmount.value = ''
  pointsNote.value = ''
}
async function adjustPoints() {
  if (!pointsUser.value || !canAdjustPoints.value) return
  const amount = (pointsDirection.value === 'increase' ? 1 : -1) * pointsQuantityCents.value / 100
  pointsBusy.value = true
  try {
    await adminApi.adjustPoints(pointsUser.value.id, amount, pointsNote.value)
    success('积分已更新'); pointsUser.value = null; await loadUsers()
  } catch (e) { error(e, '积分调整失败') } finally { pointsBusy.value = false }
}

const modelCatalog = useModelCatalogStore()
const sunburstModel = ref<LogicalModelRow>()
const loadingSunburst = ref(true)
const savingSunburst = ref(false)
const sunburstEnabled = computed(() => sunburstModel.value?.status === 'active')
const sunburstStatus = computed(() => {
  if (loadingSunburst.value) return '读取中'
  if (!sunburstModel.value) return '无法读取'
  return sunburstEnabled.value ? '已开启' : '已关闭'
})

async function loadSunburst() {
  loadingSunburst.value = true
  try {
    const { data } = await aiConfigApi.listLogicalModels()
    sunburstModel.value = data.data.find(model => model.code === SUNBURST_MODEL)
  } catch {
    sunburstModel.value = undefined
  } finally {
    loadingSunburst.value = false
  }
}

async function updateSunburst(enabled: boolean) {
  if (!sunburstModel.value || loadingSunburst.value || savingSunburst.value) return
  savingSunburst.value = true
  try {
    const { data } = await aiConfigApi.updateLogicalModel(sunburstModel.value.id, { status: enabled ? 'active' : 'disabled' })
    sunburstModel.value = data.data
    success(sunburstEnabled.value ? 'Sunburst 已开启' : 'Sunburst 已关闭')
    await modelCatalog.refresh()
  } catch (e) {
    error(e, '保存 Sunburst 开关失败')
  } finally {
    savingSunburst.value = false
  }
}

function refreshPage() {
  void loadUsers()
  void loadSunburst()
}

onMounted(refreshPage)
</script>

<template>
  <BasicPage title="用户管理" sticky>
    <template #actions>
      <div class="flex items-center gap-2 text-sm">
        <span class="font-medium">Sunburst 全站开关</span>
        <span class="text-muted-foreground" role="status">{{ sunburstStatus }}</span>
        <Switch
          :model-value="sunburstEnabled"
          :disabled="!sunburstModel || loadingSunburst || savingSunburst"
          :aria-label="`${SUNBURST_MODEL} 全站开关`"
          @update:model-value="updateSunburst"
        />
      </div>
      <FieldHint label="用户管理">管理账户，增加或减少用户积分。1 积分＝1 元。图片权限默认开启，视频权限默认关闭。</FieldHint>
      <Button  variant="outline" :disabled="loading || loadingSunburst || savingSunburst" @click="refreshPage">
        <RefreshCw :class="loading ? 'animate-spin' : ''" />
        刷新
      </Button>
      <Button  @click="openCreate">
        <UserRoundPlus />
        创建用户
      </Button>
    </template>

    <div class="space-y-4">
      <DataTableToolbar :filtered="isFiltered" @reset="resetFilters">
        <Input
          v-model="searchQuery"
          placeholder="搜索用户名 / 邮箱 / 备注..."
          class="w-[150px] lg:w-[250px]"
          @keyup.enter="commitSearch"
          @blur="commitSearch"
        />
        <Select
          :model-value="statusFilter || ALL_STATUS"
          @update:model-value="(v) => { statusFilter = String(v) === ALL_STATUS ? '' : String(v); reloadFromFirstPage() }"
        >
          <SelectTrigger class="w-[7.5rem]">
            <SelectValue placeholder="全部" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL_STATUS">全部</SelectItem>
            <SelectItem value="active">正常</SelectItem>
            <SelectItem value="disabled">已禁用</SelectItem>
          </SelectContent>
        </Select>
      </DataTableToolbar>

      <div class="rounded-md border">
        <Table :aria-busy="loading || undefined" sticky-last-column>
          <TableHeader>
            <TableRow>
              <TableHead class="min-w-[170px]">用户</TableHead>
              <TableHead class="min-w-[180px]">邮箱</TableHead>
              <TableHead class="w-[92px]">状态</TableHead>
              <TableHead class="w-[88px]">图片权限</TableHead>
              <TableHead class="w-[88px]">视频权限</TableHead>
              <TableHead class="whitespace-nowrap">积分余额</TableHead>
              <TableHead class="min-w-[150px]">备注</TableHead>
              <TableHead class="w-[120px]" title="提交 / 成功 / 失败">产出</TableHead>
              <TableHead class="w-[150px]">
                <DataTableColumnHeader
                  label="最近登录"
                  sort-key="last_login_at"
                  :active-key="sortField"
                  :active-order="sortOrder"
                  class="w-full"
                  @sort="applySort('last_login_at', $event)"
                />
              </TableHead>
              <TableHead class="whitespace-nowrap">
                <div class="flex items-center gap-1">
                  <DataTableColumnHeader
                    label="最近活跃"
                    sort-key="last_active_at"
                    :active-key="sortField"
                    :active-order="sortOrder"
                    @sort="applySort('last_active_at', $event)"
                  />
                  <FieldHint label="最近活跃">最近一次登录或有效访问，每 5 分钟最多更新一次；未记录时显示“—”。</FieldHint>
                </div>
              </TableHead>
              <TableHead class="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody v-if="!loading">
            <template v-if="users.length">
              <TableRow v-for="row in users" :key="row.id">
                <TableCell class="max-w-[220px]">
                  <div class="flex min-w-0 items-center gap-2">
                    <span class="truncate font-medium">{{ row.nickname || row.username }}</span>
                    <Badge v-if="row.role === 'admin'" variant="outline" class="shrink-0">管理员</Badge>
                    <span class="text-muted-foreground shrink-0 text-xs tabular-nums">#{{ row.id }}</span>
                  </div>
                </TableCell>
                <TableCell class="max-w-[220px]">
                  <span v-if="row.email" class="text-muted-foreground truncate">{{ row.email }}</span>
                  <span v-else class="text-muted-foreground/60 text-xs">未绑定</span>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" :class="statusChip[row.status] || ''">
                    {{ row.status === 'active' ? '正常' : '已禁用' }}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Switch
                    size="sm"
                    :model-value="row.image_enabled"
                    :disabled="permissionBusy === `${row.id}:image_enabled`"
                    :aria-label="`${row.username} 图片权限`"
                    @update:model-value="(v: boolean) => setPermission(row, 'image_enabled', v)"
                  />
                </TableCell>
                <TableCell>
                  <Switch
                    size="sm"
                    :model-value="row.video_enabled"
                    :disabled="permissionBusy === `${row.id}:video_enabled`"
                    :aria-label="`${row.username} 视频权限`"
                    @update:model-value="(v: boolean) => setPermission(row, 'video_enabled', v)"
                  />
                </TableCell>
                <TableCell class="tabular-nums">
                  <span class="whitespace-nowrap">{{ formatCredits(row.points) }}</span>
                </TableCell>
                <TableCell class="max-w-[200px]">
                  <span v-if="row.admin_note" class="block truncate text-sm" :title="row.admin_note">{{ row.admin_note }}</span>
                  <span v-else class="text-muted-foreground/60">—</span>
                </TableCell>
                <TableCell class="tabular-nums">
                  <span>{{ row.submitted_count }}</span>
                  <span class="text-muted-foreground/60"> / </span>
                  <span class="text-success">{{ row.completed_count }}</span>
                  <span class="text-muted-foreground/60"> / </span>
                  <span :class="row.failed_count > 0 ? 'text-destructive' : 'text-muted-foreground/60'">{{ row.failed_count }}</span>
                </TableCell>
                <TableCell class="tabular-nums">{{ toBJMinute(row.last_login_at) }}</TableCell>
                <TableCell class="whitespace-nowrap tabular-nums">{{ row.last_active_at ? toBJMinute(row.last_active_at) : '—' }}</TableCell>
                <TableCell class="text-right">
                  <div class="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:justify-end">
                    <Button variant="ghost" size="sm" @click="openPoints(row)">充值／扣减积分</Button>
                    <Button variant="ghost" size="sm" @click="openEdit(row)">编辑资料</Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      :class="row.status === 'active' ? 'text-destructive hover:text-destructive' : ''"
                      @click="handleToggleStatus(row)"
                    >
                      {{ row.status === 'active' ? '禁用账号' : '启用账号' }}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </template>

            <TableRow v-else>
              <TableCell colspan="11" class="h-24 text-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Search />
                    </EmptyMedia>
                    <EmptyTitle>未找到用户</EmptyTitle>
                    <EmptyDescription>
                      换个关键词，或把状态筛选切到「全部」再试一次。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <DataTableLoading v-if="loading" />
      </div>

      <DataTablePagination
        v-if="!loading && total > 0"
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50, 100]"
        @size-change="reloadFromFirstPage"
        @current-change="loadUsers"
      />
    </div>

    <Dialog :open="!!pointsUser" @update:open="v => { if (!v && !pointsBusy) pointsUser = null }">
      <DialogContent :show-close-button="!pointsBusy" @open-auto-focus.prevent="pointsAmountInput?.focus()">
        <DialogHeader>
          <div class="flex items-center gap-1 pr-6">
            <DialogTitle class="min-w-0 break-words">积分调整 · {{ pointsUser?.nickname || pointsUser?.username }}</DialogTitle>
            <FieldHint label="积分调整">选择增加或减少，再填写本次变动数量。1 积分＝1 元。</FieldHint>
          </div>
          <DialogDescription class="sr-only">为当前用户增加或减少积分。</DialogDescription>
        </DialogHeader>
        <form id="adjust-points-form" class="space-y-4" @submit.prevent="adjustPoints">
          <fieldset :disabled="pointsBusy" class="space-y-2">
            <legend class="mb-2 text-sm font-medium">调整方式</legend>
            <RadioGroup v-model="pointsDirection" orientation="horizontal" class="flex gap-6" :disabled="pointsBusy" aria-label="调整方式">
              <div class="flex items-center gap-2">
                <RadioGroupItem id="points-increase" value="increase" />
                <Label for="points-increase">增加积分</Label>
              </div>
              <div class="flex items-center gap-2">
                <RadioGroupItem id="points-decrease" value="decrease" />
                <Label for="points-decrease">减少积分</Label>
              </div>
            </RadioGroup>
          </fieldset>
          <div class="grid gap-2">
            <div class="flex items-center gap-1">
              <Label for="adjust-points">{{ pointsDirection === 'increase' ? '增加多少积分' : '减少多少积分' }}</Label>
              <FieldHint label="积分数量">填写大于 0 的数量，最多两位小数。减少数量不能超过当前余额。</FieldHint>
            </div>
            <Input
              id="adjust-points"
              ref="pointsAmountInput"
              v-model.number="pointsAmount"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              placeholder="请输入积分数量"
              :disabled="pointsBusy"
              :aria-invalid="!!pointsAmountError"
              :aria-describedby="pointsAmountError ? 'adjust-points-error' : undefined"
            />
            <p v-if="pointsAmountError" id="adjust-points-error" role="alert" class="text-destructive text-xs">{{ pointsAmountError }}</p>
          </div>
          <div class="space-y-2 border-y py-3 text-sm tabular-nums">
            <p>当前余额：{{ formatCredits(pointsUser?.points || 0) }}</p>
            <p aria-live="polite" aria-atomic="true">调整后余额：<span class="font-medium">{{ pointsNextBalance === null ? '—' : formatCredits(pointsNextBalance) }}</span></p>
          </div>
          <div class="grid gap-2">
            <Label for="adjust-points-note">备注</Label>
            <Textarea id="adjust-points-note" v-model="pointsNote" :rows="2" maxlength="500" :disabled="pointsBusy" />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" :disabled="pointsBusy" @click="pointsUser = null">取消</Button>
          <Button type="submit" form="adjust-points-form" :disabled="!canAdjustPoints">
            <LoaderCircle v-if="pointsBusy" class="animate-spin" />
            {{ pointsDirection === 'increase' ? '确认增加' : '确认减少' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Create User Dialog -->
    <Dialog :open="createVisible" @update:open="(v: boolean) => (createVisible = v)">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>创建用户</DialogTitle>
          <DialogDescription>新建一个可登录的账号，初始密码由管理员设定。</DialogDescription>
        </DialogHeader>
        <form class="space-y-8" @submit.prevent="handleCreate">
          <div class="grid gap-2">
            <Label for="create-username">用户名</Label>
            <Input id="create-username" v-model="createUsername" placeholder="输入用户名" />
          </div>
          <div class="grid gap-2">
            <Label for="create-password">初始密码</Label>
            <div class="relative">
              <Input
                id="create-password"
                v-model="createPassword"
                :type="showCreatePassword ? 'text' : 'password'"
                placeholder="输入初始密码"

              />
              <Button variant="ghost"
                type="button"
                class="absolute top-1/2 right-2.5 -translate-y-1/2"
                :title="showCreatePassword ? '隐藏密码' : '显示密码'"
                @click="showCreatePassword = !showCreatePassword"
              >
                <EyeOff v-if="showCreatePassword" class="size-4" />
                <Eye v-else class="size-4" />
              </Button>
            </div>
          </div>
          <div class="flex items-center justify-between gap-3">
            <Label for="create-image">图片权限</Label>
            <Switch id="create-image" v-model="createImage" aria-label="图片权限" />
          </div>
          <div class="flex items-center justify-between gap-3">
            <Label for="create-video">视频权限</Label>
            <Switch id="create-video" v-model="createVideo" aria-label="视频权限" />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" @click="createVisible = false">取消</Button>
          <Button :disabled="createLoading" @click="handleCreate">
            <LoaderCircle v-if="createLoading" class="animate-spin" />
            创建
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Edit User Dialog -->
    <Dialog :open="editVisible" @update:open="(v: boolean) => (editVisible = v)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{{ `编辑用户 - ${editUser?.username}` }}</DialogTitle>
          <DialogDescription>状态与角色即时生效，备注仅管理员可见。</DialogDescription>
        </DialogHeader>
        <div class="max-h-[500px] space-y-8 overflow-y-auto">
          <div class="grid gap-2">
            <Label>状态</Label>
            <RadioGroup v-model="editStatus" class="flex gap-4">
              <div class="flex items-center gap-1.5">
                <RadioGroupItem id="edit-status-active" value="active" />
                <Label for="edit-status-active" class="font-normal">正常</Label>
              </div>
              <div class="flex items-center gap-1.5">
                <RadioGroupItem id="edit-status-disabled" value="disabled" />
                <Label for="edit-status-disabled" class="font-normal">禁用</Label>
              </div>
            </RadioGroup>
          </div>
          <div class="grid gap-2">
            <Label>角色</Label>
            <RadioGroup v-model="editRole" class="flex gap-4">
              <div class="flex items-center gap-1.5">
                <RadioGroupItem id="edit-role-user" value="user" />
                <Label for="edit-role-user" class="font-normal">用户</Label>
              </div>
              <div class="flex items-center gap-1.5">
                <RadioGroupItem id="edit-role-admin" value="admin" />
                <Label for="edit-role-admin" class="font-normal">管理员</Label>
              </div>
            </RadioGroup>
          </div>
          <div class="flex items-center justify-between gap-3">
            <Label for="edit-image">图片权限</Label>
            <Switch id="edit-image" v-model="editImage" aria-label="图片权限" />
          </div>
          <div class="flex items-center justify-between gap-3">
            <Label for="edit-video">视频权限</Label>
            <Switch id="edit-video" v-model="editVideo" aria-label="视频权限" />
          </div>
          <div class="grid gap-2">
            <Label for="edit-note">备注</Label>
            <Textarea
              id="edit-note"
              v-model="editNote"
              :rows="3"
              maxlength="500"
              placeholder="仅管理员可见，可记录用户情况"
            />
            <p class="text-muted-foreground text-right text-xs">{{ editNote.length }}/500</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="editVisible = false">取消</Button>
          <Button :disabled="editLoading" @click="handleEdit">
            <LoaderCircle v-if="editLoading" class="animate-spin" />
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </BasicPage>
</template>
