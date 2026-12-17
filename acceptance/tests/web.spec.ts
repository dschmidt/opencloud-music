import { expect, test } from '@playwright/test'
import { signIn } from '../opencloud'
import { subsonic } from '../subsonic'

test('the extension in OpenCloud Web reaches the service', async ({ page }) => {
  await signIn(page)
  await page.goto('/music')
  await expect(page.getByText('Connected to music backend as admin')).toBeVisible()
})

test('the extension has the version of the service', async ({ request }) => {
  const { external_apps } = await (await request.get('/config.json')).json()
  const { serverVersion } = await subsonic(request, 'ping')
  expect(external_apps.find((app) => app.id === 'music').version).toBe(serverVersion)
})
