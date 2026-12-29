import { unref, watch } from 'vue'
import type { EngineError, EngineItem } from '../player/engine'
import { createNativeEngine, type NativeItem } from '../player/nativeEngine'
import { connectEngine, usePlayer } from '../player/usePlayer'
import { detectServer } from '../standalone/detectServer'
import { session, type Session } from '../standalone/session'
import { sessionUrl } from '../standalone/sessionHttp'
import { sessionOfAccount } from './account'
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
    coverArt: track.station ? undefined : track.coverArt || undefined,
    duration: track.duration || undefined,
    trackId: track.station ? undefined : track.id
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
  restoreSession()
    .catch((error) => console.error('restoring the session failed:', String(error)))
    .finally(() =>
      watch(
        session,
        (signedIn) =>
          callNative(
            'set_library',
            signedIn
              ? {
                  apiUrl: signedIn.apiUrl,
                  serverUrl: signedIn.serverUrl,
                  protocol: signedIn.protocol,
                  username: signedIn.username,
                  password: signedIn.account ? undefined : signedIn.password,
                  token: signedIn.token,
                  account: signedIn.account?.name,
                  accountType: signedIn.account?.type
                }
              : {}
          ),
        { immediate: !!unref(session), deep: true }
      )
    )
}

interface SavedSession {
  serverUrl: string
  protocol: Session['protocol']
  username: string
  password?: string
  account?: string
  accountType?: string
}

/** signs in as on the last visit: the app keeps the sign-in, the page only holds it in memory */
async function restoreSession() {
  const { session: saved } = await callNative<{ session?: SavedSession }>('get_saved_session')
  if (!saved || unref(session)) {
    return
  }
  if (saved.account && saved.accountType) {
    session.value = await sessionOfAccount({ name: saved.account, type: saved.accountType }, saved)
    return
  }
  const server = await detectServer(saved.serverUrl)
  if (server.kind === 'found') {
    session.value = {
      serverUrl: saved.serverUrl,
      protocol: server.protocol,
      apiUrl: server.apiUrl,
      username: saved.username,
      password: saved.password ?? ''
    }
  }
}
