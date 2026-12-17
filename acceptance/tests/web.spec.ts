import { expect, test } from '@playwright/test'
import { signIn } from '../opencloud'

test('the extension in OpenCloud Web reaches the service', async ({ page }) => {
  await signIn(page)
  await page.goto('/music')
  await expect(page.getByText('Connected to music backend as admin')).toBeVisible()
})
