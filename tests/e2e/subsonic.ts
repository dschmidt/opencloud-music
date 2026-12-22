import type { APIRequestContext } from '@playwright/test'

export const credentials = () => ({ u: 'admin', p: process.env.APP_TOKEN!, v: '1.16.1', c: 'e2e' })

export async function subsonic(api: APIRequestContext, endpoint: string, params: Record<string, string | string[]> = {}) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries({ ...credentials(), f: 'json', ...params })) {
    for (const v of [value].flat()) query.append(name, v)
  }
  const response = await api.get(`/rest/${endpoint}`, { params: query })
  return (await response.json())['subsonic-response']
}

export async function deletePlaylists(api: APIRequestContext, prefix: string) {
  const { playlists } = await subsonic(api, 'getPlaylists')
  for (const { id } of playlists.playlist.filter(({ name }) => name.startsWith(prefix))) {
    await subsonic(api, 'deletePlaylist', { id })
  }
}
