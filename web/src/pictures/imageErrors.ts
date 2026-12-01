import type { Key } from '../i18n'
import type { ImageProblem } from './image'

/** The message for a picture the learner chose that cannot be used. */
export const IMAGE_ERRORS: Record<ImageProblem, Key> = { image_unreadable: 'vocab.errImage', image_invalid: 'vocab.errImage', image_too_big: 'vocab.errImageBig', images_disabled: 'vocab.errImagesOff', upload_failed: 'vocab.errImageUpload' }
