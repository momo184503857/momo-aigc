// 只包含纯配置与类型，不引入服务端运行时；Windows 使用内置提示词，网页请求失败时用它兜底。
export { getFeaturePrompt, PHOTOGRAPHY_ELEMENTS } from '../../server/src/configs/generationPrompts'
export type { PhotographyElementConfig, FeaturePromptConfig } from '../../server/src/configs/generationPrompts'
