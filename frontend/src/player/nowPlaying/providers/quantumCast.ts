import { z } from 'zod'
import { getJson } from './getJson'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'
import { textSchema } from './textSchema'

const channelHeader = 'x-audalaxy-channelkey'

const secondsSchema = z.number().positive().optional().catch(undefined)

const SongSchema = z.object({
  song: textSchema,
  artist: textSchema,
  start_timestamp: secondsSchema,
  duration: secondsSchema,
  cover: z
    .url({ protocol: /^https$/ })
    .optional()
    .catch(undefined)
})

/** QuantumCast, e.g. RADIO BOB! and FluxFM: the stream names its channel in a header */
export const quantumCast: NowPlayingProvider = {
  matches: ({ headers }) => headers.has(channelHeader),
  follow: pollTrack(async ({ headers, request }, { signal }) => {
    const channel = encodeURIComponent(headers.get(channelHeader) ?? '')
    const url = `https://api.streamabc.net/metadata/channel/${channel}.json`
    const answer = await getJson(request, { url, schema: SongSchema, signal })
    if (!answer?.song) {
      return undefined
    }
    const { song: title, artist, start_timestamp: startedAt, duration, cover: pictureUrl } = answer
    return {
      title,
      artist,
      ...(startedAt && duration && { startedAt: startedAt * 1000, duration }),
      pictureUrl
    }
  })
}
