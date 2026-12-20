import type { Track } from '../library/types'
import {
  EngineError,
  type EngineCapabilities,
  type EngineItem,
  type EngineState,
  type PlaybackEngine
} from './engine'

/** how long before the end of an item the next one starts to load, in seconds */
export const PRELOAD_BEFORE_END = 20
/** URLs expire. After a failure one older than this gets replaced instead of given up, in ms. */
export const URL_MAX_AGE = 60_000
export const MAX_FAILURES_IN_A_ROW = 3
/** while the time passes, a state comes this often, so a player that counts along stays on time, in ms */
export const RESYNC_INTERVAL = 15_000

const capabilities: EngineCapabilities = { seek: true, gapless: false, volume: 'slider' }

/** a failed request for the URL: refused (`auth`), unanswered (`network`) or anything else */
function toEngineError(error: unknown): EngineError {
  if (error instanceof EngineError) {
    return error
  }
  const message = error instanceof Error ? error.message : String(error)
  const { response, request } = (error ?? {}) as {
    response?: { status?: number }
    request?: unknown
  }
  if (response?.status === 401 || response?.status === 403) {
    return new EngineError(message, 'auth')
  }
  if (request && !response) {
    return new EngineError(message, 'network')
  }
  return new EngineError(message, 'other')
}

const mediaErrorReasons: Record<number, EngineError['reason']> = {
  2: 'network',
  3: 'format',
  4: 'format'
}

export type AudioElement = Pick<
  HTMLAudioElement,
  | 'src'
  | 'currentTime'
  | 'duration'
  | 'volume'
  | 'paused'
  | 'ended'
  | 'preload'
  | 'error'
  | 'play'
  | 'pause'
  | 'load'
  | 'removeAttribute'
  | 'addEventListener'
>

interface Deck {
  audio: AudioElement
  item?: EngineItem
  /** where the item starts, in seconds: the element knows it once it has the URL */
  startsAt: number
  /** when the URL of the item arrived, `undefined` as long as the element has none */
  loadedAt?: number
  hasFailed: boolean
  /** counts what the deck was asked to hold, so that an answer for something older can be told */
  generation: number
}

/**
 * Plays in the browser. It has two audio elements: one plays, the other one loads the next item
 * shortly before the end, so that it starts without waiting for the network.
 */
export function createAudioEngine({
  getUrl,
  createAudio = () => new Audio()
}: {
  getUrl: (track: Track) => Promise<string>
  createAudio?: () => AudioElement
}): PlaybackEngine {
  const listeners = new Set<(state: EngineState) => void>()
  const errorListeners = new Set<(item: EngineItem, error: EngineError) => void>()
  const endListeners = new Set<(item: EngineItem) => void>()
  let next: EngineItem | undefined
  let isPlaying = false
  /** whether the time of the active element passes: it waits for data after a start or a seek */
  let isFlowing = false
  let volume = 1
  let failures = 0
  let active = createDeck()
  let standby = createDeck()

  const getState = (): EngineState => ({
    itemId: active.item?.id,
    nextItemId: next?.id,
    isPlaying,
    position: {
      seconds: getPosition(active),
      at: Date.now(),
      rate: isPlaying && isFlowing ? 1 : 0
    },
    volume,
    capabilities
  })

  let emittedAt = 0

  function emit() {
    const state = getState()
    emittedAt = state.position.at
    listeners.forEach((listener) => listener(state))
  }

  function setFlowing(deck: Deck, value: boolean) {
    if (deck === active && isFlowing !== value) {
      isFlowing = value
      emit()
    }
  }

  function getPosition({ item, loadedAt, startsAt, audio }: Deck) {
    if (!item) {
      return 0
    }
    return loadedAt === undefined ? startsAt : audio.currentTime
  }

  function createDeck() {
    const audio = createAudio()
    audio.preload = 'auto'
    const deck: Deck = { audio, startsAt: 0, hasFailed: false, generation: 0 }
    audio.addEventListener('timeupdate', () => {
      if (deck !== active) {
        return
      }
      preloadNext()
      if (Date.now() - emittedAt >= RESYNC_INTERVAL) {
        emit()
      }
    })
    audio.addEventListener('playing', () => {
      if (deck === active) {
        failures = 0
      }
      setFlowing(deck, true)
    })
    audio.addEventListener('waiting', () => setFlowing(deck, false))
    audio.addEventListener('seeked', () => {
      if (deck === active) {
        emit()
      }
    })
    audio.addEventListener('ended', () => {
      if (deck === active) {
        advance()
      }
    })
    audio.addEventListener('error', () => onElementError(deck))
    audio.addEventListener('play', () => followElement(deck))
    audio.addEventListener('pause', () => followElement(deck))
    return deck
  }

  const isReady = (deck: Deck) => deck.loadedAt !== undefined && !deck.hasFailed

  // an element also gets paused and resumed from outside, e.g. with the media keys
  function followElement({ audio, loadedAt }: Deck) {
    if (audio !== active.audio || loadedAt === undefined || audio.ended) {
      return
    }
    if (audio.paused === isPlaying) {
      isPlaying = !audio.paused
      if (!isPlaying) {
        isFlowing = false
      }
      emit()
    }
  }

  function empty(deck: Deck) {
    if (deck === active) {
      isFlowing = false
    }
    deck.generation += 1
    deck.item = undefined
    deck.startsAt = 0
    deck.loadedAt = undefined
    deck.hasFailed = false
    deck.audio.removeAttribute('src')
    deck.audio.load()
  }

  function start(deck: Deck) {
    const { audio, generation } = deck
    audio.play().catch(() => {
      // the browser refused to play. a play that a newer item cut off doesn't count.
      if (deck === active && deck.generation === generation && audio.paused && isPlaying) {
        isPlaying = false
        emit()
      }
    })
  }

  async function put(deck: Deck, item: EngineItem, position = 0) {
    empty(deck)
    deck.item = item
    deck.startsAt = position
    const { generation } = deck
    try {
      const url = await getUrl(item.track)
      if (deck.generation !== generation) {
        return
      }
      deck.audio.src = url
      if (position) {
        deck.audio.currentTime = position
      }
      deck.loadedAt = Date.now()
      if (deck === active && isPlaying) {
        start(deck)
      }
    } catch (error) {
      if (deck.generation === generation) {
        fail(deck, toEngineError(error))
      }
    }
  }

  function onElementError(deck: Deck) {
    const { audio, item, loadedAt } = deck
    if (!item || loadedAt === undefined) {
      return
    }
    if (Date.now() - loadedAt > URL_MAX_AGE) {
      put(deck, item, audio.currentTime)
      return
    }
    fail(
      deck,
      new EngineError(
        audio.error?.message || 'The browser cannot play this file.',
        mediaErrorReasons[audio.error?.code ?? 0] ?? 'other'
      )
    )
  }

  // a deck that loads the next item keeps its failure to itself: the item fails when it is due
  function fail(deck: Deck, error: EngineError) {
    deck.hasFailed = true
    const { item } = deck
    if (deck !== active || !item) {
      return
    }
    errorListeners.forEach((listener) => listener(item, error))
    failures += 1
    if (failures >= MAX_FAILURES_IN_A_ROW) {
      failures = 0
      isPlaying = false
      emit()
      return
    }
    advance()
  }

  function switchTo(item: EngineItem, position = 0) {
    if (standby.item === item && isReady(standby)) {
      const previous = active
      active = standby
      standby = previous
      empty(standby)
      isFlowing = false
      if (position) {
        active.audio.currentTime = position
      }
      if (isPlaying) {
        start(active)
      }
    } else {
      put(active, item, position)
    }
    emit()
  }

  function advance() {
    const ended = active.item
    const item = next
    next = undefined
    if (item) {
      switchTo(item)
    } else {
      isPlaying = false
      active.audio.pause()
      active.audio.currentTime = 0
      emit()
    }
    if (ended) {
      endListeners.forEach((listener) => listener(ended))
    }
  }

  function preloadNext() {
    const { audio, item } = active
    if (!item || !next || standby.item === next) {
      return
    }
    const duration = Number.isFinite(audio.duration) ? audio.duration : item.track.duration
    if (duration - audio.currentTime <= PRELOAD_BEFORE_END) {
      put(standby, next)
    }
  }

  const done = Promise.resolve()

  return {
    getState: () => Promise.resolve(getState()),
    load(item, { autoplay = false, position = 0 } = {}) {
      failures = 0
      isPlaying = autoplay && !!item
      if (item) {
        switchTo(item, position)
      } else {
        empty(active)
        emit()
      }
      return done
    },
    setNext(item) {
      next = item
      if (standby.item && standby.item !== item) {
        empty(standby)
      }
      preloadNext()
      emit()
      return done
    },
    play() {
      const { item } = active
      if (item) {
        isPlaying = true
        if (active.hasFailed) {
          put(active, item)
        } else if (isReady(active)) {
          start(active)
        }
        emit()
      }
      return done
    },
    pause() {
      isPlaying = false
      active.audio.pause()
      emit()
      return done
    },
    seek(position) {
      if (active.item) {
        active.audio.currentTime = position
      }
      emit()
      return done
    },
    setVolume(newVolume) {
      volume = newVolume
      active.audio.volume = newVolume
      standby.audio.volume = newVolume
      emit()
      return done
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
    }
  }
}
