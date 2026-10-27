// Ticking many words of the list to remove them together. Pure, so it is tested on its own (wordSelect.test.ts).

/** The ids with `id` ticked, or unticked when it was ticked. */
export function toggle(selected: ReadonlySet<number>, id: number): Set<number> {
  const next = new Set(selected)
  if (!next.delete(id)) next.add(id)
  return next
}

/** Are all of `shown` ticked? (Nothing shown is not "all".) */
export const allTicked = (shown: readonly number[], selected: ReadonlySet<number>): boolean => shown.length > 0 && shown.every((id) => selected.has(id))

/** The shown words all ticked, or, when they already were, all unticked: the words ticked before that are not shown (the search changed) stay as they were. */
export function toggleShown(shown: readonly number[], selected: ReadonlySet<number>): Set<number> {
  const next = new Set(selected)
  if (allTicked(shown, selected)) for (const id of shown) next.delete(id)
  else for (const id of shown) next.add(id)
  return next
}
