import type { Box } from './mascots'

const CONTROLS = 'img, svg, canvas, video, iframe, button, input, textarea, select, a, i, [role="button"], [role="progressbar"]'
const HOLDS_CONTENT = 'a, [role="button"]' // these may wrap a whole card: their words and pictures count, not the empty part
const SKIP = '[data-mascot-roamer], script, style, noscript'

/** A coloured shape without words, such as a chart bar or a calendar day. A very large one is a backdrop. */
function isShape(el: Element, r: DOMRect, backdrop: number) {
  if (r.width < 4 || r.height < 4 || r.width * r.height > backdrop || el.textContent?.trim()) return false
  const { backgroundColor, backgroundImage } = getComputedStyle(el)
  return backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor)
}

/** Where the words, pictures, controls and coloured shapes on the screen are, measured from the top left of `track`. Empty card space is not content. */
export function contentBoxes(track: HTMLElement): Box[] {
  const area = track.getBoundingClientRect()
  const backdrop = (area.width * area.height) / 8
  const boxes: Box[] = []
  const add = (r: DOMRect) => {
    if (r.width < 2 || r.height < 2 || r.right <= area.left || r.left >= area.right || r.bottom <= area.top || r.top >= area.bottom) return
    boxes.push({ left: r.left - area.left, top: r.top - area.top, right: r.right - area.left, bottom: r.bottom - area.top })
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
    if (node instanceof Element) return node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    return node.nodeValue?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
  })
  const range = document.createRange()
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node instanceof Element) {
      const r = node.getBoundingClientRect()
      if ((node.matches(CONTROLS) && !(node.matches(HOLDS_CONTENT) && node.childElementCount)) || isShape(node, r, backdrop)) add(r)
    } else {
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) add(r)
    }
  }
  return boxes
}
