/** what a station plays right now */
export interface Song {
  title: string
  artist?: string
  /** when it started, in ms since the epoch */
  startedAt?: number
  /** in seconds */
  duration?: number
  pictureUrl?: string
}

/** asks for the current song, `undefined` while there is none, e.g. during the news */
export type SongSource = (signal: AbortSignal) => Promise<Song | undefined>

type Fetch = typeof fetch
/** finds out whether a station has such a source */
type Detect = (stream: { url: string; headers: Headers }, request: Fetch) => SongSource | undefined

const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim()

async function getJson(request: Fetch, url: string, signal: AbortSignal) {
  const response = await request(url, { signal })
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return response.status === 204 ? undefined : await response.json()
}

/** QuantumCast, e.g. RADIO BOB! and FluxFM: the stream names its channel in a header */
export const quantumCast: Detect = ({ headers }, request) => {
  const channel = headers.get('x-audalaxy-channelkey')
  if (!channel) {
    return undefined
  }
  const url = `https://api.streamabc.net/metadata/channel/${encodeURIComponent(channel)}.json`
  return async (signal) => {
    const answer = await getJson(request, url, signal)
    if (!isText(answer?.song)) {
      return undefined
    }
    const { song, artist, start_timestamp: startedAt, duration, cover } = answer
    return {
      title: song.trim(),
      artist: isText(artist) ? artist.trim() : undefined,
      ...(startedAt > 0 && duration > 0 && { startedAt: startedAt * 1000, duration }),
      pictureUrl: isText(cover) && cover.startsWith('https:') ? cover : undefined
    }
  }
}

interface IcecastMount {
  listenurl?: string
  title?: string
  artist?: string
}

/** Icecast lists its streams on a status page */
export const icecast: Detect = ({ url }, request) => {
  const { origin, pathname } = new URL(url)
  return async (signal) => {
    const answer = await getJson(request, `${origin}/status-json.xsl`, signal)
    const mounts: IcecastMount[] = [answer?.icestats?.source ?? []].flat()
    const mount = mounts.find(
      ({ listenurl }) =>
        isText(listenurl) && URL.canParse(listenurl) && new URL(listenurl).pathname === pathname
    )
    if (!mount) {
      throw new Error(`${origin} does not list ${pathname}`)
    }
    return isText(mount.title)
      ? {
          title: mount.title.trim(),
          artist: isText(mount.artist) ? mount.artist.trim() : undefined
        }
      : undefined
  }
}

/** no server puts more audio between two titles */
const MAX_INTERVAL = 256 * 1024

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('latin1').decode(bytes)
  }
}

/**
 * The titles within the audio: a server that gets asked for them puts one behind every
 * `icy-metaint` bytes. This reads a connection of its own up to the first one.
 */
export const icy: Detect =
  ({ url }, request) =>
  async (signal) => {
    const connection = new AbortController()
    const close = () => connection.abort()
    signal.addEventListener('abort', close)
    try {
      const response = await request(url, {
        headers: { 'Icy-MetaData': '1' },
        signal: connection.signal
      })
      const interval = Number(response.headers.get('icy-metaint'))
      if (!response.ok || !response.body || !interval || interval > MAX_INTERVAL) {
        throw new Error(`${url} has no titles`)
      }
      const reader = response.body.getReader()
      let bytes = new Uint8Array()
      let end = interval + 1
      while (bytes.length < end) {
        const { value, done } = await reader.read()
        if (done) {
          throw new Error(`${url} ended before its first title`)
        }
        const joined = new Uint8Array(bytes.length + value.length)
        joined.set(bytes)
        joined.set(value, bytes.length)
        bytes = joined
        if (bytes.length > interval) {
          end = interval + 1 + bytes[interval] * 16
        }
      }
      const text = decode(bytes.subarray(interval + 1, end))
      const title = /StreamTitle='(.*?)';/s.exec(text)?.[1].trim()
      // stations without a song tell their own name
      return title && title !== response.headers.get('icy-name') ? { title } : undefined
    } finally {
      signal.removeEventListener('abort', close)
      close()
    }
  }

/** the best one first */
const detectors = [quantumCast, icecast, icy]

/** the sources a station may have, going by its stream. it can only be read where the station allows it. */
export async function findSources(streamUrl: string, request: Fetch, signal: AbortSignal) {
  const connection = new AbortController()
  const close = () => connection.abort()
  signal.addEventListener('abort', close)
  try {
    const { url, headers } = await request(streamUrl, { signal: connection.signal })
    return detectors
      .map((detect) => detect({ url: url || streamUrl, headers }, request))
      .filter((source) => !!source)
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
