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
  /** what the node adds to the playlist */
  getTracks: () => Track[] | Promise<Track[]>
  children?: BrowserNode[]
  /** fetches the nodes below a node that has no `children`, `isFresh` asks the server again */
  loadChildren?: (isFresh: boolean) => Promise<BrowserNode[]>
}

export const toTrackNodes = (tracks: Track[]): BrowserNode[] =>
  tracks.map((track) => ({
    id: track.id,
    label: track.title,
    prefix: track.number === undefined ? undefined : String(track.number),
    getTracks: () => [track]
  }))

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
