import type {
  EngineCapabilities,
  EngineError,
  EngineItem,
  EngineState,
  PlaybackEngine
} from '../../../src/player/engine'

const TICK_MS = 250

/** plays nothing: lets the time of an item pass and goes on with the next one */
export function createFakeEngine({
  capabilities = { seek: true, gapless: true, volume: 'slider' }
}: { capabilities?: EngineCapabilities } = {}): PlaybackEngine & {
  fail(error: EngineError): void
} {
  const listeners = new Set<(state: EngineState) => void>()
  const endListeners = new Set<(item: EngineItem) => void>()
  const errorListeners = new Set<(item: EngineItem, error: EngineError) => void>()
  let item: EngineItem | undefined
  let next: EngineItem | undefined
  let isPlaying = false
  let position = 0
  let volume = 1
  let audibleVolume = 1
  let startedAt = 0
  let timer: ReturnType<typeof setInterval> | undefined

  const getState = (): EngineState => ({
    itemId: item?.id,
    nextItemId: next?.id,
    isPlaying,
    position: {
      seconds: isPlaying ? getPlayedSeconds() : position,
      at: Date.now(),
      rate: isPlaying ? 1 : 0
    },
    volume,
    capabilities
  })

  function emit() {
    const state = getState()
    listeners.forEach((listener) => listener(state))
  }

  const getPlayedSeconds = () => (Date.now() - startedAt) / 1000

  function setPlaying(value: boolean) {
    clearInterval(timer)
    isPlaying = value && !!item
    if (isPlaying) {
      startedAt = Date.now() - position * 1000
      timer = setInterval(tick, TICK_MS)
    }
  }

  function tick() {
    position = getPlayedSeconds()
    const ended = item && !item.track.station && position >= item.track.duration ? item : undefined
    if (!ended) {
      return
    }
    position = 0
    startedAt = Date.now()
    if (next) {
      item = next
      next = undefined
    } else {
      setPlaying(false)
    }
    emit()
    endListeners.forEach((listener) => listener(ended))
  }

  const done = Promise.resolve()

  return {
    getState: () => Promise.resolve(getState()),
    fail(error) {
      const failed = item
      if (failed) {
        errorListeners.forEach((listener) => listener(failed, error))
      }
    },
    load(newItem, { autoplay = false, position: startsAt = 0 } = {}) {
      item = newItem
      position = item ? startsAt : 0
      setPlaying(autoplay)
      emit()
      return done
    },
    setNext(newNext) {
      next = newNext
      emit()
      return done
    },
    play() {
      setPlaying(true)
      emit()
      return done
    },
    pause() {
      if (isPlaying) {
        position = getPlayedSeconds()
      }
      setPlaying(false)
      emit()
      return done
    },
    seek(newPosition) {
      if (item) {
        position = Math.min(Math.max(newPosition, 0), item.track.duration)
        startedAt = Date.now() - position * 1000
      }
      emit()
      return done
    },
    setVolume(newVolume) {
      volume = newVolume
      audibleVolume = newVolume || audibleVolume
      emit()
      return done
    },
    toggleMute() {
      return this.setVolume(volume > 0 ? 0 : audibleVolume)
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
