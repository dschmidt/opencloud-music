import type { Http } from '../library/subsonic'
import type { Session } from './session'

const client = 'opencloud-music'
const apiVersion = '1.16.1'

const toHex = (text: string) =>
  [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export const toBaseUrl = (serverUrl: string) => serverUrl.trim().replace(/\/+$/, '')

/** the URL of an endpoint, with the parameters that every request carries */
export function restUrl(serverUrl: string, endpoint: string, params: Record<string, unknown> = {}) {
  const url = new URL(`${toBaseUrl(serverUrl)}/rest/${endpoint}`)
  Object.entries({ ...params, v: apiVersion, c: client }).forEach(([key, value]) => {
    if (value !== undefined) {
      url.searchParams.set(key, String(value))
    }
  })
  return url.href
}

/** the credentials go along in the query, as the specification wants it for media URLs too */
export const sessionUrl = (
  { serverUrl, username, password }: Session,
  endpoint: string,
  params: Record<string, unknown> = {}
) => restUrl(serverUrl, endpoint, { ...params, u: username, p: `enc:${toHex(password)}` })

export function createSessionHttp(getSession: () => Session | undefined): Http {
  return {
    async get<T>(
      endpoint: string,
      config?: { params?: Record<string, unknown>; responseType?: 'blob' }
    ) {
      const session = getSession()
      if (!session) {
        throw new Error('Not signed in')
      }
      const response = await fetch(sessionUrl(session, endpoint, config?.params))
      if (!response.ok) {
        throw new Error(`Request failed with status code ${response.status}`)
      }
      const data = config?.responseType === 'blob' ? await response.blob() : await response.json()
      return { data: data as T }
    }
  }
}
