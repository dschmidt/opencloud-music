import { z } from 'zod'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { textSchema } from './textSchema'

const MessageSchema = z.object({ streamTitle: textSchema })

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
        const { streamTitle: title } = MessageSchema.parse(JSON.parse(data))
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
