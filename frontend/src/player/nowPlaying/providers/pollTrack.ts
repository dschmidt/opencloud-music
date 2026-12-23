import {
  getEnd,
  type FollowOptions,
  type NowPlayingProvider,
  type RadioTrack,
  type Stream
} from './nowPlayingProvider'

/** how often a station gets asked, in ms */
const INTERVAL = 30_000
/** the next track is known shortly after the last one ended */
const AFTER_END = 2_000
/** how often while no track follows, e.g. during the news */
const WITHOUT_TRACK = 15_000
const TIMEOUT = 10_000

function getDelay(track?: RadioTrack) {
  const end = track && getEnd(track)
  if (end === undefined) {
    return INTERVAL
  }
  const untilNext = end + AFTER_END - Date.now()
  return untilNext > 0 ? Math.min(untilNext, INTERVAL) : WITHOUT_TRACK
}

/** runs until the timeout or the signal ends it */
async function withTimeout<T>(signal: AbortSignal, run: (signal: AbortSignal) => Promise<T>) {
  const attempt = new AbortController()
  const abort = () => attempt.abort()
  const timeout = setTimeout(abort, TIMEOUT)
  signal.addEventListener('abort', abort)
  try {
    return await run(attempt.signal)
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}

const wait = (delay: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, delay)
    signal.addEventListener('abort', finish)
  })

/**
 * Follows a service that only answers when it gets asked. The first failure ends it: the service
 * is not there. One that answered before gets asked again, and its track stays until the second
 * failure in a row.
 */
export function pollTrack(
  getTrack: (stream: Stream, options: { signal: AbortSignal }) => Promise<RadioTrack | undefined>
): NowPlayingProvider['follow'] {
  return async (stream: Stream, { signal, onTrack }: FollowOptions) => {
    let hasAnswered = false
    let failures = 0
    let track: RadioTrack | undefined
    while (!signal.aborted) {
      try {
        track = await withTimeout(signal, (signal) => getTrack(stream, { signal }))
        hasAnswered = true
        failures = 0
      } catch (error) {
        if (!hasAnswered) {
          throw error
        }
        failures++
        track = failures > 1 ? undefined : track
      }
      if (!signal.aborted) {
        onTrack(track)
        await wait(getDelay(track), signal)
      }
    }
  }
}
