// 只包含纯配置与类型，不引入服务端运行时；前端与旧客户端只读接口共用同一份提示词。
export { getFeaturePrompt, PHOTOGRAPHY_ELEMENTS } from '../../server/src/configs/generationPrompts'
export type { PhotographyElementConfig } from '../../server/src/configs/generationPrompts'
