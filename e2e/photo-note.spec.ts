// A meal photo with what the camera cannot see: a note, a weighed total, another look, and only the
// person's own foods. The mock provider reads "no banana", "butter", "dragon fruit" and "fail" in a note.
import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'

async function start(page: Page, name: string, settings: Record<string, unknown> = {}) {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `${name}-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: name } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true, ...settings } } })
  await page.goto('/photo?meal=lunch')
}
async function take(page: Page) {
  const buffer = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#c8a060' } }).jpeg().toBuffer()
  await page.getByTestId('photo-input').setInputFiles({ name: 'meal.jpg', mimeType: 'image/jpeg', buffer })
  await expect(page.getByText('These are estimates.', { exact: false })).toBeVisible()
}
const food = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('note and weight, then look again and save', async ({ page }) => {
  await start(page, 'noter')
  await page.getByLabel('Anything the photo does not show?').fill('with butter')
  await page.getByLabel('Weighed total').fill('360')
  await page.screenshot({ path: 'e2e/.tmp/shots/photo-note.png', fullPage: true })
  await take(page)
  await expect(page.getByText('add up to the 360 g you weighed', { exact: false })).toBeVisible()
  await expect(food(page, 'rolled oats').getByLabel('grams (estimate)')).toHaveValue('120')
  await expect(food(page, 'banana').getByLabel('grams (estimate)')).toHaveValue('220')
  await expect(food(page, 'butter').getByLabel('grams (estimate)')).toHaveValue('20')

  // the oats are put right by hand: they stay when the AI looks again
  await food(page, 'rolled oats').getByLabel('grams (estimate)').fill('150')
  const correction = page.getByLabel('Something not right? Say it and look again')
  await correction.fill('fail')
  await page.getByRole('button', { name: 'Look again' }).click()
  await expect(page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: 'your list is unchanged' })).toBeVisible()
  await expect(food(page, 'banana')).toBeVisible()

  await correction.fill('no banana, there is dragon fruit')
  await page.getByRole('button', { name: 'Look again' }).dblclick()
  await expect(food(page, 'dragon fruit smoothie bowl')).toBeVisible()
  await expect(food(page, 'banana')).toHaveCount(0)
  await expect(food(page, 'rolled oats')).toHaveCount(1)
  await expect(food(page, 'rolled oats').getByLabel('grams (estimate)')).toHaveValue('150')

  // nothing in the catalogue for this one: the AI's estimate instead of a dead end
  const bowl = food(page, 'dragon fruit smoothie bowl')
  await bowl.getByRole('button', { name: 'Use an AI estimate' }).click()
  await expect(bowl.getByRole('radio', { name: /AI estimate/ })).toBeChecked()
  await page.screenshot({ path: 'e2e/.tmp/shots/photo-again.png', fullPage: true })
  await bowl.getByLabel('grams (estimate)').fill('100')
  await expect(bowl.getByText('200 kcal')).toBeVisible()
  await page.getByRole('button', { name: /^Save \d items/ }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.locator('section[aria-label="Lunch"]').getByText('dragon fruit smoothie bowl')).toBeVisible()
})

test('only my own foods is remembered, and a reload offers no second look without a photo', async ({ page }) => {
  await start(page, 'owner')
  await page.getByRole('switch', { name: 'Only my own foods' }).click()
  await take(page)
  await expect(food(page, 'banana').getByRole('radio', { name: /AI estimate/ })).toBeChecked()
  await page.getByLabel('Something not right? Say it and look again').fill('with butter')
  await page.getByRole('button', { name: 'Look again' }).click()
  await expect(food(page, 'butter')).toBeVisible()
  await page.reload()
  await expect(food(page, 'butter')).toBeVisible()
  await expect(page.getByLabel('Something not right? Say it and look again')).toHaveCount(0)
  await page.goto('/settings/photos')
  await expect(page.getByRole('switch', { name: 'Only my own foods' })).toBeChecked()
})
