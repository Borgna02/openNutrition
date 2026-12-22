// Settings that change what Today looks like: order and icons of meals (#119), first day of the week
// (#139) and own goals for vitamins and minerals (#101).
import { expect, test, type Page } from '@playwright/test'

async function start(page: Page) {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `mwg-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`, password: 'correct horse battery staple', displayName: 'Order' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
}
const settings = async (page: Page) => (await (await page.request.get('/api/v1/me')).json()).user.settings

test('meals move, keep their icon, and take another one', async ({ page }) => {
  await start(page)
  await page.goto('/settings/meals')
  await page.getByRole('button', { name: 'Move Snacks up' }).click()
  await page.getByRole('button', { name: 'Icon for Snacks' }).click()
  await page.getByRole('radio', { name: 'Apple' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await settings(page)).mealSlots.map((s: { id: string }) => s.id)).toEqual(['breakfast', 'lunch', 'snacks', 'dinner'])
  expect((await settings(page)).mealSlots[2].icon).toBe('apple')
  await page.goto('/')
  await expect(page.locator('section[aria-label=Snacks]')).toBeVisible()
  const order = await page.locator('section[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  expect(order.filter((x) => x === 'Snacks' || x === 'Dinner')).toEqual(['Snacks', 'Dinner'])
})

test('the week starts on the chosen day on Today and in the calendar', async ({ page }) => {
  await start(page)
  await page.request.patch('/api/v1/me', { data: { settings: { weekStart: 0 } } })
  await page.goto('/')
  await expect(page.locator('.wk-strip [role=tab]').first()).toHaveAttribute('aria-label', /Sunday/)
  await page.goto('/calendar?view=week')
  await expect(page.locator('.cal-row').first()).toHaveAttribute('aria-label', /Sunday/)
  await page.goto('/settings/general')
  await expect(page.getByText('First day of the week')).toBeVisible()
})

test('an own goal shows on Today and says when it is reached', async ({ page }) => {
  await start(page)
  await page.goto('/settings/targets')
  await page.getByRole('button', { name: 'Add a goal' }).click()
  await page.locator('.sheet').getByRole('button', { name: 'Iron' }).click()
  await page.getByRole('textbox', { name: 'At least' }).fill('10')
  await page.getByRole('textbox', { name: 'At most' }).fill('5')
  await expect(page.getByText('The minimum is above the maximum.')).toBeVisible()
  await page.getByRole('textbox', { name: 'At most' }).fill('45')
  await page.locator('.sheet').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /Iron.*10 to 45 mg/ })).toBeVisible()
  const today = new Date().toLocaleDateString('sv')
  await page.request.post('/api/v1/diary/entries', { data: { date: today, mealSlot: 'lunch', custom: { name: 'Lentils', nutrients: { energy: 500, iron: 12 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
  await page.goto('/')
  await page.getByText('More nutrients').click()
  await expect(page.locator('dl div', { hasText: 'Iron' }).last()).toContainText('12 mg / 10 to 45')
  await expect(page.getByLabel('Goal reached')).toBeVisible()
})

test('typing 2.000 in German means two thousand (#154)', async ({ page }) => {
  await start(page)
  await page.request.patch('/api/v1/me', { data: { locale: 'de' } })
  await page.goto('/settings/targets')
  const energy = page.locator('#t-energy')
  await energy.fill('2.000')
  await page.locator('.save-bar').getByRole('button').click()
  await expect.poll(async () => (await (await page.request.get('/api/v1/me/targets')).json()).current?.energy).toBe(2000)
})

test('a stored number with decimals keeps its dot while it is edited, and a doubled sign is refused', async ({ page }) => {
  await start(page)
  await page.request.patch('/api/v1/me', { data: { locale: 'de', settings: { nutrientGoals: { iron: { min: 62.3754 } } } } })
  await page.goto('/settings/targets')
  await page.getByRole('button', { name: /^Eisen/ }).click()
  const min = page.getByRole('textbox', { name: 'Mindestens' })
  await expect(min).toHaveValue('62.3754')
  // the first tap selects everything, a moment later: wait for it, then put the cursor at the end
  await min.click()
  await page.waitForTimeout(300)
  await min.press('End')
  await min.press('Backspace')
  await min.press('.')
  await expect(min).toHaveValue('62.375')
  await page.locator('.sheet').getByRole('button', { name: 'Speichern' }).click()
  await expect.poll(async () => (await settings(page)).nutrientGoals.iron.min).toBe(62.375)
})

test('back in the Android app closes the sheet on top first', async ({ page }) => {
  await start(page)
  await page.goto('/settings/targets')
  await page.getByRole('button', { name: 'Add a goal' }).click()
  await expect(page.locator('.sheet')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __onBack: () => boolean }).__onBack())).toBe(true)
  await expect(page.locator('.sheet')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __onBack: () => boolean }).__onBack())).toBe(false)
})

test('back in the Android app closes the tour offer', async ({ page }) => {
  await start(page)
  await page.goto('/settings/tutorials')
  await page.getByRole('button', { name: /tour/i }).first().click()
  await expect(page.locator('.tour-card')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __onBack: () => boolean }).__onBack())).toBe(true)
  await expect(page.locator('.tour-card')).toHaveCount(0)
})
