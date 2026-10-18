import path from 'node:path'
import { fileURLToPath } from 'node:url'
const directory = path.dirname(fileURLToPath(import.meta.url))
export const UPLOADS_ROOT = path.resolve(process.env.MOMO_UPLOADS_ROOT || path.resolve(directory, '../../data/uploads'))
export const THUMBNAILS_ROOT = path.resolve(process.env.MOMO_THUMBNAILS_ROOT || path.resolve(directory, '../../data/thumbnails'))
