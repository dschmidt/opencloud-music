import { ref, shallowRef } from 'vue'
import type { ArtistIndex, Station, Track } from '../../library/types'

export type TabId = 'collection' | 'radio'

export interface BrowserNode {
  id: string
  label: string
  icon?: string
  /** ID of its picture */
  coverArt?: string
  prefix?: string
  /** shown above the node, it is the first one of that initial */
  divider?: string
  /** the disc that begins with the node, its number is shown above it */
  disc?: number
  /** what the node adds to the playlist, without it the node cannot join it */
  getTracks?: () => Track[] | Promise<Track[]>
  /** plays the node, in place of adding it to the playlist on a double click */
  play?: () => Promise<unknown>
  /** whether the node is what the player holds */
  isCurrent?: boolean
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
    disc: hasDiscs && track.disc !== tracks[index - 1]?.disc ? track.disc : undefined,
    getTracks: () => [track]
  }))
}

export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export const activeTab = ref<TabId>('collection')
/** only the tabs are left of the browser */
export const isCollapsed = ref(false)
export const collectionFilter = ref('')
export const expandedCollection = ref<string[]>([])
/** the artists as loaded last, shown until they are loaded again */
export const collectionIndexes = shallowRef<ArtistIndex[]>()
/** the stations as loaded last, shown until they are loaded again */
export const stations = shallowRef<Station[]>()
