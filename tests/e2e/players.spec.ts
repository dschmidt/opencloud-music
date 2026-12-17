import { expect, test, type Page } from '@playwright/test'

const players = [
  {
    name: 'Aonsoku',
    url: process.env.AONSOKU_URL ?? 'https://aonsoku.localhost:9500',
    signIn: 'Connect',
    play: (page: Page) => page.getByRole('link', { name: 'Test Album' }).getByRole('button').click()
  },
  {
    name: 'Feishin',
    url: process.env.FEISHIN_URL ?? 'https://feishin.localhost:9500',
    signIn: 'Login',
    play: async (page: Page) => {
      await page.getByRole('link', { name: 'Test Album' }).first().click()
      await page.getByText('First Tone').first().dblclick()
    }
  }
]

for (const { name, url, signIn, play } of players) {
  test(`${name} signs in and plays an album`, async ({ page }) => {
    await page.addInitScript(() => {
      window.played = new Set()
      const original = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        window.played.add(this)
        return original.apply(this)
      }
    })
    const cover = page.waitForResponse((response) => response.url().includes('/rest/getCoverArt') && response.ok())
    const releaseNotes = page.getByRole('button', { name: 'Dismiss' })
    await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())

    await page.goto(url)
    await page.locator('input[name=username]').or(page.getByLabel(/username/i)).first().fill('admin')
    await page.locator('input[type=password]').fill(process.env.APP_TOKEN!)
    await page.getByRole('button', { name: signIn, exact: true }).click()

    await page.getByRole('link', { name: 'Albums', exact: true }).first().click()
    await play(page)
    await expect
      .poll(() => page.evaluate(() => Math.max(0, ...[...window.played].map((media) => media.currentTime))), {
        message: 'seconds played'
      })
      .toBeGreaterThan(2)
    await cover
  })
}
