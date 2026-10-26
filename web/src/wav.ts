// Turning what the microphone recorded into the format the pronunciation coach is sent: a 16 kHz mono 16 bit WAV. The encoding
// is plain arithmetic (tested in wav.test.ts); only `recordingToWav` needs a browser (it decodes the recording with Web Audio).

export const RATE = 16000

/** Average a stereo (or more) recording into one channel. */
export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0].length)
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length
  return out
}

/** Change the sample rate (linear interpolation: plenty for speech). */
export function resample(samples: Float32Array, from: number, to: number = RATE): Float32Array {
  if (from === to) return samples
  const n = Math.max(1, Math.round((samples.length * to) / from))
  const out = new Float32Array(n)
  const ratio = (samples.length - 1) / Math.max(1, n - 1)
  for (let i = 0; i < n; i++) {
    const x = i * ratio
    const i0 = Math.floor(x)
    const i1 = Math.min(samples.length - 1, i0 + 1)
    out[i] = samples[i0] + (samples[i1] - samples[i0]) * (x - i0)
  }
  return out
}

/** The WAV file (44 byte header, 16 bit little-endian PCM, mono) of these samples (-1 to 1). */
export function encodeWav(samples: Float32Array, rate: number = RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // the size of the format part
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true) // bytes a second
  view.setUint16(32, 2, true) // bytes a sample
  view.setUint16(34, 16, true) // bits a sample
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true)
  }
  return bytes
}

/** WAV bytes as base64 text, for sending in JSON. */
export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** What MediaRecorder gave (webm, mp4...) as a 16 kHz mono WAV. */
export async function recordingToWav(blob: Blob): Promise<Uint8Array> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctx()
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    return encodeWav(resample(toMono(channels), audio.sampleRate))
  } finally {
    void ctx.close()
  }
}
