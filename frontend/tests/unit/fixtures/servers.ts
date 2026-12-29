import { vi } from 'vitest'
import { detectUrl } from '../../../src/standalone/detectServer'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

/** what the shell finds at an address before anyone signs in */
export const answersBeforeSignIn: Record<string, () => Response> = {
  [detectUrl('https://navidrome.test')]: () =>
    json({
      protocol: 'subsonic',
      name: 'navidrome',
      version: '0.65.0',
      api: 'https://navidrome.test'
    }),
  [detectUrl('https://music-cloud.test')]: () =>
    json({
      protocol: 'subsonic',
      name: 'OpenCloud Music',
      version: '1.2.0',
      api: 'https://music-cloud.test',
      appToken: true
    }),
  [detectUrl('https://cloud.test')]: () =>
    json({
      protocol: 'opencloud',
      name: 'OpenCloud',
      version: '9.4.0',
      api: '/opencloud/Y2xvdWQ',
      appToken: true
    }),
  [detectUrl('https://website.test')]: () => json({})
}

/** answers by the start of the URL, and fails like an unreachable server otherwise */
export function stubFetch(answers: Record<string, (url: URL) => Response>) {
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input)
    const match = Object.keys(answers)
      .sort((a, b) => b.length - a.length)
      .find((start) => url.href.startsWith(start))
    if (!match) {
      throw new TypeError('Failed to fetch')
    }
    return answers[match](url)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
