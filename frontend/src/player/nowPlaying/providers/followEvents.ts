import type { FollowOptions, Stream } from './nowPlayingProvider'

interface Options extends Pick<FollowOptions, 'signal'> {
  url: string
  /** gets the data of every message. what it throws ends the connection. */
  onMessage: (data: unknown) => void
}

/**
 * Listens to a service that tells about changes by itself (SSE) until the signal ends it. The
 * browser connects again when the connection breaks off. It fails when there never was one, or
 * the service refuses.
 */
export const followEvents = (
  openEvents: Stream['openEvents'],
  { url, signal, onMessage }: Options
) =>
  new Promise<void>((resolve, reject) => {
    const events = openEvents(url)
    let isConnected = false
    const close = () => {
      events.close()
      resolve()
    }
    const fail = (error: unknown) => {
      signal.removeEventListener('abort', close)
      events.close()
      reject(error)
    }
    signal.addEventListener('abort', close)
    events.addEventListener('message', ({ data }) => {
      isConnected = true
      try {
        onMessage(JSON.parse(data))
      } catch (error) {
        fail(error)
      }
    })
    events.addEventListener('error', () => {
      if (!isConnected || events.readyState === events.CLOSED) {
        fail(new Error(`${new URL(url).origin} does not know the station`))
      }
    })
  })
