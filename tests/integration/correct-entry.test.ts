// A quick entry with a wrong name or number is corrected, not deleted and typed again (#116).
import { afterAll, beforeAll, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { DELETE as remove, PATCH as patch } from '@/app/api/v1/diary/entries/[id]/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as recipe } from '@/app/api/v1/recipes/route'
import { POST as contribute } from '@/app/api/v1/foods/route'

let h: Awaited<ReturnType<typeof freshDb>>
let ann: Awaited<ReturnType<typeof signUp>>
let bo: Awaited<ReturnType<typeof signUp>>
const DAY = '2026-12-01'
beforeAll(async () => {
  h = await freshDb()
  ann = await signUp('ann')
  bo = await signUp('bo')
})
afterAll(() => h.close())

const log = async (body: object) => (await call(add, 'POST', '/x', { cookie: ann.cookie, body: { date: DAY, mealSlot: 'lunch', amount: 1, unit: 'serving', ...body } })).json.entry
const fix = (cookie: string, id: string, body: object) => call(patch, 'PATCH', '/x', { cookie, params: { id }, body })
const total = async () => (await call(day, 'GET', '/x', { cookie: ann.cookie, params: { date: DAY } })).json.totals.food.totals

it('changes name and numbers for the amount eaten, and the day follows', async () => {
  const e = await log({ custom: { name: 'Piza', nutrients: { energy: 80, fibre: 3 } }, amount: 2 })
  const r = await fix(ann.cookie, e.id, { custom: { name: 'Pizza', nutrients: { energy: 800, fibre: 3, protein: 30 } } })
  expect(r.status).toBe(200)
  expect(r.json.entry).toMatchObject({ name: 'Pizza', amount: 2, nutrients: { energy: 1600, protein: 60, fibre: 6 } })
  expect(r.json.entry.nutrients.fat).toBeUndefined()
  expect((await total()).energy).toBe(1600)
  // a later change of the amount starts from the corrected numbers
  expect((await fix(ann.cookie, e.id, { amount: 1 })).json.entry).toMatchObject({ name: 'Pizza', nutrients: { energy: 800 } })
  await call(remove, 'DELETE', '/x', { cookie: ann.cookie, params: { id: e.id } })
})

it('leaves catalogue foods, recipes and other people\'s entries alone', async () => {
  const food = (await call(contribute, 'POST', '/x', { cookie: ann.cookie, body: { name: 'Lentils', basisUnit: 'g', nutrients: { energy: 350 } } })).json.food
  const rec = (await call(recipe, 'POST', '/x', { cookie: ann.cookie, body: { name: 'Dal', servings: 2, ingredients: [{ foodId: food.id, amount: 200, unit: 'g' }] } })).json.recipe
  const custom = { name: 'X', nutrients: { energy: 1 } }
  for (const e of [await log({ foodId: food.id, amount: 100, unit: 'g' }), await log({ recipeId: rec.id })]) {
    const r = await fix(ann.cookie, e.id, { custom })
    expect([r.status, r.json.error.code]).toEqual([400, 'not_custom'])
  }
  const mine = await log({ custom: { name: 'Mine', nutrients: { energy: 5 } } })
  expect((await fix(bo.cookie, mine.id, { custom })).status).toBe(404)
  expect((await total()).energy).toBe(350 + 350 + 5)
})
