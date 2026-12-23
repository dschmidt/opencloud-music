import { computed, shallowRef, unref, watch } from 'vue'
import { usePlayer } from '../usePlayer'
import { followSong, getEnd } from './followSong'
import type { Song } from './sources'

const { currentTrack, isPlaying, now } = usePlayer()

/** how long a song stays after its end while the next one is not known yet, in ms */
const GRACE = 5_000

const latest = shallowRef<Song>()

/** what the station plays, `undefined` when it doesn't tell or plays no song */
const song = computed(() => {
  const end = unref(latest) && getEnd(unref(latest) as Song)
  return end !== undefined && unref(now) > end + GRACE ? undefined : unref(latest)
})
/** in seconds, where the station is in its song. what the player plays lags behind that. */
const songPosition = computed(() => {
  const { startedAt, duration } = unref(song) ?? {}
  return startedAt === undefined || duration === undefined
    ? undefined
    : Math.min(Math.max((unref(now) - startedAt) / 1000, 0), duration)
})

let isConnected = false

/** follows the stations that play. it needs a `fetch` that may reach them. */
export function connectCurrentSong(getFetch: () => Promise<typeof fetch>) {
  if (isConnected) {
    return
  }
  isConnected = true
  watch(
    () => (unref(isPlaying) ? unref(currentTrack)?.station?.streamUrl : undefined),
    (streamUrl, _, onCleanup) => {
      latest.value = undefined
      if (streamUrl) {
        onCleanup(
          followSong(streamUrl.replace(/^http:/i, 'https:'), getFetch, (current) => {
            latest.value = current
          })
        )
      }
    },
    { immediate: true }
  )
}

export const useCurrentSong = () => ({ song, songPosition })
