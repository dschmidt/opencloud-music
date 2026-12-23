import { unref, watch } from 'vue'
import { useRadioTrack } from './nowPlaying/useRadioTrack'
import { usePlayer } from './usePlayer'

/**
 * Tells the browser what plays, so that it and the system around it show the track, and the
 * media keys reach the player.
 */
export function connectMediaSession({
  session = navigator.mediaSession,
  getCoverUrl
}: {
  session?: MediaSession
  /** the URL of a picture the browser can load by itself */
  getCoverUrl: (coverArt: string) => Promise<string | undefined>
}) {
  if (!session) {
    return
  }
  const { radioTrack } = useRadioTrack()
  const { currentTrack, isPlaying, position, togglePlay, seek, next, previous, stop } = usePlayer()

  watch(
    [currentTrack, radioTrack],
    async ([track, current]) => {
      if (!track) {
        session.metadata = null
        return
      }
      if (!track.duration) {
        session.setPositionState()
      }
      const { coverArt } = track
      const { title, artist, album } = current
        ? { title: current.title, artist: current.artist ?? '', album: track.title }
        : track
      session.metadata = new MediaMetadata({ title, artist, album })
      const src = coverArt && (await getCoverUrl(coverArt))
      if (src && unref(currentTrack) === track && unref(radioTrack) === current) {
        session.metadata = new MediaMetadata({ title, artist, album, artwork: [{ src }] })
      }
    },
    { immediate: true }
  )

  watch(
    [currentTrack, isPlaying],
    ([track, playing]) => {
      session.playbackState = track ? (playing ? 'playing' : 'paused') : 'none'
    },
    { immediate: true }
  )

  watch([currentTrack, position], ([track, seconds]) => {
    if (track?.duration) {
      session.setPositionState({
        duration: track.duration,
        position: Math.min(seconds, track.duration),
        playbackRate: 1
      })
    }
  })

  session.setActionHandler('play', () => {
    if (!unref(isPlaying)) {
      togglePlay()
    }
  })
  session.setActionHandler('pause', () => {
    if (unref(isPlaying)) {
      togglePlay()
    }
  })
  session.setActionHandler('stop', stop)
  session.setActionHandler('previoustrack', previous)
  session.setActionHandler('nexttrack', next)
  session.setActionHandler('seekto', ({ seekTime }) => {
    if (seekTime !== undefined) {
      seek(seekTime)
    }
  })
}
