import sharp from 'sharp'
import { v4 as uuid } from 'uuid'
import { validateUploadBuffer } from './validation.mjs'
import { normalizeUploadPath, writeUpload, deleteUpload } from '../config/localStorage.js'
import { TryError } from './error.js'

const validate = (file, maxSize) => {
  try { validateUploadBuffer(file?.buffer, file?.mimetype, file?.originalname, { maxSize }) }
  catch (err) { throw TryError(err.message, /too large/i.test(err.message) ? 413 : 400) }
}
const GALLERY_IMAGE_MAX_SIZE = 1000000

export const processAndSaveImage = async (file, folder = 'gallery') => {
  normalizeUploadPath(folder)
  validate(file, 5 * 1024 * 1024)
  if (!file.mimetype.startsWith('image/')) throw TryError('Invalid image file', 400)

  if (folder === 'gallery') {
    const image = sharp(file.buffer, { limitInputPixels: 40000000 })
    const extension = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp'
    }[file.mimetype.toLowerCase()]
    let metadata
    try {
      metadata = await image.metadata()
      if (!metadata.width || !metadata.height) throw new Error('Invalid image')
      await image.clone().stats()
    } catch {
      throw TryError('Invalid image file', 400)
    }

    if (file.buffer.length < GALLERY_IMAGE_MAX_SIZE) {
      return writeUpload(`gallery/${uuid()}${extension}`, file.buffer)
    }

    let processed
    let scale = 1
    let quality = 82
    try {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const width = Math.max(1, Math.round(metadata.width * scale))
        const height = Math.max(1, Math.round(metadata.height * scale))
        processed = await image.clone()
          .rotate()
          .resize({ width, height, fit: 'inside', withoutEnlargement: true })
          .webp({ quality, effort: 5 })
          .toBuffer()
        if (processed.length < GALLERY_IMAGE_MAX_SIZE) break

        scale *= Math.max(0.5, Math.min(0.9, Math.sqrt((GALLERY_IMAGE_MAX_SIZE - 1) / processed.length) * 0.9))
        quality = Math.max(35, quality - 5)
      }
    } catch {
      throw TryError('Unable to compress gallery image', 400)
    }

    if (!processed || processed.length >= GALLERY_IMAGE_MAX_SIZE) {
      throw TryError('Unable to compress gallery image below 1,000,000 bytes', 400)
    }
    return writeUpload(`gallery/${uuid()}.webp`, processed)
  }

  let processed
  try {
    const image = sharp(file.buffer, { limitInputPixels: 40000000 })
    const metadata = await image.metadata()
    if (!metadata.width || !metadata.height) throw new Error('Invalid image')
    const resize = metadata.width > 360 || metadata.height > 360 ? { width: 360, height: 360, fit: 'cover', position: 'center' } : {}
    processed = await image.resize(resize).webp({ quality: 80 }).toBuffer()
  } catch { throw TryError('Invalid image file', 400) }
  return writeUpload(`${folder}/${uuid()}.webp`, processed)
}
export const uploadPDFToLocal = async (file, folder = 'syllabus') => {
  normalizeUploadPath(folder)
  validate(file, 15 * 1024 * 1024)
  if (file.mimetype !== 'application/pdf') throw TryError('Invalid PDF file', 400)
  return writeUpload(`${folder}/${uuid()}.pdf`, file.buffer)
}
export const deleteUploadedFile = deleteUpload
export const deleteMultipleImages = async paths => {
  let deleted = 0
  for (const item of paths) if (await deleteUpload(item)) deleted++
  return deleted
}
