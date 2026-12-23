import { toText } from './answers'
import type { NowPlayingProvider } from './nowPlayingProvider'

/** Zeno.FM tells about every change. The stream itself is somewhere else, after a redirect. */
export const zeno: NowPlayingProvider = {
  matches: ({ address }) => new URL(address).hostname.endsWith('.zeno.fm'),
  follow: ({ address, openEvents }, { signal, onTrack }) =>
    new Promise((resolve, reject) => {
      const [, mount] = new URL(address).pathname.split('/')
      const events = openEvents(`https://api.zeno.fm/mounts/metadata/subscribe/${mount}`)
      const close = () => {
        events.close()
        resolve()
      }
      signal.addEventListener('abort', close)
      events.addEventListener('message', ({ data }) => {
        const title = toText(JSON.parse(data).streamTitle)
        onTrack(title ? { title } : undefined)
      })
      // it connects again by itself, unless the service refused
      events.addEventListener('error', () => {
        if (events.readyState === events.CLOSED) {
          signal.removeEventListener('abort', close)
          reject(new Error(`Zeno.FM does not know ${mount}`))
        }
      })
    })
}
