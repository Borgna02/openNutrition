import type { T } from '@/i18n'

/** What the weekly check-in still waits for, in one sentence. `waitDays` is absent on an older server. */
export function missingText(m: { completeDays: number; weighIns: number; waitDays?: number } | null, t: T): string {
  if (m && !m.completeDays && !m.weighIns && m.waitDays) return t('checkin.missingWait', { n: m.waitDays })
  return t('checkin.missing', { days: m?.completeDays ?? 0, weighIns: m?.weighIns ?? 0 })
}
