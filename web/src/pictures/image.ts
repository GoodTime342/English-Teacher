// Shrinking a picture in the browser before it is uploaded, so a phone photo of 4 MB becomes about 30 KB.
import { apiErrorCode } from '../vocab/wordForm.ts'

/** What may be uploaded as a picture (the API accepts exactly these: ALLOWED_TYPES in api/app/services/storage.py). The picker offers only them, and
 *  a file of another kind that gets in anyway (drag and drop, paste) is refused before anything is done with it. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'
export const IMAGE_TYPES = IMAGE_ACCEPT.split(',')
export const IMAGE_INPUT_MAX_BYTES = 15_000_000 // a picked file bigger than this is not even opened (it is shrunk afterwards, so this only stops a huge file)

/** Throws 'image_invalid' (not a PNG, JPEG or WebP) or 'image_too_big' (over 15 MB) for a file that may not be uploaded. */
export function checkImageFile(file: Blob): void {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('image_invalid')
  if (file.size > IMAGE_INPUT_MAX_BYTES) throw new Error('image_too_big')
}

export const IMAGE_MAX_SIDE = 480
export const IMAGE_MAX_BYTES = 150_000 // the same as MAX_IMAGE_BYTES in api/app/services/storage.py
const FORMATS = ['image/webp', 'image/jpeg'] // what the canvas can write; the API also accepts png
const QUALITIES = [0.82, 0.7, 0.55, 0.4]

/** The size that fits in a max x max box without enlarging. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

export const AVATAR_SIDE = 1024 // a profile picture is kept sharp: up to 1024 px (never enlarged), shown at up to ~460 px on a phone or a screen with 2x pixels
export const AVATAR_MAX_BYTES = 1_500_000 // under MAX_AVATAR_BYTES in api/app/services/storage.py
const AVATAR_QUALITIES = [0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5]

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

/** The side a profile picture is drawn at: the square cut out is kept whole up to `max` pixels, never enlarged. */
export const avatarSide = (cut: number, max = AVATAR_SIDE): number => Math.max(1, Math.min(max, cut))

/** The canvas as WebP (JPEG where WebP cannot be written) at the highest of `qualities` that is at most `maxBytes`, or null if none fits. */
async function encodeBest(canvas: HTMLCanvasElement, maxBytes: number, qualities: readonly number[]): Promise<Blob | null> {
  for (const type of FORMATS)
    for (const q of qualities) {
      const blob = await toBlob(canvas, type, q)
      if (blob && blob.type === type && blob.size <= maxBytes) return blob // a browser that cannot write WebP hands back a PNG: skip it
    }
  return null
}

/** The same for a word picture: a small file (IMAGE_MAX_BYTES). */
const encodeSmall = (canvas: HTMLCanvasElement) => encodeBest(canvas, IMAGE_MAX_BYTES, QUALITIES)

/** A profile picture: the chosen square (the middle one by default) of any picture the browser can open, as sharp as it can be (up to 1024 px,
 *  never enlarged, WebP at the highest quality that fits in 1.5 MB). Throws 'image_unreadable' or 'image_too_big'. */
export async function resizeSquare(file: Blob, crop: Crop = CENTRED, side = AVATAR_SIDE): Promise<Blob> {
  checkImageFile(file)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('image_unreadable')
  }
  const { sx, sy, side: s } = cropSquare(bitmap.width, bitmap.height, crop)
  const out = avatarSide(s, side)
  const canvas = Object.assign(document.createElement('canvas'), { width: out, height: out })
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('image_unreadable')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out, out)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, sx, sy, s, s, 0, 0, out, out)
  const blob = await encodeBest(canvas, AVATAR_MAX_BYTES, AVATAR_QUALITIES)
  if (!blob) throw new Error('image_too_big')
  return blob
}

export const SHOT_SIDE = 1600 // a screenshot has to stay readable: up to 1600 px on its longer side
export const SHOT_MAX_BYTES = 1_500_000 // under what the server accepts for feedback pictures (MAX_AVATAR_BYTES in api/app/services/storage.py)

/** A screenshot for the feedback form: as sharp as it can be (up to 1600 px, never enlarged), at most 1.5 MB. Throws 'image_unreadable' or 'image_too_big'. */
export async function resizeScreenshot(file: Blob): Promise<Blob> {
  checkImageFile(file)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('image_unreadable')
  }
  let side = SHOT_SIDE
  for (let round = 0; round < 3; round++, side = Math.round(side * 0.7)) {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, side)
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('image_unreadable')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await encodeBest(canvas, SHOT_MAX_BYTES, AVATAR_QUALITIES)
    if (blob) return blob
  }
  throw new Error('image_too_big')
}

/** Any picture the browser can open -> a small WebP (JPEG where WebP cannot be written). Throws 'image_unreadable' or 'image_too_big'. */
export async function resizeImage(file: Blob): Promise<Blob> {
  checkImageFile(file)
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
