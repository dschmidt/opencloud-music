import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { unref } from 'vue'
import { connectMediaSession } from '../../src/player/mediaSession'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, getAlbumTracks } from './fixtures/library'

connectEngine(createFakeEngine)
vi.stubGlobal(
  'MediaMetadata',
  class {
    constructor(init: MediaMetadataInit) {
      Object.assign(this, init)
    }
  }
)

const handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {}
const session = {
  metadata: null as MediaMetadata | null,
  playbackState: 'none' as MediaSessionPlaybackState,
  setPositionState: vi.fn(),
  setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    handlers[action] = handler
  }
}
const getCoverUrl = vi.fn((coverArt: string): Promise<string | undefined> =>
  Promise.resolve(`blob:${coverArt}`)
)
connectMediaSession({ session: session as unknown as MediaSession, getCoverUrl })

const overkill = await getAlbumTracks('al-overkill')
const [aceOfSpades] = await getAlbumTracks('al-ace-of-spades')
const { currentTrack, isPlaying, position, append, clear, stop, tuneIn, seek } = usePlayer()

const act = async (action: MediaSessionAction, details: object = {}) => {
  handlers[action]?.({ action, ...details })
  await flushPromises()
}

describe('media session', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    await stop()
    await clear()
    await append(overkill)
    await flushPromises()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('tells the browser what plays, with its cover', () => {
    expect(session.metadata).toMatchObject({
      title: 'Overkill',
      artist: 'Motörhead',
      album: 'Overkill',
      artwork: [{ src: `blob:${overkill[0].coverArt}` }]
    })
    expect(session.playbackState).toBe('playing')
  })

  it('tells about a track whose cover cannot be loaded', async () => {
    await stop()
    await clear()
    getCoverUrl.mockResolvedValueOnce(undefined)
    await append([aceOfSpades])
    await flushPromises()
    expect(session.metadata).toMatchObject({ title: 'Ace of Spades' })
    expect(session.metadata).not.toHaveProperty('artwork')
  })

  it('tells nothing once the playlist is empty', async () => {
    await stop()
    await clear()
    await flushPromises()
    expect(session.metadata).toBeNull()
    expect(session.playbackState).toBe('none')
  })

  it('tells how far the track is', async () => {
    await seek(42)
    await flushPromises()
    expect(session.setPositionState).toHaveBeenLastCalledWith({
      duration: overkill[0].duration,
      position: 42,
      playbackRate: 1
    })
  })

  it('pauses and plays with the media keys', async () => {
    await act('pause')
    expect(unref(isPlaying)).toBe(false)
    expect(session.playbackState).toBe('paused')

    await act('pause')
    expect(unref(isPlaying)).toBe(false)

    await act('play')
    expect(unref(isPlaying)).toBe(true)
  })

  it('stops with the media key: nothing is told then', async () => {
    await act('stop')
    expect(unref(currentTrack)).toBeUndefined()
    expect(session.playbackState).toBe('none')
    expect(session.metadata).toBeNull()
  })

  it('changes the track and seeks with the media keys', async () => {
    await act('nexttrack')
    expect(unref(currentTrack)?.title).toBe('Stay Clean')
    expect(session.metadata).toMatchObject({ title: 'Stay Clean' })

    await act('previoustrack')
    expect(unref(currentTrack)?.title).toBe('Overkill')

    await act('seekto', { seekTime: 30 })
    expect(unref(position)).toBe(30)
  })

  it('tells no position for a station', async () => {
    await tuneIn(bob)
    await flushPromises()
    expect(session.metadata).toMatchObject({ title: 'Radio BOB' })
    expect(session.setPositionState).toHaveBeenLastCalledWith()
  })
})
