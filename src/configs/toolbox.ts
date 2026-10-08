export const imageCorrectionTool = { id: 'remove-red', title: '图片去红', description: '减轻图片偏红、偏黄，支持拖拽、粘贴上传、原图对比与下载' }
/**
 * 批量工具。标题按卖家视角命名：
 * - 批量换姿势：一件衣服 × 多张模特图 → 同一件衣服穿在不同姿势的模特身上；
 * - 批量换衣服：一个模特 × 多件衣服 → 同一个模特依次换上不同的衣服。
 * 注意：历史路由 id 与标题字面相反（batch-clothes-swap 是「换姿势」），为保持已有链接不变未改 id。
 */
export const toolboxTools = [
  { id: 'batch-clothes-swap', title: '批量换姿势', description: '一件衣服 + 多张模特图：让这件衣服穿在每个姿势的模特身上' },
  { id: 'batch-pose-swap', title: '批量换衣服', description: '一个模特 + 多件衣服：让这个模特依次换上每一件衣服' },
  { id: 'batch-spreadsheet', title: '表格批量生图', description: '上传 Excel 表格，按每行的提示词和参考图批量生成' },
  { id: 'batch-face-swap', title: '批量换脸', description: '一张模特脸图 + 多张衣服图：把这张脸换到每张衣服图的模特上' },
]
