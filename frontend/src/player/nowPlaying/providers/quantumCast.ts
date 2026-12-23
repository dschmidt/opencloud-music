import { getJson } from './getJson'
import type { NowPlayingProvider } from './nowPlayingProvider'
import { pollTrack } from './pollTrack'
import { toText } from './toText'

const channelHeader = 'x-audalaxy-channelkey'

/** QuantumCast, e.g. RADIO BOB! and FluxFM: the stream names its channel in a header */
export const quantumCast: NowPlayingProvider = {
  matches: ({ headers }) => headers.has(channelHeader),
  follow: pollTrack(async ({ headers, request }, { signal }) => {
    const channel = encodeURIComponent(headers.get(channelHeader) ?? '')
    const url = `https://api.streamabc.net/metadata/channel/${channel}.json`
    const answer = await getJson(request, url, { signal })
    const title = toText(answer?.song)
    if (!title) {
      return undefined
    }
    const { artist, start_timestamp: startedAt, duration, cover } = answer
    const pictureUrl = toText(cover)
    return {
      title,
      artist: toText(artist),
      ...(startedAt > 0 && duration > 0 && { startedAt: startedAt * 1000, duration }),
      pictureUrl: pictureUrl?.startsWith('https:') ? pictureUrl : undefined
    }
  })
}
