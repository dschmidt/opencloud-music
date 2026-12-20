import { computed, unref } from 'vue'
import { usePlayer } from '../../player/usePlayer'
import { useSelection } from './useSelection'

function createPlaylistSelection() {
  const { playlist, currentEntry } = usePlayer()
  const selection = useSelection(() => unref(playlist).map(({ id }) => id))

  const selectedEntries = computed(() => {
    const ids = new Set(unref(selection.selectedIds))
    return unref(playlist).filter(({ id }) => ids.has(id))
  })
  /** the entry that plays is the only one selected */
  const isCurrentSelected = computed(() => {
    const [entry, ...others] = unref(selectedEntries)
    return !!entry && !others.length && entry.id === unref(currentEntry)?.id
  })

  return { ...selection, selectedEntries, isCurrentSelected }
}

let playlistSelection: ReturnType<typeof createPlaylistSelection> | undefined

/** the selection of the playlist, which the side bar shows */
export const usePlaylistSelection = () => (playlistSelection ??= createPlaylistSelection())
