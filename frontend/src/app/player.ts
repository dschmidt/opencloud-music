import { unref, watch } from 'vue'
import type { EngineError, EngineItem } from '../player/engine'
import { createNativeEngine, type NativeItem } from '../player/nativeEngine'
import { connectEngine, usePlayer } from '../player/usePlayer'
import { session } from '../standalone/session'
import { sessionUrl } from '../standalone/sessionHttp'
import { callNative, onNative } from './native'

function describe({ id, track }: EngineItem): Promise<NativeItem> {
  const signedIn = unref(session)
  if (!signedIn) {
    return Promise.reject(new Error('Not signed in'))
  }
  return Promise.resolve({
    id,
    url: track.station ? track.station.streamUrl : sessionUrl(signedIn, 'stream', { id: track.id }),
    mimeType: track.contentType,
    title: track.station && !track.title ? track.station.name : track.title,
    artist: track.artist || undefined,
    album: track.album || undefined,
    coverUrl: track.coverArt
      ? sessionUrl(signedIn, 'getCoverArt', { id: track.coverArt, size: 512 })
      : undefined,
    duration: track.duration || undefined
  })
}

/**
 * Plays in the native player of the Android app: the system shows what plays, and its buttons,
 * the ones of headphones and the ones over Bluetooth reach the player.
 */
export function connectNativePlayer({
  onError
}: {
  onError: (item: EngineItem, error: EngineError) => void
}) {
  connectEngine(() => {
    const engine = createNativeEngine({ bridge: { call: callNative, on: onNative }, describe })
    engine.onError(onError)
    return engine
  })
  const { next, previous } = usePlayer()
  onNative<{ command: 'next' | 'previous' }>('command', ({ command }) =>
    command === 'next' ? next() : previous()
  )
  watch(
    session,
    (signedIn) =>
      callNative(
        'set_library',
        signedIn
          ? {
              apiUrl: signedIn.apiUrl,
              username: signedIn.username,
              password: signedIn.token ? undefined : signedIn.password,
              token: signedIn.token
            }
          : {}
      ),
    { immediate: true, deep: true }
  )
}
