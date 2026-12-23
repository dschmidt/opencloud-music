import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { subsonic } from './subsonic'

const players = [
  {
    name: 'Aonsoku',
    url: process.env.AONSOKU_URL ?? 'https://aonsoku.localhost:9500',
    signIn: 'Connect',
    play: (page: Page) => page.getByRole('link', { name: 'Test Album' }).getByRole('button').click(),
    addStation: 'Add Radio',
    stationFields: ['name', 'homepage', 'stream'],
    playStation: (page: Page, name: string) => page.getByRole('row').filter({ hasText: name }).dblclick()
  },
  {
    name: 'Feishin',
    url: process.env.FEISHIN_URL ?? 'https://feishin.localhost:9500',
    signIn: 'Login',
    play: async (page: Page) => {
      await page.getByRole('link', { name: 'Test Album' }).first().click()
      await page.getByText('First Tone').first().dblclick()
    },
    addStation: 'Create Radio Station',
    stationFields: ['name', 'stream', 'homepage'],
    playStation: (page: Page, name: string) => page.getByRole('main').getByText(name).click()
  }
]

type Player = (typeof players)[number]

const signIn = async (page: Page, { url, signIn }: Player) => {
  const releaseNotes = page.getByRole('button', { name: 'Dismiss' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())
  await page.goto(url)
  await page.locator('input[name=username]').or(page.getByLabel(/username/i)).first().fill('admin')
  await page.locator('input[type=password]').fill(process.env.APP_TOKEN!)
  await page.getByRole('button', { name: signIn, exact: true }).click()
}

const watchPlayback = (page: Page) =>
  page.addInitScript(() => {
    window.played = new Set()
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.played.add(this)
      return original.apply(this)
    }
  })

const expectPlayback = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => Math.max(0, ...[...window.played].map((media) => media.currentTime))), {
      message: 'seconds played'
    })
    .toBeGreaterThan(1)

for (const player of players) {
  test(`${player.name} signs in and plays an album`, async ({ page }) => {
    await watchPlayback(page)
    const cover = page.waitForResponse((response) => response.url().includes('/rest/getCoverArt') && response.ok())
    await signIn(page, player)
    await page.getByRole('link', { name: 'Albums', exact: true }).first().click()
    await player.play(page)
    await expectPlayback(page)
    await cover
  })
}

test.afterEach(async ({ request }) => {
  const { internetRadioStations } = await subsonic(request, 'getInternetRadioStations')
  for (const { id, name } of internetRadioStations.internetRadioStation) {
    if (name.startsWith('Station from ')) await subsonic(request, 'deleteInternetRadioStation', { id })
  }
})

test('a radio station from Aonsoku and Feishin plays in the other one', async ({ browser }) => {
  const pages = await Promise.all(
    players.map(async (player) => {
      const page = await (await browser.newContext()).newPage()
      await watchPlayback(page)
      await page.route('https://radio.example.com/**', (route) =>
        route.fulfill({
          contentType: 'audio/mpeg',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: readFileSync(new URL('./fixtures/01-first.mp3', import.meta.url))
        })
      )
      await signIn(page, player)
      return page
    })
  )
  for (const [i, { name, addStation, stationFields }] of players.entries()) {
    const values: Record<string, string> = {
      name: `Station from ${name}`,
      stream: `https://radio.example.com/${name}`,
      homepage: 'https://radio.example.com'
    }
    await pages[i].getByRole('link', { name: /^Radio/ }).first().click()
    await pages[i].getByRole('button', { name: addStation }).first().click()
    const dialog = pages[i].getByRole('dialog', { name: addStation })
    for (const [n, field] of stationFields.entries()) await dialog.getByRole('textbox').nth(n).fill(values[field])
    await dialog.getByRole('button', { name: /^(Save|Create)$/ }).click()
    await expect(pages[i].getByRole('main').getByText(values.name).first()).toBeVisible()
  }
  for (const [i, player] of players.entries()) {
    await pages[i].reload()
    await player.playStation(pages[i], `Station from ${players[1 - i].name}`)
    await expectPlayback(pages[i])
  }
})
