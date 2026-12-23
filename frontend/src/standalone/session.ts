import { computed, ref, unref } from 'vue'
import { isStandalone } from './config'

export interface Session {
  serverUrl: string
  username: string
  password: string
}

/** lives in memory only: a reload signs out */
export const session = ref<Session>()

/** embedded, OpenCloud Web has signed in already */
export const isSignedIn = computed(() => !isStandalone() || !!unref(session))
