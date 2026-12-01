// The greeting on the home page follows the hour: morning from 5, afternoon from 12, evening from 18, and a late-night one from 22 to
// 4 (it used to say "Good morning" at midnight). Pure, so it is tested (greeting.test.ts).

export type GreetKey = 'greet.morning' | 'greet.afternoon' | 'greet.evening' | 'greet.night'

/** Which greeting to use at this hour (0 to 23). */
export function greetKey(hour: number): GreetKey {
  if (hour >= 5 && hour < 12) return 'greet.morning'
  if (hour >= 12 && hour < 18) return 'greet.afternoon'
  if (hour >= 18 && hour < 22) return 'greet.evening'
  return 'greet.night'
}
