import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { call, freshDb, signUp } from '../helpers'
import { POST as analyze } from '@/app/api/v1/ai/analyze/route'
import { POST as estimate } from '@/app/api/v1/ai/estimate/route'
import { POST as contribute } from '@/app/api/v1/foods/route'
import { POST as describeMeal } from '@/app/api/v1/foods/describe/route'
import { GET as status } from '@/app/api/v1/ai/status/route'
import { DELETE as discard, GET as getAnalysis } from '@/app/api/v1/ai/analyses/[id]/route'
import { POST as confirm } from '@/app/api/v1/ai/analyses/[id]/confirm/route'
import { GET as photo } from '@/app/api/v1/ai/analyses/[id]/photo/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { upsertFoods } from '@/modules/foods/service'
import { aiAnalyses } from '@/db/schema'
import { resetConfig } from '@/server/config'
import { resetRateLimits } from '@/server/ratelimit'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
let jpeg: Buffer

const food = (o: Partial<NormalizedFood>): NormalizedFood => ({
  source: 'usda', sourceId: '1', name: 'X', brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: {}, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null, ...o,
})

function setEnv(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  resetConfig()
}

function form(buf: Buffer, name = 'meal.jpg', type = 'image/jpeg') {
  const f = new FormData()
  f.append('photo', new File([new Uint8Array(buf)], name, { type }))
  return f
}

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
  await upsertFoods(h.db, [
    food({ sourceId: 'oats', name: 'Oats, whole grain, rolled, old fashioned', nutrients: { energy: 379, protein: 13.2, carbohydrate: 67.7, fat: 6.5 } }),
    food({ sourceId: 'banana', name: 'Bananas, ripe and slightly ripe, raw', nutrients: { energy: 97, protein: 0.7, carbohydrate: 23, fat: 0.3 } }),
  ])
  jpeg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 200, g: 180, b: 120 } } }).withMetadata({ exif: { IFD0: { Copyright: 'secret-gps' } } }).jpeg().toBuffer()
})
afterAll(() => h.close())
beforeEach(() => {
  resetRateLimits()
  setEnv({ AI_PROVIDER: 'mock', UPLOAD_DIR: mkdtempSync(path.join(tmpdir(), 'on-up-')), AI_IS_THIRD_PARTY: undefined, OLLAMA_BASE_URL: undefined })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setEnv({ AI_PROVIDER: undefined, UPLOAD_DIR: undefined })
})

describe('without a provider', () => {
  it('reports disabled and refuses analysis with a manual-entry hint', async () => {
    setEnv({ AI_PROVIDER: 'none' })
    expect((await call(status, 'GET', '/x', { cookie: alice.cookie })).json.enabled).toBe(false)
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(503)
    expect(r.json.error.message).toMatch(/manually/)
  })
})

describe('photo analysis with confirmation', () => {
  it('analyses, matches the catalogue and saves nothing before confirmation', async () => {
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(201)
    const a = r.json.analysis
    expect(a.status).toBe('done')
    expect(a.result.candidates).toHaveLength(2)
    expect(a.result.candidates[0].matches[0].name).toMatch(/Oats/)
    expect(a.result.candidates[1].matches[0].name).toMatch(/Bananas/)
    expect(a.result.candidates[0].estimatedGrams).toBe(60)
    expect(a.result.uncertainties.length).toBeGreaterThan(0)
    expect(a.hasPhoto).toBe(false) // default retention: deleted right after analysis
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-10-08' } })
    expect(d.json.totals.food.count).toBe(0)

    // the user corrects the banana weight and adds something the photo missed
    const c = await call(confirm, 'POST', '/x', {
      cookie: alice.cookie,
      params: { id: a.id },
      body: {
        date: '2026-10-08',
        mealSlot: 'breakfast',
        items: [
          { foodId: a.result.candidates[0].matches[0].id, amount: 60, unit: 'g' },
          { foodId: a.result.candidates[1].matches[0].id, amount: 130, unit: 'g' },
          { custom: { name: 'Honey drizzle', nutrients: { energy: 30 } } },
        ],
      },
    })
    expect(c.status).toBe(201)
    expect(c.json.entries).toHaveLength(3)
    expect(c.json.entries.every((e: { estimated: boolean; sourceKind: string }) => e.estimated && e.sourceKind === 'ai_photo')).toBe(true)
    // nutrients come from the catalogue, not the model
    expect(c.json.entries[1].nutrients.energy).toBeCloseTo(97 * 1.3)
    const again = await call(confirm, 'POST', '/x', { cookie: alice.cookie, params: { id: a.id }, body: { date: '2026-10-08', mealSlot: 'breakfast', items: [{ custom: { name: 'x', nutrients: {} } }] } })
    expect(again.status).toBe(409)
    expect((await call(getAnalysis, 'GET', '/x', { cookie: bob.cookie, params: { id: a.id } })).status).toBe(404)
    expect((await call(confirm, 'POST', '/x', { cookie: bob.cookie, params: { id: a.id }, body: { date: '2026-10-08', mealSlot: 'breakfast', items: [{ custom: { name: 'x', nutrients: {} } }] } })).status).toBe(404)
  })

  it('keeps photos only as long as the user chose, re-encoded without metadata', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { photoRetentionDays: 7 } } })
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    const a = r.json.analysis
    expect(a.hasPhoto).toBe(true)
    const [row] = await h.db.select().from(aiAnalyses).where(eq(aiAnalyses.id, a.id))
    expect(existsSync(row.imagePath!)).toBe(true)
    const meta = await sharp(row.imagePath!).metadata()
    expect(Math.max(meta.width!, meta.height!)).toBe(1280)
    expect(meta.exif).toBeUndefined()
    expect((await call(photo, 'GET', '/x', { cookie: bob.cookie, params: { id: a.id } })).status).toBe(404)
    await call(discard, 'DELETE', '/x', { cookie: alice.cookie, params: { id: a.id } })
    expect(existsSync(row.imagePath!)).toBe(false)
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { photoRetentionDays: 0 } } })
  })

  it('validates uploads', async () => {
    expect((await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(Buffer.from('not an image at all'), 'x.jpg') })).status).toBe(415)
    setEnv({ MAX_UPLOAD_MB: '1' })
    const big = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: '#888' } }).png({ compressionLevel: 0 }).toBuffer()
    expect((await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(big, 'big.png', 'image/png') })).status).toBe(413)
    setEnv({ MAX_UPLOAD_MB: undefined })
    const f = new FormData()
    f.append('nope', 'x')
    expect((await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: f })).status).toBe(400)
  })
})

describe('a note, a weighed total and another look (#69)', () => {
  type Cand = { name: string; estimatedGrams: number | null; matches: { id: string }[]; estimate?: { grams: number | null; nutrients: Record<string, number> } | null }
  const send = (cookie: string, fields: Record<string, string> = {}) => {
    const f = form(jpeg)
    for (const [k, v] of Object.entries(fields)) f.append(k, v)
    return call(analyze, 'POST', '/x', { cookie, body: f })
  }
  const names = (r: { json: { analysis: { result: { candidates: Cand[] } } } }) => r.json.analysis.result.candidates.map((c) => c.name)

  it('hands the note to the model and scales the grams to the weight in code', async () => {
    const r = await send(alice.cookie, { note: 'no banana, but with butter', weight: '140' })
    expect(r.status).toBe(201)
    expect(names(r)).toEqual(['rolled oats', 'butter'])
    expect(r.json.analysis.result).toMatchObject({ scaled: true, weight: 140 })
    expect(r.json.analysis.result.candidates.map((c: Cand) => c.estimatedGrams)).toEqual([120, 20])
  })
  it('refuses a note that is too long, a weight that is none and broken lists', async () => {
    expect((await send(alice.cookie, { note: 'x'.repeat(501) })).status).toBe(400)
    expect((await send(alice.cookie, { weight: 'heavy' })).status).toBe(400)
    expect((await send(alice.cookie, { weight: '-5' })).status).toBe(400)
    expect((await send(alice.cookie, { kept: '{' })).status).toBe(400)
    expect((await send(alice.cookie, { previous: 'nope' })).status).toBe(400)
  })
  it('looks again: keeps what the person fixed, leaves out what they removed, and touches nothing when it fails', async () => {
    const first = (await send(alice.cookie, { weight: '170', note: 'with butter' })).json.analysis
    const oats = first.result.candidates[0].matches[0].id
    const kept = JSON.stringify([{ name: 'rolled oats', label: 'Oats', foodId: oats, amount: 90, unit: 'g', grams: 90, estimate: null }])
    const r = await send(alice.cookie, { previous: first.id, note: 'there is dragon fruit too', weight: '170', kept, removed: '["Banana"]' })
    expect(r.status).toBe(201)
    // the first note still counts, and the rest shares the 80 g that are left
    expect(names(r)).toEqual(['butter', 'dragon fruit smoothie bowl'])
    const grams = r.json.analysis.result.candidates.map((c: Cand) => c.estimatedGrams)
    expect(grams[0] + grams[1]).toBeCloseTo(80)
    expect(r.json.analysis.result.kept[0].match.id).toBe(oats)
    const failed = await send(alice.cookie, { previous: first.id, note: 'fail' })
    expect(failed.status).toBe(503)
    // the first list can still be saved, once
    const save = () => call(confirm, 'POST', '/x', { cookie: alice.cookie, params: { id: first.id }, body: { date: '2026-10-09', mealSlot: 'lunch', items: [{ foodId: oats, amount: 60, unit: 'g' }] } })
    expect((await Promise.all([save(), save()])).map((x) => x.status).sort()).toEqual([201, 409])
    expect((await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-10-09' } })).json.totals.food.count).toBe(1)
    // saved: nothing left to correct; and nobody corrects someone else's
    expect((await send(alice.cookie, { previous: first.id, note: 'x' })).status).toBe(409)
    expect((await send(bob.cookie, { previous: first.id, note: 'x' })).status).toBe(404)
  })
  it('two taps on "look again" are one analysis', async () => {
    const first = (await send(alice.cookie)).json.analysis
    const [a, b] = await Promise.all([send(alice.cookie, { previous: first.id, note: 'with butter' }), send(alice.cookie, { previous: first.id, note: 'with butter' })])
    expect(a.json.analysis.id).toBe(b.json.analysis.id)
  })
  it('a food that cannot be saved leaves nothing behind, and the list can be saved again', async () => {
    const a = (await send(alice.cookie)).json.analysis
    const good = { foodId: a.result.candidates[0].matches[0].id, amount: 60, unit: 'g' }
    const save = (items: unknown[]) => call(confirm, 'POST', '/x', { cookie: alice.cookie, params: { id: a.id }, body: { date: '2026-10-10', mealSlot: 'lunch', items } })
    expect((await save([good, { ...good, foodId: '00000000-0000-4000-8000-000000000000' }])).status).toBe(404)
    expect((await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-10-10' } })).json.totals.food.count).toBe(0)
    expect((await save([good])).status).toBe(201)
  })
  it('only my own foods: no catalogue, the AI estimate for the rest', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { aiOwnFoodsOnly: true } } })
    const mine = await call(contribute, 'POST', '/x', { cookie: bob.cookie, body: { name: 'My rolled oats', basisUnit: 'g', nutrients: { energy: 370 }, servings: [] } })
    expect(mine.status).toBe(201)
    const [oats, banana] = (await send(bob.cookie)).json.analysis.result.candidates as Cand[]
    expect(oats.matches.map((m) => m.id)).toEqual([mine.json.food.id])
    expect(banana.matches).toEqual([])
    expect(banana.estimate).toMatchObject({ grams: 110, nutrients: { energy: 220 } })
    // describing a meal goes by the same switch
    const d = await call(describeMeal, 'POST', '/x', { cookie: bob.cookie, body: { text: 'a banana smoothie', ai: true } })
    expect(d.json.items.map((i: { food: { id: string } | null }) => i.food?.id ?? null)).toEqual([mine.json.food.id, null])
    // switched off, the catalogue is back
    expect(((await send(bob.cookie, { ownOnly: 'false' })).json.analysis.result.candidates[1] as Cand).matches.length).toBeGreaterThan(0)
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { aiOwnFoodsOnly: false } } })
  })
  it('estimates single foods on request', async () => {
    const r = await call(estimate, 'POST', '/x', { cookie: alice.cookie, body: { foods: [{ name: 'dragon fruit', grams: 50 }] } })
    expect(r.json.estimates).toEqual([{ grams: 50, nutrients: { energy: 100, protein: 1, carbohydrate: 10, fat: 5 } }])
    expect((await call(estimate, 'POST', '/x', { cookie: alice.cookie, body: { foods: [] } })).status).toBe(400)
    expect((await call(estimate, 'POST', '/x', { body: { foods: [{ name: 'x', grams: 1 }] } })).status).toBe(401)
    setEnv({ AI_PROVIDER: 'none' })
    expect((await call(estimate, 'POST', '/x', { cookie: alice.cookie, body: { foods: [{ name: 'x', grams: 1 }] } })).status).toBe(503)
  })
})

describe('provider failures', () => {
  it('Ollama unreachable: clear error, failure recorded, manual entry suggested', async () => {
    setEnv({ AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:9' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(503)
    expect(r.json.error.code).toBe('ai_unavailable')
    expect(r.json.error.message).toMatch(/manually/)
    const [row] = await h.db.select().from(aiAnalyses).where(eq(aiAnalyses.id, r.json.error.details.analysisId))
    expect(row.status).toBe('failed')
    expect((await call(status, 'GET', '/x', { cookie: alice.cookie })).json.available).toBe(false)
  })
  it('a malformed model answer is rejected, not repaired', async () => {
    setEnv({ AI_PROVIDER: 'ollama' })
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      expect(body.format.required).toContain('foods')
      expect(body.messages[0].images[0].length).toBeGreaterThan(100)
      return new Response(JSON.stringify({ message: { content: '{"foods":[{"name":"pizza","calories":800}]}' } }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(502)
    expect(r.json.error.code).toBe('ai_bad_response')
  })
  it('a third-party provider requires the user to opt in first', async () => {
    setEnv({ AI_PROVIDER: 'ollama', AI_IS_THIRD_PARTY: 'true' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ isFood: false, foods: [], uncertainties: [] }) } }))))
    const r = await call(analyze, 'POST', '/x', { cookie: bob.cookie, body: form(jpeg) })
    expect(r.status).toBe(412)
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { aiPhotoConsent: true } } })
    const ok = await call(analyze, 'POST', '/x', { cookie: bob.cookie, body: form(jpeg) })
    expect(ok.status).toBe(201)
    expect(ok.json.analysis.result.isFood).toBe(false)
  })
})

describe('slow providers', () => {
  const answer = { isFood: true, foods: [{ name: 'banana', searchTerms: ['bananas raw'], estimatedGrams: 110, portionDescription: null, confidence: 'high', notes: null }, { name: 'Banana', searchTerms: [], estimatedGrams: 100, portionDescription: null, confidence: 'high', notes: null }], uncertainties: [] }
  /** Ollama's streamed answer: one JSON object per line, the content split across them. */
  const stream = (text: string, delay: number, signal?: AbortSignal | null) =>
    new Response(
      new ReadableStream({
        async start(ctrl) {
          const enc = new TextEncoder()
          const half = Math.floor(text.length / 2)
          ctrl.enqueue(enc.encode(JSON.stringify({ message: { content: text.slice(0, half) } }) + '\n'))
          await new Promise((r) => setTimeout(r, delay))
          if (signal?.aborted) return ctrl.error(new DOMException('aborted', 'AbortError'))
          ctrl.enqueue(enc.encode(JSON.stringify({ message: { content: text.slice(half) }, done: true }) + '\n'))
          ctrl.close()
        },
      }),
    )
  const until = async (id: string, cookie: string, want: string) => {
    for (let i = 0; i < 50; i++) {
      const r = await call(getAnalysis, 'GET', '/x', { cookie, params: { id } })
      if (r.json.analysis.status === want) return r.json.analysis
      await new Promise((r) => setTimeout(r, 20))
    }
    throw new Error(`analysis never became ${want}`)
  }

  it('answers 202 and finishes in the background; streamed lines are joined and repeats dropped', async () => {
    setEnv({ AI_PROVIDER: 'ollama', AI_INLINE_WAIT_MS: '10' })
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).stream).toBe(true)
      return stream(JSON.stringify(answer), 80)
    }))
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(202)
    expect(r.json.analysis.status).toBe('pending')
    const done = await until(r.json.analysis.id, alice.cookie, 'done')
    expect(done.result.candidates.map((c: { name: string }) => c.name)).toEqual(['banana'])
    expect((await call(getAnalysis, 'GET', '/x', { cookie: bob.cookie, params: { id: done.id } })).status).toBe(404)
    setEnv({ AI_INLINE_WAIT_MS: undefined })
  })

  it('offers no catalogue match rather than an unrelated one', async () => {
    setEnv({ AI_PROVIDER: 'ollama' })
    const pizza = { isFood: true, foods: [{ name: 'pizza', searchTerms: ['margherita pizza'], estimatedGrams: 300, portionDescription: null, confidence: 'high', notes: null }, { name: 'sliced bananas', searchTerms: [], estimatedGrams: 80, portionDescription: null, confidence: 'high', notes: null }], uncertainties: [] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: { content: JSON.stringify(pizza) } }))))
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(201)
    const [p, b] = r.json.analysis.result.candidates
    expect(p.matches).toEqual([])
    expect(b.matches[0].name).toMatch(/Bananas/)
  })

  it('discarding a running analysis stops the model and keeps it discarded', async () => {
    setEnv({ AI_PROVIDER: 'ollama', AI_INLINE_WAIT_MS: '10' })
    let seen: AbortSignal | null | undefined
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      seen = init.signal
      return stream(JSON.stringify(answer), 150, init.signal)
    }))
    const r = await call(analyze, 'POST', '/x', { cookie: alice.cookie, body: form(jpeg) })
    expect(r.status).toBe(202)
    expect((await call(discard, 'DELETE', '/x', { cookie: alice.cookie, params: { id: r.json.analysis.id } })).status).toBe(200)
    expect(seen?.aborted).toBe(true)
    await new Promise((r) => setTimeout(r, 250))
    const [row] = await h.db.select().from(aiAnalyses).where(eq(aiAnalyses.id, r.json.analysis.id))
    expect(row.status).toBe('discarded')
    setEnv({ AI_INLINE_WAIT_MS: undefined })
  })
})

describe('admin sets up the provider in the app', () => {
  it('stores it, keeps the key secret, lets only the admin change it and can go back to the environment', async () => {
    const { GET: getCfg, PUT: putCfg, DELETE: resetCfg } = await import('@/app/api/v1/admin/ai/route')
    // the first account on a server is its admin: alice here
    const admin = alice
    const other = bob
    expect((await call(getCfg, 'GET', '/x', { cookie: other.cookie })).status).toBe(403)
    expect((await call(getCfg, 'GET', '/x', { cookie: admin.cookie })).status).toBe(200)
    const saved = await call(putCfg, 'PUT', '/x', { cookie: admin.cookie, body: { provider: 'openai-compatible', baseUrl: 'https://api.example.test/v1', model: 'vision-1', apiKey: 'sk-secret-1234' } })
    expect(saved.status).toBe(200)
    expect(saved.json).toMatchObject({ provider: 'openai-compatible', model: 'vision-1', hasKey: true, keyHint: '…1234', fromApp: true })
    expect(JSON.stringify(saved.json)).not.toContain('sk-secret')
    const st = await call(status, 'GET', '/x', { cookie: other.cookie })
    expect(st.json).toMatchObject({ enabled: true, provider: 'openai-compatible', model: 'vision-1', thirdParty: true })
    const back = await call(resetCfg, 'DELETE', '/x', { cookie: admin.cookie })
    expect(back.json.fromApp).toBe(false)
  })

  it('lets the admin who connected Claude Code pick which other accounts use it', async () => {
    const { GET: getCfg, PUT: putCfg, DELETE: resetCfg } = await import('@/app/api/v1/admin/ai/route')
    const { loadAiConfig } = await import('@/modules/ai/settings')
    const { providerFor } = await import('@/modules/ai/providers')
    const base = { provider: 'ollama', claudeCode: true, claudeCodeUrl: 'http://127.0.0.1:8788', claudeCodeSecret: 's'.repeat(24) }
    const on = await call(putCfg, 'PUT', '/x', { cookie: alice.cookie, body: base })
    expect(on.json).toMatchObject({ claudeCode: true, claudeCodeMine: true })
    // every other account is listed, none switched on, and the admin is not in their own list
    expect(on.json.claudeCodeAccounts).toEqual([expect.objectContaining({ id: bob.id, email: bob.email, on: false })])
    expect(providerFor((await loadAiConfig(h.db)).cfg, bob.id)?.id).toBe('ollama')
    // ticking one: an id that is no account here, and the admin's own, are dropped
    const picked = await call(putCfg, 'PUT', '/x', { cookie: alice.cookie, body: { ...base, claudeCodeSecret: '', claudeCodeUserIds: [bob.id, alice.id, '00000000-0000-4000-8000-000000000000'] } })
    expect(picked.json.claudeCodeAccounts).toEqual([expect.objectContaining({ id: bob.id, on: true })])
    const cfg = (await loadAiConfig(h.db)).cfg
    expect(cfg.claudeCodeUserIds).toEqual([bob.id])
    expect(providerFor(cfg, bob.id)?.id).toBe('claude-code')
    expect(providerFor(cfg, alice.id)?.id).toBe('claude-code')
    // a save that says nothing about the list keeps it; the ticked account cannot see or change it
    await call(putCfg, 'PUT', '/x', { cookie: alice.cookie, body: { ...base, claudeCodeSecret: '' } })
    expect((await loadAiConfig(h.db)).cfg.claudeCodeUserIds).toEqual([bob.id])
    expect((await call(getCfg, 'GET', '/x', { cookie: bob.cookie })).status).toBe(403)
    // switching it off empties the list
    const off = await call(putCfg, 'PUT', '/x', { cookie: alice.cookie, body: { ...base, claudeCode: false } })
    expect(off.json).toMatchObject({ claudeCode: false, claudeCodeAccounts: [] })
    expect((await loadAiConfig(h.db)).cfg.claudeCodeUserIds).toEqual([])
    await call(resetCfg, 'DELETE', '/x', { cookie: alice.cookie })
  })
})
