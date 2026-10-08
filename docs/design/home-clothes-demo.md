# 首页换衣服展示图

使用内置 ImageGen 生成同一模特的前后两帧。首页素材配置在 `src/configs/homeDemos.ts`，不读取管理员上传图或用户历史生成结果。其他功能暂用原有图标，待本示范确认后制作。

素材：`public/home-demos/change-clothes-before.webp`、`public/home-demos/change-clothes-after.webp`，各 640 × 480。当前版本为米白色小香风外套 → 酒红色西装。默认静止显示左右对比，中央有分割线；悬浮或键盘聚焦时以 5.2 秒循环展示换装，分割线跟随交界处移动，移开恢复静态。系统开启减少动态效果时保持静态。采用图片加 CSS 动画，可在移开时立即停止，不依赖 GIF 自动播放。

`node scripts/build-home-clothes-demo.mjs <生成的双联图路径>` 用于将生成的两个面板提取并压缩成网页素材。

## 生成提示词

初版生成后，用内置 ImageGen 编辑替换左侧服装，编辑提示词如下：

Edit this precise two-panel horizontal fashion diptych. Change ONLY the outfit in the LEFT HALF: replace the plain ivory top with an elegant cream/ivory boucle tweed cropped collarless jacket in French little-fragrance style (小香风), clear textured tweed, delicate contrasting dark piping around the round neckline, front opening and pocket edges, small refined gold buttons, long sleeves, tailored feminine silhouette, worn closed over an unobtrusive inner top. Keep the charcoal trousers. Keep exactly the same woman, face, hair, body shape, hands, pose, subject coordinates, framing, background, lighting and photographic texture in both halves. Preserve the RIGHT HALF EXACTLY as it is: wine-red tailored blazer over ivory top with charcoal trousers. Output the same horizontal two-panel image with equal-sized 4:3 panels, overall 8:3, no text, no labels, no borders, no logos, no watermark. This is a clothing replacement before/after demo: left cream textured tweed jacket, right wine-red structured suit blazer. Perfect alignment between the same subject in the two panels is essential.

初版提示词：

Create one photorealistic paired fashion ecommerce demonstration asset, a perfectly aligned TWO-PANEL horizontal diptych, no text, no labels, no divider, no logos, no watermark. Overall image aspect ratio 8:3, each half is an independent 4:3 landscape photo. Both panels show exactly the same adult East Asian woman, elegant natural face, shoulder-length straight dark hair tucked behind one ear, identical relaxed standing pose looking at camera, hands loosely at sides, framed from head to mid-thigh, positioned at the SAME coordinates in each half. Minimal warm ivory fashion studio backdrop and soft daylight, high-end realistic womenswear photography. LEFT HALF: she wears a simple ivory crew-neck fitted top and charcoal tailored trousers. RIGHT HALF: she wears a refined wine-red/burgundy tailored blazer with a cinched waist and subtle quality fabric texture, over the same ivory top and charcoal trousers. Only the blazer addition changes; face, hair, hands, posture, camera, framing, lighting and background must match very precisely. Leave modest breathing space around head and shoulders. Each photo fills its half with no outer borders. This asset is for an interactive clothing swap card, so correspondence of subject position between left and right halves is critical. Fashion sophistication, believable garment structure, realistic fabric folds, crisp detailed human anatomy.
