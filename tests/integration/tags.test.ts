import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { POST as addFood } from '@/app/api/v1/foods/route'
import { GET as exportMe } from '@/app/api/v1/me/export/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { POST as createRecipe } from '@/app/api/v1/recipes/route'
import { GET as getRecipe, PUT as putRecipe } from '@/app/api/v1/recipes/[id]/route'
import { GET as savedMeals, POST as saveMeal } from '@/app/api/v1/saved-meals/route'
import { PATCH as patchMeal } from '@/app/api/v1/saved-meals/[id]/route'
import { POST as logMeal } from '@/app/api/v1/saved-meals/[id]/log/route'

let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
let bo: Awaited<ReturnType<typeof signUp>>
let rice: string
const D = '2026-12-07'

beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
  bo = await signUp('bo')
  rice = (await call(addFood, 'POST', '/x', { cookie: ola.cookie, body: { name: 'Rice', basisUnit: 'g', nutrients: { energy: 130 } } })).json.food.id
})
afterAll(() => h.close())

describe('tags on recipes', () => {
  it('are saved, and an update without tags or notes leaves both alone', async () => {
    const base = { name: 'Risotto', servings: 2, ingredients: [{ foodId: rice, amount: 200, unit: 'g' }] }
    const r = await call(createRecipe, 'POST', '/x', { cookie: ola.cookie, body: { ...base, notes: 'https://example.test/risotto', tags: [' Quick', 'quick', 'Italian'] } })
    expect(r.status).toBe(201)
    expect(r.json.recipe.tags).toEqual(['Quick', 'Italian'])
    const params = { id: r.json.recipe.id }
    const kept = await call(putRecipe, 'PUT', '/x', { cookie: ola.cookie, params, body: { ...base, name: 'Risotto bianco' } })
    expect(kept.json.recipe).toMatchObject({ name: 'Risotto bianco', tags: ['Quick', 'Italian'], notes: 'https://example.test/risotto' })
    await call(putRecipe, 'PUT', '/x', { cookie: ola.cookie, params, body: { ...base, tags: [], notes: null } })
    expect((await call(getRecipe, 'GET', '/x', { cookie: ola.cookie, params })).json.recipe).toMatchObject({ tags: [], notes: null })
    expect((await call(putRecipe, 'PUT', '/x', { cookie: ola.cookie, params, body: { ...base, tags: ['x'.repeat(25)] } })).status).toBe(400)
  })
})

describe('renaming and tagging a saved meal', () => {
  it('keeps the meal plan and the diary pointing at it, and is in the export', async () => {
    const e = await call(add, 'POST', '/x', { cookie: ola.cookie, body: { date: D, mealSlot: 'lunch', foodId: rice, amount: 150, unit: 'g' } })
    const id = (await call(saveMeal, 'POST', '/x', { cookie: ola.cookie, body: { name: 'Lnch', entryIds: [e.json.entry.id] } })).json.meal.id
    const plan = [{ id: 'a1', mealId: id, slot: 'lunch', days: [1] }]
    await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: { settings: { mealPlan: plan } } })

    const patch = (cookie: string, body: unknown, mid = id) => call(patchMeal, 'PATCH', '/x', { cookie, params: { id: mid }, body })
    expect((await patch(ola.cookie, { name: ' Lunch ', tags: ['Meal prep'] })).json.meal).toMatchObject({ id, name: 'Lunch', tags: ['Meal prep'] })
    expect((await patch(ola.cookie, { name: 'Lunch bowl' })).json.meal).toMatchObject({ name: 'Lunch bowl', tags: ['Meal prep'] })
    expect((await patch(ola.cookie, {})).status).toBe(400)
    expect((await patch(ola.cookie, { name: '  ' })).status).toBe(400)
    expect((await patch(bo.cookie, { name: 'Mine' })).status).toBe(404)
    expect((await patch(ola.cookie, { name: 'X' }, 'nope')).status).toBe(404)

    expect((await call(savedMeals, 'GET', '/x', { cookie: ola.cookie })).json.items).toHaveLength(1)
    expect((await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: {} })).json.user.settings.mealPlan).toEqual(plan)
    const lunch = (await call(day, 'GET', '/x', { cookie: ola.cookie, params: { date: D } })).json.meals.find((m: { id: string }) => m.id === 'lunch')
    expect(lunch.entries[0].savedMealId).toBe(id)
    expect((await call(exportMe, 'GET', '/x', { cookie: ola.cookie })).json.savedMeals[0]).toMatchObject({ name: 'Lunch bowl', tags: ['Meal prep'] })
  })

  it('logs once when the same write arrives twice', async () => {
    const id = (await call(savedMeals, 'GET', '/x', { cookie: ola.cookie })).json.items[0].id
    const send = () => call(logMeal, 'POST', '/x', { cookie: ola.cookie, params: { id }, headers: { 'idempotency-key': 'same-one' }, body: { date: '2026-12-08', mealSlot: 'lunch' } })
    const [a, b] = [await send(), await send()]
    expect([a.status, b.status]).toEqual([201, 201])
    expect(b.json.entries[0].id).toBe(a.json.entries[0].id)
    const d = await call(day, 'GET', '/x', { cookie: ola.cookie, params: { date: '2026-12-08' } })
    expect(d.json.meals.find((m: { id: string }) => m.id === 'lunch').entries).toHaveLength(1)
  })
})
