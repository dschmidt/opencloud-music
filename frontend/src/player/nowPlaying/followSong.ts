import { nowPlayingProviders } from './providers'
import type { RadioTrack, Stream } from './providers/nowPlayingProvider'

/** how often a station gets asked, in ms */
const INTERVAL = 30_000
/** the next song is known shortly after the last one ended */
const AFTER_END = 2_000
/** how often while no song follows, e.g. during the news */
const WITHOUT_SONG = 15_000
const TIMEOUT = 10_000

export const getEnd = ({ startedAt, duration }: RadioTrack) =>
  startedAt !== undefined && duration !== undefined ? startedAt + duration * 1000 : undefined

function getDelay(song?: RadioTrack) {
  const end = song && getEnd(song)
  if (end === undefined) {
    return INTERVAL
  }
  const untilNext = end + AFTER_END - Date.now()
  return untilNext > 0 ? Math.min(untilNext, INTERVAL) : WITHOUT_SONG
}

/** the answer of the stream, which only a station that allows it to other websites gives */
async function openStream(
  streamUrl: string,
  request: typeof fetch,
  { signal }: { signal: AbortSignal }
): Promise<Stream> {
  const connection = new AbortController()
  const close = () => connection.abort()
  signal.addEventListener('abort', close)
  try {
    const { url, headers } = await request(streamUrl, { signal: connection.signal })
    return { url: url || streamUrl, headers, request }
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}

/**
 * Tells which songs a station plays, until it gets stopped. A source that fails right away is
 * not there, one that answered before gets asked again.
 */
export function followSong(
  streamUrl: string,
  getFetch: () => Promise<typeof fetch>,
  onSong: (song?: RadioTrack) => void
) {
  const following = new AbortController()
  const { signal } = following
  let timer: ReturnType<typeof setTimeout> | undefined
  let stream: Stream | undefined
  let providers = nowPlayingProviders
  let hasAnswered = false

  const ask = async <T>(request: (signal: AbortSignal) => Promise<T>) => {
    const attempt = new AbortController()
    const abort = () => attempt.abort()
    const timeout = setTimeout(abort, TIMEOUT)
    signal.addEventListener('abort', abort)
    try {
      return await request(attempt.signal)
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
    }
  }

  async function update() {
    const request = await getFetch()
    const opened = (stream ??= await ask((signal) => openStream(streamUrl, request, { signal })))
    providers = providers.filter((provider) => provider.matches(opened))
    while (providers.length && !signal.aborted) {
      try {
        const song = await ask((signal) => providers[0].getTrack(opened, { signal }))
        hasAnswered = true
        return song
      } catch (error) {
        if (hasAnswered) {
          throw error
        }
        providers = providers.slice(1)
      }
    }
  }

  async function poll() {
    let song: RadioTrack | undefined
    try {
      song = await update()
    } catch {
      // most stations tell nothing to other websites, which is no error to report
    }
    if (signal.aborted) {
      return
    }
    onSong(song)
    if (hasAnswered) {
      timer = setTimeout(poll, getDelay(song))
    }
  }
  poll()

  return () => {
    clearTimeout(timer)
    following.abort()
  }
}
