import type { Page } from '@playwright/test'

export async function signIn(page: Page) {
  await page.goto('/')
  await page.getByLabel(/username/i).fill('admin')
  await page.getByLabel(/password/i).fill('admin')
  const signedIn = page.waitForRequest((request) => request.headers().authorization?.startsWith('Bearer ') ?? false)
  await page.getByRole('button', { name: /log in/i }).click()
  return (await signedIn).headers().authorization
}
