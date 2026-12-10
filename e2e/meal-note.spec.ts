// Jot down a meal now, log it later: from the meal's ··· menu, shown in the meal, gone when swiped or deleted.
import { expect, test } from '@playwright/test'

test('jot down a meal, change it, delete it', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `jot-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Jot' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.goto('/')
  const lunch = page.getByRole('region', { name: 'Lunch' })
  await lunch.getByRole('button', { name: 'More' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jot down the meal' }).click()
  await page.getByRole('textbox', { name: 'Note' }).fill('Pasta at the canteen, one apple')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(lunch.getByText('Pasta at the canteen, one apple')).toBeVisible()
  await expect(lunch.getByText('To log')).toBeVisible()
  await page.reload()

  await lunch.getByRole('button', { name: /^Pasta at the canteen/ }).click()
  const field = page.getByRole('textbox', { name: 'Note' })
  await expect(field).toHaveValue('Pasta at the canteen, one apple')
  await field.fill('Pasta, one apple, coffee')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(lunch.getByText('Pasta, one apple, coffee')).toBeVisible()

  await lunch.getByRole('button', { name: /^Pasta, one apple/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(lunch.getByText('Pasta, one apple, coffee')).toHaveCount(0)
})
