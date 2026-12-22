// The fasting timer: the fasts table and its API, the automatic mode, old tabs, export and pushes.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { call, freshDb, signUp } from '../helpers'
import { diaryEntries, fasts, users } from '@/db/schema'
import { GET as list, POST as start } from '@/app/api/v1/fasts/route'
import { POST as end } from '@/app/api/v1/fasts/end/route'
import { DELETE as del, PATCH as edit } from '@/app/api/v1/fasts/[id]/route'
import { GET as me, PATCH as patchMe } from '@/app/api/v1/me/route'
import { GET as exportMe } from '@/app/api/v1/me/export/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { DELETE as delEntry } from '@/app/api/v1/diary/entries/[id]/route'
import { fastingTick } from '@/modules/push/service'
import { resetRateLimits } from '@/server/ratelimit'
import type { Fast, FastsAnswer } from '@/lib/fasting'

const NOW = Date.parse('2026-12-21T09:00:00.000Z')
const H = 3_600_000
const ago = (h: number) => new Date(NOW - h * H).toISOString()

let h: Awaited<ReturnType<typeof freshDb>>
let u: Awaited<ReturnType<typeof signUp>>
let c: { cookie: string }

beforeAll(async () => {
  h = await freshDb()
})
afterAll(() => h.close())
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  resetRateLimits()
  u = await signUp('faster')
  c = { cookie: u.cookie }
  await conf({ enabled: true, goalHours: 16 })
  return () => vi.useRealTimers()
})

const conf = (fasting: Record<string, unknown>, more = {}) => call(patchMe, 'PATCH', '/x', { ...c, body: { settings: { fasting, ...more } } })
const read = async (q = '') => (await call(list, 'GET', `/api/v1/fasts?tz=UTC${q}`, c)).json as FastsAnswer
const begin = (body: object = {}, headers = {}) => call(start, 'POST', '/api/v1/fasts', { ...c, body, headers })
const stop = (body: object = {}, headers = {}) => call(end, 'POST', '/api/v1/fasts/end?tz=UTC', { ...c, body, headers })
const change = (id: string, body: object) => call(edit, 'PATCH', `/api/v1/fasts/${id}?tz=UTC`, { ...c, params: { id }, body })
const remove = (id: string) => call(del, 'DELETE', `/api/v1/fasts/${id}?tz=UTC`, { ...c, params: { id } })
const rows = () => h.db.select().from(fasts).where(eq(fasts.userId, u.id)).orderBy(fasts.startedAt)
/** food logged `h` hours ago, on the day that was then (or another `date`) */
async function ate(hours: number, o: { energy?: number; slot?: string; date?: string } = {}) {
  const at = new Date(NOW - hours * H)
  const r = await call(addEntry, 'POST', '/x', { ...c, body: { date: o.date ?? at.toISOString().slice(0, 10), mealSlot: o.slot ?? 'lunch', amount: 1, unit: 'serving', custom: { name: 'Food', nutrients: { energy: o.energy ?? 500 } } } })
  expect(r.status).toBe(201)
  await h.db.update(diaryEntries).set({ createdAt: at }).where(eq(diaryEntries.id, r.json.entry.id))
  return r.json.entry.id as string
}

describe('fasts by hand', () => {
  it('starts now, a second tap answers the same fast, and ends once', async () => {
    const [a, b] = await Promise.all([begin(), begin()])
    expect([a.status, b.status].sort()).toEqual([200, 201])
    expect(a.json.fast.id).toBe(b.json.fast.id)
    expect(a.json.fast).toMatchObject({ goalHours: 16, endedAt: null, auto: false })
    vi.setSystemTime(NOW + 5 * H)
    const e = await stop({ id: a.json.fast.id })
    expect(e.json.fast.endedAt).toBe(new Date(NOW + 5 * H).toISOString())
    vi.setSystemTime(NOW + 5 * H + 1000)
    expect((await stop({ id: a.json.fast.id })).json.fast.endedAt).toBe(e.json.fast.endedAt)
    expect((await stop()).json.fast.endedAt).toBe(e.json.fast.endedAt)
    expect(await rows()).toHaveLength(1)
  })
  it('starts up to seven days back, never in the future, and not over another fast', async () => {
    expect((await begin({ startedAt: ago(-1) })).json.error.code).toBe('fast_future')
    expect((await begin({ startedAt: ago(8 * 24) })).json.error.code).toBe('fast_too_old')
    expect((await begin({ startedAt: 'yesterday' })).status).toBe(400)
    expect((await begin({ startedAt: ago(50), endedAt: ago(30) })).status).toBe(201)
    // the same one again (a double tap on Save)
    expect((await begin({ startedAt: ago(50), endedAt: ago(30) })).status).toBe(200)
    expect((await begin({ startedAt: ago(40) })).json.error.code).toBe('fast_overlap')
    expect((await begin({ startedAt: ago(60), endedAt: ago(49) })).json.error.code).toBe('fast_overlap')
    expect((await begin({ startedAt: ago(20), endedAt: ago(20) })).json.error.code).toBe('fast_order')
    // right after it is fine, and a past one from long ago too
    expect((await begin({ startedAt: ago(30) })).status).toBe(201)
    expect((await begin({ startedAt: ago(1000), endedAt: ago(980), goalHours: null, note: ' hello ' })).json.fast).toMatchObject({ goalHours: null, note: 'hello' })
    expect((await stop({ endedAt: ago(30) })).json.error.code).toBe('fast_order')
    expect((await stop({ endedAt: ago(12) })).json.fast.endedAt).toBe(ago(12))
  })
  it('edits, reopens and deletes only your own', async () => {
    const a = (await begin({ startedAt: ago(40), endedAt: ago(24) })).json.fast as Fast
    const b = (await begin({ startedAt: ago(20), endedAt: ago(4) })).json.fast as Fast
    expect((await change(a.id, { endedAt: ago(19) })).json.error.code).toBe('fast_overlap')
    expect((await change(a.id, { endedAt: ago(22), note: 'long day', goalHours: 18 })).json.fast).toMatchObject({ endedAt: ago(22), note: 'long day', goalHours: 18 })
    expect((await change(b.id, { endedAt: null })).json.fast.endedAt).toBeNull()
    expect((await change(a.id, { endedAt: null })).json.error.code).toBe('fast_overlap')
    expect((await change(a.id, { goalHours: 0.5 })).status).toBe(400)
    expect((await change(a.id, { goalHours: 169 })).status).toBe(400)
    const mine = c
    c = { cookie: (await signUp('other')).cookie }
    expect((await change(a.id, { note: 'x' })).status).toBe(404)
    expect((await remove(a.id)).status).toBe(404)
    expect((await stop({ id: a.id })).status).toBe(404)
    c = mine
    expect((await remove(a.id)).status).toBe(200)
    expect((await remove(a.id)).status).toBe(404)
    expect((await remove('nope')).status).toBe(404)
    expect((await rows()).map((r) => r.id)).toEqual([b.id])
  })
  it('pages newest first, with a summary of the last seven', async () => {
    for (let i = 1; i <= 9; i++) await begin({ startedAt: ago(i * 24), endedAt: ago(i * 24 - 10 - i) })
    const p1 = await read('&limit=4')
    expect(p1.items.map((f) => f.startedAt)).toEqual([1, 2, 3, 4].map((i) => ago(i * 24)))
    expect(p1.summary).toEqual({ count: 7, avgHours: 14, longestHours: 17 })
    const p2 = await read(`&limit=4&before=${p1.next}`)
    const p3 = await read(`&limit=4&before=${p2.next}`)
    expect([...p2.items, ...p3.items].map((f) => f.startedAt)).toEqual([5, 6, 7, 8, 9].map((i) => ago(i * 24)))
    expect(p3.next).toBeNull()
  })
  it('a start and an end that waited offline count from when they were tapped', async () => {
    await begin({}, { 'x-outbox-age': String(20 * H), 'idempotency-key': 'k1' })
    await stop({}, { 'x-outbox-age': String(3 * H), 'idempotency-key': 'k2' })
    expect((await read()).items[0]).toMatchObject({ startedAt: ago(20), endedAt: ago(3) })
    // a header that makes no sense is now
    expect((await begin({}, { 'x-outbox-age': '-5' })).json.fast.startedAt).toBe(ago(0))
  })
  it('offers the last meal, and the food logged during a fast as its end', async () => {
    await ate(14)
    await ate(2, { energy: 2, slot: 'drinks' })
    expect((await read()).lastMealAt).toBe(ago(14))
    await begin({ startedAt: ago(14) })
    expect((await read()).ateAt).toBeNull()
    await ate(1)
    expect((await read()).ateAt).toBe(ago(1))
    await stop({ endedAt: ago(1) })
    // dinner added the next day: nobody knows when it was
    await ate(0, { date: ago(24).slice(0, 10) })
    expect((await read()).lastMealAt).toBe(ago(1))
    await ate(0, { date: ago(0).slice(0, 10) })
    expect((await read()).lastMealAt).toBe(ago(0))
  })
  it('a new goal in the settings reaches the running fast, "no goal" included', async () => {
    await begin()
    await conf({ enabled: true, goalHours: 20 })
    expect((await read()).running!.goalHours).toBe(20)
    await conf({ enabled: true, goalHours: null })
    expect((await read()).running!.goalHours).toBeNull()
    expect((await conf({ enabled: true, goalHours: 200 })).status).toBe(400)
  })
})

describe('automatic fasts', () => {
  beforeEach(() => conf({ enabled: true, auto: true }))

  it('off by default; on, the gap runs without a tap and food ends it', async () => {
    await conf({ enabled: true, auto: false })
    await ate(38)
    await ate(13)
    expect((await read()).running).toBeNull()
    await conf({ enabled: true, auto: true })
    const a = await read()
    expect(a.running).toMatchObject({ auto: true, startedAt: ago(13), endedAt: null, goalHours: 16 })
    expect(a.items.map((f) => [f.startedAt, f.endedAt])).toEqual([[ago(38), ago(13)]])
    const lunch = await ate(0)
    const b = await read()
    expect(b.running).toBeNull()
    expect(b.items.map((f) => f.startedAt)).toEqual([ago(13), ago(38)])
    // logged by mistake: deleting it brings the running fast back, nothing is left behind
    await call(delEntry, 'DELETE', '/x', { ...c, params: { id: lunch } })
    expect((await read()).running?.startedAt).toBe(ago(13))
    expect(await rows()).toHaveLength(0)
  })
  it('invents nothing for days nobody logged', async () => {
    await ate(200)
    await ate(37)
    const a = await read()
    expect(a.running).toBeNull()
    expect(a.items).toEqual([])
  })
  it('ending, editing or deleting one makes it stick', async () => {
    await ate(36)
    await ate(13)
    const a = await read()
    const e = await stop({ id: a.running!.id })
    expect(e.json.fast).toMatchObject({ auto: false, startedAt: ago(13), endedAt: ago(0) })
    expect((await stop({ id: a.running!.id })).json.fast.id).toBe(e.json.fast.id)
    expect((await read()).running).toBeNull()
    // deleted by hand it does not come back as an automatic one
    await remove(e.json.fast.id)
    expect((await read()).running).toBeNull()
    const old = a.items[0]
    expect((await change(old.id, { startedAt: ago(30) })).json.fast).toMatchObject({ auto: false, startedAt: ago(30), endedAt: ago(13) })
    expect((await read()).items.map((f) => f.startedAt)).toEqual([ago(30)])
    expect((await remove(old.id)).status).toBe(404)
    // an old tab that saves its settings does not bring the removed ones back
    await conf({ enabled: true, goalHours: 16 })
    expect((await read()).items).toHaveLength(1)
  })
  it('a removed one can be undone', async () => {
    await ate(30)
    await ate(13)
    const f = (await read()).items[0]
    await remove(f.id)
    expect((await read()).items).toHaveLength(0)
    await begin({ startedAt: f.startedAt, endedAt: f.endedAt, goalHours: f.goalHours, note: f.note })
    expect((await read()).items.map((x) => x.startedAt)).toEqual([f.startedAt])
  })
  it('a fast by hand over the same hours counts once', async () => {
    await ate(13)
    await begin({ startedAt: ago(12.5) })
    expect((await read()).running).toMatchObject({ auto: false, startedAt: ago(12.5) })
    await stop({ endedAt: ago(1) })
    const a = await read()
    expect(a.running).toBeNull()
    expect(a.items).toHaveLength(1)
  })
  it('an end tapped offline still finds the fast after food was logged behind it', async () => {
    await ate(13)
    const id = (await read()).running!.id
    await ate(1)
    const r = await stop({ id }, { 'x-outbox-age': String(2 * H) })
    expect(r.json.fast).toMatchObject({ startedAt: ago(13), endedAt: ago(2) })
  })
  it('the day of a late meal goes by the time zone of the device', async () => {
    // 21:30 in New York on the 20th is already the 21st in UTC
    await ate(6.5 + 0, { date: '2026-12-20' })
    const at = new Date('2026-12-21T00:30:00Z')
    await h.db.update(diaryEntries).set({ createdAt: at }).where(eq(diaryEntries.userId, u.id))
    const q = async (tz: string) => (await call(list, 'GET', `/x?tz=${tz}`, c)).json as FastsAnswer
    expect((await q('America/New_York')).running?.startedAt).toBe(at.toISOString())
    expect((await q('UTC')).running).toBeNull()
    expect((await q('Not/AZone')).running).toBeNull()
  })
  it('pages through a long diary with the ones by hand in between', async () => {
    for (let i = 1; i <= 100; i++) for (const x of [0, 6]) await ate(i * 24 - x)
    await begin({ startedAt: ago(50 * 24 - 7), endedAt: ago(49 * 24 + 1) })
    const seen: Fast[] = []
    let q = '&limit=30'
    for (;;) {
      const p = await read(q)
      seen.push(...p.items)
      if (!p.next) break
      q = `&limit=30&before=${p.next}`
    }
    expect(seen).toHaveLength(99)
    expect(new Set(seen.map((f) => f.startedAt)).size).toBe(99)
    expect(seen.filter((f) => !f.auto)).toHaveLength(1)
  })
})

describe('a tab from before the fasts table', () => {
  const old = (o: object) => conf({ enabled: true, goalHours: 16, startedAt: null, past: [], ...o })

  it('its start and end land in the table, and its own answer shows them', async () => {
    const s = await old({ startedAt: ago(0) })
    expect(s.json.user.settings.fasting).toMatchObject({ startedAt: ago(0), past: [] })
    expect((await read()).running?.startedAt).toBe(ago(0))
    // it changes the goal with its whole copy: nothing doubles
    await old({ goalHours: 18, startedAt: ago(0) })
    expect(await rows()).toHaveLength(1)
    vi.setSystemTime(NOW + 5 * H)
    const e = await old({ past: [{ start: ago(0), end: ago(-5) }] })
    expect(e.json.user.settings.fasting.past).toEqual([{ start: ago(0), end: ago(-5) }])
    const r = await rows()
    expect(r).toHaveLength(1)
    expect(r[0].endedAt?.toISOString()).toBe(ago(-5))
    // nothing of it is kept in the settings
    const [row] = await h.db.select({ s: users.settings }).from(users).where(eq(users.id, u.id))
    expect(row.s.fasting).not.toHaveProperty('startedAt')
    expect(row.s.fasting).not.toHaveProperty('past')
    expect((await call(me, 'GET', '/x', c)).json.user.settings.fasting).toEqual({ enabled: true, goalHours: 16 })
  })
  it('its stale copy never brings back or ends anything', async () => {
    const a = (await begin({ startedAt: ago(5) })).json.fast as Fast
    // it still believes nothing runs, or that an old one does
    await old({})
    expect((await read()).running?.id).toBe(a.id)
    await remove(a.id)
    await old({ startedAt: ago(5), past: [{ start: ago(40), end: ago(24) }] })
    expect(await rows()).toHaveLength(0)
    await begin({ startedAt: ago(0.5), endedAt: ago(0.2) })
    await old({ startedAt: ago(0.5) })
    expect((await read()).running).toBeNull()
    expect(await rows()).toHaveLength(1)
  })
})

describe('export, deletion and the push', () => {
  it('the export has the fasts, deleting the account removes them', async () => {
    await begin({ startedAt: ago(40), endedAt: ago(24), note: 'flight' })
    const x = await call(exportMe, 'GET', '/x', c)
    expect(x.json.fasts).toHaveLength(1)
    expect(x.json.fasts[0]).toMatchObject({ startedAt: ago(40), endedAt: ago(24), goalHours: 16, note: 'flight' })
    expect(x.json.fasts[0]).not.toHaveProperty('userId')
    await h.db.delete(users).where(eq(users.id, u.id))
    expect(await rows()).toHaveLength(0)
  })
  it('claims one push per fast and goal, by hand and automatic, none without a goal', async () => {
    const { idempotencyKeys } = await import('@/db/schema')
    const claims = async () => (await h.db.select({ key: idempotencyKeys.key }).from(idempotencyKeys).where(and(eq(idempotencyKeys.userId, u.id)))).map((k) => k.key).filter((k) => k.startsWith('push:fast'))
    const a = (await begin({ startedAt: ago(15) })).json.fast as Fast
    await fastingTick(h.db, new Date(NOW))
    expect(await claims()).toEqual([])
    await fastingTick(h.db, new Date(NOW + 2 * H))
    await fastingTick(h.db, new Date(NOW + 3 * H))
    expect(await claims()).toEqual([`push:fast:${a.id}:16`])
    await change(a.id, { goalHours: null })
    await fastingTick(h.db, new Date(NOW + 2 * H))
    expect(await claims()).toHaveLength(1)
    await remove(a.id)
    await conf({ enabled: true, auto: true, goalHours: 12 }, { timezone: 'UTC' })
    await ate(13)
    await fastingTick(h.db, new Date(NOW))
    expect(await claims()).toHaveLength(2)
  })
})
