import { expect, test } from '@playwright/test'
import { signIn } from './opencloud'
import { subsonic } from './subsonic'

test('the extension in OpenCloud Web reaches the service', async ({ page }) => {
  await signIn(page)
  await page.goto('/music')
  await expect(page.getByText('Connected to music backend as admin')).toBeVisible()
  const banner = page.getByRole('img', { name: 'OpenCloud Music' })
  expect(await banner.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})

test('the extension links to the app tokens', async ({ page }) => {
  await signIn(page)
  await page.goto('/music')
  await page.getByRole('link', { name: 'app token' }).click()
  await expect(page.locator('#preferences-panel-app-tokens')).toBeVisible()
})

test('the extension has the version of the service', async ({ request }) => {
  const { external_apps } = await (await request.get('/config.json')).json()
  const { serverVersion } = await subsonic(request, 'ping')
  expect(external_apps.find((app) => app.id === 'music').version).toBe(serverVersion)
})
