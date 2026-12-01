import type { Key } from '../i18n'

/** The message for an add that failed: a picture that could not be kept says so, anything else is a plain failure. */
export function addProblem(code: string | null | undefined): Key {
  if (!code) return 'vocab.errGeneric'
  if (code.startsWith('fetch_')) return 'pic.errFetch'
  if (code === 'images_disabled') return 'vocab.errImagesOff'
  if (code === 'rate_limited') return 'pic.errRate'
  if (code === 'image_invalid' || code === 'image_too_big') return 'vocab.errImage'
  return 'vocab.errGeneric'
}
