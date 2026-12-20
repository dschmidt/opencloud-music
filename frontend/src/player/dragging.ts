import { shallowRef, unref } from 'vue'
import type { Track } from '../library/types'

const dragType = 'application/x-music'

/** entries of the playlist, or something that brings tracks along */
export type Dragged = { entryIds: number[] } | { getTracks: () => Promise<Track[]> }

/** what the picture at the pointer shows */
export interface Ghost {
  /** what is dragged, by name, as long as its tracks are still loading */
  names: string[]
  tracks?: Track[]
  x: number
  y: number
}

// a drag only tells its types until it gets dropped, and tracks that still have to load can't travel with it
let dragged: Dragged | undefined

export const ghost = shallowRef<Ghost>()

// a browser takes the picture of a drag once, before a cover could load, so ours follows the pointer instead
const noPicture = new Image()
noPicture.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export function startDrag(event: DragEvent, payload: Dragged, names: string[], tracks?: Track[]) {
  const { dataTransfer, target, clientX: x = 0, clientY: y = 0 } = event
  if (!dataTransfer) {
    return
  }
  const loading = 'getTracks' in payload ? payload.getTracks() : undefined
  const carried: Dragged = loading ? { getTracks: () => loading } : payload
  dragged = carried
  ghost.value = { names, tracks, x, y }
  dataTransfer.setData(dragType, 'entryIds' in payload ? 'entries' : 'tracks')
  dataTransfer.effectAllowed = 'entryIds' in payload ? 'move' : 'copy'
  dataTransfer.setDragImage(noPicture, 0, 0)

  const update = (changes: Partial<Ghost>) => {
    const shown = unref(ghost)
    if (dragged === carried && shown) {
      ghost.value = { ...shown, ...changes }
    }
  }
  const follow = ({ clientX, clientY }: DragEvent) => update({ x: clientX, y: clientY })
  document.addEventListener('dragover', follow, true)
  target?.addEventListener(
    'dragend',
    () => {
      document.removeEventListener('dragover', follow, true)
      if (dragged === carried) {
        dragged = undefined
        ghost.value = undefined
      }
    },
    { once: true }
  )
  loading?.then(
    (loaded) => update({ tracks: loaded }),
    (): undefined => undefined
  )
}

export function getDragged(event: DragEvent) {
  return event.dataTransfer?.types.includes(dragType) ? dragged : undefined
}
