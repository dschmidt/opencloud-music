import { computed, ref, shallowRef, unref, watch } from 'vue'
import type { Track } from '../library/types'
import { positionAt, type EngineState, type PlaybackEngine } from './engine'

export interface PlaylistEntry {
  id: number
  track: Track
}

/** what plays again by itself: the current track, or the playlist after its last track */
export type RepeatMode = 'off' | 'playlist' | 'track'
const repeatModes: RepeatMode[] = ['off', 'playlist', 'track']

export type SortKey = 'title' | 'artist' | 'album' | 'year' | 'duration'
export interface PlaylistSorting {
  sortBy: SortKey
  sortDir: 'asc' | 'desc'
}

/** how often the position moves on while the time passes, in ms */
const CLOCK_MS = 250

let engine!: PlaybackEngine
const engineState = shallowRef<EngineState>({
  isPlaying: false,
  position: { seconds: 0, at: 0, rate: 0 },
  volume: 1,
  capabilities: { seek: false, gapless: false, volume: 'slider' }
})
/** the clock the position follows between the snapshots of the engine, it runs while the time passes */
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
watch(
  () => unref(engineState).position.rate,
  (rate) => {
    clearInterval(clock)
    now.value = Date.now()
    if (rate) {
      clock = setInterval(() => {
        now.value = Date.now()
      }, CLOCK_MS)
    }
  }
)
/**
 * Whether the player is to play: what the user asked for last, until playback came to its end.
 * An engine that pauses by itself leaves it alone, so playback goes on when another one takes over.
 */
let wantsToPlay = false

/** what plays in the page, the player comes back to it from a device */
let pageEngine: PlaybackEngine | undefined
let unfollow = () => {}

function follow(target: PlaybackEngine) {
  engine = target
  let hasState = false
  const stops = [
    target.subscribe((state) => {
      hasState = true
      engineState.value = state
      if (state.itemId === undefined && !isHandingOver) {
        wantsToPlay = false
      }
    }),
    target.onEnded(({ id }) => {
      if (!unref(engineState).isPlaying) {
        wantsToPlay = false
      }
      const isLast = id === unref(currentId) && id === unref(removedCurrent)?.entry.id
      if (id === unref(stopAfterId)) {
        stopAfterId.value = undefined
        target.load(undefined)
      } else if (isLast) {
        target.load(undefined)
      }
    })
  ]
  // the engine may play already, e.g. a native one that went on while the page was away
  target.getState().then((state) => {
    if (!hasState && engine === target) {
      engineState.value = state
      wantsToPlay ||= state.isPlaying
    }
  })
  unfollow = () => stops.forEach((stop) => stop())
}

/** gives the player what plays its tracks in the page. it keeps the first one it gets. */
export function connectEngine(create: () => PlaybackEngine) {
  if (pageEngine) {
    return
  }
  pageEngine = create()
  follow(pageEngine)
}

/**
 * Lets an engine somewhere else play, on a cast device for example: it goes on with the current
 * track where playback was, and plays when the player was to play. Without one the page plays
 * again. `autoplay` is for a caller that knows that playback has to wait.
 */
export function handOver(remote?: PlaybackEngine, autoplay?: boolean) {
  // one after the other: a device that takes over from another one ends that one's session first
  const run = handingOver.then(() => moveTo(remote, autoplay))
  handingOver = run.catch(() => {})
  return run
}

let handingOver: Promise<void> = Promise.resolve()
let isHandingOver = false

async function moveTo(remote?: PlaybackEngine, autoplay = wantsToPlay) {
  const target = remote ?? pageEngine
  if (!target || target === engine) {
    return
  }
  const station = unref(tunedIn)
  const isTunedIn = station?.id === unref(currentId)
  const entry = isTunedIn ? station : unref(playingEntry)
  const options = { autoplay, position: isTunedIn ? 0 : unref(position) }
  const upcoming = unref(nextEntry)
  const previous = engine
  isHandingOver = true
  try {
    unfollow()
    follow(target)
    await previous.load(undefined)
    await target.load(entry, options)
    wantsToPlay = autoplay && !!entry
    await target.setNext(upcoming)
  } finally {
    isHandingOver = false
  }
}

let nextEntryId = 0
const toEntries = (tracks: Track[]): PlaylistEntry[] =>
  tracks.map((track) => ({ id: nextEntryId++, track }))

const playlist = ref<PlaylistEntry[]>([])
/** the ids of the entries that play next, in that order, before the playlist goes on */
const queue = ref<number[]>([])
/** the id of the entry that playback stops after: nothing is current then */
const stopAfterId = ref<number>()
/** whether that entry is the last one of the queue, however long the queue gets */
const stopsAfterQueue = ref(false)
/** how the playlist got sorted, until its order changes in another way */
const sorting = ref<PlaylistSorting>()
const isShuffled = ref(false)
/** the ids of the entries in the order they play in while shuffled: every entry gets its turn once */
const shuffleOrder = ref<number[]>([])
const repeatMode = ref<RepeatMode>('off')

const currentId = computed(() => unref(engineState).itemId)
const currentEntry = computed(() => unref(playlist).find(({ id }) => id === unref(currentId)))
/** the station tuned in last. it plays by itself, outside of the playlist. */
const tunedIn = ref<PlaylistEntry>()
/** the current entry once it left the playlist, and the ids it had in front of it: it plays to its end */
const removedCurrent = shallowRef<{ entry: PlaylistEntry; precedingIds: number[] }>()
/** the entry that plays, whether it is still in the playlist or not */
const playingEntry = computed(() => {
  const removed = unref(removedCurrent)?.entry
  return unref(currentEntry) ?? (removed?.id === unref(currentId) ? removed : undefined)
})
const currentTrack = computed<Track | undefined>(() => {
  const station = unref(tunedIn)
  return station && station.id === unref(currentId) ? station.track : unref(playingEntry)?.track
})
const isStation = computed(() => !!unref(currentTrack)?.station)
const isPlaying = computed(() => unref(engineState).isPlaying)
/** whether there is sound: what plays may still load */
const isSounding = computed(() => unref(engineState).position.rate > 0)
/** in seconds */
const position = computed(() => {
  const seconds = positionAt(unref(engineState).position, Math.max(unref(now), Date.now()))
  const duration = unref(currentTrack)?.duration
  return duration ? Math.min(seconds, duration) : seconds
})
const capabilities = computed(() => unref(engineState).capabilities)
/** 0 is silent, 1 is full */
const volume = computed(() => unref(engineState).volume)
/** how often the progress moves on, in ms. 0 while the time stands still: paused or loading */
const progressInterval = computed(() => (unref(engineState).position.rate ? CLOCK_MS : 0))
/**
 * 0 to 100, for a progress bar that takes one interval to get there: it is where the track will be
 * by then, so the bar shows the position and has nothing to catch up on when playback pauses. a
 * station is always at the end of what there is so far.
 */
const progress = computed(() => {
  const track = unref(currentTrack)
  if (!track) {
    return null
  }
  if (!track.duration) {
    return 100
  }
  const ahead = (unref(engineState).position.rate * unref(progressInterval)) / 1000
  return Math.min(((unref(position) + ahead) / track.duration) * 100, 100)
})

/** the entries in the order they play in */
const playOrder = computed(() => {
  if (!unref(isShuffled)) {
    return unref(playlist)
  }
  const byId = new Map(unref(playlist).map((entry) => [entry.id, entry]))
  return unref(shuffleOrder)
    .map((id) => byId.get(id))
    .filter((entry) => !!entry)
})

const queuedEntry = computed(() => {
  const queuedId = unref(queue).find((id) => id !== unref(currentId))
  return unref(playlist).find(({ id }) => id === queuedId)
})

const stopsAfterCurrent = computed(
  () => unref(currentId) !== undefined && unref(currentId) === unref(stopAfterId)
)

const getIds = (entries: PlaylistEntry[]) => entries.map(({ id }) => id)

/** the id that takes the place of a removed current entry among others: the last one in front of it */
const getRemainingId = (ids: number[]) =>
  unref(removedCurrent)?.precedingIds.findLast((id) => ids.includes(id))

/** where the list goes on after an entry that plays, `undefined` when that is not from the list */
function getNextIndex(ids: number[], id = unref(currentId)) {
  if (id !== undefined && ids.includes(id)) {
    return ids.indexOf(id) + 1
  }
  if (id === undefined || unref(removedCurrent)?.entry.id !== id) {
    return undefined
  }
  const remainingId = getRemainingId(ids)
  return remainingId === undefined ? 0 : ids.indexOf(remainingId) + 1
}

const nextEntry = computed(() => {
  const entries = unref(playOrder)
  const index = getNextIndex(getIds(entries))
  if (index === undefined || unref(stopsAfterCurrent)) {
    return undefined
  }
  if (unref(repeatMode) === 'track' && unref(currentEntry)) {
    return unref(currentEntry)
  }
  const first = unref(repeatMode) === 'playlist' ? entries[0] : undefined
  return unref(queuedEntry) ?? entries[index] ?? first
})

watch(
  currentId,
  (id, previousId) => {
    if (id !== undefined && unref(queue).includes(id)) {
      queue.value = unref(queue).filter((queued) => queued !== id)
    }
    if (previousId !== undefined && previousId === unref(stopAfterId)) {
      stopAfterId.value = undefined
    }
  },
  { flush: 'sync' }
)

function shuffle(ids: number[]) {
  const shuffled = [...ids]
  for (let last = shuffled.length - 1; last > 0; last--) {
    const other = Math.floor(Math.random() * (last + 1))
    ;[shuffled[last], shuffled[other]] = [shuffled[other], shuffled[last]]
  }
  return shuffled
}

/** what plays stays, all others get a turn after it */
function toggleShuffle() {
  isShuffled.value = !unref(isShuffled)
  if (!unref(isShuffled)) {
    shuffleOrder.value = []
    return
  }
  const ids = getIds(unref(playlist))
  const currentOne = unref(currentEntry)?.id ?? getRemainingId(ids)
  const isCurrent = (id: number) => id === currentOne
  shuffleOrder.value = [...ids.filter(isCurrent), ...shuffle(ids.filter((id) => !isCurrent(id)))]
}

// what joins the playlist gets its turn among the entries that still wait for theirs
watch(
  playlist,
  (entries) => {
    if (!unref(isShuffled)) {
      return
    }
    const ids = new Set(entries.map(({ id }) => id))
    const kept = unref(shuffleOrder).filter((id) => ids.has(id))
    const known = new Set(kept)
    const added = [...ids].filter((id) => !known.has(id))
    if (!added.length) {
      shuffleOrder.value = kept
      return
    }
    const waitingFrom = getNextIndex(kept) ?? 0
    shuffleOrder.value = [
      ...kept.slice(0, waitingFrom),
      ...shuffle([...kept.slice(waitingFrom), ...added])
    ]
  },
  { flush: 'sync' }
)

// an entry that gets started ahead of its turn takes it right away, so the skipped ones still get theirs
watch(
  currentId,
  (id, previousId) => {
    const order = unref(shuffleOrder)
    const turn = previousId === undefined ? 0 : getNextIndex(order, previousId)
    if (id === undefined || turn === undefined || order.indexOf(id) <= turn) {
      return
    }
    const others = order.filter((other) => other !== id)
    shuffleOrder.value = [...others.slice(0, turn), id, ...others.slice(turn)]
  },
  { flush: 'sync' }
)

watch(
  queue,
  (ids) => {
    if (!unref(stopsAfterQueue)) {
      return
    }
    if (ids.length) {
      stopAfterId.value = ids.at(-1)
    } else if (unref(stopAfterId) !== unref(currentId)) {
      stopAfterId.value = undefined
    }
  },
  { flush: 'sync' }
)

watch(
  stopAfterId,
  (id) => {
    if (id === undefined) {
      stopsAfterQueue.value = false
    }
  },
  { flush: 'sync' }
)

watch(
  currentId,
  () => {
    removedCurrent.value = undefined
  },
  { flush: 'sync' }
)

// the engine goes on by itself, so it always has to hold what follows in the playlist
watch(
  () => [unref(engineState).nextItemId, unref(nextEntry)] as const,
  ([heldId, entry]) => {
    if (heldId !== entry?.id) {
      engine.setNext(entry)
    }
  },
  { flush: 'sync' }
)

function playEntry(entry: PlaylistEntry) {
  wantsToPlay = true
  return engine.load(entry, { autoplay: true })
}

const seek = (seconds: number) => engine.seek(seconds)

/** puts tracks in front of an entry, without one at the end, and returns their entries */
async function insert(tracks: Track[], beforeId?: number) {
  const added = toEntries(tracks)
  if (!added.length) {
    return added
  }
  const entries = unref(playlist)
  const index = entries.findIndex(({ id }) => id === beforeId)
  const at = index === -1 ? entries.length : index
  playlist.value = [...entries.slice(0, at), ...added, ...entries.slice(at)]
  sorting.value = undefined
  if (!unref(currentTrack)) {
    await playEntry(added[0])
  }
  return added
}

const append = (tracks: Track[]) => insert(tracks)

/** plays a station in place of the playlist, which stays as it is */
async function tuneIn(track: Track) {
  if (unref(currentTrack)?.id === track.id) {
    wantsToPlay = true
    await engine.play()
    return
  }
  const [entry] = toEntries([track])
  tunedIn.value = entry
  await playEntry(entry)
}

/** takes over what changed about a station */
function updateStation(track: Track) {
  const station = unref(tunedIn)
  if (station?.track.id === track.id) {
    station.track = track
  }
}

/** puts tracks behind the current entry and plays the first of them, the playlist goes on after them */
async function playNow(tracks: Track[]) {
  const entries = unref(playlist)
  const wasIdle = !unref(currentTrack)
  const index = getNextIndex(getIds(entries)) ?? entries.length
  const added = await insert(tracks, entries[index]?.id)
  if (!wasIdle && added.length) {
    await playEntry(added[0])
  }
}

/** plays tracks in place of the playlist */
async function replace(tracks: Track[]) {
  if (!tracks.length) {
    return
  }
  await stop()
  await clear()
  await insert(tracks)
}

/** puts tracks behind what plays next so far, and at the end of the queue */
async function enqueue(tracks: Track[]) {
  const entries = unref(playlist)
  const index = getNextIndex(getIds(entries), unref(queue).at(-1)) ?? entries.length
  const added = await insert(tracks, entries[index]?.id)
  const ids = added.map(({ id }) => id).filter((id) => id !== unref(currentId))
  queue.value = [...unref(queue), ...ids]
}

/** moves entries in front of an entry, without one to the end. they keep their order. */
function move(ids: number[], beforeId?: number) {
  const moving = new Set(ids)
  const entries = unref(playlist)
  const from = entries.findIndex(({ id }) => id === beforeId)
  const target = from === -1 ? undefined : entries.slice(from).find(({ id }) => !moving.has(id))
  const others = entries.filter(({ id }) => !moving.has(id))
  const at = target ? others.indexOf(target) : others.length
  const moved = [
    ...others.slice(0, at),
    ...entries.filter(({ id }) => moving.has(id)),
    ...others.slice(at)
  ]
  if (moved.every((entry, index) => entry === entries[index])) {
    return
  }
  playlist.value = moved
  sorting.value = undefined
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function sort({ sortBy, sortDir }: PlaylistSorting) {
  const direction = sortDir === 'asc' ? 1 : -1
  playlist.value = [...unref(playlist)].sort(({ track: a }, { track: b }) => {
    const [left, right] = [a[sortBy], b[sortBy]]
    // tracks that lack the value come last, either way
    if (left === undefined || right === undefined) {
      return Number(left === undefined) - Number(right === undefined)
    }
    if (typeof left === 'number' && typeof right === 'number') {
      return direction * (left - right)
    }
    return direction * collator.compare(String(left), String(right))
  })
  sorting.value = { sortBy, sortDir }
}

/**
 * Puts entries at the end of the queue, in the order of the playlist. Takes them out instead when
 * all of them wait there. What plays cannot wait.
 */
function toggleQueued(ids: number[]) {
  const picked = new Set(ids)
  const candidates = unref(playlist)
    .map(({ id }) => id)
    .filter((id) => picked.has(id) && id !== unref(currentId))
  const waiting = unref(queue)
  queue.value = candidates.every((id) => waiting.includes(id))
    ? waiting.filter((id) => !picked.has(id))
    : [...waiting, ...candidates.filter((id) => !waiting.includes(id))]
}

/** playback stops after that entry, or goes on after it again when it was to stop there */
function toggleStopAfter(id: number) {
  const isSet = unref(stopAfterId) === id
  stopsAfterQueue.value = false
  stopAfterId.value = isSet ? undefined : id
}

/** playback stops after what waits in the queue, or goes on after it again */
function toggleStopAfterQueue() {
  if (unref(stopsAfterQueue)) {
    stopAfterId.value = undefined
    return
  }
  const last = unref(queue).at(-1)
  if (last !== undefined) {
    stopAfterId.value = last
    stopsAfterQueue.value = true
  }
}

/** ends playback: nothing is current then */
function stop() {
  wantsToPlay = false
  return engine.load(undefined)
}

/**
 * Takes entries out of the playlist. What plays goes on to its end, and the playlist after it. An
 * entry that rests at its start is not worth to be kept.
 */
async function remove(ids: number[]) {
  const removed = new Set(ids)
  const current = unref(currentEntry)
  const isResting = !unref(isPlaying) && !unref(position)
  if (current && removed.has(current.id) && isResting) {
    await stop()
  } else if (current && removed.has(current.id)) {
    const order = getIds(unref(playOrder))
    removedCurrent.value = {
      entry: current,
      precedingIds: order.slice(0, order.indexOf(current.id))
    }
  }
  const stopsAt = unref(stopAfterId)
  if (stopsAt !== undefined && removed.has(stopsAt) && !unref(stopsAfterCurrent)) {
    stopAfterId.value = undefined
  }
  queue.value = unref(queue).filter((id) => !removed.has(id))
  playlist.value = unref(playlist).filter(({ id }) => !removed.has(id))
}

async function clear() {
  await remove(getIds(unref(playlist)))
  sorting.value = undefined
}

function cycleRepeat() {
  const next = repeatModes.indexOf(unref(repeatMode)) + 1
  repeatMode.value = repeatModes[next % repeatModes.length]
}

const setVolume = (value: number) => engine.setVolume(Math.min(Math.max(value, 0), 1))

const toggleMute = () => engine.toggleMute()

async function togglePlay() {
  if (unref(currentTrack)) {
    wantsToPlay = !unref(isPlaying)
    await (wantsToPlay ? engine.play() : engine.pause())
    return
  }
  const first = unref(queuedEntry) ?? unref(playOrder)[0]
  if (first) {
    await playEntry(first)
  }
}

async function step(offset: number) {
  const entries = unref(playOrder)
  if (!entries.length || unref(isStation)) {
    return
  }
  const nextIndex = getNextIndex(getIds(entries)) ?? 0
  // a removed entry is none to step over on the way back
  const previousIndex = nextIndex - (unref(currentEntry) ? 2 : 1)
  const index = offset > 0 || !unref(playingEntry) ? nextIndex : previousIndex
  const target = (index + entries.length) % entries.length
  const entry = (offset > 0 && unref(queuedEntry)) || entries[target]
  await engine.load(entry, { autoplay: unref(isPlaying) })
}

export function usePlayer() {
  return {
    now,
    playlist,
    queue,
    stopAfterId,
    stopsAfterQueue,
    sorting,
    currentEntry,
    playingEntry,
    currentTrack,
    isStation,
    isPlaying,
    isSounding,
    isShuffled,
    repeatMode,
    progress,
    progressInterval,
    position,
    capabilities,
    volume,
    append,
    replace,
    playNow,
    tuneIn,
    updateStation,
    enqueue,
    insert,
    move,
    sort,
    playEntry,
    toggleQueued,
    toggleStopAfter,
    toggleStopAfterQueue,
    stop,
    toggleShuffle,
    cycleRepeat,
    remove,
    clear,
    togglePlay,
    seek,
    setVolume,
    toggleMute,
    next: () => step(1),
    previous: () => step(-1)
  }
}

export function formatDuration(seconds: number) {
  const rounded = Math.round(seconds)
  const hours = Math.floor(rounded / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours ? `${hours}:${pad(minutes)}:${pad(rounded % 60)}` : `${minutes}:${pad(rounded % 60)}`
}
