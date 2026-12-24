import { expect, test } from '@playwright/test'
import { remote } from 'webdriverio'

const appImage = process.env.APPIMAGE ?? ''
const navidromeUrl = process.env.APP_NAVIDROME_URL ?? ''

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
