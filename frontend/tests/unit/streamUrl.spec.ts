import { afterEach, describe, expect, it, vi } from 'vitest'
import { bob, getAlbumTracks, wacken } from './fixtures/library'

const signUrl = vi.fn((url: string, user: string) => Promise.resolve(`${url}#signed-for-${user}`))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useClientService: () => ({ ocs: { signUrl } }),
  useConfigStore: () => ({ serverUrl: 'https://cloud.test/' }),
  useUserStore: () => ({ user: { onPremisesSamAccountName: 'lemmy' } })
}))
vi.mock('@opencloud-eu/web-client', () => ({
  urlJoin: (...parts: string[]) => parts.map((part) => part.replace(/^\/|\/$/g, '')).join('/')
}))

import { useStreamUrl } from '../../src/player/streamUrl'
import { setStandaloneConfig } from '../../src/standalone/config'
import { session } from '../../src/standalone/session'

const [overkill] = await getAlbumTracks('al-overkill')

afterEach(() => {
  setStandaloneConfig(undefined)
  session.value = undefined
})

describe('stream URL', () => {
  it('signs the URL of a track', async () => {
    expect(await useStreamUrl()(overkill)).toBe(
      'https://cloud.test/dav/spaces/al-overkill-1#signed-for-lemmy'
    )
  })

  it('streams from the server it signed in to, when standalone', async () => {
    setStandaloneConfig({})
    session.value = {
      serverUrl: 'https://navidrome.test',
      protocol: 'subsonic',
      apiUrl: 'https://navidrome.test',
      username: 'lemmy',
      password: 'ace'
    }
    const url = new URL(await useStreamUrl()(overkill))
    expect(url.origin + url.pathname).toBe('https://navidrome.test/rest/stream')
    expect(url.searchParams.get('id')).toBe('al-overkill-1')
    expect(url.searchParams.get('u')).toBe('lemmy')
    expect(await useStreamUrl()(wacken)).toBe('https://wacken.test/live')
  })

  it('goes to a station itself, always over https', async () => {
    expect(await useStreamUrl()(wacken)).toBe('https://wacken.test/live')
    expect(await useStreamUrl()(bob)).toBe('https://bob.test/live')
  })
})
