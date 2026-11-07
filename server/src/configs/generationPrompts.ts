/**
 * 固定生图配置：内容逐字取自生产环境 http://<server-ip>。
 * 采集时间：2026-11-03T14:04:39.612Z。作为 Windows 内置配置、网页网络异常兜底与恢复空配置的初始化值。
 * 2026-11-07 网页恢复后台数据库编辑；管理员后续修改不回写这个历史快照。
 */
export interface FeaturePromptConfig {
  feature_id: string
  system_prompt: string
  user_prompt_label: string
  user_prompt_placeholder: string
}

export interface PhotographyElementConfig {
  id: number
  name: string
  label: string
  max_images: number
  sort_order: number
  status: string
  created_at: string
  updated_at: string
  prompts: Record<string, string>
}

export const PROMPT_SOURCE = {
  "origin": "http://<server-ip>",
  "capturedAt": "2026-11-03T14:04:39.612Z"
}

export const FEATURE_PROMPTS: FeaturePromptConfig[] = [
  {
    "feature_id": "change-clothes",
    "system_prompt": "将图一的衣服换成图二的，\n要求\n1、保持图二的衣服版型、细节、颜色、材质不变，\n2、保持图一姿势（包括四肢、面部表情和朝向，整体构图）不变",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "change-bg",
    "system_prompt": "将图一背景换成图二的，",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "change-face",
    "system_prompt": "将图一脸部细节，发现，妆容换成图二的，",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "detail-pic",
    "system_prompt": "生成服装细节图",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "fabric-pic",
    "system_prompt": "生成面料图",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "flat-pic",
    "system_prompt": "将衣服做成一个电商平铺图",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "3d-pic",
    "system_prompt": "将衣服做成一个电商3D图",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "model-gen",
    "system_prompt": "生成一个人像模特，正面，45 度，90 度",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  },
  {
    "feature_id": "three-view",
    "system_prompt": "生成模特三视图，正面，侧面45度，侧面90度",
    "user_prompt_label": "补充提示词",
    "user_prompt_placeholder": ""
  }
]

export function getFeaturePrompt(featureId: string): FeaturePromptConfig | null {
  return FEATURE_PROMPTS.find(prompt => prompt.feature_id === featureId) ?? null
}

export const PHOTOGRAPHY_ELEMENTS: PhotographyElementConfig[] = [
  {
    "id": 2,
    "name": "pose",
    "label": "姿势",
    "max_images": 1,
    "sort_order": 1,
    "status": "active",
    "created_at": "2026-06-07 16:07:08",
    "updated_at": "2026-06-08 01:12:32",
    "prompts": {
      "gemini-2.5-flash-image-preview": "参考图中的「姿势」图片是姿态参考。请保持人物的肢体动作、身体朝向、手势、站姿或坐姿与参考图一致。",
      "gemini-3-pro-image-preview": "参考图中的「姿势」图片是姿态参考。请保持人物的肢体动作、身体朝向、手势、站姿或坐姿与参考图一致。",
      "gemini-3.1-flash-image-preview": "参考图中的「姿势」图片是姿态参考。请保持人物的肢体动作、身体朝向、手势、站姿或坐姿与参考图一致。",
      "gpt-image-2": "参考图中的「姿势」图片是姿态参考。请保持人物的肢体动作、身体朝向、手势、站姿或坐姿与参考图一致。"
    }
  },
  {
    "id": 1,
    "name": "face",
    "label": "人脸",
    "max_images": 1,
    "sort_order": 2,
    "status": "active",
    "created_at": "2026-06-07 16:07:08",
    "updated_at": "2026-06-08 01:12:32",
    "prompts": {
      "gemini-2.5-flash-image-preview": "参考图中的「人脸」图片是人物面部参考。请严格保持人物的五官特征、脸型、肤色、发型不变，确保生成结果中的人物面部与参考图高度一致",
      "gemini-3-pro-image-preview": "参考图中的「人脸」图片是人物面部参考。请严格保持人物的五官特征、脸型、肤色、发型不变，确保生成结果中的人物面部与参考图高度一致",
      "gemini-3.1-flash-image-preview": "参考图中的「人脸」图片是人物面部参考。请严格保持人物的五官特征、脸型、肤色、发型不变，确保生成结果中的人物面部与参考图高度一致",
      "gpt-image-2": "参考图中的「人脸」图片是人物面部参考。请严格保持人物的五官特征、脸型、肤色、发型不变，确保生成结果中的人物面部与参考图高度一致"
    }
  },
  {
    "id": 3,
    "name": "clothes",
    "label": "衣服",
    "max_images": 1,
    "sort_order": 3,
    "status": "active",
    "created_at": "2026-06-07 16:07:08",
    "updated_at": "2026-06-07 16:07:08",
    "prompts": {
      "gemini-2.5-flash-image-preview": "参考图中的「衣服」图片是服装参考。请保持服装的款式、版型、颜色、材质纹理、领口袖口细节与参考图一致，不要改变服装的整体风格。",
      "gemini-3-pro-image-preview": "参考图中的「衣服」图片是服装参考。请保持服装的款式、版型、颜色、材质纹理、领口袖口细节与参考图一致，不要改变服装的整体风格。",
      "gemini-3.1-flash-image-preview": "参考图中的「衣服」图片是服装参考。请保持服装的款式、版型、颜色、材质纹理、领口袖口细节与参考图一致，不要改变服装的整体风格。",
      "gpt-image-2": "参考图中的「衣服」图片是服装参考。请保持服装的款式、版型、颜色、材质纹理、领口袖口细节与参考图一致，不要改变服装的整体风格。"
    }
  },
  {
    "id": 4,
    "name": "accessory",
    "label": "配饰",
    "max_images": 2,
    "sort_order": 4,
    "status": "active",
    "created_at": "2026-06-07 16:07:08",
    "updated_at": "2026-06-07 16:07:08",
    "prompts": {
      "gemini-2.5-flash-image-preview": "参考图中的「配饰」图片是配饰参考。请保持配饰的款式、材质和佩戴方式一致，包括但不限于眼镜、项链、手表、帽子等。",
      "gemini-3-pro-image-preview": "参考图中的「配饰」图片是配饰参考。请保持配饰的款式、材质和佩戴方式一致，包括但不限于眼镜、项链、手表、帽子等。",
      "gemini-3.1-flash-image-preview": "参考图中的「配饰」图片是配饰参考。请保持配饰的款式、材质和佩戴方式一致，包括但不限于眼镜、项链、手表、帽子等。",
      "gpt-image-2": "参考图中的「配饰」图片是配饰参考。请保持配饰的款式、材质和佩戴方式一致，包括但不限于眼镜、项链、手表、帽子等。"
    }
  },
  {
    "id": 5,
    "name": "background",
    "label": "背景",
    "max_images": 1,
    "sort_order": 5,
    "status": "active",
    "created_at": "2026-06-07 16:07:08",
    "updated_at": "2026-06-07 16:07:08",
    "prompts": {
      "gemini-2.5-flash-image-preview": "参考图中的「背景」图片是场景参考。请保持场景的风格、色调、光线氛围和空间感一致，人物与背景的融合要自然协调。",
      "gemini-3-pro-image-preview": "参考图中的「背景」图片是场景参考。请保持场景的风格、色调、光线氛围和空间感一致，人物与背景的融合要自然协调。",
      "gemini-3.1-flash-image-preview": "参考图中的「背景」图片是场景参考。请保持场景的风格、色调、光线氛围和空间感一致，人物与背景的融合要自然协调。",
      "gpt-image-2": "参考图中的「背景」图片是场景参考。请保持场景的风格、色调、光线氛围和空间感一致，人物与背景的融合要自然协调。"
    }
  }
]
