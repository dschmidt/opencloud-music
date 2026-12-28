import type { Track } from '../library/types'
import { EngineError, type EngineItem, type EngineState, type PlaybackEngine } from './engine'

/** how long before the end of an item the next one starts to load, in seconds */
export const PRELOAD_BEFORE_END = 20
/** URLs expire. After a failure one older than this gets replaced instead of given up, in ms. */
export const URL_MAX_AGE = 60_000
export const MAX_FAILURES_IN_A_ROW = 3
/** while the time passes, a state comes this often, so a player that counts along stays on time, in ms */
export const RESYNC_INTERVAL = 15_000

const isLive = (item?: EngineItem) => !!item?.track.station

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
  /** what the item plays in: the element of the deck, or the one for stations */
  audio: AudioElement
  readonly ownAudio: AudioElement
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
 * shortly before the end, so that it starts without waiting for the network. A station plays in
 * an element of its own. It is live: it never loads ahead, and playing it after a pause tunes in
 * again.
 */
export function createAudioEngine({
  getUrl,
  createAudio = () => new Audio(),
  createStationAudio = () => Promise.resolve(createAudio())
}: {
  getUrl: (track: Track) => Promise<string>
  createAudio?: () => AudioElement
  /** `cors` asks the station for the permission to listen to it, without it only the user can */
  createStationAudio?: (cors: boolean) => Promise<AudioElement>
}): PlaybackEngine {
  const listeners = new Set<(state: EngineState) => void>()
  const errorListeners = new Set<(item: EngineItem, error: EngineError) => void>()
  const endListeners = new Set<(item: EngineItem) => void>()
  let next: EngineItem | undefined
  let isPlaying = false
  /** whether the time of the active element passes: it waits for data after a start or a seek */
  let isFlowing = false
  let volume = 1
  /** An element that got wired up for listening stays so, and is silent for a station that does not
   * permit it. So these stations have an element of their own. */
  const stationAudios: { cors?: AudioElement; plain?: AudioElement } = {}
  const plainStations = new Set<string>()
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
    capabilities: {
      seek: !isLive(active.item),
      signal: active.audio !== stationAudios.plain,
      gapless: false,
      volume: 'slider'
    }
  })

  let emittedAt = 0

  function emit() {
    const state = getState()
    emittedAt = state.position.at
    listeners.forEach((listener) => listener(state))
  }

  function setFlowing(value: boolean) {
    if (isFlowing !== value) {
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

  function createDeck(): Deck {
    const audio = listen(createAudio())
    return { audio, ownAudio: audio, startsAt: 0, hasFailed: false, generation: 0 }
  }

  async function getStationAudio({ track }: EngineItem) {
    const kind = plainStations.has(track.id) ? 'plain' : 'cors'
    return (stationAudios[kind] ??= listen(await createStationAudio(kind === 'cors')))
  }

  function listen(audio: AudioElement) {
    audio.preload = 'auto'
    const isActive = () => audio === active.audio
    audio.addEventListener('timeupdate', () => {
      if (!isActive()) {
        return
      }
      preloadNext()
      if (Date.now() - emittedAt >= RESYNC_INTERVAL) {
        emit()
      }
    })
    audio.addEventListener('playing', () => {
      if (isActive()) {
        failures = 0
        setFlowing(true)
      }
    })
    audio.addEventListener('waiting', () => {
      if (isActive()) {
        setFlowing(false)
      }
    })
    audio.addEventListener('seeked', () => {
      if (isActive()) {
        emit()
      }
    })
    audio.addEventListener('ended', () => {
      if (isActive() && !tuneInAgain()) {
        advance()
      }
    })
    audio.addEventListener('error', () => {
      const deck = [active, standby].find((candidate) => candidate.audio === audio)
      if (deck) {
        onElementError(deck)
      }
    })
    audio.addEventListener('play', () => followElement(audio))
    audio.addEventListener('pause', () => followElement(audio))
    return audio
  }

  const isReady = (deck: Deck) => deck.loadedAt !== undefined && !deck.hasFailed

  // an element also gets paused and resumed from outside, e.g. with the media keys
  function followElement(audio: AudioElement) {
    if (audio !== active.audio || active.loadedAt === undefined || audio.ended) {
      return
    }
    if (audio.paused === isPlaying) {
      isPlaying = !audio.paused
      if (!isPlaying) {
        isFlowing = false
        tuneOut()
      }
      emit()
    }
  }

  function unload(deck: Deck) {
    if (deck === active) {
      isFlowing = false
    }
    deck.generation += 1
    deck.startsAt = 0
    deck.loadedAt = undefined
    deck.hasFailed = false
    deck.audio.removeAttribute('src')
    deck.audio.load()
  }

  function empty(deck: Deck) {
    unload(deck)
    deck.item = undefined
    deck.audio = deck.ownAudio
  }

  /** a station that rests keeps no connection, it would go on where it was instead of live */
  function tuneOut() {
    if (isLive(active.item)) {
      unload(active)
    }
  }

  /** a station has no end, so a connection that broke off after a while gets a new one */
  function tuneInAgain() {
    const { item, loadedAt } = active
    if (!item || !isLive(item) || loadedAt === undefined || Date.now() - loadedAt <= URL_MAX_AGE) {
      return false
    }
    put(active, item)
    return true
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
      const audio = isLive(item) ? await getStationAudio(item) : deck.ownAudio
      if (deck.generation !== generation) {
        return
      }
      deck.audio = audio
      audio.volume = volume
      audio.src = url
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
      put(deck, item, isLive(item) ? 0 : audio.currentTime)
      return
    }
    if (isLive(item) && audio === stationAudios.cors) {
      plainStations.add(item.track.id)
      put(deck, item)
      return
    }
    plainStations.delete(item.track.id)
    fail(
      deck,
      new EngineError(
        audio.error?.message ?? '',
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
      tuneOut()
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
        if (active.hasFailed || (isLive(item) && !isReady(active))) {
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
      tuneOut()
      emit()
      return done
    },
    seek(position) {
      if (active.item && !isLive(active.item)) {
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
