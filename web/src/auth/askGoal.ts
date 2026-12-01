// A guest is never asked why they learn English: it is asked once, right after they make an account (their progress is kept, so they are not
// "new", and the sign-up form reloads the page, so the wish to ask is carried over in sessionStorage).
const KEY = 'parlavo.askGoal'

/** Remember to ask the goal after the reload, when the learner has none yet. */
export function markAskGoal(goal: string): void {
  if (goal.trim()) return
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    /* storage blocked: the question is simply not asked */
  }
}

/** Whether to ask now; asking once only. */
export function takeAskGoal(): boolean {
  try {
    const yes = sessionStorage.getItem(KEY) === '1'
    sessionStorage.removeItem(KEY)
    return yes
  } catch {
    return false
  }
}
