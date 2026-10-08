import sharp from 'sharp'
import fs from 'node:fs/promises'
// Package the two generated, aligned panels as lightweight local web assets.
const source = process.argv[2]
const feature = process.argv[3] || 'change-clothes'
if (!/^[a-z0-9][a-z0-9-]*$/.test(feature)) throw new Error('Invalid feature asset name')
if (!source) throw new Error('Pass the generated diptych image path')
const { width, height } = await sharp(source).metadata()
const half = Math.floor(width / 2)
await fs.mkdir('public/home-demos', { recursive: true })
for (const [name, left] of [['before', 0], ['after', half]]) {
  await sharp(source).extract({ left, top: 0, width: half, height })
    .resize(640, 480, { fit: 'cover' }).webp({ quality: 88 })
    .toFile(`public/home-demos/${feature}-${name}.webp`)
}
