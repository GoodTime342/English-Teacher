// Where the card of the guided tour goes beside the thing it points at. Pure, so it is tested on its own.

export type Box = { left: number; top: number; width: number; height: number }

const GAP = 14 // between the highlighted thing and the card
const EDGE = 12 // the least room kept to the window's edges

/** The card's top-left corner: to the right of the target when it fits (the side menu), else to its left, else above or below it
 *  (the bottom tab bar on a phone, the chat button), whichever has more room; always inside the window. No target: in the middle. */
export function placeCard(target: Box | null, card: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const clampX = (x: number) => Math.max(EDGE, Math.min(x, view.width - card.width - EDGE))
  const clampY = (y: number) => Math.max(EDGE, Math.min(y, view.height - card.height - EDGE))
  if (!target) return { left: clampX((view.width - card.width) / 2), top: clampY((view.height - card.height) / 2) }
  const right = target.left + target.width + GAP
  const midY = clampY(target.top + target.height / 2 - card.height / 2)
  if (right + card.width + EDGE <= view.width) return { left: right, top: midY }
  const left = target.left - GAP - card.width
  if (left >= EDGE && target.width < view.width / 2) return { left, top: midY }
  const midX = clampX(target.left + target.width / 2 - card.width / 2)
  const above = target.top - GAP - card.height
  const below = target.top + target.height + GAP
  const roomAbove = target.top
  const roomBelow = view.height - target.top - target.height
  return { left: midX, top: clampY(roomAbove >= roomBelow ? above : below) }
}
