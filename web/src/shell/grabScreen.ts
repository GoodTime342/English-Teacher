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

