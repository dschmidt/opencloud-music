import type { Page } from '@playwright/test'

export async function signIn(page: Page, username = 'admin', password = 'admin') {
  await page.goto('/')
  await page.getByLabel(/username/i).fill(username)
  await page.getByLabel(/password/i).fill(password)
  const signedIn = page.waitForRequest((request) => request.headers().authorization?.startsWith('Bearer ') ?? false)
  await page.getByRole('button', { name: /log in/i }).click()
  return (await signedIn).headers().authorization
}
