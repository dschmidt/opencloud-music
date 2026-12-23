import { findSources, type Song, type SongSource } from './sources'

/** how often a station gets asked, in ms */
const INTERVAL = 30_000
/** the next song is known shortly after the last one ended */
const AFTER_END = 2_000
const SOONEST = 5_000
const TIMEOUT = 10_000

export const getEnd = ({ startedAt, duration }: Song) =>
  startedAt !== undefined && duration !== undefined ? startedAt + duration * 1000 : undefined

function getDelay(song?: Song) {
  const end = song && getEnd(song)
  const untilNext = end === undefined ? INTERVAL : end + AFTER_END - Date.now()
  return Math.min(Math.max(untilNext, SOONEST), INTERVAL)
}

/**
 * Tells which songs a station plays, until it gets stopped. A source that fails right away is
 * not there, one that answered before gets asked again.
 */
export function followSong(
  streamUrl: string,
  getFetch: () => Promise<typeof fetch>,
  onSong: (song?: Song) => void
) {
  const following = new AbortController()
  const { signal } = following
  let timer: ReturnType<typeof setTimeout> | undefined
  let sources: SongSource[] | undefined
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
    sources ??= await ask((signal) => findSources(streamUrl, request, signal))
    while (sources.length && !signal.aborted) {
      try {
        const song = await ask(sources[0])
        hasAnswered = true
        return song
      } catch (error) {
        if (hasAnswered) {
          throw error
        }
        sources = sources.slice(1)
      }
    }
  }

  async function poll() {
    let song: Song | undefined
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
