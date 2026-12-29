import type {
  EngineError,
  EngineErrorReason,
  EngineItem,
  EngineState,
  PlaybackEngine
} from './engine'
import { EngineError as Failure } from './engine'

/** what the native player needs of an item: it cannot ask the page, which may be gone */
export interface NativeItem {
  id: number
  url: string
  mimeType?: string
  title: string
  artist?: string
  album?: string
  coverUrl?: string
  /** the cover in the library, which the app hands to the system without credentials */
  coverArt?: string
  /** in seconds */
  duration?: number
  /** the song of the library, so that the app can play it again after a restart */
  trackId?: string
}

export interface NativeBridge {
  call<T = void>(command: string, args?: Record<string, unknown>): Promise<T>
  /** returns what ends the subscription */
  on<T>(event: string, listener: (payload: T) => void): () => void
}

/**
 * Plays in the native player of the app, which keeps playing in the background and shows the
 * track to the system. It holds the current item and the next one, so that it goes on by itself.
 */
export function createNativeEngine({
  bridge,
  describe
}: {
  bridge: NativeBridge
  describe: (item: EngineItem) => Promise<NativeItem>
}): PlaybackEngine {
  const items = new Map<number, EngineItem>()

  const remember = (item: EngineItem | undefined) => {
    if (!item) {
      return Promise.resolve(undefined)
    }
    items.set(item.id, item)
    return describe(item)
  }

  return {
    getState: () => bridge.call<EngineState>('get_state'),
    async load(item, { autoplay = false, position = 0 } = {}) {
      items.clear()
      await bridge.call('load', { item: await remember(item), autoplay, position })
    },
    async setNext(item) {
      await bridge.call('set_next', { item: await remember(item) })
    },
    play: () => bridge.call('play'),
    pause: () => bridge.call('pause'),
    seek: (position) => bridge.call('seek', { position }),
    setVolume: (volume) => bridge.call('set_volume', { volume }),
    // the volume is the one of the system, which has its own way to go silent
    toggleMute: () => Promise.resolve(),
    subscribe: (listener) => bridge.on<EngineState>('state', listener),
    onError(listener: (item: EngineItem, error: EngineError) => void) {
      return bridge.on<{ itemId: number; reason: EngineErrorReason; message: string }>(
        'error',
        ({ itemId, reason, message }) => {
          const item = items.get(itemId)
          if (item) {
            listener(item, new Failure(message, reason))
          }
        }
      )
    },
    onEnded(listener) {
      return bridge.on<{ itemId: number }>('ended', ({ itemId }) => {
        const item = items.get(itemId)
        if (item) {
          items.delete(itemId)
          listener(item)
        }
      })
    }
  }
}
