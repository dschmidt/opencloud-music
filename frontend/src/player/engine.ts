import type { Track } from '../library/types'

export interface EngineItem {
  id: number
  track: Track
}

/** where an item was at `at` (ms since the epoch), and how many seconds pass per second since */
export interface PositionSnapshot {
  seconds: number
  at: number
  rate: number
}

export const positionAt = ({ seconds, at, rate }: PositionSnapshot, now: number) =>
  seconds + (rate * Math.max(now - at, 0)) / 1000

export interface EngineCapabilities {
  seek: boolean
  /** whether the page can listen to what plays, for a visualization */
  signal: boolean
  /** whether the next item starts without a gap */
  gapless: boolean
  /** a slider of the player, the volume of the system, or the one of a remote device */
  volume: 'slider' | 'system' | 'remote'
}

export interface EngineState {
  /** the item the engine is on */
  itemId?: number
  /** the item it goes on with by itself when that one ends */
  nextItemId?: number
  isPlaying: boolean
  position: PositionSnapshot
  /** 0 is silent, 1 is full */
  volume: number
  capabilities: EngineCapabilities
}

export type EngineErrorReason = 'auth' | 'format' | 'network' | 'other'

export class EngineError extends Error {
  constructor(
    message: string,
    readonly reason: EngineErrorReason
  ) {
    super(message)
    this.name = 'EngineError'
  }
}

/**
 * Plays one item and knows the next. Cut for an engine that is somewhere else, e.g. a cast
 * device or a native player: a command only asks, what happened comes back as a state. The
 * state comes when it changes, not while the time passes: the position is a snapshot.
 */
export interface PlaybackEngine {
  /** the whole state, for a player that starts while the engine may play already */
  getState(): Promise<EngineState>
  /** `position` is where the item starts, in seconds */
  load(
    item: EngineItem | undefined,
    options?: { autoplay?: boolean; position?: number }
  ): Promise<void>
  setNext(item: EngineItem | undefined): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  /** in seconds */
  seek(position: number): Promise<void>
  /** 0 is silent, 1 is full */
  setVolume(volume: number): Promise<void>
  /** returns what ends the subscription */
  subscribe(listener: (state: EngineState) => void): () => void
  /**
   * Tells about an item that cannot be played. The engine goes on as if the item had ended.
   * Returns what ends the subscription.
   */
  onError(listener: (item: EngineItem, error: EngineError) => void): () => void
  /**
   * Tells about an item the engine is through with, after it went on with the next one or came
   * to rest. Returns what ends the subscription.
   */
  onEnded(listener: (item: EngineItem) => void): () => void
}
