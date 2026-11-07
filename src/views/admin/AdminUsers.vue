<script setup lang="ts">
defineOptions({ name: 'AdminUsers' })
import { formatCredits } from '@/types/adapter'
import { computed, onMounted, ref } from 'vue'
import {
  Ban,
  CircleCheck,
  Ellipsis,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  UserRoundPlus,
} from '@lucide/vue'
import { useUiFeedback } from '@/composables/useUiFeedback'
const { success, warning, error, confirmDanger } = useUiFeedback()
import { adminApi } from '@/services/adminApi'
import { toBJMinute } from '@/utils/datetime'
import { BasicPage } from '@/components/global-layout'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/design-system/primitives/dropdown-menu'
import { RadioGroup, RadioGroupItem } from '@/components/design-system/primitives/radio-group'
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
  created_at: string
  admin_note: string | null
}

const users = ref<UserItem[]>([])
const loading = ref(false)
const searchQuery = ref('')
const statusFilter = ref('active')
// 分页状态
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
// 后端排序状态（最近登录）；初始不排序，沿用后端默认顺序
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
const showCreatePassword = ref(false)
const createLoading = ref(false)

// Edit dialog
const editVisible = ref(false)
const editUser = ref<UserItem | null>(null)
const editStatus = ref('')
const editRole = ref('')
const editNote = ref('')
const editLoading = ref(false)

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
    users.value = res.data.data.list || []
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

async function handleCreate() {
  if (!createUsername.value || !createPassword.value) {
    warning('请输入用户名和密码')
    return
  }
  createLoading.value = true
  try {
    await adminApi.createUser(createUsername.value, createPassword.value)
    success('创建成功')
    createVisible.value = false
    createUsername.value = ''
    createPassword.value = ''
    await loadUsers()
  } catch (e: any) {
    error(e.response?.data?.error || '创建失败')
  } finally {
    createLoading.value = false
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
  editVisible.value = true
}

async function handleEdit() {
  editLoading.value = true
  try {
    await adminApi.updateUser(editUser.value!.id, {
      status: editStatus.value,
      role: editRole.value,
      note: editNote.value,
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
const pointsAmount = ref<number>(0)
const pointsNote = ref('')
const pointsBusy = ref(false)
function openPoints(row: UserItem) { pointsUser.value = row; pointsAmount.value = 0; pointsNote.value = '' }
async function adjustPoints() {
  if (!pointsUser.value) return
  pointsBusy.value = true
  try {
    await adminApi.adjustPoints(pointsUser.value.id, pointsAmount.value, pointsNote.value)
    success('积分已更新'); pointsUser.value = null; await loadUsers()
  } catch (e) { error(e, '积分调整失败') } finally { pointsBusy.value = false }
}

onMounted(() => {
  loadUsers()
})
</script>

<template>
  <BasicPage title="用户管理" description="管理账户与积分。1 积分＝1 元，正数充值，负数扣减。" sticky>
    <template #actions>
      <Button  variant="outline" :disabled="loading" @click="loadUsers">
        <RefreshCw :class="loading ? 'animate-spin' : ''" />
        刷新
      </Button>
      <Button  @click="createVisible = true">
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
              <TableHead>积分余额</TableHead><TableHead class="w-12" />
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
                  <div v-if="row.nickname" class="text-muted-foreground truncate text-xs">
                    {{ row.username }}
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
                <TableCell>{{ formatCredits(row.points) }}</TableCell>
                <TableCell class="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                      <Button variant="ghost" class="flex w-8">
                        <Ellipsis class="size-4" />
                        <span class="sr-only">打开操作菜单</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" class="w-[160px]">
                      <DropdownMenuLabel class="font-normal">
                        {{ row.nickname || row.username }}
                      </DropdownMenuLabel>
                      <DropdownMenuItem @click="openPoints(row)">充值／扣减积分</DropdownMenuItem>
                      <DropdownMenuItem @click="openEdit(row)">
                        <Pencil class="text-muted-foreground/70 mr-2 size-4" />
                        编辑资料
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        v-if="row.status === 'active'"
                        class="text-destructive focus:text-destructive"
                        @click="handleToggleStatus(row)"
                      >
                        <Ban class="mr-2 size-4" />
                        禁用账号
                      </DropdownMenuItem>
                      <DropdownMenuItem v-else @click="handleToggleStatus(row)">
                        <CircleCheck class="text-muted-foreground/70 mr-2 size-4" />
                        启用账号
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            </template>

            <TableRow v-else>
              <TableCell colspan="8" class="h-24 text-center">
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

    <!-- Create User Dialog -->
    <Dialog :open="!!pointsUser" @update:open="v => { if (!v) pointsUser = null }"><DialogContent><DialogHeader><DialogTitle>积分充值／扣减 · {{ pointsUser?.username }}</DialogTitle><DialogDescription>1 积分＝1 元。正数充值，负数扣减；扣减后余额不能为负。</DialogDescription></DialogHeader><p>当前余额：{{ formatCredits(pointsUser?.points || 0) }}</p><Label for="adjust-points">调整积分</Label><Input id="adjust-points" v-model.number="pointsAmount" type="number" step="0.01" /><Label for="adjust-points-note">备注</Label><Textarea id="adjust-points-note" v-model="pointsNote" :rows="2" maxlength="500" /><DialogFooter><Button variant="outline" @click="pointsUser = null">取消</Button><Button :disabled="pointsBusy || !pointsAmount" @click="adjustPoints">确认调整</Button></DialogFooter></DialogContent></Dialog>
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
