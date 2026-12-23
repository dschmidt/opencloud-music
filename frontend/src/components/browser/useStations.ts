import { ref, unref } from 'vue'
import { toStationTrack } from '../../library/subsonic'
import type { Station } from '../../library/types'
import { useLibrary } from '../../library/useLibrary'
import { usePlayer } from '../../player/usePlayer'
import { stations } from './browserState'

const loadError = ref<string>()
let lastLoad = 0

/** the stations of the user. what changes about the one that plays reaches the player as well. */
export function useStations() {
  const library = useLibrary()
  const { updateStation } = usePlayer()

  async function load() {
    const id = ++lastLoad
    let loaded: Station[]
    try {
      loaded = await library.getStations()
    } catch (reason) {
      if (id === lastLoad) {
        loadError.value = reason instanceof Error ? reason.message : String(reason)
      }
      return
    }
    if (id !== lastLoad) {
      return
    }
    const known = new Set(unref(stations)?.map((station) => JSON.stringify(station)))
    stations.value = loaded
    loadError.value = undefined
    loaded
      .filter((station) => !known.has(JSON.stringify(station)))
      .forEach((station) => updateStation(toStationTrack(station)))
  }

  function reloadCover(id: string) {
    const concerned = (unref(stations) ?? []).filter(({ coverArt }) => coverArt === id)
    if (concerned.length) {
      library.forgetCover(id)
      concerned.forEach((station) => updateStation(toStationTrack(station)))
    }
  }

  return { stations, loadError, load, reloadCover }
}
