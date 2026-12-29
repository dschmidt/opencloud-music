import { computed, shallowRef, unref, watch, type Ref } from 'vue'
import type { CastMedia, CastProvider } from '@opencloud-eu/cast-pkg'
import type { Track } from '../library/types'
import { canPlay, createCastEngine, type CastEngine, type PlayingSession } from './castEngine'
import type { EngineError, EngineItem } from './engine'
import { handOver } from './usePlayer'

interface CastOptions {
  /** the ways of casting that OpenCloud Web has to offer */
  providers: Readonly<Ref<CastProvider[]>>
  /** describes a track for a device, which fetches it by itself */
  getMedia: (track: Track) => Promise<CastMedia>
  onError: (item: EngineItem, error: EngineError) => void
}

/** the connection to the device that plays */
const session = shallowRef<PlayingSession | null>(null)
let castEngine: CastEngine | undefined

/**
 * Lets playback follow the cast sessions: the button of the cast app connects and ends them, and
 * a device can end one as well. With a session the device goes on with the current track, without
 * one the page plays again and waits where the device was.
 */
export function connectCast({ providers, getMedia, onError }: CastOptions) {
  const sessions = computed(() =>
    unref(providers)
      .map((provider) => unref(provider.session))
      .filter(canPlay)
  )
  watch(
    sessions,
    async (connected, before = []) => {
      // the session that came last plays, the one before it ends a moment later
      const current = unref(session)
      const held =
        connected.find((candidate) => !before.includes(candidate)) ??
        (current && connected.includes(current) ? current : (connected[0] ?? null))
      if (held === current) {
        return
      }
      const previous = castEngine
      castEngine = held ? createCastEngine({ session: held, getMedia }) : undefined
      castEngine?.onError(onError)
      session.value = held
      // back in the page it waits when the device got lost
      const isLost = !held && unref(current?.closed) === 'lost'
      await handOver(castEngine, isLost ? false : undefined)
      previous?.release()
    },
    { immediate: true, flush: 'sync' }
  )
}

/** the name of the device that plays, while one does */
export const castDevice = computed(() => unref(session)?.target.name)
