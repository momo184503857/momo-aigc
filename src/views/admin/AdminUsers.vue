<script setup lang="ts">
defineOptions({ name: 'AdminUsers' })
import { computed, onMounted, ref } from 'vue'
import {
  Coins,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  UserRoundPlus,
  X,
} from '@lucide/vue'
import { formatCredits } from '@/types/adapter'
import { useUiFeedback } from '@/composables/useUiFeedback'
import { adminApi } from '@/services/adminApi'
import { toBJMinute } from '@/utils/datetime'
import FieldHint from '@/components/FieldHint.vue'
import { DataTableColumnHeader, DataTableLoading, DataTablePagination } from '@/components/data-table'
import { Button } from '@/components/design-system/primitives/button'
import { Input } from '@/components/design-system/primitives/input'
import { Textarea } from '@/components/design-system/primitives/textarea'
import { Label } from '@/components/design-system/primitives/label'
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

const { success, warning, error, confirmDanger } = useUiFeedback()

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
  sunburst_enabled: boolean
}

type UserPermission = 'image_enabled' | 'video_enabled' | 'sunburst_enabled'

const users = ref<UserItem[]>([])
const loading = ref(false)
const searchQuery = ref('')
const statusFilter = ref('active')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const sortField = ref<string>('')
const sortOrder = ref<'asc' | 'desc'>('asc')

const DEFAULT_STATUS = 'active'

const statusOptions = [
  { value: 'active', label: '正常' },
  { value: 'disabled', label: '已禁用' },
  { value: '', label: '全部' },
] as const

function avatarText(row: UserItem): string {
  const base = (row.nickname || row.username || '?').trim()
  return base.charAt(0).toUpperCase()
}

function avatarTone(id: number): number {
  return Math.abs(id) % 5
}

function selectStatus(val: string) {
  if (statusFilter.value === val) return
  statusFilter.value = val
  reloadFromFirstPage()
}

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
const permissionBusy = ref(new Set<string>())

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
      sunburst_enabled: !!row.sunburst_enabled,
    }))
    total.value = res.data.data.total || 0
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

function reloadFromFirstPage() {
  page.value = 1
  loadUsers()
}

const committedSearch = ref('')

function commitSearch() {
  if (searchQuery.value === committedSearch.value) return
  committedSearch.value = searchQuery.value
  reloadFromFirstPage()
}

function clearSearch() {
  searchQuery.value = ''
  commitSearch()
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

async function setPermission(row: UserItem, key: UserPermission, value: boolean) {
  const token = `${row.id}:${key}`
  if (row[key] === value || permissionBusy.value.has(token)) return
  const previous = row[key]
  row[key] = value
  permissionBusy.value.add(token)
  try {
    await adminApi.updateUser(row.id, { [key]: value })
    const current = users.value.find((user) => user.id === row.id)
    if (current) current[key] = value
  } catch (e: any) {
    row[key] = previous
    error(e.response?.data?.error || '保存权限失败')
  } finally {
    permissionBusy.value.delete(token)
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

// Points dialog
const pointsUser = ref<UserItem | null>(null)
const pointsDirection = ref<'increase' | 'decrease'>('increase')
const pointsAmount = ref<number | string>('')
const pointsAmountInput = ref<InstanceType<typeof Input> | null>(null)
const pointsNote = ref('')
const pointsBusy = ref(false)
const pointsQuantity = computed(() => Number(pointsAmount.value))
const pointsQuantityCents = computed(() => Math.round(pointsQuantity.value * 100))
const pointsNextCents = computed(
  () =>
    Math.round((pointsUser.value?.points || 0) * 100) +
    (pointsDirection.value === 'increase' ? 1 : -1) * pointsQuantityCents.value,
)
const pointsAmountError = computed(() => {
  if (pointsAmount.value === '') return ''
  if (!Number.isFinite(pointsQuantity.value) || pointsQuantity.value <= 0) return '请输入大于 0 的积分数量'
  if (!Number.isSafeInteger(pointsQuantityCents.value) || !Number.isSafeInteger(pointsNextCents.value))
    return '积分数量超出有效范围'
  if (Math.abs(pointsQuantity.value * 100 - pointsQuantityCents.value) >= 0.000001) return '积分数量最多保留两位小数'
  if (pointsNextCents.value < 0) return '减少数量不能超过当前余额'
  return ''
})
const pointsNextBalance = computed(() =>
  pointsAmount.value === '' || pointsAmountError.value ? null : pointsNextCents.value / 100,
)
const canAdjustPoints = computed(
  () => !!pointsUser.value && !pointsBusy.value && pointsAmount.value !== '' && !pointsAmountError.value,
)

function openPoints(row: UserItem) {
  pointsUser.value = row
  pointsDirection.value = 'increase'
  pointsAmount.value = ''
  pointsNote.value = ''
}

async function adjustPoints() {
  if (!pointsUser.value || !canAdjustPoints.value) return
  const amount = ((pointsDirection.value === 'increase' ? 1 : -1) * pointsQuantityCents.value) / 100
  pointsBusy.value = true
  try {
    await adminApi.adjustPoints(pointsUser.value.id, amount, pointsNote.value)
    success('积分已更新')
    pointsUser.value = null
    await loadUsers()
  } catch (e) {
    error(e, '积分调整失败')
  } finally {
    pointsBusy.value = false
  }
}

onMounted(loadUsers)
</script>

<template>
  <div class="ac-container">
    <header class="ac-page-head">
      <div>
        <div class="ac-page-eyebrow">ACCOUNTS &amp; ENTITLEMENTS</div>
        <h1 class="ac-page-title">用户管理</h1>
        <p class="ac-page-desc">管理账号状态、模型能力开关与积分余额（1 积分＝¥1）。图片权限默认开启，视频与 Sunburst 默认关闭。</p>
      </div>
      <div class="ac-head-actions">
        <span class="ac-pill no-dot ac-mono">共 {{ total }} 位账号</span>
        <Button variant="outline" :disabled="loading" @click="loadUsers">
          <RefreshCw :class="loading ? 'animate-spin' : ''" />
          刷新
        </Button>
        <Button @click="openCreate">
          <UserRoundPlus />
          创建用户
        </Button>
      </div>
    </header>

    <section class="ac-toolbar" aria-label="用户筛选">
      <div class="relative min-w-52 flex-1 sm:max-w-xs">
        <Search class="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          v-model="searchQuery"
          placeholder="搜索用户名 / 邮箱 / 备注..."
          class="pl-8 pr-8"
          @keyup.enter="commitSearch"
          @blur="commitSearch"
        />
        <Button
          v-if="searchQuery"
          variant="ghost"
          size="icon-xs"
          type="button"
          class="absolute top-1/2 right-1.5 -translate-y-1/2"
          aria-label="清除搜索"
          @click="clearSearch"
        >
          <X class="size-3.5" />
        </Button>
      </div>

      <div class="ac-segment" role="group" aria-label="账号状态筛选">
        <Button
          v-for="opt in statusOptions"
          :key="opt.label"
          variant="ghost"
          class="ac-segment-btn"
          :class="{ 'is-active': statusFilter === opt.value }"
          @click="selectStatus(opt.value)"
        >
          {{ opt.label }}
        </Button>
      </div>

      <Button v-if="isFiltered" variant="ghost" size="sm" class="ml-auto" @click="resetFilters">
        <X class="size-3.5" />
        重置筛选
      </Button>
    </section>

    <section class="ac-surface overflow-hidden">
      <div class="ac-table-wrap">
        <Table :aria-busy="loading || undefined" sticky-last-column>
          <TableHeader>
            <TableRow>
              <TableHead class="min-w-60 pl-5">用户与邮箱</TableHead>
              <TableHead class="w-24">状态</TableHead>
              <TableHead class="w-20 text-center">图片</TableHead>
              <TableHead class="whitespace-nowrap text-center">
                <div class="inline-flex items-center justify-center gap-1">
                  Sunburst
                  <FieldHint label="Sunburst 权限">默认关闭。该账号同时开启图片权限后，即可看到和使用 gpt-image-2.6-sunburst。</FieldHint>
                </div>
              </TableHead>
              <TableHead class="w-20 text-center">视频</TableHead>
              <TableHead class="whitespace-nowrap">积分余额</TableHead>
              <TableHead class="min-w-36">备注</TableHead>
              <TableHead class="w-32" title="提交 / 成功 / 失败">产出</TableHead>
              <TableHead class="w-40">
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
              <TableHead class="pr-5 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody v-if="!loading">
            <template v-if="users.length">
              <TableRow v-for="row in users" :key="row.id">
                <TableCell class="pl-5">
                  <div class="flex items-center gap-3">
                    <span class="ac-user-avatar" :data-tone="avatarTone(row.id)" aria-hidden="true">
                      {{ avatarText(row) }}
                    </span>
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5">
                        <span class="truncate font-medium">{{ row.nickname || row.username }}</span>
                        <span v-if="row.role === 'admin'" class="ac-pill no-dot is-accent">管理员</span>
                        <span class="ac-mono text-xs text-muted-foreground">#{{ row.id }}</span>
                      </div>
                      <div class="mt-0.5 truncate text-xs text-muted-foreground">
                        {{ row.email || (row.nickname ? row.username : '未绑定邮箱') }}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span class="ac-pill" :class="row.status === 'active' ? 'is-ok' : ''">
                    {{ row.status === 'active' ? '正常' : '已禁用' }}
                  </span>
                </TableCell>
                <TableCell class="text-center">
                  <Switch
                    size="sm"
                    :model-value="row.image_enabled"
                    :disabled="permissionBusy.has(`${row.id}:image_enabled`)"
                    :aria-label="`${row.username} 图片权限`"
                    @update:model-value="(v: boolean) => setPermission(row, 'image_enabled', v)"
                  />
                </TableCell>
                <TableCell class="text-center">
                  <Switch
                    size="sm"
                    :model-value="row.sunburst_enabled"
                    :disabled="permissionBusy.has(`${row.id}:sunburst_enabled`)"
                    :aria-label="`${row.username} Sunburst 权限`"
                    @update:model-value="(v: boolean) => setPermission(row, 'sunburst_enabled', v)"
                  />
                </TableCell>
                <TableCell class="text-center">
                  <Switch
                    size="sm"
                    :model-value="row.video_enabled"
                    :disabled="permissionBusy.has(`${row.id}:video_enabled`)"
                    :aria-label="`${row.username} 视频权限`"
                    @update:model-value="(v: boolean) => setPermission(row, 'video_enabled', v)"
                  />
                </TableCell>
                <TableCell class="ac-nowrap">
                  <span class="ac-credit-num ac-nowrap">{{ formatCredits(row.points) }}</span>
                </TableCell>
                <TableCell class="max-w-44">
                  <span v-if="row.admin_note" class="block truncate text-xs text-muted-foreground" :title="row.admin_note">
                    {{ row.admin_note }}
                  </span>
                  <span v-else class="text-xs text-muted-foreground/60">—</span>
                </TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs">
                  <span class="font-medium">{{ row.submitted_count }}</span>
                  <span class="mx-1 text-muted-foreground/50">/</span>
                  <span class="ac-credit-pos">{{ row.completed_count }}</span>
                  <span class="mx-1 text-muted-foreground/50">/</span>
                  <span :class="row.failed_count > 0 ? 'ac-credit-neg' : 'text-muted-foreground/60'">{{ row.failed_count }}</span>
                </TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">
                  {{ toBJMinute(row.last_login_at) }}
                </TableCell>
                <TableCell class="ac-mono ac-nowrap text-xs text-muted-foreground">
                  {{ row.last_active_at ? toBJMinute(row.last_active_at) : '—' }}
                </TableCell>
                <TableCell class="pr-5 text-right">
                  <div class="inline-flex items-center justify-end gap-1">
                    <Button variant="outline" size="xs" @click="openPoints(row)">
                      <Coins class="size-3.5" />
                      调分
                    </Button>
                    <Button variant="ghost" size="xs" @click="openEdit(row)">
                      <Pencil class="size-3.5" />
                      编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      :class="row.status === 'active' ? 'text-destructive hover:text-destructive' : ''"
                      @click="handleToggleStatus(row)"
                    >
                      {{ row.status === 'active' ? '禁用' : '启用' }}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </template>

            <TableRow v-else>
              <TableCell colspan="11" class="h-32 text-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Search />
                    </EmptyMedia>
                    <EmptyTitle>未找到匹配的用户</EmptyTitle>
                    <EmptyDescription>换个关键词，或切换状态筛选再试一次。</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <DataTableLoading v-if="loading" />
      </div>

      <div v-if="!loading && total > 0" class="border-t px-5 py-3">
        <DataTablePagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          @size-change="reloadFromFirstPage"
          @current-change="loadUsers"
        />
      </div>
    </section>

    <!-- Points Adjust Dialog -->
    <Dialog :open="!!pointsUser" @update:open="(v) => { if (!v && !pointsBusy) pointsUser = null }">
      <DialogContent :show-close-button="!pointsBusy" @open-auto-focus.prevent="pointsAmountInput?.focus()">
        <DialogHeader>
          <div class="flex items-center gap-1.5 pr-6">
            <DialogTitle class="min-w-0 break-words">积分调整 · {{ pointsUser?.nickname || pointsUser?.username }}</DialogTitle>
            <FieldHint label="积分调整">选择增加或减少，再填写本次变动数量。1 积分＝1 元。</FieldHint>
          </div>
          <DialogDescription>实时记录积分流水并更新账号可用余额。</DialogDescription>
        </DialogHeader>

        <form id="adjust-points-form" class="space-y-4" @submit.prevent="adjustPoints">
          <fieldset :disabled="pointsBusy" class="space-y-2">
            <legend class="mb-2 text-xs font-medium text-muted-foreground">调整方向</legend>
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
            <p v-if="pointsAmountError" id="adjust-points-error" role="alert" class="text-xs text-destructive">
              {{ pointsAmountError }}
            </p>
          </div>

          <div class="ac-surface ac-surface-pad grid grid-cols-2 gap-4">
            <div>
              <div class="text-xs text-muted-foreground">当前余额</div>
              <div class="ac-credit-num mt-1">{{ formatCredits(pointsUser?.points || 0) }}</div>
            </div>
            <div>
              <div class="text-xs text-muted-foreground">调整后余额</div>
              <div
                aria-live="polite"
                aria-atomic="true"
                class="ac-credit-num mt-1"
                :class="pointsNextBalance === null ? '' : pointsDirection === 'increase' ? 'ac-credit-pos' : 'ac-credit-neg'"
              >
                {{ pointsNextBalance === null ? '—' : formatCredits(pointsNextBalance) }}
              </div>
            </div>
          </div>

          <div class="grid gap-2">
            <Label for="adjust-points-note">备注</Label>
            <Textarea id="adjust-points-note" v-model="pointsNote" :rows="2" maxlength="500" placeholder="记录充值来源或扣减原因..." :disabled="pointsBusy" />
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
        <form class="space-y-5" @submit.prevent="handleCreate">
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
                class="pr-10"
              />
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                class="absolute top-1/2 right-2 -translate-y-1/2"
                :title="showCreatePassword ? '隐藏密码' : '显示密码'"
                @click="showCreatePassword = !showCreatePassword"
              >
                <EyeOff v-if="showCreatePassword" class="size-4" />
                <Eye v-else class="size-4" />
              </Button>
            </div>
          </div>
          <div class="space-y-3 border-t pt-4">
            <div class="flex items-center justify-between gap-3">
              <div>
                <Label for="create-image">图片权限</Label>
                <p class="text-xs text-muted-foreground">允许使用图片生成类能力</p>
              </div>
              <Switch id="create-image" v-model="createImage" aria-label="图片权限" />
            </div>
            <div class="flex items-center justify-between gap-3">
              <div>
                <Label for="create-video">视频权限</Label>
                <p class="text-xs text-muted-foreground">开放视频工作室与视频模型</p>
              </div>
              <Switch id="create-video" v-model="createVideo" aria-label="视频权限" />
            </div>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" @click="createVisible = false">取消</Button>
          <Button :disabled="createLoading" @click="handleCreate">
            <LoaderCircle v-if="createLoading" class="animate-spin" />
            创建账号
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Edit User Dialog -->
    <Dialog :open="editVisible" @update:open="(v: boolean) => (editVisible = v)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>编辑用户 · {{ editUser?.username }}</DialogTitle>
          <DialogDescription>状态与角色即时生效，备注仅管理员可见。</DialogDescription>
        </DialogHeader>
        <div class="max-h-96 space-y-5 overflow-y-auto pr-1">
          <div class="grid grid-cols-2 gap-4">
            <div class="grid gap-2">
              <Label>账号状态</Label>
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
              <Label>角色身份</Label>
              <RadioGroup v-model="editRole" class="flex gap-4">
                <div class="flex items-center gap-1.5">
                  <RadioGroupItem id="edit-role-user" value="user" />
                  <Label for="edit-role-user" class="font-normal">普通用户</Label>
                </div>
                <div class="flex items-center gap-1.5">
                  <RadioGroupItem id="edit-role-admin" value="admin" />
                  <Label for="edit-role-admin" class="font-normal">管理员</Label>
                </div>
              </RadioGroup>
            </div>
          </div>
          <div class="space-y-3 border-y py-4">
            <div class="flex items-center justify-between gap-3">
              <Label for="edit-image">图片权限</Label>
              <Switch id="edit-image" v-model="editImage" aria-label="图片权限" />
            </div>
            <div class="flex items-center justify-between gap-3">
              <Label for="edit-video">视频权限</Label>
              <Switch id="edit-video" v-model="editVideo" aria-label="视频权限" />
            </div>
          </div>
          <div class="grid gap-2">
            <Label for="edit-note">管理员备注</Label>
            <Textarea
              id="edit-note"
              v-model="editNote"
              :rows="3"
              maxlength="500"
              placeholder="仅管理员可见，可记录客户来源或特殊约定"
            />
            <p class="ac-mono text-right text-xs text-muted-foreground">{{ editNote.length }} / 500</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="editVisible = false">取消</Button>
          <Button :disabled="editLoading" @click="handleEdit">
            <LoaderCircle v-if="editLoading" class="animate-spin" />
            保存修改
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
