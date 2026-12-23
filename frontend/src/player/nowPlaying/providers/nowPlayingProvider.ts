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

export interface Stream {
  /** where the stream is, after all redirects */
  url: string
  /** what the browser may read of its answer */
  headers: Headers
  /** a `fetch` that may reach other websites */
  request: typeof fetch
}

/** a service that knows what a station plays */
export interface NowPlayingProvider {
  /** whether the service may know the station, going by its stream. it costs no request. */
  matches(stream: Stream): boolean
  /**
   * Asks for the current song, `undefined` while there is none, e.g. during the news. It fails
   * when the service does not know the station, or the browser may not read its answer.
   */
  getTrack(stream: Stream, options: { signal: AbortSignal }): Promise<RadioTrack | undefined>
}
