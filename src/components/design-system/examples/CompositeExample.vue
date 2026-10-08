<script setup lang="ts">
import { PenLine, Image, BookOpen } from '@lucide/vue'
import { computed, ref } from 'vue'
import * as U from '..'
import { sampleImage } from './sample'
const props = defineProps<{ family: string; state: string }>()
const fileControl = ref<InstanceType<typeof U.DsFileInput>>()
const thumbnailPreview = ref(false)
const pickerOpen = ref(false)
const keyword = ref('')
const imageSelected = ref(false)
const prompt = ref('柔和自然光，保留商品细节')
const model = ref('standard')
const parameterModel = ref(1)
const ratio = ref('1:1')
const resolution = ref('1K')
const count = ref<number | undefined>(2)
const fileNames = ref<string[]>([])
const message = ref('')
const status = computed(() => props.state === 'error' ? 'failed' : props.state === 'loading' ? 'running' : props.state === 'empty' ? 'pending' : 'done')
</script>
<template>
  <div v-if="family === 'thumbnail'" class="ds-stack">
    <U.Button variant="ghost" aria-label="预览原图" @click="thumbnailPreview = true"><U.DsThumbnail :src="state === 'error' ? '/api/files/results/example/missing.png' : state === 'empty' ? '' : sampleImage" alt="缩略图示例" class="size-30 object-contain" /></U.Button>
    <U.UiImagePreview v-model="thumbnailPreview" :url="sampleImage" />
  </div>
  <div v-if="family === 'tool-card'" class="ds-grid"><U.DsToolCard title="批量工具" description="上传素材，批量生成图片。" :image-url="state === 'empty' ? '' : sampleImage" :disabled="state === 'disabled'" @enter="message = '进入工具（模拟）'" /><U.DsToolCard title="未配置介绍图" description="无图片时保留相同比例的占位区域。" /></div>
  <U.DsCascaderPicker v-if="family === 'cascader-picker'" v-model="keyword" :disabled="state === 'disabled'" :options="state === 'empty' ? [] : [{value:'all',label:'全部功能'},{value:'free',label:'自由生图'},{value:'quick',label:'快速生图',children:[{value:'clothes',label:'换衣服'},{value:'face',label:'换脸'}]}]" @change="message = '已选择：' + $event" />
  <div v-if="family === 'canvas-controls'" class="relative h-40"><U.DsCanvasControls @zoom-in="message = '放大（模拟）'" @zoom-out="message = '缩小（模拟）'" @fit="message = '适配（模拟）'" /></div>
  <U.DsSearchInput v-if="family === 'search-input'" v-model="keyword" aria-label="搜索示例" :disabled="state === 'disabled'" />
  <div v-if="family === 'file-input'"><U.DsFileInput ref="fileControl" accept="image/*" :disabled="state === 'disabled'" @change="message = '文件已选择（模拟）'" /><U.Button :disabled="state === 'disabled'" @click="fileControl?.click()">选择文件（模拟）</U.Button></div>
  <div v-if="family === 'scroll-page'" class="ds-stack">
    <U.DsScrollPage title="无分隔线、内容边缘对齐" :dividers="false" inset-content><p>内容区与底部动作区左右对齐。</p><template #footer><U.Button>保存（模拟）</U.Button></template></U.DsScrollPage>
    <U.DsScrollPage title="列表页面" show-heading><template #filters><U.Input aria-label="页面筛选示例" /></template><p>滚动内容区域</p><template #footer><U.Button>保存（模拟）</U.Button></template></U.DsScrollPage>
  </div>
  <U.DsField v-if="family === 'password-input'" v-slot="field" label="密码示例" :error="state === 'error' ? '请输入有效密码' : undefined">
    <U.DsPasswordInput :id="field.id" v-model="keyword" :aria-describedby="field.describedby" :aria-invalid="field.invalid" :disabled="state === 'disabled' || state === 'loading'" autocomplete="new-password" />
  </U.DsField>
  <U.DsBrandLogo v-if="family === 'brand-logo'" />
  <U.DsAuthPanel v-if="family === 'auth-panel'" subtitle="认证面板示例"><p class="ds-caption">此处展示业务表单，不发送认证请求。</p></U.DsAuthPanel>
  <div v-if="family === 'text-picker'">
    <U.Button variant="outline" @click="pickerOpen = true">选择文本（模拟）</U.Button>
    <U.DsTextPicker v-model:open="pickerOpen" :items="state === 'empty' ? [] : [{id:'sample',title:'商品摄影',content:'柔和自然光，保留商品细节',tags:['摄影'],starred:true}]" :tags="['摄影']" :total="state === 'empty' ? 0 : 1" :page-size="8" :loading="state === 'loading'" :empty="state === 'empty'" @select="message = '已选择：' + $event; pickerOpen = false" @favorite="message = '收藏事件：' + $event" />
  </div>
  <U.DsNavigationDock v-if="family === 'navigation-dock'" :items="[{path:'/create',title:'创作工作台',icon:PenLine,active:true,children:[{path:'/create/quick',title:'快速生图',icon:PenLine,active:true},{path:'/create/free',title:'自由生图',icon:Image}]},{path:'/results',title:'生图记录',icon:Image},{path:'/prompts',title:'提示词库',icon:BookOpen}]" @navigate="message = '导航事件：' + $event" />
  <U.DsNavigationDock v-if="family === 'navigation-dock'" orientation="horizontal" label="资产分类示例" :items="[{path:'/results',title:'生图记录',icon:Image,active:true},{path:'/templates',title:'模板图库',icon:Image},{path:'/prompts',title:'提示词库',icon:BookOpen}]" @navigate="message = '分类切换：' + $event" />
  <U.DsPage v-if="family === 'page'" title="页面外壳" description="标题、筛选、主体与动作栏"><template #filters><U.DsToolbar v-model="keyword" /></template><U.DsNotice title="内容区"  /><template #footer><U.DsActionBar label="保存配置" /></template></U.DsPage>
  <div v-else-if="family === 'linked-panel'" class="ds-stack">
    <div class="w-40"><U.DsUpload variant="tile" label="来源图片" :disabled="state === 'disabled'" @select="message = '已选择来源图片（仅示例）'" /></div>
    <U.DsLinkedPanel title="关联内容" anchor-label="来源图片" :anchor-offset="80" class="mt-4 w-full">
      <template #actions><U.Button variant="ghost" :disabled="state === 'disabled'" @click="message = '打开内容库（模拟）'">内容库</U.Button></template>
      <p v-if="state === 'empty'" class="ds-caption">暂无关联内容</p>
      <p v-else-if="state === 'loading'" class="ds-caption" role="status">正在加载关联内容…</p>
      <p v-else-if="state === 'error'" class="ds-caption" role="alert">加载失败，请重试</p>
      <U.Button v-else variant="outline" :disabled="state === 'disabled'" @click="message = '已应用到来源图片（模拟）'">应用示例内容</U.Button>
    </U.DsLinkedPanel>
  </div>
  <U.DsSection v-else-if="family === 'section'" title="参数分区" ><p>标准模型 · 1K</p></U.DsSection>
  <U.DsField v-else-if="family === 'field'" v-slot="field" label="生成描述" help="说明主体、场景与构图" :error="state === 'error' ? '请补充主体描述' : undefined"><U.Textarea :id="field.id" v-model="prompt" :aria-invalid="field.invalid" :aria-describedby="field.describedby" /></U.DsField>
  <U.DsToolbar v-else-if="family === 'toolbar'" v-model="keyword" :selected-count="2" @search="message = '已筛选（模拟）'" @reset="keyword = ''" />
  <U.DsUpload v-else-if="family === 'upload'" :disabled="state === 'disabled'" :busy="state === 'loading'" :error="state === 'error' ? '图片格式不支持，请重新选择' : undefined" @select="fileNames = $event.map(f => f.name)"><p v-for="name in fileNames" :key="name" class="ds-caption">{{ name }}（仅本地选择，未上传）</p></U.DsUpload>
  <U.DsImageCard v-else-if="family === 'image-card'" selectable v-model:selected="imageSelected" :src="state === 'empty' ? undefined : sampleImage" :loading="state === 'loading'" title="服装参考图" @download="message = '下载事件（模拟）'" @edit="message = '重新编辑事件（模拟）'" @detail="message = '详情事件（模拟）'" />
  <div v-else-if="family === 'status'" class="ds-row"><U.DsStatus v-for="s in (['pending','running','done','failed','cancelled'] as const)" :key="s" :status="s" /></div>
  <U.DsTaskCard v-else-if="family === 'task-card'" title="商品主图 · 第 1 批次" :status="status" :progress="45" :error="state === 'error' ? '服务暂时不可用，请重试' : undefined" @retry="message = '已重试（模拟）'" @reuse="message = '已复用（模拟）'"><p class="ds-caption">标准模型 · 1K · 4:3</p></U.DsTaskCard>
  <U.DsActionBar v-else-if="family === 'action-bar'" :busy="state === 'loading'" :disabled="state === 'disabled'" :reason="state === 'disabled' ? '还需上传：模特图、衣服图' : '预计生成 2 张'" :reason-display="state === 'disabled' ? 'tooltip' : 'inline'" @submit="message = '生成动作已触发（模拟）'" />
  <U.DsNotice v-else-if="family === 'notice'" title="状态说明" :error="state === 'error'" description="说明发生了什么，并提供可恢复的下一步。" />
  <U.DsNode v-else-if="family === 'node'" title="AI 图像处理" :status="status"><U.Button variant="outline" size="sm">查看节点</U.Button></U.DsNode>
  <div v-else-if="family === 'parameters'" class="ds-stack"><U.DsField v-slot="field" label="模型"><U.Select v-model="model"><U.SelectTrigger :id="field.id"><U.SelectValue /></U.SelectTrigger><U.SelectContent><U.SelectItem value="standard">标准模型（模拟）</U.SelectItem><U.SelectItem value="detail">细节模型（模拟）</U.SelectItem></U.SelectContent></U.Select></U.DsField><U.DsField v-slot="field" label="生成数量"><U.UiNumberInput :id="field.id" v-model="count" :min="1" :max="8" /></U.DsField></div>
  <div v-else-if="family === 'data-state'" class="ds-stack"><U.UiEmptyState v-if="state === 'empty'" title="暂无数据" description="调整筛选条件后重试" /><U.Skeleton v-else-if="state === 'loading'" class="h-20" /><U.DsNotice v-else-if="state === 'error'" title="加载失败" error description="网络异常，请重新加载" /><U.Table v-else><U.TableHeader><U.TableRow><U.TableHead>任务</U.TableHead><U.TableHead>结果</U.TableHead></U.TableRow></U.TableHeader><U.TableBody><U.TableRow><U.TableCell>任务一</U.TableCell><U.TableCell>已完成</U.TableCell></U.TableRow></U.TableBody></U.Table></div>
  <U.DsStudio v-if="family === 'studio'"><U.DsSection title="创作参数"><U.Input v-model="prompt" aria-label="创作描述示例" /></U.DsSection><U.DsImageCard :src="sampleImage" title="创作结果示例" /></U.DsStudio>
  <div v-if="family === 'composer'" class="h-120 overflow-hidden rounded-xl border"><U.DsComposer title="换衣服" crumb="快速生图 · 常用功能" description="上传模特图和衣服图，生成模特穿上这件衣服的效果（模拟）"><U.DsComposerSection title="参考图" hint="支持拖拽图片到框内" meta="0 / 2"><U.DsUpload variant="tile" label="模特图" hint="必填 · 点击或拖入" @select="message = '选择文件（模拟）'" /></U.DsComposerSection><template #footer><U.DsActionBar full-width label="生成图片 · 0.10 积分（模拟）" :disabled="state === 'disabled'" reason="还需上传：模特图" reason-display="tooltip" @submit="message = '生成事件（模拟）'" /></template></U.DsComposer></div>
  <U.DsComposerSection v-if="family === 'composer-section'" title="细节补充" hint="可选，最多 5 张" meta="1 / 5" optional><template #actions><U.Button size="sm" variant="ghost" @click="message = '从模板库选（模拟）'">从模板库选</U.Button></template><p class="ds-caption">分区内容（模拟）</p></U.DsComposerSection>
  <div v-if="family === 'workbench'" class="h-120 overflow-hidden rounded-xl border"><U.DsWorkbench label="商品列表（模拟）"><template #composer><U.DsComposer title="AI 买家秀" description="左侧配置参数，右侧逐行查看结果（模拟）" /></template><div class="ds-caption">右侧结果区：表格或列表（模拟）</div></U.DsWorkbench></div>
  <U.DsParameterPanel v-if="family === 'parameter-panel'" label="生成图片 · 0.20 积分（模拟）" :models="[{value:1,label:'标准模型（模拟）',description:'1K 0.10 · 2K 0.15 · 4K 0.20'},{value:2,label:'高清模型（模拟）',description:'1K 0.35 · 2K 0.42 · 4K 0.56'}]" v-model:model-id="parameterModel" v-model:aspect-ratio="ratio" :aspect-ratios="['1:1','3:4']" :count="count || 1" @update:count="count = $event" v-model:resolution="resolution" :resolutions="['1K','2K']" :disabled="state === 'disabled'" :busy="state === 'loading'" :reason="state === 'disabled' ? '请先上传参考图' : undefined" @submit="message = '生成事件（模拟）'" />
  <U.DsResultGroup v-if="family === 'result-group'" label="今日 12:30"><U.DsImageCard v-for="i in 5" :key="i" :src="sampleImage" :title="`示例 ${i}`" /></U.DsResultGroup>
  <U.DsReferenceImage v-if="family === 'reference-image'" :src="sampleImage" label="参考图示例" @remove="message = '移除事件（模拟）'" @preview="message = '预览事件（模拟）'" />
  <U.DsNotice v-if="message" :title="message" />
</template>
