import { ref, shallowRef } from 'vue'
import type { ArtistIndex, Track } from '../../library/types'

export type BrowserId = 'collection'

export interface BrowserNode {
  id: string
  label: string
  icon?: string
  /** ID of its picture */
  coverArt?: string
  prefix?: string
  /** shown above the node, it is the first one of that initial */
  divider?: string
  /** shown above the node, only as wide as its text: it begins a part of the level, e.g. a disc */
  subdivider?: string
  /** what the node adds to the playlist */
  getTracks: () => Track[] | Promise<Track[]>
  children?: BrowserNode[]
  /** fetches the nodes below a node that has no `children`, `isFresh` asks the server again */
  loadChildren?: (isFresh: boolean) => Promise<BrowserNode[]>
}

/** the tracks of an album, below the number of their disc if it has more than one */
export const toTrackNodes = (tracks: Track[]): BrowserNode[] => {
  const hasDiscs = tracks.some(({ disc }) => disc !== undefined && disc !== 1)
  return tracks.map((track, index) => ({
    id: track.id,
    label: track.title,
    prefix: track.number === undefined ? undefined : String(track.number),
    subdivider:
      hasDiscs && track.disc !== undefined && track.disc !== tracks[index - 1]?.disc
        ? `Disc ${track.disc}`
        : undefined,
    getTracks: () => [track]
  }))
}

export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export const activeBrowser = ref<BrowserId>('collection')
export const collectionFilter = ref('')
export const expandedCollection = ref<string[]>([])
/** the artists as loaded last, shown until they are loaded again */
export const collectionIndexes = shallowRef<ArtistIndex[]>()
