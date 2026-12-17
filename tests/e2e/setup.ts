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
    ['/config.json', 'openIdConnect'],
    ['/.well-known/openid-configuration', 'authorization_endpoint'],
    ['/rest/ping?f=json', 'opencloud-music']
  ]) {
    await expect
      .poll(() => anonymous.get(path).then((r) => r.text(), String), {
        message: `${path} answers`,
        timeout: 120_000
      })
      .toContain(answer)
  }
  await anonymous.dispose()

  const browser = await chromium.launch()
  const page = await browser.newPage({ baseURL, ignoreHTTPSErrors: true })
  const created = await page.request.post('/auth-app/tokens', {
    params: { expiry: '24h', label: 'e2e' },
    headers: { authorization: await signIn(page) }
  })
  const { token } = await created.json()
  process.env.APP_TOKEN = token
  await browser.close()

  const api = await request.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Authorization: `Basic ${Buffer.from(`admin:${token}`).toString('base64')}` }
  })
  const drive = await (await api.get('/graph/v1.0/me/drive')).json()
  const files = readdirSync(fixtures).filter((name) => /\.(mp3|flac)$/.test(name))
  for (const name of files) {
    const upload = await api.put(`${drive.root.webDavUrl}/${name}`, { data: readFileSync(new URL(name, fixtures)) })
    expect(upload.ok(), `upload of ${name}`).toBe(true)
  }
  await expect
    .poll(
      async () => {
        const { searchResult3 } = await subsonic(api, 'search3', { query: '', songCount: '500' })
        return searchResult3?.song?.length
      },
      { message: 'songs in the search index', timeout: 60_000 }
    )
    .toBe(files.length)
  await api.dispose()
}
