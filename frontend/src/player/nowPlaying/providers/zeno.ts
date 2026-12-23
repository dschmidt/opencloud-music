import { z } from 'zod'
import { followEvents } from './followEvents'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { textSchema } from './schemas'

const MessageSchema = z.object({ streamTitle: textSchema })

/** Zeno.FM tells about every change. The stream itself is somewhere else, after a redirect. */
export const zeno: NowPlayingProvider = {
  matches: ({ address }) => new URL(address).hostname.endsWith('.zeno.fm'),
  follow: ({ address, openEvents }, { signal, onTrack }) => {
    const [, mount] = new URL(address).pathname.split('/')
    return followEvents(openEvents, {
      url: `https://api.zeno.fm/mounts/metadata/subscribe/${mount}`,
      signal,
      onMessage: (data) => {
        const { streamTitle: title } = MessageSchema.parse(data)
        onTrack(title ? { title } : undefined)
      }
    })
  }
}
