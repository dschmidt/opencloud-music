import { computed, ref, unref } from 'vue'
import { isStandalone } from './config'
import type { Protocol } from './detectServer'

export interface Session {
  serverUrl: string
  protocol: Protocol
  /** where the player talks Subsonic: the server itself, or the shell for an OpenCloud */
  apiUrl: string
  username: string
  password: string
}

/** lives in memory only: a reload signs out */
export const session = ref<Session>()

/** embedded, OpenCloud Web has signed in already */
export const isSignedIn = computed(() => !isStandalone() || !!unref(session))
