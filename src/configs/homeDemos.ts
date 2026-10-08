/** Homepage demos are versioned local assets, independent of admin uploads and user results.
 * Demo images and labels are maintained here.
 */
export interface HomeDemo { imageUrl: string; hoverImageUrl?: string; beforeLabel?: string; afterLabel?: string }
export const HOME_DEMOS: Record<string, HomeDemo> = {
  'change-clothes': {
    imageUrl: '/home-demos/change-clothes-before.webp',
    hoverImageUrl: '/home-demos/change-clothes-after.webp',
  },
  'change-bg': {
    imageUrl: '/home-demos/change-bg-before.webp',
    hoverImageUrl: '/home-demos/change-bg-after.webp',
    beforeLabel: '原背景', afterLabel: '新背景',
  },
  'change-face': {
    imageUrl: '/home-demos/change-face-before.webp',
    hoverImageUrl: '/home-demos/change-face-after.webp',
    beforeLabel: '换脸前', afterLabel: '换脸后',
  },
  'ai-photography': {
    imageUrl: '/home-demos/ai-photography-before.webp',
    hoverImageUrl: '/home-demos/ai-photography-after.webp',
    beforeLabel: '输入素材', afterLabel: '组合效果',
  },
  'detail-pic': {
    imageUrl: '/home-demos/detail-pic-before.webp',
    hoverImageUrl: '/home-demos/detail-pic-after.webp',
    beforeLabel: '商品原图', afterLabel: '局部细节',
  },
  'fabric-pic': {
    imageUrl: '/home-demos/fabric-pic-before.webp',
    hoverImageUrl: '/home-demos/fabric-pic-after.webp',
    beforeLabel: '商品原图', afterLabel: '面料特写',
  },
  'flat-pic': {
    imageUrl: '/home-demos/flat-pic-before.webp',
    hoverImageUrl: '/home-demos/flat-pic-after.webp',
    beforeLabel: '商品原图', afterLabel: '平铺效果',
  },
  '3d-pic': {
    imageUrl: '/home-demos/3d-pic-before.webp',
    hoverImageUrl: '/home-demos/3d-pic-after.webp',
    beforeLabel: '平面商品', afterLabel: '立体效果',
  },
  'buyer-show': {
    imageUrl: '/home-demos/buyer-show-before.webp',
    hoverImageUrl: '/home-demos/buyer-show-after.webp',
    beforeLabel: '商品主图', afterLabel: '买家实拍',
  },
  'batch-tools': {
    imageUrl: '/home-demos/batch-tools-before.webp',
    hoverImageUrl: '/home-demos/batch-tools-after.webp',
    beforeLabel: '批量素材', afterLabel: '批量结果',
  },
  'model-gen': {
    imageUrl: '/home-demos/model-gen-before.webp',
    hoverImageUrl: '/home-demos/model-gen-after.webp',
    beforeLabel: '形象描述', afterLabel: '模特效果',
  },
  'three-view': {
    imageUrl: '/home-demos/three-view-before.webp',
    hoverImageUrl: '/home-demos/three-view-after.webp',
    beforeLabel: '正面参考', afterLabel: '三视图',
  },
}
