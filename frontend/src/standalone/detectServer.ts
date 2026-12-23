import { toBaseUrl } from './sessionHttp'

/** the API the server has: Subsonic, or OpenCloud, which the shell translates to Subsonic */
export type Protocol = 'subsonic' | 'opencloud'

export type DetectedServer =
  | {
      kind: 'found'
      protocol: Protocol
      name: string
      version?: string
      apiUrl: string
      /** the password is an app token of OpenCloud */
      asksForAppToken: boolean
    }
  | { kind: 'none' }

/** where the shell answers what runs at the address */
export const detectUrl = (base: string) =>
  new URL(`/api/standalone/detect?${new URLSearchParams({ url: base })}`, window.location.href).href

/** asks the shell, a page may not read a foreign OpenCloud */
export async function detectServer(serverUrl: string): Promise<DetectedServer> {
  const base = toBaseUrl(serverUrl)
  if (!URL.canParse(base) || !/^https?:$/.test(new URL(base).protocol)) {
    return { kind: 'none' }
  }
  try {
    const response = await fetch(detectUrl(base))
    const answer = (await response.json()) as {
      protocol?: Protocol
      name?: string
      version?: string
      api?: string
      appToken?: boolean
    }
    if (!answer.protocol || !answer.api) {
      return { kind: 'none' }
    }
    return {
      kind: 'found',
      protocol: answer.protocol,
      name: answer.name || 'Subsonic',
      version: answer.version || undefined,
      apiUrl: new URL(answer.api, window.location.href).href,
      asksForAppToken: !!answer.appToken
    }
  } catch {
    return { kind: 'none' }
  }
}
