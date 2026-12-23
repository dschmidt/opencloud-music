import { readdirSync, readFileSync } from 'node:fs'
import { chromium, expect, request, type FullConfig } from '@playwright/test'
import { signIn } from './opencloud'
import { subsonic } from './subsonic'

const fixtures = new URL('./fixtures/', import.meta.url)

export default async function setup(config: FullConfig) {
  const { baseURL } = config.projects[0].use
  const anonymous = await request.newContext({ baseURL, ignoreHTTPSErrors: true })
  for (const [path, answer] of [
    ['/status.php', 'productversion'],
    ['/rest/ping?f=json', 'opencloud-music']
  ]) {
    await expect
      .poll(() => anonymous.get(path).then((r) => r.text(), String), {
        message: `${path} answers`,
        timeout: 120_000
      })
      .toContain(answer)
  }

  const browser = await chromium.launch()
  let authorization: string | undefined
  // Chromium aborts requests while Docker still adds network interfaces.
  await expect(async () => {
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors: true })
    page.setDefaultTimeout(10_000)
    authorization = await signIn(page)
  }).toPass({ timeout: 60_000 })
  await browser.close()
  const created = await anonymous.post('/auth-app/tokens', {
    params: { expiry: '24h', label: 'e2e' },
    headers: { authorization: authorization! }
  })
  const { token } = await created.json()
  process.env.APP_TOKEN = token
  await anonymous.dispose()

  const api = await request.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Authorization: `Basic ${Buffer.from(`admin:${token}`).toString('base64')}` }
  })
  const drive = await (await api.get('/graph/v1.0/me/drive')).json()
  for (const name of ['Music', 'no-music']) {
    const folder = await api.fetch(`${drive.root.webDavUrl}/${name}`, { method: 'MKCOL' })
    expect([201, 405], `folder ${name}`).toContain(folder.status())
  }
  const files = readdirSync(fixtures).filter((name) => /\.(mp3|flac)$/.test(name))
  for (const name of files) {
    const upload = await api.put(`${drive.root.webDavUrl}/Music/${name}`, { data: readFileSync(new URL(name, fixtures)) })
    expect(upload.ok(), `upload of ${name}`).toBe(true)
  }
  const cover = await api.put(`${drive.root.webDavUrl}/station-cover.png`, {
    data: readFileSync(new URL('station-cover.png', fixtures))
  })
  expect(cover.ok(), 'upload of the station cover').toBe(true)
  await expect
    .poll(
      async () => {
        const { searchResult3 } = await subsonic(api, 'search3', { query: '', songCount: '500' })
        return searchResult3?.song?.length
      },
      { message: 'songs in the search index', timeout: 60_000 }
    )
    .toBe(files.filter((name) => name !== 'recording.mp3').length)
  await api.dispose()
}
