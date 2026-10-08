# 批量工具页展示素材

## 更多工具静态封面

素材：`public/home-demos/more-tools-static.webp`（640×480），内置 ImageGen 制作。仅静态展示，没有对比图层、分割线或动画；卡片继续禁用，显示敬请期待。

生成提示词：Create a single STATIC photorealistic 4:3 landscape cover image for a 'more fashion image tools coming soon' card in a refined Chinese womenswear AI ecommerce app. Premium warm ivory and soft beige palette matching editorial fashion product photography. A tidy creative fashion-image workspace seen from a gentle overhead three-quarter angle: a slim silver tablet with a stylus showing a simple grid of small fashion portrait thumbnails (NO readable interface text), a compact black camera, several neatly arranged printed fashion photos of garments and an adult female model, and a few cream/blue fabric swatches. Composition is uncluttered, objects grouped centrally and generously spaced, soft natural window light and subtle shadows on a warm ivory tabletop. Sophisticated realistic materials, inviting sense of future creative tools. No human hands, no labels, no words, no letters, no logos, no watermark, no split screen, no before/after divider, no motion blur. Strong clean silhouette at small thumbnail size, not an abstract icon or cartoon.

使用内置 ImageGen 生成输入素材与输出结果双联图，网页采用本地 WebP、静态对比、悬浮循环动画和同步移动分割线。配置：`src/configs/toolboxDemos.ts`。每张图片640×480，素材：`public/home-demos/<工具id>-before.webp`和`<工具id>-after.webp`。

| 标识 | 功能 | 输入与结果 |
|---|---|---|
| remove-red | 图片去红 | 同一照片偏色原图 → 校正效果 |
| batch-clothes-swap | 批量换姿势 | 一件衣服 + 多张不同姿势图 → 这些姿势都穿同一件衣服 |
| batch-pose-swap | 批量换衣服 | 一个模特 + 多件不同衣服 → 同一模特分别穿各件衣服 |
| batch-face-swap | 批量换脸 | 一张源脸 + 多张目标照片 → 各张照片替换成同一张源脸，保留服装姿势 |
| batch-spreadsheet | 表格批量生图 | 各行参考图与描述 → 对应各行的生成结果 |

历史路由名字与换姿势/换衣服的标题字面相反，按现有业务语义配图，未更改路由。更多工具是尚未上线的占位卡。

## 生成提示词

### remove-red

Generate ONE horizontal two-panel diptych for a Chinese fashion ecommerce batch-tool demonstration, total 8:3 aspect ratio, two EXACT equal 4:3 independent panels, seam EXACTLY in center. Photorealistic premium but clear at small card size, warm ivory presentation background. No logos, watermark, captions, arrows, UI controls or text unless specified. Show exactly the same portrait photo in both halves: an adult East Asian woman wearing an ivory tweed jacket, framed from head to hips against a light neutral studio wall, same face, pose, coordinates and garment. LEFT photo has an obvious unwanted reddish/magenta color cast across skin, wall and ivory garment, as a poor white-balance original. RIGHT has corrected neutral natural colors: realistic skin, ivory jacket, neutral warm-white background, no red cast. Do NOT change outfit, retouch face shape, brighten dramatically or alter composition. Demonstrate removal of image color cast.

### batch-clothes-swap

Generate ONE horizontal two-panel diptych for a Chinese fashion ecommerce batch-tool demonstration, total 8:3 aspect ratio, two EXACT equal 4:3 independent panels, seam EXACTLY in center. Photorealistic premium but clear at small card size, warm ivory presentation background. No logos, watermark, captions, arrows, UI controls or text unless specified. This means ONE garment plus MANY POSE photos produces MANY photos in those EXACT poses wearing that garment. LEFT panel shows a tidy input collage: one prominent standalone wine-red tailored blazer product flat lay across the top quarter, and THREE separate full-body reference model photos below it side-by-side. Same adult East Asian woman in plain ivory top and charcoal trousers in each reference; three DISTINCT poses: front-facing arms down, side three-quarter hand on hip, relaxed seated on stool. RIGHT panel shows THREE full-body result photos side-by-side of the EXACT same woman in the EXACT corresponding three poses, now ALL wearing the supplied wine-red blazer over the same trousers. Preserve pose, hairstyle, face and photographic framing for each matched result. No additional colors of blazer. Inputs garment plus varied poses must be unmistakable; right one outfit across all poses.

### batch-pose-swap

Generate ONE horizontal two-panel diptych for a Chinese fashion ecommerce batch-tool demonstration, total 8:3 aspect ratio, two EXACT equal 4:3 independent panels, seam EXACTLY in center. Photorealistic premium but clear at small card size, warm ivory presentation background. No logos, watermark, captions, arrows, UI controls or text unless specified. This means ONE model photo plus MANY different garments produces the SAME model wearing EACH garment. LEFT input collage: one portrait/half-body source of an adult East Asian woman in a simple ivory top at top center, with THREE separate clear garment-only product photos below: a burgundy tailored blazer, a light-blue button shirt, a cream short boucle tweed jacket with dark piping. RIGHT: THREE equal side-by-side half-body photographs of the SAME exact source woman with same face, dark hair, frontal standing pose and neutral studio setting, wearing respectively the burgundy blazer, blue shirt and cream tweed jacket. Precise matching of garment designs and left-to-right order. Right must show ONE identity consistently and THREE clearly different garments, not three people.

### batch-face-swap

Generate ONE horizontal two-panel diptych for a Chinese fashion ecommerce batch-tool demonstration, total 8:3 aspect ratio, two EXACT equal 4:3 independent panels, seam EXACTLY in center. Photorealistic premium but clear at small card size, warm ivory presentation background. No logos, watermark, captions, arrows, UI controls or text unless specified. This means ONE source face plus MANY clothing/model photos produces ALL those target photos with that ONE face. LEFT input collage: one clearly prominent headshot of an adult East Asian woman with dark hair at top center; below THREE separate waist-up target fashion photos of different adult European women with different hair and distinctly different faces, wearing respectively wine-red blazer, light-blue shirt and cream tweed jacket in neutral studios. RIGHT: THREE corresponding result photos, EACH now bearing the EXACT same East Asian facial identity from the source headshot, while each target photo's ORIGINAL hair, clothing, body pose, camera and background remain unchanged. Keep the individual blonde/brown/black hairstyles of the three target photos. Clothing changes must NOT occur. Face identity unification across multiple garments is essential.

### batch-spreadsheet

Generate ONE horizontal two-panel diptych for a Chinese fashion ecommerce batch-tool demonstration, total 8:3 aspect ratio, two EXACT equal 4:3 independent panels, seam EXACTLY in center. Photorealistic premium but clear at small card size, warm ivory presentation background. No logos, watermark, captions, arrows, UI controls or text unless specified. LEFT: a clean well-designed spreadsheet-like table, 3 input rows, on ivory. Two visible columns with EXACT Chinese headings “参考图” and “画面描述”. Each row has a small product-only photo thumbnail of the SAME blush-pink cardigan and a short readable Chinese example description respectively “咖啡店” “街头” “庭院”. Show grid lines and aligned rows, no real software chrome, no other text. RIGHT: THREE corresponding finished buyer-style photos arranged as a clear 3-photo contact sheet, the same adult East Asian woman wearing the exact pink cardigan in three different row-matched settings: cozy cafe, city street, leafy courtyard. Show that each row's reference plus description generates its own result. Photoreal photographs with legible simple table, no arrows, numbers or interface controls.

### 批量换脸的最终编辑提示词

Refine this batch face replacement demo. Keep the entire LEFT HALF exactly unchanged, especially the source face headshot at the top and all 3 original target photos below it. In the RIGHT HALF, make ALL THREE result faces match the ONE source face in the top-left-half headshot more faithfully: the same almond eyes and eyebrow shape, narrow oval face, nose, defined cupid-bow lips and chin. Correct especially the first blonde woman's result to convincingly have this source woman's East Asian facial identity. Preserve EACH right-hand target's original blonde/brown/black hairstyle, ear accessories, wine-red/blue/cream clothing, pose, camera perspective and background exactly. Keep the 3 same output panels, overall 8:3 horizontal diptych with central seam at50%, no text or logos. Only facial identity details in the three result pictures may change.

