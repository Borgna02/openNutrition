// Fasts: the running one, the past ones, and the automatic ones read out of the diary (lib/fasting.ts).
// The `fasts` table is the one source for fasts started by hand.
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, lte, min, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db'
import { diaryEntries, fasts, users, type UserSettings } from '@/db/schema'
import { autoFasts, breaksFast, dayIn, GOAL_MAX, GOAL_MIN, HOUR, hoursBetween, lastMeal, START_BACK_DAYS, type Fast, type FastsAnswer, type Meal } from '@/lib/fasting'
import { HttpError, notFound } from '@/server/http'
import type { User } from '@/server/session'
import { DRINKS_SLOT, waterMl } from '../diary/service'

type Row = typeof fasts.$inferSelect
type Who = Pick<User, 'id' | 'settings'>

const DAY = 24 * HOUR
/** a phone's clock may run a little ahead of the server's: that is "now", not the future */
const SKEW = 5 * 60_000

const when = z.iso.datetime({ offset: true }).transform((s) => new Date(s))
const goal = z.number().min(GOAL_MIN).max(GOAL_MAX).nullable()
const note = z.string().trim().max(500).nullable().transform((s) => s || null)

/** Without an end it starts running; with one it is a past fast (added later, or an undone delete). */
export const startFastSchema = z.object({ startedAt: when.optional(), endedAt: when.nullish(), goalHours: goal.optional(), note: note.optional() })
/** `id`: the fast that was on screen, so a late or repeated "end" never ends another one. */
export const endFastSchema = z.object({ id: z.string().max(60).optional(), endedAt: when.optional() })
export const editFastSchema = z.object({ startedAt: when.optional(), endedAt: when.nullable().optional(), goalHours: goal.optional(), note: note.optional() })
export const listFastsSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), before: when.optional() })

const dto = (r: Row): Fast => ({ id: r.id, startedAt: r.startedAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null, goalHours: r.goalHours, note: r.note, auto: false })

/** The device's time zone when the request names a real one, else the saved one. */
export function zoneOf(settings: UserSettings, asked?: string | null): string {
  for (const tz of [asked, settings.timezone]) {
    if (!tz || tz.length > 60) continue
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz })
      return tz
    } catch {
      // not a time zone: the next one
    }
  }
  return 'Europe/Zurich'
}

const usualGoal = (s: UserSettings) => (s.fasting?.goalHours === undefined ? 16 : s.fasting.goalHours)
const autoOn = (s: UserSettings) => !!s.fasting?.enabled && !!s.fasting.auto

// ------------------------------------------------------------------- the diary --

/** What was eaten on these days, and when, as far as the diary knows. */
async function meals(db: Db, user: Who, from: string, to: string, day: (at: number) => string): Promise<Meal[]> {
  const rows = await db
    .select({
      date: diaryEntries.date,
      createdAt: diaryEntries.createdAt,
      importId: diaryEntries.importId,
      mealSlot: diaryEntries.mealSlot,
      name: diaryEntries.name,
      amount: diaryEntries.amount,
      unit: diaryEntries.unit,
      equivalentQuantity: diaryEntries.equivalentQuantity,
      equivalentUnit: diaryEntries.equivalentUnit,
      energy: sql<number | null>`(${diaryEntries.nutrients} ->> 'energy')::float`,
    })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.userId, user.id), gte(diaryEntries.date, from), lte(diaryEntries.date, to)))
  const out: Meal[] = []
  for (const r of rows) {
    const energy = r.energy === null ? null : Number(r.energy)
    const drink = r.mealSlot === DRINKS_SLOT || waterMl({ ...r, nutrients: energy === null ? {} : { energy }, servingLabels: '' }) > 0
    if (!breaksFast(energy, drink)) continue
    const at = r.createdAt.getTime()
    out.push({ date: r.date, at: r.importId === null && day(at) === r.date ? at : null })
  }
  return out
}

const covers = (r: Pick<Row, 'startedAt' | 'endedAt'>, start: number, end: number) => r.startedAt.getTime() < end && (r.endedAt?.getTime() ?? Infinity) > start

/** The automatic fasts that started in [from, to), without those a fast by hand covers or the person removed. */
async function autoBetween(db: Db, user: Who, from: number, to: number, now: number, tz: string): Promise<{ start: number; end: number | null }[]> {
  if (!autoOn(user.settings)) return []
  const day = dayIn(tz, user.settings.dayStartHour)
  const found = autoFasts(await meals(db, user, day(from - DAY), day(Math.min(now, to + 3 * DAY)), day), now, day(now)).filter((g) => g.start >= from && g.start < to)
  if (!found.length) return []
  const skip = new Set(user.settings.fasting?.autoSkip ?? [])
  const own = await db
    .select({ startedAt: fasts.startedAt, endedAt: fasts.endedAt })
    .from(fasts)
    .where(and(eq(fasts.userId, user.id), lt(fasts.startedAt, new Date(to + 3 * DAY)), or(isNull(fasts.endedAt), gt(fasts.endedAt, new Date(from)))))
  return found.filter((g) => !skip.has(g.start) && !own.some((r) => covers(r, g.start, g.end ?? now)))
}

const autoDto = (g: { start: number; end: number | null }, s: UserSettings): Fast => ({
  id: `auto-${g.start}`,
  startedAt: new Date(g.start).toISOString(),
  endedAt: g.end === null ? null : new Date(g.end).toISOString(),
  goalHours: usualGoal(s),
  note: null,
  auto: true,
})

const autoStart = (id: string) => (/^auto-\d{12,14}$/.test(id) ? Number(id.slice(5)) : null)

// --------------------------------------------------------------------- reading --

async function runningRow(db: Db, userId: string): Promise<Row | null> {
  const [r] = await db.select().from(fasts).where(and(eq(fasts.userId, userId), isNull(fasts.endedAt))).limit(1)
  return r ?? null
}

/** The fast going on right now: the one started by hand, else the automatic one. */
export async function runningFast(db: Db, user: Who, opts: { tz?: string | null; now?: Date } = {}): Promise<Fast | null> {
  const now = (opts.now ?? new Date()).getTime()
  const own = await runningRow(db, user.id)
  if (own) return dto(own)
  const auto = (await autoBetween(db, user, now - 3 * DAY, now, now, zoneOf(user.settings, opts.tz))).find((g) => g.end === null)
  return auto ? autoDto(auto, user.settings) : null
}

/** `n` finished fasts that started before `before`, newest first, by hand and automatic together. */
async function finished(db: Db, user: Who, n: number, before: number, now: number, tz: string): Promise<Fast[]> {
  const own = await db.select().from(fasts).where(and(eq(fasts.userId, user.id), isNotNull(fasts.endedAt), lt(fasts.startedAt, new Date(before)))).orderBy(desc(fasts.startedAt)).limit(n)
  const auto: Fast[] = []
  if (autoOn(user.settings)) {
    const [first] = await db.select({ d: min(diaryEntries.date) }).from(diaryEntries).where(eq(diaryEntries.userId, user.id))
    // no need to look further back than the oldest fast this page can show
    const floor = Math.max(first?.d ? Date.parse(first.d) - DAY : before, own.length >= n ? own[own.length - 1].startedAt.getTime() : 0)
    let hi = before
    let span = 60 * DAY
    while (hi > floor && auto.length < n) {
      const lo = Math.max(floor, hi - span)
      const part = (await autoBetween(db, user, lo, hi, now, tz)).filter((g) => g.end !== null)
      auto.push(...part.reverse().map((g) => autoDto(g, user.settings)))
      hi = lo
      span *= 2
    }
  }
  return [...own.map(dto), ...auto].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0, n)
}

export async function listFasts(db: Db, user: Who, input: { limit: number; before?: Date }, opts: { tz?: string | null; now?: Date } = {}): Promise<FastsAnswer> {
  const now = (opts.now ?? new Date()).getTime()
  const tz = zoneOf(user.settings, opts.tz)
  const running = await runningFast(db, user, { tz, now: new Date(now) })
  const list = await finished(db, user, Math.max(input.limit + 1, 7), input.before?.getTime() ?? now + SKEW, now, tz)
  const items = list.slice(0, input.limit)
  const next = list.length > input.limit ? items[items.length - 1].startedAt : null
  if (input.before) return { running, items, next, summary: null, lastMealAt: null, ateAt: null }

  const hours = list.slice(0, 7).map((f) => hoursBetween(f.startedAt, f.endedAt!))
  const summary = hours.length ? { count: hours.length, avgHours: hours.reduce((a, h) => a + h, 0) / hours.length, longestHours: Math.max(...hours) } : null

  const day = dayIn(tz, user.settings.dayStartHour)
  const from = running && !running.auto ? Math.min(Date.parse(running.startedAt), now) : now - START_BACK_DAYS * DAY
  const eaten = running?.auto ? [] : await meals(db, user, day(from), day(now), day)
  let lastMealAt: string | null = null
  let ateAt: string | null = null
  if (!running) {
    const at = lastMeal(eaten, now, day(now))
    // a fast that ended after that meal already covers it
    if (at !== null && at > now - START_BACK_DAYS * DAY && !list.some((f) => Date.parse(f.endedAt!) > at)) lastMealAt = new Date(at).toISOString()
  } else if (!running.auto) {
    // not the dinner that is logged a few minutes after pressing start
    const first = eaten.filter((m) => m.at !== null && m.at >= Date.parse(running.startedAt) + HOUR && m.at <= now).sort((a, b) => a.at! - b.at!)[0]
    if (first) ateAt = new Date(first.at!).toISOString()
  }
  return { running, items, next, summary, lastMealAt, ateAt }
}

// --------------------------------------------------------------------- writing --

/** Everything that changes fasts of one person runs one after the other, so two taps cannot cross. */
function locked<T>(db: Db, user: Who, run: (tx: Db, user: Who) => Promise<T>): Promise<T> {
  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db
    const [u] = await tx.select({ id: users.id, settings: users.settings }).from(users).where(eq(users.id, user.id)).for('update')
    if (!u) throw notFound('user')
    return run(tx, u)
  })
}

function checkTimes(start: Date, end: Date | null, now: number, startChanged = true): { start: Date; end: Date | null } {
  if (start.getTime() > now + SKEW || (end && end.getTime() > now + SKEW)) throw new HttpError(400, 'fast_future', 'A fast cannot start or end in the future')
  const s = new Date(Math.min(start.getTime(), now))
  const e = end && new Date(Math.min(end.getTime(), now))
  if (e && e.getTime() <= s.getTime()) throw new HttpError(400, 'fast_order', 'The end has to be after the start')
  if (!e && startChanged && s.getTime() < now - START_BACK_DAYS * DAY - SKEW) throw new HttpError(400, 'fast_too_old', `A running fast can start up to ${START_BACK_DAYS} days ago`)
  return { start: s, end: e }
}

async function overlapping(tx: Db, userId: string, start: Date, end: Date | null, except?: string): Promise<Row | null> {
  const [r] = await tx
    .select()
    .from(fasts)
    .where(
      and(
        eq(fasts.userId, userId),
        or(isNull(fasts.endedAt), gt(fasts.endedAt, start)),
        ...(end ? [lt(fasts.startedAt, end)] : []),
        ...(except ? [ne(fasts.id, except)] : []),
      ),
    )
    .orderBy(asc(fasts.startedAt))
    .limit(1)
  return r ?? null
}
const overlap = () => new HttpError(409, 'fast_overlap', 'This overlaps with another fast')

/** Automatic fasts the person removed or took over stay away: they are remembered by their start. */
async function skipAuto(tx: Db, user: Who, starts: number[]) {
  if (!starts.length || !user.settings.fasting) return
  const autoSkip = [...new Set([...(user.settings.fasting.autoSkip ?? []), ...starts])].sort((a, b) => b - a).slice(0, 200)
  user.settings = { ...user.settings, fasting: { ...user.settings.fasting, autoSkip } }
  await tx.update(users).set({ settings: user.settings }).where(eq(users.id, user.id))
}

/** The automatic fasts hidden behind this one, which would come back once it is gone or moved. */
async function autoBehind(tx: Db, user: Who, row: Row, now: number, tz: string): Promise<number[]> {
  if (!autoOn(user.settings)) return []
  const end = row.endedAt?.getTime() ?? now
  const day = dayIn(tz, user.settings.dayStartHour)
  const found = autoFasts(await meals(tx, user, day(row.startedAt.getTime() - 3 * DAY), day(Math.min(now, end + 3 * DAY)), day), now, day(now))
  return found.filter((g) => covers(row, g.start, g.end ?? now)).map((g) => g.start)
}

export async function startFast(db: Db, user: Who, input: z.infer<typeof startFastSchema>, now = new Date()): Promise<{ fast: Fast; created: boolean }> {
  return locked(db, user, async (tx, u) => {
    const { start, end } = checkTimes(input.startedAt ?? now, input.endedAt ?? null, now.getTime())
    if (!end) {
      // a double tap, or the same tap on another device: the one that runs is the answer
      const running = await runningRow(tx, u.id)
      if (running) return { fast: dto(running), created: false }
    }
    const other = await overlapping(tx, u.id, start, end)
    if (other && end && other.startedAt.getTime() === start.getTime() && other.endedAt?.getTime() === end.getTime()) return { fast: dto(other), created: false }
    if (other) throw overlap()
    const [row] = await tx
      .insert(fasts)
      .values({ userId: u.id, startedAt: start, endedAt: end, goalHours: input.goalHours === undefined ? usualGoal(u.settings) : input.goalHours, note: input.note ?? null })
      .returning()
    return { fast: dto(row), created: true }
  })
}

/** Turns an automatic fast into one of the person's own, with the changes they made. */
async function adopt(tx: Db, u: Who, start: number, input: z.infer<typeof editFastSchema>, now: number, tz: string, asOf = now): Promise<Fast> {
  const g = (await autoBetween(tx, u, start, start + 1, asOf, tz))[0]
  if (!g) throw notFound('fast')
  const t = checkTimes(input.startedAt ?? new Date(g.start), input.endedAt === undefined ? (g.end === null ? null : new Date(g.end)) : input.endedAt, now, input.startedAt !== undefined)
  if (await overlapping(tx, u.id, t.start, t.end)) throw overlap()
  const [row] = await tx
    .insert(fasts)
    .values({ userId: u.id, startedAt: t.start, endedAt: t.end, goalHours: input.goalHours === undefined ? usualGoal(u.settings) : input.goalHours, note: input.note ?? null })
    .returning()
  await skipAuto(tx, u, [g.start])
  return dto(row)
}

/** Ends the running fast. When it has already ended (a double tap, another device) that one comes back unchanged. */
export async function endFast(db: Db, user: Who, input: z.infer<typeof endFastSchema>, opts: { tz?: string | null; now?: Date } = {}): Promise<Fast | null> {
  const now = opts.now ?? new Date()
  return locked(db, user, async (tx, u) => {
    const tz = zoneOf(u.settings, opts.tz)
    const end = input.endedAt ?? now
    let start = input.id ? autoStart(input.id) : null
    let row: Row | null = null
    if (input.id && start === null) row = await ownFast(tx, u.id, input.id)
    else if (!input.id) {
      row = await runningRow(tx, u.id)
      if (!row) {
        const auto = await runningFast(tx, u, { tz, now })
        start = auto ? autoStart(auto.id) : null
      }
    }
    if (start !== null) {
      const at = new Date(start)
      const [done] = await tx.select().from(fasts).where(and(eq(fasts.userId, u.id), lte(fasts.startedAt, at), gt(fasts.endedAt, at))).limit(1)
      if (done) return dto(done)
      // as it was at that moment: what was logged after it (an offline "end" arrives late) does not matter
      const asOf = Math.min(end.getTime(), now.getTime())
      const there = (await autoBetween(tx, u, start, start + 1, asOf, tz)).length > 0
      return adopt(tx, u, start, { endedAt: end }, now.getTime(), tz, there ? asOf : now.getTime())
    }
    if (!row) {
      const [last] = await tx.select().from(fasts).where(eq(fasts.userId, u.id)).orderBy(desc(fasts.startedAt)).limit(1)
      return last ? dto(last) : null
    }
    if (row.endedAt) return dto(row)
    const t = checkTimes(row.startedAt, end, now.getTime(), false)
    const [r] = await tx.update(fasts).set({ endedAt: t.end, updatedAt: now }).where(eq(fasts.id, row.id)).returning()
    return dto(r)
  })
}

async function ownFast(tx: Db, userId: string, id: string): Promise<Row> {
  if (!z.uuid().safeParse(id).success) throw notFound('fast')
  const [r] = await tx.select().from(fasts).where(and(eq(fasts.id, id), eq(fasts.userId, userId))).limit(1)
  if (!r) throw notFound('fast')
  return r
}

export async function editFast(db: Db, user: Who, id: string, input: z.infer<typeof editFastSchema>, opts: { tz?: string | null; now?: Date } = {}): Promise<Fast> {
  const now = opts.now ?? new Date()
  return locked(db, user, async (tx, u) => {
    const tz = zoneOf(u.settings, opts.tz)
    const auto = autoStart(id)
    if (auto !== null) return adopt(tx, u, auto, input, now.getTime(), tz)
    const row = await ownFast(tx, u.id, id)
    const t = checkTimes(input.startedAt ?? row.startedAt, input.endedAt === undefined ? row.endedAt : input.endedAt, now.getTime(), input.startedAt !== undefined || row.endedAt !== null)
    if (await overlapping(tx, u.id, t.start, t.end, row.id)) throw overlap()
    await skipAuto(tx, u, await autoBehind(tx, u, row, now.getTime(), tz))
    const [r] = await tx
      .update(fasts)
      .set({ startedAt: t.start, endedAt: t.end, ...(input.goalHours === undefined ? {} : { goalHours: input.goalHours }), ...(input.note === undefined ? {} : { note: input.note }), updatedAt: now })
      .where(eq(fasts.id, row.id))
      .returning()
    return dto(r)
  })
}

export async function deleteFast(db: Db, user: Who, id: string, opts: { tz?: string | null; now?: Date } = {}) {
  const now = (opts.now ?? new Date()).getTime()
  await locked(db, user, async (tx, u) => {
    const tz = zoneOf(u.settings, opts.tz)
    const auto = autoStart(id)
    if (auto !== null) {
      if (!(await autoBetween(tx, u, auto, auto + 1, now, tz)).length) throw notFound('fast')
      return skipAuto(tx, u, [auto])
    }
    const row = await ownFast(tx, u.id, id)
    await skipAuto(tx, u, await autoBehind(tx, u, row, now, tz))
    await tx.delete(fasts).where(eq(fasts.id, row.id))
  })
}

// ------------------------------------------------------------- the old settings --

export interface LegacyFasting {
  startedAt?: string | null
  past?: { start: string; end: string }[]
}
const FRESH = HOUR

/**
 * A tab that was open during the update still keeps fasts in the settings: every change it saves
 * carries its whole `startedAt` and `past`. Those copies can be old by now (the fast was ended,
 * edited or deleted elsewhere), so they are never taken over as they are. Only what the person did
 * just then in that tab is new, and it always has a time from the last minutes:
 *  - the newest `past` ended within the hour: it was "End fast". The running fast ends then; when none
 *    runs and nothing overlaps, it is added.
 *  - `startedAt` within the hour and nothing runs or overlaps: it was "Start fast".
 * Everything older is in the table already (migration 0022 or this function) and is ignored.
 */
export async function applyLegacyFasting(db: Db, user: Who, f: LegacyFasting & { goalHours?: number | null }, now = new Date()) {
  const fresh = (iso: string | null | undefined) => (iso && Math.abs(now.getTime() - Date.parse(iso)) <= FRESH ? new Date(Math.min(Date.parse(iso), now.getTime())) : null)
  const last = f.past?.[0]
  const ended = fresh(last?.end)
  const started = fresh(f.startedAt)
  if (!ended && !started) return
  await locked(db, user, async (tx, u) => {
    const goalHours = f.goalHours === undefined ? usualGoal(u.settings) : f.goalHours
    if (ended && last) {
      const start = new Date(last.start)
      const running = await runningRow(tx, u.id)
      if (running && running.startedAt < ended) await tx.update(fasts).set({ endedAt: ended, updatedAt: now }).where(eq(fasts.id, running.id))
      else if (start < ended && !(await overlapping(tx, u.id, start, ended))) await tx.insert(fasts).values({ userId: u.id, startedAt: start, endedAt: ended, goalHours })
    }
    if (started && !(await overlapping(tx, u.id, started, null))) await tx.insert(fasts).values({ userId: u.id, startedAt: started, goalHours })
  })
}

/** The fasts in the shape such a tab reads, for the answer to its own save: else its button would seem dead. */
export async function legacyFasting(db: Db, userId: string): Promise<{ startedAt: string | null; past: { start: string; end: string }[] }> {
  const past = await db.select().from(fasts).where(and(eq(fasts.userId, userId), isNotNull(fasts.endedAt))).orderBy(desc(fasts.startedAt)).limit(14)
  return { startedAt: (await runningRow(db, userId))?.startedAt.toISOString() ?? null, past: past.map((r) => ({ start: r.startedAt.toISOString(), end: r.endedAt!.toISOString() })) }
}

/** A new usual goal also goes to the fast that is running, as the timer always did. */
export async function setRunningGoal(db: Db, userId: string, goalHours: number | null) {
  await db.update(fasts).set({ goalHours, updatedAt: new Date() }).where(and(eq(fasts.userId, userId), isNull(fasts.endedAt)))
}
