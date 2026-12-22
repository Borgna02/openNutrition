import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// 0022 moves the fasts out of the settings into their own table. Nothing a person logged may get lost.
const statements = readFileSync(new URL('../../drizzle/0022_fasts_tags.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const D = '00000000-0000-4000-8000-00000000000d'

let db: PGlite
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE "users" ("id" uuid PRIMARY KEY, "settings" jsonb NOT NULL);
    CREATE TABLE "recipes" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "name" text);
    CREATE TABLE "saved_meals" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "name" text);
    INSERT INTO "recipes" ("name") VALUES ('Soup');
  `)
  const add = (id: string, settings: unknown) => db.query('INSERT INTO "users" VALUES ($1, $2::jsonb)', [id, JSON.stringify(settings)])
  await add(A, { fasting: { enabled: true, goalHours: 16, startedAt: '2026-12-20T19:00:00.000Z', past: [{ start: '2026-12-18T19:00:00.000Z', end: '2026-12-19T11:30:00.000Z' }, { start: '2026-12-19T20:00:00.000Z', end: '2026-12-20T08:00:00.000Z' }] } })
  await add(B, { fasting: { enabled: false, goalHours: 14, startedAt: null, past: [] } })
  await add(C, {})
  await add(D, { fasting: { enabled: true, goalHours: 16, startedAt: null, past: [{ start: 'junk', end: 'junk' }] } })
  for (const s of statements) await db.exec(s)
})
afterAll(() => db.close())

describe('migration 0022', () => {
  it('copies past and running fasts and leaves the settings alone', async () => {
    const r = await db.query<{ user_id: string; started_at: Date; ended_at: Date | null; goal_hours: number }>('SELECT * FROM "fasts" ORDER BY "started_at"')
    expect(r.rows.map((x) => [x.user_id, x.started_at.toISOString(), x.ended_at?.toISOString() ?? null, x.goal_hours])).toEqual([
      [A, '2026-12-18T19:00:00.000Z', '2026-12-19T11:30:00.000Z', 16],
      [A, '2026-12-19T20:00:00.000Z', '2026-12-20T08:00:00.000Z', 16],
      [A, '2026-12-20T19:00:00.000Z', null, 16],
    ])
    const s = await db.query<{ settings: { fasting: { past: unknown[] } } }>('SELECT "settings" FROM "users" WHERE "id" = $1', [A])
    expect(s.rows[0].settings.fasting.past).toHaveLength(2)
  })
  it('gives existing recipes an empty tag list', async () => {
    expect((await db.query<{ tags: string[] }>('SELECT "tags" FROM "recipes"')).rows[0].tags).toEqual([])
  })
  it('allows one running fast per person', async () => {
    await expect(db.query('INSERT INTO "fasts" ("user_id", "started_at") VALUES ($1, now())', [A])).rejects.toThrow()
  })
})
