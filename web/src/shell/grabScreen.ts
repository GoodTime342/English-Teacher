/** A picture of what is on the screen now: the page as drawn by the app (the library is loaded only when it is asked for), cut to the part
 *  the learner was looking at. Elements marked `data-no-shot` (the round buttons, the feedback window) are left out. No permission prompt:
 *  it is the app drawing itself, so pictures from other sites may come out blank. */
export async function grabScreen(): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await import('modern-screenshot')
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const page = await domToCanvas(document.documentElement, {
    scale,
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    filter: (node) => !(node instanceof HTMLElement && node.dataset.noShot !== undefined),
  })
  const out = document.createElement('canvas')
  out.width = Math.round(window.innerWidth * scale)
  out.height = Math.round(window.innerHeight * scale)
  out.getContext('2d')!.drawImage(page, Math.round(window.scrollX * scale), Math.round(window.scrollY * scale), out.width, out.height, 0, 0, out.width, out.height)
  return out
}

/** Can this browser picture another tab, window or the whole screen? (Desktop Chrome, Edge, Firefox and Safari; not phones.) */
export const canGrabOther = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)

/** A picture of a tab, window or screen the learner picks in the browser's own share box (the browser asks; nothing is recorded: one
 *  frame is taken and the sharing stops at once). Null when the learner closes the box without picking. */
export async function grabOther(): Promise<HTMLCanvasElement | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  } catch (e) {
    if ((e as Error).name === 'NotAllowedError' || (e as Error).name === 'AbortError') return null
    throw e
  }
  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await video.play()
    // the first frames can be blank while the capture starts
    await new Promise((r) => setTimeout(r, 300))
    const out = document.createElement('canvas')
    out.width = video.videoWidth
    out.height = video.videoHeight
    out.getContext('2d')!.drawImage(video, 0, 0)
    return out
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}
