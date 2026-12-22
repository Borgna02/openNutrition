import { describe, expect, it } from 'vitest'
import { dayOfWeek, startOfWeek, weekOrder, weekStartOf } from '@/lib/week'

describe('first day of the week (#139)', () => {
  // 2026-12-22 is a Tuesday
  it('finds the start of the week', () => {
    expect(startOfWeek('2026-12-22')).toBe('2026-12-21')
    expect(startOfWeek('2026-12-22', 0)).toBe('2026-12-20')
    expect(startOfWeek('2026-12-22', 6)).toBe('2026-12-19')
    expect(startOfWeek('2026-12-20', 1)).toBe('2026-12-14')
    expect(startOfWeek('2026-12-20', 0)).toBe('2026-12-20')
    expect(dayOfWeek('2026-12-20', 1)).toBe(6)
  })
  it('orders the days and falls back to Monday', () => {
    expect(weekOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(weekOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(weekOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5])
    expect(weekStartOf({})).toBe(1)
    expect(weekStartOf({ weekStart: 3 })).toBe(1)
    expect(weekStartOf({ weekStart: 0 })).toBe(0)
  })
})
