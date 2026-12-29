import { unref, watch } from 'vue'
import type {
  CastMedia,
  CastPlayback,
  CastPlaybackState,
  CastSession
} from '@opencloud-eu/cast-pkg'
import type { Track } from '../library/types'
import { MAX_FAILURES_IN_A_ROW } from './audioEngine'
import {
  EngineError,
  type EngineCapabilities,
  type EngineItem,
  type EngineState,
  type PlaybackEngine
} from './engine'

export interface CastEngine extends PlaybackEngine {
  /** stops following the device */
  release(): void
}

/** a session that plays media that takes time */
export type PlayingSession = CastSession & Required<Pick<CastSession, 'show' | 'playback'>>

export const canPlay = (session: CastSession | null): session is PlayingSession =>
  !!session?.show && !!session.playback

/**
 * Plays on a device of a cast session. A device that takes the next item goes on with it by
 * itself. Another one plays one media at a time, so the engine hands it the next item when the
 * device tells that it is through with one.
 */
export function createCastEngine({
  session,
  getMedia
}: {
  session: PlayingSession
  getMedia: (track: Track) => Promise<CastMedia>
}): CastEngine {
  const playback: CastPlayback = session.playback
  const capabilities: EngineCapabilities = {
    seek: true,
    gapless: !!playback.setNext,
    volume: 'slider'
  }
  const listeners = new Set<(state: EngineState) => void>()
  const errorListeners = new Set<(item: EngineItem, error: EngineError) => void>()
  const endListeners = new Set<(item: EngineItem) => void>()
  let current: EngineItem | undefined
  let next: EngineItem | undefined
  /** what the device got for the current item, and for the one it goes on with */
  let media: CastMedia | undefined
  let handed: { item: EngineItem; media: CastMedia } | undefined
  /** whether the device told about the media of the current item */
  let isOnDevice = false
  let isBuffering = false
  /** the device let go of the current item: playing it means handing it over again */
  let isResting = false
  let isPlaying = false
  let position = { seconds: 0, at: Date.now() }
  let failures = 0
  /** the last volume of the device that was to be heard, once it had one */
  let audibleVolume = unref(playback.volume) || undefined
  let generation = 0
  let handing = 0
  /** ends when the device has the current item, what follows it can only be handed over then */
  let shown: Promise<void> = Promise.resolve()

  const getState = (): EngineState => ({
    itemId: current?.id,
    nextItemId: next?.id,
    isPlaying,
    position: { ...position, rate: isPlaying && isOnDevice && !isBuffering ? 1 : 0 },
    volume: unref(playback.volume),
    capabilities
  })

  function emit() {
    const state = getState()
    listeners.forEach((listener) => listener(state))
  }

  const toError = (error: unknown) =>
    error instanceof EngineError
      ? error
      : new EngineError(error instanceof Error ? error.message : String(error), 'other')

  /** hands the device what follows the current item, if it takes that. the last call counts. */
  async function handNext() {
    handing += 1
    const mine = handing
    const item = next
    if (!playback.setNext) {
      return
    }
    await shown
    try {
      const described = item ? await getMedia(item.track) : undefined
      if (mine !== handing || !media) {
        return
      }
      await playback.setNext(described)
      if (mine === handing) {
        handed = item && described ? { item, media: described } : undefined
      }
    } catch (error) {
      // the device keeps what it had, and the engine hands the item over when it is its turn
      console.error(error)
    }
  }

  function show(item: EngineItem, startsAt = 0) {
    generation += 1
    const mine = generation
    current = item
    media = undefined
    handed = undefined
    isOnDevice = false
    isBuffering = false
    isResting = false
    position = { seconds: startsAt, at: Date.now() }
    emit()
    shown = (async () => {
      try {
        const described = await getMedia(item.track)
        if (mine !== generation) {
          return
        }
        media = described
        await session.show(described, { position: position.seconds, autoplay: isPlaying })
      } catch (error) {
        if (mine === generation) {
          fail(toError(error))
        }
      }
    })()
    shown.then(() => mine === generation && media && handNext())
  }

  function rest() {
    media = undefined
    handed = undefined
    isResting = true
    isPlaying = false
  }

  function advance() {
    const ended = current
    const item = next
    next = undefined
    if (item) {
      show(item)
    } else {
      rest()
      position = { seconds: 0, at: Date.now() }
      emit()
    }
    if (ended) {
      endListeners.forEach((listener) => listener(ended))
    }
  }

  function fail(error: EngineError) {
    const item = current
    if (!item) {
      return
    }
    errorListeners.forEach((listener) => listener(item, error))
    failures += 1
    if (failures >= MAX_FAILURES_IN_A_ROW) {
      failures = 0
      rest()
      emit()
      return
    }
    advance()
  }

  function followDevice(state: CastPlaybackState | null) {
    if (!media) {
      return
    }
    let ended: EngineItem | undefined
    if (state && handed && state.media.url === handed.media.url) {
      // the device went on by itself
      if (handed.item.id !== next?.id) {
        // with an item that is not the next one any more
        if (!next) {
          ask(playback.stop())
        }
        advance()
        return
      }
      ended = current
      current = next
      media = handed.media
      next = undefined
      handed = undefined
      generation += 1
      handing += 1
    } else if (state?.media.url !== media.url) {
      // the device still tells about what it played before, or someone else took it over
      if (isOnDevice) {
        rest()
        emit()
      }
      return
    }
    isOnDevice = true
    isBuffering = state.status === 'loading'
    if (state.status !== 'loading' && state.status !== 'ended' && state.status !== 'failed') {
      position = { seconds: state.position, at: state.at }
      isPlaying = state.status === 'playing'
      failures = isPlaying ? 0 : failures
    }
    if (ended) {
      const item = ended
      emit()
      endListeners.forEach((listener) => listener(item))
    }
    if (state.status === 'ended') {
      advance()
      return
    }
    if (state.status === 'failed') {
      fail(new EngineError('The device cannot play this file.', 'format'))
      return
    }
    if (!ended) {
      emit()
    }
  }

  const stops = [
    watch(() => unref(playback.state), followDevice, { flush: 'sync' }),
    watch(
      () => unref(playback.volume),
      (volume) => {
        audibleVolume = volume || audibleVolume
        emit()
      },
      { flush: 'sync' }
    )
  ]

  const done = Promise.resolve()
  // the device did not follow: what it does instead is the truth
  const ask = (command: Promise<void>) => command.catch(() => followDevice(unref(playback.state)))

  return {
    getState: () => Promise.resolve(getState()),
    load(item, { autoplay = false, position: startsAt = 0 } = {}) {
      failures = 0
      isPlaying = autoplay && !!item
      if (item) {
        show(item, startsAt)
        return done
      }
      generation += 1
      current = undefined
      media = undefined
      handed = undefined
      isResting = false
      position = { seconds: 0, at: Date.now() }
      emit()
      ask(playback.stop())
      return done
    },
    setNext(item) {
      next = item
      emit()
      // a device that still waits for the current item gets what follows once it has that one
      if (media) {
        handNext()
      }
      return done
    },
    play() {
      if (!current) {
        return done
      }
      // the time moves on from now, not from when the device paused
      position = { seconds: position.seconds, at: Date.now() }
      isPlaying = true
      if (isResting) {
        show(current, position.seconds)
        return done
      }
      emit()
      return media ? ask(playback.play()) : done
    },
    pause() {
      if (isPlaying && isOnDevice && !isBuffering) {
        const now = Date.now()
        position = { seconds: position.seconds + (now - position.at) / 1000, at: now }
      }
      isPlaying = false
      emit()
      return media ? ask(playback.pause()) : done
    },
    seek(newPosition) {
      if (!current) {
        return done
      }
      position = { seconds: newPosition, at: Date.now() }
      emit()
      return media ? ask(playback.seek(newPosition)) : done
    },
    setVolume: (volume) => ask(playback.setVolume(volume)),
    toggleMute() {
      if (unref(playback.volume) > 0) {
        return ask(playback.setVolume(0))
      }
      return audibleVolume ? ask(playback.setVolume(audibleVolume)) : done
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    onError(listener) {
      errorListeners.add(listener)
      return () => {
        errorListeners.delete(listener)
      }
    },
    onEnded(listener) {
      endListeners.add(listener)
      return () => {
        endListeners.delete(listener)
      }
    },
    release() {
      generation += 1
      handing += 1
      stops.forEach((stop) => stop())
    }
  }
}
