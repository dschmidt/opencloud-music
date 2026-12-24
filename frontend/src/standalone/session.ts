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
  /** an access token instead of the password, e.g. the one of the OpenCloud Android app */
  token?: string
  /** gets a new token when the server no longer takes the one there is */
  renewToken?: () => Promise<string>
  /** the account of the OpenCloud Android app the token comes from */
  account?: { name: string; type: string }
}

/** lives in memory only: a reload signs out */
export const session = ref<Session>()

/** embedded, OpenCloud Web has signed in already */
export const isSignedIn = computed(() => !isStandalone() || !!unref(session))
