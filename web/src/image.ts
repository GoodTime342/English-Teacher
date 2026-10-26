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

export const AVATAR_SIDE = 256

export const MAX_ZOOM = 4

/** A square cut out of a picture: `zoom` 1 is the largest square, 4 a quarter of its side. (x, y) is the middle of the cut as a fraction
 *  of the picture; the cut is moved back inside the picture when it would stick out. */
export type Crop = { zoom: number; x: number; y: number }
export const CENTRED: Crop = { zoom: 1, x: 0.5, y: 0.5 }

/** Where to cut and how big, in the picture's pixels. */
export function cropSquare(width: number, height: number, crop: Crop = CENTRED): { sx: number; sy: number; side: number } {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom))
  const side = Math.min(width, height) / zoom
  const sx = Math.min(width - side, Math.max(0, crop.x * width - side / 2))
  const sy = Math.min(height - side, Math.max(0, crop.y * height - side / 2))
  return { sx: Math.round(sx), sy: Math.round(sy), side: Math.max(1, Math.round(side)) }
}

/** The same crop after dragging the picture by (dx, dy) in a viewport `view` pixels wide: the picture follows the finger. */
export function panCrop(width: number, height: number, crop: Crop, dx: number, dy: number, view: number): Crop {
  const { side } = cropSquare(width, height, crop)
  const k = side / view // source pixels per screen pixel
  const moved = { ...crop, x: crop.x - (dx * k) / width, y: crop.y - (dy * k) / height }
  const { sx, sy } = cropSquare(width, height, moved)
  return { zoom: crop.zoom, x: (sx + side / 2) / width, y: (sy + side / 2) / height } // settle where the cut really is
}

/** The same crop with another zoom, keeping its middle (and inside the picture). */
export function zoomCrop(width: number, height: number, crop: Crop, zoom: number): Crop {
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom))
  const { sx, sy, side } = cropSquare(width, height, { ...crop, zoom: z })
  return { zoom: z, x: (sx + side / 2) / width, y: (sy + side / 2) / height }
}

/** The largest centred square of a picture: where to cut it and how big. */
export const squareCrop = (width: number, height: number) => cropSquare(width, height)

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))

/** The canvas as WebP (JPEG where WebP cannot be written) of at most IMAGE_MAX_BYTES, or null if it will not fit. */
async function encodeSmall(canvas: HTMLCanvasElement): Promise<Blob | null> {
  for (const type of FORMATS)
    for (const q of QUALITIES) {
      const blob = await toBlob(canvas, type, q)
      if (blob && blob.type === type && blob.size <= IMAGE_MAX_BYTES) return blob // a browser that cannot write WebP hands back a PNG: skip it
    }
  return null
}

/** A profile picture: the chosen square (the middle one by default) of any picture the browser can open, 256 px, as a small WebP. Throws 'image_unreadable'. */
export async function resizeSquare(file: Blob, crop: Crop = CENTRED, side = AVATAR_SIDE): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('image_unreadable')
  }
  const { sx, sy, side: s } = cropSquare(bitmap.width, bitmap.height, crop)
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side })
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('image_unreadable')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, side, side)
  ctx.drawImage(bitmap, sx, sy, s, s, 0, 0, side, side)
  const blob = await encodeSmall(canvas)
  if (!blob) throw new Error('image_too_big')
  return blob
}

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
    const blob = await encodeSmall(canvas)
    if (blob) return blob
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
