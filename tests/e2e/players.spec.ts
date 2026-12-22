import { expect, test, type Page } from '@playwright/test'
import { deletePlaylists } from './subsonic'

const players = [
  {
    name: 'Aonsoku',
    url: process.env.AONSOKU_URL ?? 'https://aonsoku.localhost:9500',
    signIn: 'Connect',
    play: (page: Page) => page.getByRole('link', { name: 'Test Album' }).getByRole('button').click(),
    createPlaylist: async (page: Page, name: string) => {
      await page.getByText('Playlists', { exact: true }).last().locator('..').getByRole('button').click()
      const dialog = page.getByRole('dialog', { name: 'Create Playlist' })
      await dialog.getByRole('textbox').first().fill(name)
      await dialog.getByRole('button', { name: 'Create' }).click()
    },
    addToPlaylist: 'Add to playlist'
  },
  {
    name: 'Feishin',
    url: process.env.FEISHIN_URL ?? 'https://feishin.localhost:9500',
    signIn: 'Login',
    play: async (page: Page) => {
      await page.getByRole('link', { name: 'Test Album' }).first().click()
      await page.getByText('First Tone').first().dblclick()
    },
    createPlaylist: async (page: Page, name: string) => {
      await page.getByRole('button', { name: 'Playlists' }).getByRole('button').first().click()
      const dialog = page.getByRole('dialog', { name: 'Create Playlist' })
      await dialog.getByRole('textbox', { name: 'Name' }).fill(name)
      await dialog.getByRole('button', { name: 'Create' }).click()
    },
    addToPlaylist: 'Add to Playlist'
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

for (const player of players) {
  test(`${player.name} signs in and plays an album`, async ({ page }) => {
    await page.addInitScript(() => {
      window.played = new Set()
      const original = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        window.played.add(this)
        return original.apply(this)
      }
    })
    const cover = page.waitForResponse((response) => response.url().includes('/rest/getCoverArt') && response.ok())
    await signIn(page, player)
    await page.getByRole('link', { name: 'Albums', exact: true }).first().click()
    await player.play(page)
    await expect
      .poll(() => page.evaluate(() => Math.max(0, ...[...window.played].map((media) => media.currentTime))), {
        message: 'seconds played'
      })
      .toBeGreaterThan(2)
    await cover
  })
}

const prefix = 'Playlist from '

test.afterEach(({ request }) => deletePlaylists(request, prefix))

for (const [player, other] of [players, players.toReversed()]) {
  test(`${other.name} opens a playlist from ${player.name}`, async ({ page, browser }) => {
    const playlist = `${prefix}${player.name}`
    await signIn(page, player)
    await player.createPlaylist(page, playlist)
    await expect(page.getByRole('link', { name: playlist }).first()).toBeVisible()
    await page.getByRole('link', { name: 'Albums', exact: true }).first().click()
    await page.getByRole('link', { name: 'Test Album' }).last().click()
    for (const title of ['Third Tone', 'First Tone']) {
      await page.getByRole('row').getByText(title).first().click({ button: 'right' })
      await page.getByRole('menuitem', { name: player.addToPlaylist }).first().hover()
      const added = page.waitForResponse((response) => response.url().includes('/rest/updatePlaylist'))
      await page.getByRole('menu').getByText(playlist).click()
      if (player.name === 'Feishin') await page.keyboard.press('Escape')
      await added
    }

    const elsewhere = await (await browser.newContext()).newPage()
    await signIn(elsewhere, other)
    await elsewhere.getByRole('link', { name: playlist }).first().click()
    await expect(elsewhere.getByRole('row').filter({ hasText: 'Tone' })).toContainText(['Third Tone', 'First Tone'])
  })
}
