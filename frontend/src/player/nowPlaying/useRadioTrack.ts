import { computed, ref, shallowRef, unref, watch } from 'vue'
import { usePlayer } from '../usePlayer'
import { followRadioTrack } from './followRadioTrack'
import { getEnd, type Network, type RadioTrack } from './providers/nowPlayingProvider'

const { currentTrack, isPlaying, now, position } = usePlayer()

/** how long a song stays after its end while the next one is not known yet, in ms */
const GRACE = 5_000

/** a track the station played. Without a start of its own, it is when we heard of it first. */
export interface PlayedTrack extends RadioTrack {
  startedAt: number
}

const latest = shallowRef<RadioTrack>()
/** when the station that plays was tuned in, in ms since the epoch */
const listeningSince = ref<number>()
/** how long it was to be heard since, without the pauses, in seconds */
const listenedFor = ref(0)
/** the songs of every station since the page got opened, by its stream, the last one first */
const history = shallowRef<Record<string, PlayedTrack[]>>({})
const currentStream = computed(() => unref(currentTrack)?.station?.streamUrl)

const isSame = (played?: PlayedTrack, track?: RadioTrack) =>
  !!played &&
  played.title === track?.title &&
  played.artist === track.artist &&
  played.startedAt === (track.startedAt ?? played.startedAt)

function remember(streamUrl: string, track: RadioTrack) {
  const tracks = unref(history)[streamUrl] ?? []
  if (!isSame(tracks[0], track)) {
    history.value = {
      ...unref(history),
      [streamUrl]: [{ ...track, startedAt: track.startedAt ?? Date.now() }, ...tracks]
    }
  }
}

/** what the station plays, `undefined` when it doesn't tell or plays no song */
const radioTrack = computed(() => {
  const end = unref(latest) && getEnd(unref(latest) as RadioTrack)
  return end !== undefined && unref(now) > end + GRACE ? undefined : unref(latest)
})
/** in seconds, where the station is in its song. what the player plays lags behind that. */
const radioTrackPosition = computed(() => {
  const { startedAt, duration } = unref(radioTrack) ?? {}
  return startedAt === undefined || duration === undefined
    ? undefined
    : Math.min(Math.max((unref(now) - startedAt) / 1000, 0), duration)
})

/** what the station played before its current song, the last one first */
const playedTracks = computed(() =>
  (unref(history)[unref(currentStream) ?? ''] ?? []).filter(
    (played, index) => index > 0 || !isSame(played, unref(radioTrack))
  )
)

let isConnected = false

/** follows the stations that play. it needs a network that reaches them. */
export function connectRadioTrack(getNetwork: () => Promise<Network>) {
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
        const following = new AbortController()
        onCleanup(() => following.abort())
        followRadioTrack(streamUrl.replace(/^http:/i, 'https:'), getNetwork, {
          signal: following.signal,
          onTrack: (track) => {
            latest.value = track
            if (track) {
              remember(streamUrl, track)
            }
          }
        })
      }
    },
    { immediate: true }
  )
}

export const useRadioTrack = () => ({
  radioTrack,
  radioTrackPosition,
  playedTracks,
  listeningSince,
  listenedFor
})
