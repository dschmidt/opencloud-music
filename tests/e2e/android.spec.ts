import { writeFile } from 'node:fs/promises'
import { _android as android, expect, test, type AndroidDevice } from '@playwright/test'

const pkg = 'io.github.dschmidt.opencloud_music'
const navidromeUrl = process.env.ANDROID_NAVIDROME_URL ?? ''
const recording = '/sdcard/music-e2e.mp4'

test.skip(!navidromeUrl, 'runs in the emulator of app/android, which sets ANDROID_NAVIDROME_URL')

let device: AndroidDevice

test.beforeAll(async () => {
  ;[device] = await android.devices()
  await device.shell(`am force-stop ${pkg}`)
})

test.afterAll(async () => {
  await device?.close()
})

/** records the screen until the returned function gets called, which saves the video */
function recordScreen(path: string) {
  const done = device.shell(`screenrecord --bit-rate 4000000 --time-limit 170 ${recording}`)
  return async () => {
    await device.shell('pkill -INT screenrecord')
    await done
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await writeFile(path, await device.shell(`cat ${recording}`))
  }
}

test('the Android app signs in to Navidrome and plays from there', async ({}, testInfo) => {
  const stopRecording = recordScreen(testInfo.outputPath('android.mp4'))
  const screenshot = (name: string) =>
    device.screenshot({ path: testInfo.outputPath(`android-${name}.png`) })
  try {
    await device.shell(`monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`)
    const page = await (await device.webView({ pkg })).page()

    const server = page.getByLabel('Server', { exact: true })
    await expect(server).toBeVisible({ timeout: 60_000 })
    await screenshot('start')
    await server.fill(navidromeUrl)
    await expect(page.getByTestId('music-sign-in-protocol')).toHaveText('Subsonic')
    await expect(page.getByTestId('music-sign-in-detected')).toContainText(/^navidrome \d/)
    await page.getByLabel('Username').fill('admin')
    await page.getByLabel('Password', { exact: true }).fill('admin')
    await screenshot('sign-in')
    await page.getByTestId('music-sign-in-submit').click()

    await page.getByRole('button', { name: /menu/i }).first().click()
    await page
      .getByTestId('music-collection-browser')
      .getByText('Test Artist', { exact: true })
      .dblclick()
    await expect(page.getByTestId('music-playlist').locator('tbody tr')).toHaveCount(3)
    await page.getByRole('button', { name: /close/i }).first().click()
    await expect(page.getByTestId('music-player-time')).toHaveText(/^0:0[1-9] \/ 0:20$/, {
      timeout: 15_000
    })
    await screenshot('playing')
  } finally {
    await stopRecording()
  }
})
