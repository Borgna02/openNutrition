// A food eaten before comes with its last portion wherever it is found: search, barcode, favourites.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { GET as search } from '@/app/api/v1/foods/route'
import { GET as barcode } from '@/app/api/v1/barcode/[code]/route'
import { GET as favourites } from '@/app/api/v1/favourites/route'
import { PUT as mark } from '@/app/api/v1/favourites/[foodId]/route'
import { DELETE as dropServing } from '@/app/api/v1/me/servings/[id]/route'
import { POST as addServing } from '@/app/api/v1/me/servings/route'
import { GET as recent } from '@/app/api/v1/foods/recent/route'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
let bo: Awaited<ReturnType<typeof signUp>>
const EAN = '4006381333931'
const food = (sourceId: string, name: string, code: string | null): NormalizedFood => ({
  source: 'usda', sourceId, name, brand: null, category: null, barcode: code, barcodeAliases: [], basisUnit: 'g',
  nutrients: { energy: 100 }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null,
})

beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
  bo = await signUp('bo')
  const [oats] = await upsertFoods(h.db, [food('o', 'Oats, rolled', EAN), food('p', 'Oats, instant', null)])
  for (const [amount, mealSlot] of [[60, 'breakfast'], [80, 'snacks']] as const) await call(add, 'POST', '/x', { cookie: ola.cookie, body: { date: '2026-12-01', mealSlot, foodId: oats.id, amount, unit: 'g' } })
  for (const u of [ola, bo]) await call(mark, 'PUT', '/x', { cookie: u.cookie, params: { foodId: oats.id } })
})
afterAll(() => h.close())

const last = { amount: 80, unit: 'g', mealSlot: 'snacks' }

describe('the last portion', () => {
  it('is on a search hit eaten before, and only there', async () => {
    const items = (await call(search, 'GET', '/x?q=oats', { cookie: ola.cookie })).json.items as { name: string; last?: unknown }[]
    expect(items.find((f) => f.name === 'Oats, rolled')?.last).toEqual(last)
    expect(items.find((f) => f.name === 'Oats, instant')).not.toHaveProperty('last')
  })
  it('is on a scanned product and a favourite', async () => {
    expect((await call(barcode, 'GET', '/x', { cookie: ola.cookie, params: { code: EAN } })).json.food.last).toEqual(last)
    expect((await call(favourites, 'GET', '/x', { cookie: ola.cookie })).json.items[0].last).toEqual(last)
  })
  it('never comes from somebody else', async () => {
    expect((await call(barcode, 'GET', '/x', { cookie: bo.cookie, params: { code: EAN } })).json.food).not.toHaveProperty('last')
    expect((await call(favourites, 'GET', '/x', { cookie: bo.cookie })).json.items[0]).not.toHaveProperty('last')
  })
  it('in one\'s own serving brings that serving along, and goes when it is deleted', async () => {
    const cleo = await signUp('cleo')
    const [kefir] = await upsertFoods(h.db, [food('k', 'Kefir, plain', null)])
    const { id } = (await call(addServing, 'POST', '/x', { cookie: cleo.cookie, body: { foodId: kefir.id, label: 'my mug', quantity: 40, unit: 'g' } })).json.serving
    expect((await call(add, 'POST', '/x', { cookie: cleo.cookie, body: { date: '2026-12-01', mealSlot: 'lunch', foodId: kefir.id, amount: 1, unit: `serving:${id}` } })).status).toBe(201)
    const both = async () => [(await call(search, 'GET', '/x?q=kefir', { cookie: cleo.cookie })).json.items[0], (await call(recent, 'GET', '/x', { cookie: cleo.cookie })).json.items[0]]
    for (const f of await both()) {
      expect(f.last.unit).toBe(`serving:${id}`)
      expect(f.servings).toEqual([{ id, label: 'my mug', quantity: 40, unit: 'g' }])
    }
    await call(dropServing, 'DELETE', '/x', { cookie: cleo.cookie, params: { id } })
    for (const f of await both()) expect(f).not.toHaveProperty('last')
  })
})
