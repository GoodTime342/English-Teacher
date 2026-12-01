import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeWav, resample, toBase64, toMono } from './wav.ts'

const read = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

test('a WAV has the header of 16 kHz mono 16 bit PCM and the right sizes', () => {
  const b = encodeWav(new Float32Array(1600)) // a tenth of a second
  const v = read(b)
  assert.equal(text(b, 0, 4), 'RIFF')
  assert.equal(text(b, 8, 4), 'WAVE')
  assert.equal(text(b, 12, 4), 'fmt ')
  assert.equal(text(b, 36, 4), 'data')
  assert.equal(b.length, 44 + 3200)
  assert.equal(v.getUint32(4, true), 36 + 3200)
  assert.equal(v.getUint16(20, true), 1) // PCM
  assert.equal(v.getUint16(22, true), 1) // mono
  assert.equal(v.getUint32(24, true), 16000)
  assert.equal(v.getUint32(28, true), 32000)
  assert.equal(v.getUint16(34, true), 16)
  assert.equal(v.getUint32(40, true), 3200)
})

test('samples become 16 bit values, clipped at the ends', () => {
  const v = read(encodeWav(Float32Array.of(0, 0.5, -0.5, 1, -1, 2, -3)))
  const at = (i: number) => v.getInt16(44 + i * 2, true)
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(at), [0, 16383, -16384, 32767, -32768, 32767, -32768])
})

test('stereo is averaged into one channel', () => {
  assert.deepEqual([...toMono([Float32Array.of(1, 0, -1), Float32Array.of(0, 1, -1)])], [0.5, 0.5, -1])
  const one = Float32Array.of(0.1, 0.2)
  assert.equal(toMono([one]), one)
})

test('resampling keeps the length in proportion and the shape of the sound', () => {
  const ramp = Float32Array.from({ length: 4800 }, (_, i) => i / 4800) // 0.1 s at 48 kHz, rising from 0 to 1
  const r = resample(ramp, 48000, 16000)
  assert.equal(r.length, 1600)
  assert.ok(Math.abs(r[0]) < 1e-6 && Math.abs(r[1599] - ramp[4799]) < 1e-6)
  assert.ok(r.every((x, i) => i === 0 || x >= r[i - 1])) // still rising
  assert.equal(resample(ramp, 16000, 16000), ramp)
  assert.equal(resample(Float32Array.of(0.5), 48000, 16000).length, 1) // a single sample does not break it
})

test('base64 of a big recording is the same as of a small one cut in pieces', () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 251)
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'))
})
