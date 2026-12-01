import { buddyName } from '../buddyState.ts'
// The teacher's next line when the server's answer is not available (no connection, or the demo without the API): the same
// scripted teacher as api/app/services/chatbot.py `scripted`. Pure, so it is tested (chatReply.test.ts).
import type { ChatMsg, Scenario } from '../types'

/** What the teacher says in a scenario that has no lines of its own. */
export const GENERIC_REPLIES = ['Interesting! Tell me a little more.', 'I see. Can you give me an example?', 'Good. And how do you feel about that?', 'Nice. What would you say next?', "Great job today! Let's wrap up when you're ready."]

export function scriptedReply(scenario: Pick<Scenario, 'replies'>, messages: Pick<ChatMsg, 'who' | 'text'>[]): string {
  const mine = messages.filter((m) => m.who === 'me').map((m) => m.text)
  const last = (mine[mine.length - 1] ?? '').toLowerCase()
  const lines = scenario.replies?.length ? scenario.replies : GENERIC_REPLIES
  const next = lines[Math.min(Math.max(mine.length - 1, 0), lines.length - 1)]
  if (/\b(thank you|thanks|cheers)\b/.test(last)) return `You're welcome! ${next}`
  if (/\bhow are you\b|\bhow's it going\b/.test(last)) return `I'm doing well, thank you for asking! ${next}`
  if (/^\W*(hi|hello|hey)\b/.test(last) && mine.length === 1) return `Hello! Nice to meet you. ${next}`
  if (!/[a-z]/.test(last)) return 'Sorry, I did not catch that. Could you say it again in English?'
  return next
}

/** The assistant (the round chat button) without the server: it can only greet and say what it will be able to do. */
export function scriptedAssistant(text: string): string {
  const low = text.toLowerCase()
  if (/\b(thank you|thanks)\b/.test(low)) return "You're welcome! Ask me anything about English."
  if (/\bhow are you\b/.test(low)) return "I'm doing well, thank you! How is your English practice going today?"
  if (/^\W*(hi|hello|hey)\b/.test(low)) return `Hello! I'm ${buddyName()}. What would you like to know about English today?`
  return 'I can chat a little here. Connect to the server and I can also explain words and answer grammar questions.'
}
