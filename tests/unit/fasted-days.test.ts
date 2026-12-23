import { describe, expect, it } from 'vitest'
import { dayIn, fastedDays } from '@/lib/fasting'

const day = dayIn('Europe/Zurich')
const fast = (start: string, end: string, goalHours: number | null = 24) => ({ start: Date.parse(start), end: Date.parse(end), goalHours })
const days = (...f: ReturnType<typeof fast>[]) => [...fastedDays(f, day)].sort()

describe('fastedDays', () => {
  it('dinner to dinner explains the second day only', () => expect(days(fast('2026-12-01T19:00+01:00', '2026-12-02T19:00+01:00'))).toEqual(['2026-12-02']))
  it('36 hours explain the whole day in the middle', () => expect(days(fast('2026-12-01T20:00+01:00', '2026-12-03T08:00+01:00', 36))).toEqual(['2026-12-02']))
  it('a minute short of 24 hours still counts, 20 hours do not', () => {
    expect(days(fast('2026-12-01T19:00+01:00', '2026-12-02T18:59+01:00'))).toEqual(['2026-12-02'])
    expect(days(fast('2026-12-01T19:00+01:00', '2026-12-02T15:00+01:00', 20))).toEqual([])
  })
  it('a fast somebody forgot to end explains nothing, a planned long one does', () => {
    expect(days(fast('2026-12-01T20:00+01:00', '2026-12-05T20:00+01:00', 16))).toEqual([])
    expect(days(fast('2026-12-01T20:00+01:00', '2026-12-04T20:00+01:00', 72))).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
  })
})
