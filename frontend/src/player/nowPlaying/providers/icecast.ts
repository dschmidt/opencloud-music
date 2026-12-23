import { z } from 'zod'
import { getJson } from './getJson'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'
import { textSchema } from './textSchema'

const MountSchema = z.object({ listenurl: textSchema, title: textSchema, artist: textSchema })

const StatusSchema = z.object({
  icestats: z.object({
    source: z.union([z.array(MountSchema), MountSchema.transform((mount) => [mount])]).default([])
  })
})

const getPath = (url = '') => (URL.canParse(url) ? new URL(url).pathname : undefined)

/** Icecast lists its streams on a status page. The stream does not tell that it is one. */
export const icecast: NowPlayingProvider = {
  matches: () => true,
  follow: pollTrack(async ({ url, request }, { signal }) => {
    const { origin, pathname } = new URL(url)
    const status = await getJson(request, {
      url: `${origin}/status-json.xsl`,
      schema: StatusSchema,
      signal
    })
    const mount = status?.icestats.source.find(({ listenurl }) => getPath(listenurl) === pathname)
    if (!mount) {
      throw new Error(`${origin} does not list ${pathname}`)
    }
    const { title, artist } = mount
    return title ? { title, artist } : undefined
  })
}
