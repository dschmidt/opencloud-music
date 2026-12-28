import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './opencloud'
import { subsonic } from './subsonic'

const song = readFileSync(new URL('./fixtures/01-first.mp3', import.meta.url))
const stream = 'https://visual.example.com/live'

const open = async (page: Page, cors: boolean) => {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode) Object.assign(window, { heard: this })
      return connect.apply(this, args)
    } as typeof AudioNode.prototype.connect
  })
  await page.route(stream, (route) =>
    route.fulfill({
      contentType: 'audio/mpeg',
      // Playwright adds this header when it is missing
      headers: { 'Access-Control-Allow-Origin': cors ? '*' : 'https://visual.example.com' },
      body: song
    })
  )
  await signIn(page)
  await page.goto('/music')
}

/** the loudest sample that goes to the speakers within two seconds */
const getLevel = (page: Page) =>
  page.evaluate(async () => {
    const { heard } = window as unknown as { heard: AudioNode }
    const analyser = heard.context.createAnalyser()
    heard.connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let level = 0
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      analyser.getFloatTimeDomainData(samples)
      level = Math.max(level, ...samples.map(Math.abs))
    }
    return level
  })

const tuneIn = async (page: Page) => {
  await page.getByRole('tab', { name: 'Radio' }).click()
  await page.getByTestId('music-radio-browser').getByText('Visual Radio', { exact: true }).dblclick()
  await expect(page.getByTestId('music-player-title')).toHaveText('Visual Radio')
}
const showVisualization = (page: Page) => page.getByRole('tab', { name: 'Visualization' }).click()
const message = (page: Page) => page.getByTestId('music-visualization-message')

test.beforeEach(({ request }) =>
  subsonic(request, 'createInternetRadioStation', { name: 'Visual Radio', streamUrl: stream })
)

test.afterEach(async ({ request }) => {
  const { internetRadioStations } = await subsonic(request, 'getInternetRadioStations')
  for (const { id, name } of internetRadioStations.internetRadioStation) {
    if (name === 'Visual Radio') await subsonic(request, 'deleteInternetRadioStation', { id })
  }
})

test('the visualization hears songs and moves', async ({ page }) => {
  await open(page, true)
  await page.getByTestId('music-collection-browser').getByText('Test Artist', { exact: true }).dblclick()
  await showVisualization(page)
  expect(await getLevel(page)).toBeGreaterThan(0.01)
  await expect(message(page)).toBeHidden()

  const canvas = page.getByTestId('music-visualization').locator('canvas')
  const before = await canvas.screenshot()
  await page.waitForTimeout(500)
  expect(before.equals(await canvas.screenshot())).toBe(false)
})

for (const opensFirst of [true, false]) {
  test(`the visualization hears a station, opened ${opensFirst ? 'before' : 'after'} it plays`, async ({ page }) => {
    await open(page, true)
    if (opensFirst) await showVisualization(page)
    await tuneIn(page)
    await showVisualization(page)
    expect(await getLevel(page)).toBeGreaterThan(0.01)
    await expect(message(page)).toBeHidden()
  })
}

test('a station that does not permit a visualization still plays', async ({ page }) => {
  await open(page, false)
  await showVisualization(page)
  await tuneIn(page)
  await showVisualization(page)
  await expect(message(page)).toHaveText('This station does not permit a visualization.')
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  expect(await getLevel(page)).toBe(0)
})

test('every preset runs under the policy of OpenCloud Web', async ({ page }) => {
  test.slow()
  const errors: string[] = []
  page.on('pageerror', ({ message }) => errors.push(message))
  await open(page, true)
  await showVisualization(page)
  const canvas = page.getByTestId('music-visualization').locator('canvas')
  await expect(canvas).toHaveAttribute('data-preset', '0')
  for (let i = 1; i < 29; i++) {
    await canvas.click({ position: { x: 50, y: 50 } })
    await expect(canvas).toHaveAttribute('data-preset', String(i))
    await page.waitForTimeout(100)
  }
  expect(errors).toEqual([])
})
