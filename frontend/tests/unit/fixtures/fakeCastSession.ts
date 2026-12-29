import { vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import type {
  CastMedia,
  CastPlaybackState,
  CastSessionClose,
  CastShowOptions,
  CastTarget
} from '../../../src/cast/castPkg'
import type { PlayingSession } from '../../../src/player/castEngine'

/**
 * A session with a device that plays media that takes time. With `takesNext` the device goes on
 * with the next media by itself.
 */
export function createFakeCastSession({
  target = { id: 'tv', name: 'Living room', kinds: ['audio'] },
  volume: deviceVolume = 0.5,
  takesNext = false
}: { target?: CastTarget; volume?: number; takesNext?: boolean } = {}) {
  const state = shallowRef<CastPlaybackState | null>(null)
  const volume = ref(deviceVolume)
  const closed = ref<CastSessionClose | null>(null)
  let nextMedia: CastMedia | undefined
  /** what the device does, as it tells it */
  const tell = (change: Partial<CastPlaybackState>) => {
    state.value = state.value && { ...state.value, at: Date.now(), ...change }
  }
  const done = () => Promise.resolve()
  const setNext = vi.fn((media?: CastMedia) => {
    nextMedia = media
    return done()
  })
  const session = {
    target,
    closed,
    show: vi.fn((media: CastMedia, { position = 0, autoplay = true }: CastShowOptions = {}) => {
      nextMedia = undefined
      state.value = { media, status: autoplay ? 'playing' : 'paused', position, at: Date.now() }
      return done()
    }),
    playback: {
      state,
      volume,
      play: vi.fn(() => {
        tell({ status: 'playing' })
        return done()
      }),
      pause: vi.fn(() => {
        tell({ status: 'paused' })
        return done()
      }),
      seek: vi.fn((position: number) => {
        tell({ position })
        return done()
      }),
      stop: vi.fn(() => {
        state.value = null
        return done()
      }),
      setVolume: vi.fn((level: number) => {
        volume.value = level
        return done()
      }),
      ...(takesNext && { setNext })
    },
    end: vi.fn(() => {
      closed.value = 'ended'
      return done()
    })
  } satisfies PlayingSession
  return Object.assign(session, {
    tell,
    /** the device plays its media to the end, and goes on with the next one it took */
    finish() {
      const media = nextMedia
      nextMedia = undefined
      if (media) {
        state.value = { media, status: 'playing', position: 0, at: Date.now() }
        return
      }
      tell({ status: 'ended', position: state.value?.media.duration ?? state.value?.position })
    }
  })
}

export type FakeCastSession = ReturnType<typeof createFakeCastSession>
