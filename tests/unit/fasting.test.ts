import { beforeEach, describe, expect, it } from 'vitest'
import { autoFasts, breaksFast, clock, dayIn, lastMeal, reachedGoal, type FastsAnswer, type Meal } from '@/lib/fasting'
import { enqueue, entryPreview, overlay, queueable, setOutboxUser, type Op } from '@/lib/client/outbox'

const ms = (s: string) => Date.parse(s + ':00Z')
const day = dayIn('UTC')
const ate = (s: string): Meal => ({ date: s.slice(0, 10), at: ms(s) })
const sometime = (date: string): Meal => ({ date, at: null })
const run = (meals: Meal[], now: string) => autoFasts(meals, ms(now), day(ms(now))).map((g) => [new Date(g.start).toISOString().slice(5, 16), g.end && new Date(g.end).toISOString().slice(5, 16)])

describe('automatic fasts', () => {
  it('a gap of 8 hours or more counts, the last one is running, a new food ends it', () => {
    const m = [ate('2026-12-20T12:00'), ate('2026-12-20T19:42')]
    expect(run(m, '2026-12-21T03:41')).toEqual([])
    expect(run(m, '2026-12-21T03:42')).toEqual([['12-20T19:42', null]])
    expect(run([...m, ate('2026-12-21T12:00')], '2026-12-21T13:00')).toEqual([['12-20T19:42', '12-21T12:00']])
  })
  it('nothing beyond 36 hours: nobody logged, that is no fast', () => {
    const m = [ate('2026-12-18T19:00')]
    expect(run(m, '2026-12-20T07:00')).toHaveLength(1)
    expect(run(m, '2026-12-20T07:01')).toEqual([])
    expect(run([...m, ate('2026-12-20T09:00')], '2026-12-20T10:00')).toEqual([])
    expect(run([], '2026-12-20T10:00')).toEqual([])
  })
  it('food logged for another day has no known time, so the gaps on that day are left out', () => {
    const m = [ate('2026-12-19T13:00'), ate('2026-12-20T09:00'), ate('2026-12-20T19:00')]
    expect(run(m, '2026-12-21T08:00')).toEqual([['12-19T13:00', '12-20T09:00'], ['12-20T09:00', '12-20T19:00'], ['12-20T19:00', null]])
    // the dinner of the 19th, added the day after
    expect(run([...m, sometime('2026-12-19')], '2026-12-21T08:00')).toEqual([['12-20T09:00', '12-20T19:00'], ['12-20T19:00', null]])
    // tomorrow's plan says nothing, today's planned lunch may have been eaten
    expect(run([...m, sometime('2026-12-22')], '2026-12-21T08:00')).toHaveLength(3)
    expect(run([...m, sometime('2026-12-21')], '2026-12-21T08:00')).toHaveLength(2)
  })
  it('the last meal, unless something on or after that day has no known time', () => {
    const m = [ate('2026-12-20T12:00'), ate('2026-12-20T19:42')]
    const at = (x: Meal[]) => lastMeal(x, ms('2026-12-21T07:00'), '2026-12-21')
    expect(at(m)).toBe(ms('2026-12-20T19:42'))
    expect(at([...m, sometime('2026-12-19')])).toBe(ms('2026-12-20T19:42'))
    expect(at([...m, sometime('2026-12-20')])).toBeNull()
    expect(at([])).toBeNull()
  })
  it('water, black coffee and diet soda do not break a fast, juice and food do', () => {
    expect(breaksFast(0, true)).toBe(false)
    expect(breaksFast(3.5, true)).toBe(false)
    expect(breaksFast(90, true)).toBe(true)
    expect(breaksFast(null, true)).toBe(false)
    expect(breaksFast(null, false)).toBe(true)
    expect(breaksFast(0, false)).toBe(false)
    expect(breaksFast(4, false)).toBe(true)
  })
  it('the local day follows time zone and day start', () => {
    expect(dayIn('Europe/Zurich')(ms('2026-12-20T23:30'))).toBe('2026-12-21')
    expect(dayIn('Europe/Zurich', 4)(ms('2026-12-20T23:30'))).toBe('2026-12-20')
    expect(dayIn('America/New_York')(ms('2026-12-21T02:00'))).toBe('2026-12-20')
  })
  it('lengths and goals', () => {
    expect(clock(16.5)).toBe('16:30')
    expect(clock(5 + 59 / 60)).toBe('5:59')
    expect(reachedGoal({ startedAt: '2026-12-20T00:00:00Z', endedAt: '2026-12-20T16:00:00Z', goalHours: 16 })).toBe(true)
    expect(reachedGoal({ startedAt: '2026-12-20T00:00:00Z', endedAt: '2026-12-20T15:59:00Z', goalHours: 16 })).toBe(false)
    expect(reachedGoal({ startedAt: '2026-12-20T00:00:00Z', endedAt: '2026-12-22T16:00:00Z', goalHours: null })).toBe(false)
  })
})

describe('fasting without a connection', () => {
  const P = '/api/v1/fasts?tz=UTC'
  const empty: FastsAnswer = { running: null, items: [], next: null, summary: null, lastMealAt: null, ateAt: null }
  const op = (o: Partial<Op>): Op => ({ id: crypto.randomUUID(), method: 'POST', path: '/api/v1/fasts', at: Date.now(), ...o })
  let n = 0
  beforeEach(() => setOutboxUser(`fast${++n}`))

  it('start and end wait in the outbox, edits and deletes do not', () => {
    expect(queueable('POST', '/api/v1/fasts')).toBe(true)
    expect(queueable('POST', '/api/v1/fasts/end?tz=UTC')).toBe(true)
    expect(queueable('PATCH', '/api/v1/fasts/x?tz=UTC')).toBe(false)
    expect(queueable('DELETE', '/api/v1/fasts/x?tz=UTC')).toBe(false)
  })
  it('shows a start and an end before they are sent', () => {
    enqueue(op({ preview: { kind: 'fast-start', startedAt: '2026-12-20T19:00:00.000Z', endedAt: null, goalHours: 16 } }))
    const a = overlay(P, empty) as FastsAnswer
    expect(a.running).toMatchObject({ startedAt: '2026-12-20T19:00:00.000Z', goalHours: 16 })
    expect(a.running!.id).toMatch(/^pending:/)
    enqueue(op({ path: '/api/v1/fasts/end?tz=UTC', preview: { kind: 'fast-end', endedAt: '2026-12-21T11:00:00.000Z' } }))
    const b = overlay(P, empty) as FastsAnswer
    expect(b.running).toBeNull()
    expect(b.items[0]).toMatchObject({ startedAt: '2026-12-20T19:00:00.000Z', endedAt: '2026-12-21T11:00:00.000Z' })
    // further pages stay as they are
    expect(overlay(P + '&before=2026-12-01T00%3A00%3A00Z', empty)).toBe(empty)
  })
  it('food logged offline ends an automatic fast, water does not', () => {
    const auto: FastsAnswer = { ...empty, running: { id: 'auto-1766258520000', startedAt: '2026-12-20T19:42:00.000Z', endedAt: null, goalHours: 16, note: null, auto: true } }
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const log = (energy: number, mealSlot: string) => {
      const body = { date: today, mealSlot, amount: 1, unit: 'serving', custom: { name: 'X', nutrients: { energy } } }
      enqueue(op({ path: '/api/v1/diary/entries', body, preview: entryPreview(body) }))
    }
    log(0, 'drinks')
    expect((overlay(P, auto) as FastsAnswer).running).not.toBeNull()
    log(300, 'lunch')
    const v = overlay(P, auto) as FastsAnswer
    expect(v.running).toBeNull()
    expect(v.items).toHaveLength(1)
  })
})
