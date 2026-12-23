// The rules of the fasting timer that server and app share: goals, lengths, and the automatic mode.
//
// Automatic mode never stores anything. The fasts are worked out from the diary each time they are
// asked for, so an entry that is deleted, moved or added later simply gives a different answer and
// nothing wrong stays behind. The diary has no "eaten at", only when an entry was logged. That is taken
// as the meal's time when it was logged on the day it belongs to. An entry for another day (planned
// ahead, added the day after, imported) was eaten at a time nobody knows, so a gap that touches its
// day is left out: rather no fast than an invented one.

export const HOUR = 3_600_000
export const GOAL_PRESETS = [12, 14, 16, 18, 20, 24] as const
export const GOAL_MIN = 1
export const GOAL_MAX = 168
/** automatic mode: shorter gaps are just the time between two meals */
export const AUTO_MIN_H = 8
/** automatic mode: a longer gap is far more likely a day nobody logged */
export const AUTO_MAX_H = 36
/** a running fast can be started this long ago */
export const START_BACK_DAYS = 7
/** a drink below this is black coffee, tea or a diet soda, and neither ends nor starts a fast */
export const DRINK_KCAL = 10

export interface Fast {
  /** `auto-<start in ms>` for one worked out from the diary, `pending:...` while offline */
  id: string
  startedAt: string
  endedAt: string | null
  /** null = no goal, open end */
  goalHours: number | null
  note: string | null
  auto: boolean
}

export interface FastsAnswer {
  running: Fast | null
  /** finished ones, newest first */
  items: Fast[]
  /** pass as `before` for the next page */
  next: string | null
  /** the last seven finished fasts, in hours */
  summary: { count: number; avgHours: number; longestHours: number } | null
  /** when food was last logged, if that is known and no fast covers it yet */
  lastMealAt: string | null
  /** food logged while the running fast (started by hand) was going */
  ateAt: string | null
}

export const hoursBetween = (from: string | number, to: string | number) => (new Date(to).getTime() - new Date(from).getTime()) / HOUR

/** 16.5 hours as "16:30" */
export function clock(hours: number): string {
  const min = Math.max(0, Math.floor(hours * 60 + 1e-6))
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
}

export const reachedGoal = (f: Pick<Fast, 'startedAt' | 'endedAt' | 'goalHours'>) => f.goalHours !== null && f.endedAt !== null && hoursBetween(f.startedAt, f.endedAt) >= f.goalHours

/** Does this end a fast? Energy that is unknown counts for food and does not for a drink. */
export function breaksFast(energy: number | null | undefined, drink: boolean): boolean {
  if (energy === null || energy === undefined) return !drink
  return drink ? energy >= DRINK_KCAL : energy > 0
}

export interface Meal {
  /** the day it was logged for */
  date: string
  /** when it was logged, or null when that says nothing about when it was eaten */
  at: number | null
}

/** The days nobody can place in time, between two dates (both included). */
const unclear = (unknown: string[], from: string, to: string) => unknown.some((d) => d >= from && d <= to)

/**
 * The gaps of 8 to 36 hours between two logged foods, oldest first; the last one has no end while it
 * is still going. `today` is the person's date at `now`; planned days after it are ignored.
 */
export function autoFasts(meals: Meal[], now: number, today: string): { start: number; end: number | null }[] {
  const past = meals.filter((m) => m.date <= today)
  const unknown = [...new Set(past.filter((m) => m.at === null).map((m) => m.date))]
  const known = past.filter((m): m is Meal & { at: number } => m.at !== null && m.at <= now).sort((a, b) => a.at - b.at)
  const out: { start: number; end: number | null }[] = []
  known.forEach((m, i) => {
    const next = known[i + 1]
    const h = ((next?.at ?? now) - m.at) / HOUR
    if (h < AUTO_MIN_H || h > AUTO_MAX_H || unclear(unknown, m.date, next?.date ?? today)) return
    out.push({ start: m.at, end: next ? next.at : null })
  })
  return out
}

/** When food was last logged, or null when a later or same-day entry has no known time. */
export function lastMeal(meals: Meal[], now: number, today: string): number | null {
  const past = meals.filter((m) => m.date <= today)
  let last: (Meal & { at: number }) | null = null
  for (const m of past) if (m.at !== null && m.at <= now && (!last || m.at > last.at)) last = m as Meal & { at: number }
  if (!last || unclear(past.filter((m) => m.at === null).map((m) => m.date), last.date, today)) return null
  return last.at
}

/** The date of a moment in a time zone, with the hour the person's day starts at. */
export function dayIn(tz: string, dayStartHour = 0): (at: number) => string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
  return (at) => {
    const p = f.formatToParts(at - dayStartHour * HOUR)
    const get = (type: string) => p.find((x) => x.type === type)?.value ?? '0'
    return `${get('year')}-${get('month')}-${get('day')}`
  }
}

/** From this length on a fast explains a day with little or no food (a minute short still counts). */
const LONG_FAST = 24

/**
 * The days a long recorded fast took most of: at least 12 of their hours. What the diary says for
 * them is all there was, even nothing. Far longer than its goal, a fast was probably never ended by
 * hand in time, so it explains nothing.
 */
export function fastedDays(fasts: { start: number; end: number; goalHours: number | null }[], day: (at: number) => string): Set<string> {
  const out = new Set<string>()
  for (const f of fasts) {
    const hours = Math.round((f.end - f.start) / HOUR)
    if (hours < LONG_FAST || hours > Math.max(48, (f.goalHours ?? 0) + 24)) continue
    const perDay = new Map<string, number>()
    for (let i = 0; i < hours; i++) {
      const d = day(f.start + (i + 0.5) * HOUR)
      perDay.set(d, (perDay.get(d) ?? 0) + 1)
    }
    for (const [d, n] of perDay) if (n >= 12) out.add(d)
  }
  return out
}
