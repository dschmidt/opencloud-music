/** what a station plays right now */
export interface RadioTrack {
  title: string
  artist?: string
  /** when it started, in ms since the epoch */
  startedAt?: number
  /** in seconds */
  duration?: number
  pictureUrl?: string
}

/** in ms since the epoch */
export const getEnd = ({ startedAt, duration }: RadioTrack) =>
  startedAt !== undefined && duration !== undefined ? startedAt + duration * 1000 : undefined

/** the ways to other websites, which OpenCloud Web itself does not allow */
export interface Network {
  request: typeof fetch
  openEvents: (url: string) => EventSource
}

export interface Stream extends Network {
  /** the address of the station */
  address: string
  /** where the stream is, after all redirects */
  url: string
  /** what the browser may read of its answer */
  headers: Headers
}

export interface FollowOptions {
  /** ends it */
  signal: AbortSignal
  /** gets every change, `undefined` while there is no track, e.g. during the news */
  onTrack: (track?: RadioTrack) => void
}

/** a service that knows what a station plays */
export interface NowPlayingProvider {
  /** whether the service may know the station, going by its stream. it costs no request. */
  matches(stream: Stream): boolean
  /**
   * Tells what the station plays until the signal ends it. It fails when the service does not
   * know the station, or the browser may not read its answer. How it learns about a change is
   * up to the provider: one that has to ask for it uses `pollTrack`.
   */
  follow(stream: Stream, options: FollowOptions): Promise<void>
}
