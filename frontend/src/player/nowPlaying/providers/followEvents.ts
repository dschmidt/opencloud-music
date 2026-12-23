import type { FollowOptions, Stream } from './nowPlayingProvider'

/** how long the first message may take, in ms */
const PATIENCE = 10_000

interface Options extends Pick<FollowOptions, 'signal'> {
  url: string
  /** gets the data of every message. what it throws ends the connection. */
  onMessage: (data: unknown) => void
}

/**
 * Listens to a service that tells about changes by itself (SSE) until the signal ends it. The
 * browser connects again when the connection breaks off. It fails when no message comes at first, or
 * the service refuses.
 */
export const followEvents = (
  openEvents: Stream['openEvents'],
  { url, signal, onMessage }: Options
) =>
  new Promise<void>((resolve, reject) => {
    const events = openEvents(url)
    let isConnected = false
    const refuse = () => fail(new Error(`${new URL(url).origin} does not tell about the station`))
    const waiting = setTimeout(refuse, PATIENCE)
    const close = () => {
      clearTimeout(waiting)
      events.close()
      resolve()
    }
    const fail = (error: unknown) => {
      clearTimeout(waiting)
      signal.removeEventListener('abort', close)
      events.close()
      reject(error)
    }
    signal.addEventListener('abort', close)
    events.addEventListener('message', ({ data }) => {
      isConnected = true
      clearTimeout(waiting)
      try {
        onMessage(JSON.parse(data))
      } catch (error) {
        fail(error)
      }
    })
    events.addEventListener('error', () => {
      if (!isConnected || events.readyState === events.CLOSED) {
        refuse()
      }
    })
  })
