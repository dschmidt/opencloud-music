import { z } from 'zod'
import { followEvents } from './followEvents'
import { getJson } from './getJson'
import type { NowPlayingProvider, RadioTrack, Stream } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'
import { pictureUrlSchema, secondsSchema, textSchema } from './schemas'

const NowPlayingSchema = z.object({
  is_online: z.boolean().default(true),
  now_playing: z.object({
    played_at: secondsSchema,
    duration: secondsSchema,
    song: z.object({ title: textSchema, artist: textSchema, art: pictureUrlSchema })
  })
})

const PublicationSchema = z.object({ data: z.object({ np: NowPlayingSchema }) })

/** The first message brings what plays now, the later ones the changes. In between it pings with `{}`. */
const MessageSchema = z.object({
  connect: z
    .object({
      subs: z.record(z.string(), z.object({ publications: z.array(PublicationSchema).min(1) }))
    })
    .optional(),
  pub: PublicationSchema.optional()
})

const getStation = (url: string) => /^\/listen\/([^/]+)\//.exec(new URL(url).pathname)?.[1]

const matches = ({ url }: Stream) => getStation(url) !== undefined

function getTrack(answer: z.infer<typeof NowPlayingSchema>): RadioTrack | undefined {
  const { played_at: startedAt, duration, song } = answer.now_playing
  if (!answer.is_online || !song.title) {
    return undefined
  }
  return {
    title: song.title,
    artist: song.artist,
    ...(startedAt && duration && { startedAt: startedAt * 1000, duration }),
    // the picture AzuraCast has for songs without one
    pictureUrl: song.art?.includes('/generic_song') ? undefined : song.art
  }
}

/** AzuraCast, the software of many small stations, tells about every change */
export const azuraCastEvents: NowPlayingProvider = {
  matches,
  follow: ({ url, openEvents }, { signal, onTrack }) => {
    const channel = `station:${decodeURIComponent(getStation(url) ?? '')}`
    const query = new URLSearchParams({
      cf_connect: JSON.stringify({ subs: { [channel]: { recover: true } } })
    })
    return followEvents(openEvents, {
      url: `${new URL(url).origin}/api/live/nowplaying/sse?${query}`,
      signal,
      onMessage: (data) => {
        const { connect, pub } = MessageSchema.parse(data)
        const publication = pub ?? connect?.subs[channel]?.publications.at(-1)
        if (publication) {
          onTrack(getTrack(publication.data.np))
        } else if (connect) {
          throw new Error(`AzuraCast does not know ${channel}`)
        }
      }
    })
  }
}

/** The same by asking for it, for a server that sends no changes */
export const azuraCastApi: NowPlayingProvider = {
  matches,
  follow: pollTrack(async ({ url, request }, { signal }) => {
    const answer = await getJson(request, {
      url: `${new URL(url).origin}/api/nowplaying/${getStation(url)}`,
      schema: NowPlayingSchema,
      signal
    })
    return answer && getTrack(answer)
  })
}
