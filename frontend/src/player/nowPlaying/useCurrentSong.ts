import { computed, ref, shallowRef, unref, watch } from 'vue'
import { usePlayer } from '../usePlayer'
import { followSong, getEnd } from './followSong'
import type { RadioTrack } from './providers/nowPlayingProvider'

const { currentTrack, isPlaying, now, position } = usePlayer()

/** how long a song stays after its end while the next one is not known yet, in ms */
const GRACE = 5_000

export interface PlayedSong {
  song: RadioTrack
  /** when it started, or when we heard of it first, in ms since the epoch */
  at: number
}

const latest = shallowRef<RadioTrack>()
/** when the station that plays was tuned in, in ms since the epoch */
const listeningSince = ref<number>()
/** how long it was to be heard since, without the pauses, in seconds */
const listenedFor = ref(0)
/** the songs of every station since the page got opened, by its stream, the last one first */
const history = shallowRef<Record<string, PlayedSong[]>>({})
const currentStream = computed(() => unref(currentTrack)?.station?.streamUrl)

const isSame = (one?: RadioTrack, other?: RadioTrack) =>
  one?.title === other?.title &&
  one?.artist === other?.artist &&
  one?.startedAt === other?.startedAt

function remember(streamUrl: string, song: RadioTrack) {
  const songs = unref(history)[streamUrl] ?? []
  if (!isSame(songs[0]?.song, song)) {
    history.value = {
      ...unref(history),
      [streamUrl]: [{ song, at: song.startedAt ?? Date.now() }, ...songs]
    }
  }
}

/** what the station plays, `undefined` when it doesn't tell or plays no song */
const song = computed(() => {
  const end = unref(latest) && getEnd(unref(latest) as RadioTrack)
  return end !== undefined && unref(now) > end + GRACE ? undefined : unref(latest)
})
/** in seconds, where the station is in its song. what the player plays lags behind that. */
const songPosition = computed(() => {
  const { startedAt, duration } = unref(song) ?? {}
  return startedAt === undefined || duration === undefined
    ? undefined
    : Math.min(Math.max((unref(now) - startedAt) / 1000, 0), duration)
})

/** what the station played before its current song, the last one first */
const playedSongs = computed(() =>
  (unref(history)[unref(currentStream) ?? ''] ?? []).filter(
    ({ song: played }, index) => index > 0 || !isSame(played, unref(song))
  )
)

let isConnected = false

/** follows the stations that play. it needs a `fetch` that may reach them. */
export function connectCurrentSong(getFetch: () => Promise<typeof fetch>) {
  if (isConnected) {
    return
  }
  isConnected = true
  watch(
    currentStream,
    (streamUrl) => {
      latest.value = undefined
      listenedFor.value = 0
      listeningSince.value = streamUrl ? Date.now() : undefined
    },
    { immediate: true, flush: 'sync' }
  )
  // the position of a station starts over after a pause
  watch(position, (seconds, before) => {
    if (unref(currentStream) && seconds > before) {
      listenedFor.value += seconds - before
    }
  })
  watch(
    () => (unref(isPlaying) ? unref(currentStream) : undefined),
    (streamUrl, _, onCleanup) => {
      if (streamUrl) {
        onCleanup(
          followSong(streamUrl.replace(/^http:/i, 'https:'), getFetch, (current) => {
            latest.value = current
            if (current) {
              remember(streamUrl, current)
            }
          })
        )
      }
    },
    { immediate: true }
  )
}

export const useCurrentSong = () => ({
  song,
  songPosition,
  playedSongs,
  listeningSince,
  listenedFor
})
