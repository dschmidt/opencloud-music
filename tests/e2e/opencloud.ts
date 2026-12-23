import type { Page } from '@playwright/test'

export async function signIn(page: Page, username = 'admin', password = 'admin') {
  await page.goto('/')
  await page.getByLabel(/username/i).fill(username)
  await page.getByLabel(/password/i).fill(password)
  const signedIn = page.waitForRequest((request) => request.headers().authorization?.startsWith('Bearer ') ?? false)
  await page.getByRole('button', { name: /log in/i }).click()
  return (await signedIn).headers().authorization
}

/** for screenshots: folds the donation card of OpenCloud Web away. call it before the page loads. */
export const collapseSupportCard = (page: Page) =>
  page.addInitScript(() => localStorage.setItem('oc_supportCardCollapsed', 'true'))
