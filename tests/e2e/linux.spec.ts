import { expect, test } from '@playwright/test'
import { remote } from 'webdriverio'

const appImage = process.env.APPIMAGE ?? ''
const navidromeUrl = process.env.APP_NAVIDROME_URL ?? ''
const castDevice = process.env.APP_CAST_DEVICE ?? ''
const castStatus = process.env.APP_CAST_STATUS ?? ''

test.skip(!appImage || !navidromeUrl, 'runs with tauri-driver from app/linux, which sets APPIMAGE and APP_NAVIDROME_URL')

let app: Awaited<ReturnType<typeof remote>>

test.beforeAll(async () => {
  app = await remote({
    hostname: '127.0.0.1',
    port: 4444,
    logLevel: 'warn',
    capabilities: { 'tauri:options': { application: appImage } } as WebdriverIO.Capabilities
  })
})

test.afterAll(async () => {
  await app?.deleteSession()
})

test('the Linux app signs in to Navidrome and plays from there', async ({}, testInfo) => {
  const screenshot = (name: string) => app.saveScreenshot(testInfo.outputPath(`linux-${name}.png`))
  const byTestId = (id: string) => app.$(`[data-testid="${id}"]`)
  const input = (id: string) => app.$(`[data-testid="${id}"] input, input[data-testid="${id}"]`)
  const text = async (id: string) => (await byTestId(id)).getText()

  await input('music-sign-in-server').waitForDisplayed({ timeout: 60_000 })
  await screenshot('start')
  await input('music-sign-in-server').setValue(navidromeUrl)
  await expect.poll(() => text('music-sign-in-protocol')).toBe('Subsonic')
  await expect.poll(() => text('music-sign-in-detected')).toMatch(/^navidrome \d/)
  await input('music-sign-in-username').setValue('admin')
  await input('music-sign-in-password').setValue('admin')
  await screenshot('sign-in')
  await byTestId('music-sign-in-submit').click()

  const artist = byTestId('music-collection-browser').$('.//*[normalize-space(text())="Test Artist"]')
  await artist.waitForDisplayed({ timeout: 30_000 })
  await artist.doubleClick()
  await expect.poll(async () => app.$$('[data-testid="music-playlist"] tbody tr').length).toBe(3)
  await expect
    .poll(() => text('music-player-time'), { timeout: 15_000 })
    .toMatch(/^0:0[1-9] \/ 0:20$/)
  await screenshot('playing')
})

test('the Linux app plays on a Cast device of the network', async ({}, testInfo) => {
  test.skip(!castDevice, 'runs with the fake device of app/linux, which sets APP_CAST_DEVICE')
  const device = async () =>
    (await (await fetch(castStatus)).json()) as { running: boolean; player: string; loaded: string }
  const target = (name: string) =>
    app.$(`//*[contains(@class,"cast-menu-target")][.//*[normalize-space(text())="${name}"]]`)

  const reported = await app.execute(
    (addr) =>
      fetch('/api/presentation/receivers/test-speaker', {
        method: 'PUT',
        body: JSON.stringify({ name: 'Test Speaker', model: 'Speaker', addr })
      }).then((response) => response.status),
    castDevice
  )
  expect(reported).toBe(204)

  const button = app.$('[data-testid="cast-button"]')
  await button.waitForDisplayed({ timeout: 15_000 })
  await button.click()
  await target('Test Speaker').waitForDisplayed()
  await app.saveScreenshot(testInfo.outputPath('linux-cast-menu.png'))
  await target('Test Speaker').click()

  await expect.poll(async () => (await device()).player, { timeout: 30_000 }).toBe('PLAYING')
  const { loaded } = await device()
  expect(loaded).not.toContain('p=enc')
  const song = await fetch(loaded, { headers: { Range: 'bytes=0-99' } })
  expect(song.status).toBe(206)
  expect(song.headers.get('content-type')).toMatch(/^audio\//)
  await expect.poll(() => target('Test Speaker').getAttribute('aria-pressed')).toBe('true')
  await app.saveScreenshot(testInfo.outputPath('linux-cast-playing.png'))

  await app.$$('.cast-menu-target')[0].click()
  await expect.poll(async () => (await device()).running).toBe(false)
})
