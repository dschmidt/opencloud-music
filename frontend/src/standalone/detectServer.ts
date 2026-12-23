import { restUrl, toBaseUrl } from './sessionHttp'

/** the API the player talks to the server with */
export type Protocol = 'subsonic'

export type DetectedServer =
  | { kind: 'found'; protocol: Protocol; name: string; version?: string; isOpenCloud: boolean }
  | { kind: 'none' }

const OPENCLOUD_MUSIC = 'opencloud-music'

async function getJson(url: string) {
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' } })
    return (await response.json()) as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** asks without credentials: a Subsonic server answers a ping with an error envelope that names it */
export async function detectServer(serverUrl: string): Promise<DetectedServer> {
  const base = toBaseUrl(serverUrl)
  if (!URL.canParse(base) || !/^https?:$/.test(new URL(base).protocol)) {
    return { kind: 'none' }
  }
  const ping = await getJson(restUrl(base, 'ping', { f: 'json' }))
  const answer = ping?.['subsonic-response'] as
    { type?: string; serverVersion?: string } | undefined
  if (!answer) {
    return { kind: 'none' }
  }
  const isOpenCloud = answer.type === OPENCLOUD_MUSIC
  return {
    kind: 'found',
    protocol: 'subsonic',
    name: isOpenCloud ? 'OpenCloud Music' : (answer.type ?? 'Subsonic'),
    version: answer.serverVersion,
    isOpenCloud
  }
}
