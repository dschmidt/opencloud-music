import { describe, expect, it, vi } from 'vitest'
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

const [overkill] = await getAlbumTracks('al-overkill')

describe('stream URL', () => {
  it('signs the URL of a track', async () => {
    expect(await useStreamUrl()(overkill)).toBe(
      'https://cloud.test/dav/spaces/al-overkill-1#signed-for-lemmy'
    )
  })

  it('goes to a station itself, always over https', async () => {
    expect(await useStreamUrl()(wacken)).toBe('https://wacken.test/live')
    expect(await useStreamUrl()(bob)).toBe('https://bob.test/live')
  })
})
