// The learning path in the offline demo, and what the path screen needs to offer. The API does the same with the same rules
// (api/app/services/path.py): one stage per CEFR level, weeks from the points a level needs.
import { LEVELS, type LearningPath, type Level, type PathTask, type Scenario } from '../types.ts'

export const MINUTE_CHOICES = [10, 15, 20, 30, 45, 60] as const
export const POINTS_TO_LEVEL_UP = 100
const MAX_WEEKS = 26
const PER_STAGE = 4

/** The levels above `level` a learner can aim for. */
export function targetsAbove(level: Level): Level[] {
  return LEVELS.slice(LEVELS.indexOf(level) + 1)
}

/** Weeks each level from `level` up to (not including) `target` takes, for `minutes` a day: half the time goes to conversations of about eight
 *  minutes, each adding a few points (from a score of about 70), and a level needs 100 points. */
export function weeksFor(level: Level, points: number, target: Level, minutes: number, pointsPerSession = 4): { level: Level; weeks: number }[] {
  const perWeek = Math.max(1, Math.round((minutes * 7 * 0.5) / 8)) * pointsPerSession
  const from = LEVELS.indexOf(level)
  return LEVELS.slice(from, LEVELS.indexOf(target)).map((lv, i) => ({ level: lv, weeks: Math.max(1, Math.min(MAX_WEEKS, Math.ceil((POINTS_TO_LEVEL_UP - (i === 0 ? points : 0)) / perWeek))) }))
}

const STAGE_TEXT: Record<Level, [string, string, string[]]> = {
  A1: ['First steps', 'Say who you are and handle the simplest everyday situations.', ['Learn the 500 most common words first.', 'Say each new word aloud.', 'Do one short conversation every day.']],
  A2: ['Everyday English', 'Cope with shops, travel and short chats about your day.', ['Review your words every day.', 'Turn on corrections and re-read them.', 'Practise th and final consonants.']],
  B1: ['Talking with confidence', 'Keep a conversation going and say what you think.', ['Answer in two or three sentences.', 'Read one short article a week.', 'Record yourself and compare.']],
  B2: ['Fluent and precise', 'Explain, argue and negotiate with fewer pauses.', ['Use linking words on purpose.', 'Aim for the exact word.', 'Read longer articles.']],
  C1: ['Natural and flexible', 'Sound natural at work and handle abstract topics.', ['Practise tone and tact.', 'Learn phrases, not single words.', 'Debate topics you have a view on.']],
  C2: ['Mastery', 'Fine shades of meaning, humour and register.', ['Read widely.', 'Teach a concept back.', 'Polish stress and rhythm.']],
}

/** A plan from templates, for the demo with no server. */
export function offlinePath(level: Level, percent: number, target: Level, minutes: number, scenarios: Scenario[], done: Set<string>, dueWords: number): LearningPath {
  const rows = weeksFor(level, percent, target, minutes)
  const stages = rows.map((r) => {
    const [title, focus, tips] = STAGE_TEXT[r.level]
    const mine = scenarios.filter((s) => s.level === r.level).slice(0, PER_STAGE)
    const i = LEVELS.indexOf(r.level)
    const cur = LEVELS.indexOf(level)
    return { level: r.level, title, focus, tips, weeks: r.weeks, state: (i < cur ? 'done' : i === cur ? 'current' : 'upcoming') as 'done' | 'current' | 'upcoming', percent: i === cur ? percent : i < cur ? 100 : 0, scenarios: mine.map((s) => ({ id: s.id, title: s.title, done: done.has(s.id) })) }
  })
  const weeks = stages.reduce((n, s) => n + s.weeks, 0)
  const next = stages.flatMap((s) => s.scenarios).find((s) => !s.done) ?? stages[0]?.scenarios[0]
  const today: PathTask[] = []
  if (dueWords > 0) today.push({ kind: 'review', count: Math.min(15, dueWords), target: Math.min(15, dueWords), minutes: Math.max(2, Math.ceil(Math.min(15, dueWords) * 0.4)), done: false })
  if (next) today.push({ kind: 'speak', scenario_id: next.id, title: next.title, minutes: scenarios.find((s) => s.id === next.id)?.minutes ?? 8, done: false })
  today.push({ kind: 'pronounce', target: 'think', minutes: 3, done: false })
  today.push({ kind: 'read', minutes: 5, done: null })
  let used = 0
  const picked = today.filter((t, i) => (i < 2 || used + t.minutes <= minutes ? ((used += t.minutes), true) : false))
  return {
    target_level: target,
    start_level: level,
    minutes,
    source: 'rules',
    summary: `You are at ${level} and want ${target}. At ${minutes} minutes a day that is about ${weeks} weeks, in ${stages.length} stage(s). Each day mixes word review, a conversation, and pronunciation practice.`,
    coach_note: 'Little every day beats a lot once a week. Keep the streak.',
    weeks,
    stages,
    reached: LEVELS.indexOf(level) >= LEVELS.indexOf(target),
    updated_at: new Date().toISOString(),
    today: picked,
  }
}
