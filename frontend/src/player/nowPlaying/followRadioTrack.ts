import { nowPlayingProviders } from './providers'
import type { FollowOptions, Network, Stream } from './providers/nowPlayingProvider'

const TIMEOUT = 10_000

/** only the head of the answer, and only from a station that allows it to other websites */
async function openStream(
  address: string,
  network: Network,
  { signal }: { signal: AbortSignal }
): Promise<Stream> {
  const connection = new AbortController()
  const close = () => connection.abort()
  const timeout = setTimeout(close, TIMEOUT)
  signal.addEventListener('abort', close)
  try {
    const { url, headers } = await network.request(address, { signal: connection.signal })
    return { ...network, address, url: url || address, headers }
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', close)
    close()
  }
}

/** tells what a station plays, from the best provider that knows it, until the signal ends it */
export async function followRadioTrack(
  address: string,
  getNetwork: () => Promise<Network>,
  { signal, onTrack }: FollowOptions
) {
  let stream: Stream
  try {
    stream = await openStream(address, await getNetwork(), { signal })
  } catch {
    // most stations tell nothing to other websites, which is no error to report
    return
  }
  for (const provider of nowPlayingProviders) {
    if (signal.aborted) {
      return
    }
    if (provider.matches(stream)) {
      try {
        await provider.follow(stream, { signal, onTrack })
      } catch {
        if (!signal.aborted) {
          onTrack(undefined)
        }
      }
    }
  }
}
