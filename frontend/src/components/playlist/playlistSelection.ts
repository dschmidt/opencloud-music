import { computed, unref } from 'vue'
import { usePlayer } from '../../player/usePlayer'
import { useSelection } from './useSelection'

function createPlaylistSelection() {
  const { playlist, currentEntry, currentTrack, isStation } = usePlayer()
  const selection = useSelection(() => unref(playlist).map(({ id }) => id))

  const selectedEntries = computed(() => {
    const ids = new Set(unref(selection.selectedIds))
    return unref(playlist).filter(({ id }) => ids.has(id))
  })
  /** what the side bar shows: a station is no entry, so it shows while none is selected */
  const detailedTracks = computed(() => {
    const station = unref(isStation) && unref(currentTrack)
    return station && !unref(selectedEntries).length
      ? [station]
      : unref(selectedEntries).map(({ track }) => track)
  })
  const isCurrentDetailed = computed(() => {
    const [entry, ...others] = unref(selectedEntries)
    return entry ? !others.length && entry.id === unref(currentEntry)?.id : unref(isStation)
  })
  function selectCurrent() {
    const entry = unref(currentEntry)
    if (entry) {
      selection.select(entry.id)
    } else {
      selection.clear()
    }
  }

  return { ...selection, selectedEntries, detailedTracks, isCurrentDetailed, selectCurrent }
}

let playlistSelection: ReturnType<typeof createPlaylistSelection> | undefined

/** the selection of the playlist, which the side bar shows */
export const usePlaylistSelection = () => (playlistSelection ??= createPlaylistSelection())
