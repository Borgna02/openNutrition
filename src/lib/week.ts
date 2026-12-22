// The first day of the week, as each person sets it (#139). Days are 0 = Sunday to 6 = Saturday, like
// Date.getUTCDay. Monday unless chosen otherwise.
export type WeekStart = 0 | 1 | 6
export const WEEK_STARTS: WeekStart[] = [1, 0, 6]

const DAY = 86_400_000
export const weekStartOf = (settings: { weekStart?: number | null } | null | undefined): WeekStart => {
  const v = settings?.weekStart
  return v === 0 || v === 6 ? v : 1
}

/** How many days after the first day of its week a date is: 0 to 6. */
export const dayOfWeek = (iso: string, start: WeekStart = 1) => (new Date(iso + 'T12:00:00Z').getUTCDay() - start + 7) % 7

/** The first day of the week `iso` is in. */
export const startOfWeek = (iso: string, start: WeekStart = 1) => new Date(Date.parse(iso + 'T12:00:00Z') - dayOfWeek(iso, start) * DAY).toISOString().slice(0, 10)

/** The seven weekdays in this person's order, for a row of day buttons. */
export const weekOrder = (start: WeekStart = 1) => Array.from({ length: 7 }, (_, i) => (start + i) % 7)
