// The week so far against the target, from its first day to yesterday: "640 kcal under" means room for a bigger
// Saturday without losing the week. Only fully logged days count, and at least two of them.
import { startOfWeek, type WeekStart } from './week'

export interface BalanceDay {
  date: string
  logged: boolean
  incomplete: boolean
  energy?: number
  target?: number | null
}

export function weekBalance(days: BalanceDay[], today: string, start: WeekStart = 1): { kcal: number; days: number } | null {
  const from = startOfWeek(today, start)
  const done = days.filter((d) => d.date >= from && d.date < today && d.logged && !d.incomplete && d.target && d.energy !== undefined && d.energy >= 800)
  if (done.length < 2) return null
  return { kcal: Math.round(done.reduce((a, d) => a + (d.energy! - d.target!), 0)), days: done.length }
}
