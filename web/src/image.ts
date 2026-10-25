// Shrinking a picture in the browser before it is uploaded, so a phone photo of 4 MB becomes about 30 KB.
import { apiErrorCode } from './wordForm.ts'

export const IMAGE_MAX_SIDE = 480
export const IMAGE_MAX_BYTES = 150_000 // the same as MAX_IMAGE_BYTES in api/app/services/storage.py
const FORMATS = ['image/webp', 'image/jpeg'] // what the canvas can write; the API also accepts png
const QUALITIES = [0.82, 0.7, 0.55, 0.4]

/** The size that fits in a max x max box without enlarging. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))

/** Any picture the browser can open -> a small WebP (JPEG where WebP cannot be written). Throws 'image_unreadable' or 'image_too_big'. */
export async function resizeImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('image_unreadable')
  }
  let side = IMAGE_MAX_SIDE
  for (let round = 0; round < 3; round++, side = Math.round(side * 0.75)) {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, side)
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('image_unreadable')
    ctx.fillStyle = '#fff' // transparent areas become white, which JPEG needs and looks fine in WebP
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    for (const type of FORMATS)
      for (const q of QUALITIES) {
        const blob = await toBlob(canvas, type, q)
        if (blob && blob.type === type && blob.size <= IMAGE_MAX_BYTES) return blob // a browser that cannot write WebP hands back a PNG: skip it
      }
  }
  throw new Error('image_too_big')
}

export type PictureProblem = 'search_quota' | 'search_failed' | 'rate_limited' | 'picture_search_off' | 'has_picture' | 'fetch_blocked' | 'fetch_failed' | 'fetch_not_image' | 'fetch_too_big' | 'no_picture_found'
const PICTURE_PROBLEMS: PictureProblem[] = ['search_quota', 'search_failed', 'rate_limited', 'picture_search_off', 'has_picture', 'fetch_blocked', 'fetch_failed', 'fetch_not_image', 'fetch_too_big', 'no_picture_found']

/** What went wrong while searching for a picture on the web or keeping the one picked (the API's reason code). */
export function pictureProblem(err: unknown): PictureProblem {
  const code = apiErrorCode(err)
  return PICTURE_PROBLEMS.find((c) => c === code) ?? 'search_failed'
}

export type ImageProblem = 'image_unreadable' | 'image_too_big' | 'image_invalid' | 'images_disabled' | 'upload_failed'

/** What went wrong, from an error thrown while shrinking, uploading or attaching a picture. */
export function imageProblem(err: unknown): ImageProblem {
  const code = apiErrorCode(err) ?? (err instanceof Error ? err.message : '')
  return (['image_unreadable', 'image_too_big', 'image_invalid', 'images_disabled'] as const).find((c) => c === code) ?? 'upload_failed'
}
