import { watch } from 'vue'
import { session } from './session'

/**
 * Tells the shell who is signed in, and where. Other apps in the shell only know the shell: with
 * this it reaches the services of that server for them.
 */
export function shareSessionWithShell() {
  const url = new URL('/api/standalone/session', window.location.href).href
  return watch(
    session,
    (signedIn) => {
      const request = signedIn
        ? fetch(url, {
            method: 'PUT',
            body: JSON.stringify({
              serverUrl: signedIn.serverUrl,
              username: signedIn.username,
              password: signedIn.password,
              token: signedIn.token
            })
          })
        : fetch(url, { method: 'DELETE' })
      request.catch(console.error)
    },
    // the shell has to know before anything that renders for the session asks it
    { immediate: true, flush: 'sync' }
  )
}
