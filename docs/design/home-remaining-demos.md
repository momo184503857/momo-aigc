# 首页剩余功能展示素材

用内置 ImageGen 生成八组前后双联图，提取并压缩为本地 WebP，每张 640 × 480。配置在 `src/configs/homeDemos.ts`。延续静态对比、悬浮循环动画、同步移动分割线；系统开启减少动画时保持静态。

| 功能标识 | 左侧标签 | 右侧标签 | 素材路径 |
|---|---|---|---|
| detail-pic | 商品原图 | 局部细节 | public/home-demos/detail-pic-{before,after}.webp |
| fabric-pic | 商品原图 | 面料特写 | public/home-demos/fabric-pic-{before,after}.webp |
| flat-pic | 商品原图 | 平铺效果 | public/home-demos/flat-pic-{before,after}.webp |
| 3d-pic | 平面商品 | 立体效果 | public/home-demos/3d-pic-{before,after}.webp |
| buyer-show | 商品主图 | 买家实拍 | public/home-demos/buyer-show-{before,after}.webp |
| batch-tools | 批量素材 | 批量结果 | public/home-demos/batch-tools-{before,after}.webp |
| model-gen | 形象描述 | 模特效果 | public/home-demos/model-gen-{before,after}.webp |
| three-view | 正面参考 | 三视图 | public/home-demos/three-view-{before,after}.webp |

## 生成提示词

### detail-pic

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: a complete cream boucle tweed cropped collarless jacket laid flat neatly on an ivory surface, dark piping around neckline, front and two pockets, small gold buttons. RIGHT: a beautifully photographed close-up of the EXACT jacket's pocket, dark piping, gold button and careful stitching, large crisp detail clearly showing construction, matching cream fabric. This demonstrates product photo to detailed construction close-up, not wardrobe changing.

### fabric-pic

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: complete dusty-blue fine wool knit sweater neatly laid flat on warm ivory, clearly recognizable full garment. RIGHT: extreme macro photograph of the EXACT dusty-blue knit fabric, close enough to show yarn fibers, knit stitches, gentle folds and textile texture, consistent blue color. This demonstrates whole product to material texture, not a different garment.

### flat-pic

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: an adult East Asian woman wearing an olive-green short-sleeve midi dress with a square neck and waist belt, standing naturally in warm neutral studio, garment visible head to calf. RIGHT: the EXACT olive dress removed from the person and precisely arranged as a clean full-garment top-down flat lay on ivory, same neckline, sleeve shape and belt. No person on right. Demonstrate model garment photo to neat flat lay.

### 3d-pic

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: a sage-green V-neck button-front knit cardigan with cream buttons, completely flat top-down product photo on ivory. RIGHT: the EXACT cardigan as a professional ghost-mannequin product photo, floating upright with three-dimensional torso volume, sleeves hanging naturally and opening showing inside neck depth, slight three-quarter viewing angle, neutral background. NO visible mannequin head, skin, model, wireframe, plastic toy or graphical 3D interface. Same green cardigan and buttons, clearly flat-to-volumetric transformation.

### buyer-show

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: a soft blush-pink button cardigan photographed alone as a clean neatly arranged product flat lay on ivory, natural fine knit, same brown small buttons. RIGHT: a candid real buyer-style casual smartphone photo of an adult East Asian woman wearing the EXACT pink cardigan over a white top and jeans, sitting casually at a sunny neighborhood cafe window with a coffee, relaxed believable smile, slightly imperfect framing, natural ambient light and lived-in setting. Clearly product-to-real-buyer scene, not glossy posed fashion advertising.

### batch-tools

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. BOTH panels show a clean 2x2 grid of FOUR distinct photographic model images with tiny neutral gutters, not a UI screenshot. LEFT grid: four adult women with different faces, matching waist-up frontal fashion poses in warm neutral studio, each wears the same ivory tweed jacket. RIGHT grid: the EXACT same four women in EXACT corresponding grid positions and poses now ALL wearing refined wine-red tailored blazers over ivory tops. Maintain faces, hair, framing and backgrounds in each matching tile. Show batch processing of several inputs into several consistent changed clothing outputs; no arrows, numbers, text or software controls.

### model-gen

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: a clean elegant typography-only input description card on warm ivory, no photographs, with a small tasteful dark line-art female head silhouette at top and FOUR clear readable Chinese lines, EXACT text: “东亚女性” “齐肩黑发” “自然妆容” “简约白衬衫”. These are example user appearance requirements. No other text. RIGHT: one photorealistic adult East Asian female fashion model generated to MATCH these appearance requirements: shoulder-length black hair, natural makeup, clean white collared shirt and charcoal tailored trousers, relaxed frontal standing pose, head-to-mid-thigh framing, warm ivory studio, premium natural portrait. Demonstrate written appearance description becoming a model photo, no before-person on left.

### three-view

Create a photorealistic premium womenswear ecommerce feature demo as ONE horizontal diptych, TWO exactly equal 4:3 landscape panels, overall 8:3. Center seam must be EXACTLY at 50% of image width. No outer borders, divider, logos, watermark, captions or text unless explicitly specified. Each half is a self-contained coherent image. Soft warm neutral studio aesthetic, realistic materials, professional editorial quality, visually clear on a small homepage card. LEFT: one frontal full-body reference photo of an adult East Asian female model wearing a cream short tweed jacket, straight blue jeans and neutral loafers, shoulder-length dark hair, arms at sides, warm ivory studio. RIGHT: a clean three-view reference sheet with THREE aligned full-body photos of the EXACT same woman and EXACT same outfit, evenly spaced horizontally: front view, side profile view, back view. Heads and feet at the same height, consistent proportions, background and lighting. No captions or text. Demonstrate single front photo generating front/side/back views, preserve identity and clothing.

