import test from 'node:test'
import assert from 'node:assert/strict'
import { cropSquare, fitWithin, imageProblem, panCrop, pictureProblem, squareCrop, zoomCrop } from './image.ts'

test('fitWithin shrinks the long side to the limit and keeps the shape', () => {
  assert.deepEqual(fitWithin(4000, 3000, 480), { width: 480, height: 360 })
  assert.deepEqual(fitWithin(3000, 4000, 480), { width: 360, height: 480 })
  assert.deepEqual(fitWithin(100, 100, 480), { width: 100, height: 100 }) // never enlarged
  assert.deepEqual(fitWithin(10000, 1, 480), { width: 480, height: 1 }) // never zero
})

test('imageProblem reads codes from the API and from the shrinking step', () => {
  assert.equal(imageProblem(new Error('422 {"detail":"image_too_big"}')), 'image_too_big')
  assert.equal(imageProblem(new Error('503 {"detail":"images_disabled"}')), 'images_disabled')
  assert.equal(imageProblem(new Error('image_unreadable')), 'image_unreadable')
  assert.equal(imageProblem(new Error('500 oops')), 'upload_failed')
  assert.equal(imageProblem('network down'), 'upload_failed')
})

test('pictureProblem reads the reason the API gives for a failed search or download', () => {
  assert.equal(pictureProblem(new Error('429 {"detail":"search_quota"}')), 'search_quota')
  assert.equal(pictureProblem(new Error('429 {"detail":"rate_limited"}')), 'rate_limited')
  assert.equal(pictureProblem(new Error('422 {"detail":"fetch_not_image"}')), 'fetch_not_image')
  assert.equal(pictureProblem(new Error('404 {"detail":"no_picture_found"}')), 'no_picture_found')
  assert.equal(pictureProblem(new Error('409 {"detail":"has_picture"}')), 'has_picture')
  assert.equal(pictureProblem(new Error('500 oops')), 'search_failed')
  assert.equal(pictureProblem('network down'), 'search_failed')
})

test('squareCrop takes the largest centred square', () => {
  assert.deepEqual(squareCrop(4000, 3000), { sx: 500, sy: 0, side: 3000 }) // landscape: cut the sides
  assert.deepEqual(squareCrop(3000, 4000), { sx: 0, sy: 500, side: 3000 }) // portrait: cut top and bottom
  assert.deepEqual(squareCrop(500, 500), { sx: 0, sy: 0, side: 500 })
  assert.deepEqual(squareCrop(101, 100), { sx: 1, sy: 0, side: 100 }) // an odd difference rounds
})

test('cropSquare zooms into the middle and stays inside the picture', () => {
  assert.deepEqual(cropSquare(4000, 3000, { zoom: 2, x: 0.5, y: 0.5 }), { sx: 1250, sy: 750, side: 1500 })
  assert.deepEqual(cropSquare(4000, 3000, { zoom: 2, x: 0, y: 0 }), { sx: 0, sy: 0, side: 1500 }) // a corner is pulled back inside
  assert.deepEqual(cropSquare(4000, 3000, { zoom: 2, x: 1, y: 1 }), { sx: 2500, sy: 1500, side: 1500 })
  assert.equal(cropSquare(1000, 1000, { zoom: 50, x: 0.5, y: 0.5 }).side, 250) // zoom is capped at 4
  assert.equal(cropSquare(1000, 1000, { zoom: 0.2, x: 0.5, y: 0.5 }).side, 1000) // and never below the whole square
})

test('panCrop moves the cut against the drag and cannot leave the picture', () => {
  const c = { zoom: 2, x: 0.5, y: 0.5 }
  const r = panCrop(1000, 1000, c, 100, 0, 250) // 250 px window shows 500 source px: 100 px of drag = 200 source px
  assert.deepEqual(cropSquare(1000, 1000, r), { sx: 50, sy: 250, side: 500 })
  const far = panCrop(1000, 1000, c, 100000, -100000, 250)
  assert.deepEqual(cropSquare(1000, 1000, far), { sx: 0, sy: 500, side: 500 })
  assert.deepEqual(panCrop(1000, 1000, { zoom: 1, x: 0.5, y: 0.5 }, 50, 50, 250), { zoom: 1, x: 0.5, y: 0.5 }) // nothing to move when fully zoomed out
})

test('zoomCrop keeps the middle, and pulls the cut back in when zooming out near an edge', () => {
  const z = zoomCrop(1000, 1000, { zoom: 4, x: 0.125, y: 0.125 }, 2)
  assert.equal(z.zoom, 2)
  assert.deepEqual(cropSquare(1000, 1000, z), { sx: 0, sy: 0, side: 500 })
  assert.equal(zoomCrop(1000, 1000, { zoom: 1, x: 0.5, y: 0.5 }, 9).zoom, 4)
})

test('a profile picture keeps the whole cut, up to 1024 px, and is never enlarged', async () => {
  const { avatarSide, AVATAR_SIDE } = await import('./image.ts')
  assert.equal(AVATAR_SIDE, 1024)
  assert.equal(avatarSide(3000), 1024)
  assert.equal(avatarSide(700), 700)
  assert.equal(avatarSide(0), 1)
})

test('only PNG, JPEG and WebP up to 15 MB may be uploaded', async () => {
  const { checkImageFile, IMAGE_INPUT_MAX_BYTES } = await import('./image.ts')
  for (const type of ['image/png', 'image/jpeg', 'image/webp']) assert.doesNotThrow(() => checkImageFile(new Blob(['x'], { type })), type)
  for (const type of ['image/gif', 'image/svg+xml', 'image/heic', 'application/pdf', '']) assert.throws(() => checkImageFile(new Blob(['x'], { type })), /image_invalid/, type)
  assert.throws(() => checkImageFile(new Blob([new Uint8Array(IMAGE_INPUT_MAX_BYTES + 1)], { type: 'image/png' })), /image_too_big/)
})
