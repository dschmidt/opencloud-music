import { vi } from 'vitest'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

/** what a server answers before anyone signs in, by the start of the URL */
export const answersBeforeSignIn: Record<string, () => Response> = {
  'https://navidrome.test/rest/ping': () =>
    json({
      'subsonic-response': {
        status: 'failed',
        type: 'navidrome',
        serverVersion: '0.65.0',
        error: { code: 10, message: "missing parameter: 'u'" }
      }
    }),
  'https://cloud.test/status.php': () =>
    json({ productname: 'OpenCloud', productversion: '9.4.0' }),
  'https://cloud.test/rest/ping': () =>
    json({
      'subsonic-response': { status: 'failed', type: 'opencloud-music', serverVersion: '1.2.0' }
    }),
  'https://bare-cloud.test/status.php': () =>
    json({ productname: 'OpenCloud', productversion: '9.4.0' }),
  'https://website.test/': () => new Response('<!doctype html>', { status: 200 })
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
