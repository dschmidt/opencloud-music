import { computed, shallowRef, unref, watch } from 'vue'

export type SelectMode = 'only' | 'toggle' | 'range'

/**
 * The selection of a list, as file managers have it: one item, with Ctrl one more or less, with
 * Shift all from where the selection started. The keyboard goes on from the item selected last.
 */
export function useSelection(getIds: () => number[]) {
  const selected = shallowRef(new Set<number>())
  let anchor: number | undefined
  let cursor: number | undefined

  const selectedIds = computed(() => getIds().filter((id) => unref(selected).has(id)))
  const isSelected = (id: number) => unref(selected).has(id)

  function setSelected(ids: Iterable<number>) {
    selected.value = new Set(ids)
  }

  function getRange(to: number) {
    const ids = getIds()
    const from = anchor === undefined ? 0 : Math.max(ids.indexOf(anchor), 0)
    const index = ids.indexOf(to)
    return ids.slice(Math.min(from, index), Math.max(from, index) + 1)
  }

  function select(id: number, mode: SelectMode = 'only') {
    cursor = id
    if (mode === 'range') {
      setSelected(getRange(id))
      return
    }
    anchor = id
    if (mode === 'only') {
      setSelected([id])
      return
    }
    const ids = new Set(unref(selected))
    if (!ids.delete(id)) {
      ids.add(id)
    }
    setSelected(ids)
  }

  /** selects the item before or after the one selected last and returns it */
  function step(offset: 1 | -1, isExtending = false) {
    const ids = getIds()
    if (!ids.length) {
      return undefined
    }
    const from = cursor === undefined ? -1 : ids.indexOf(cursor)
    const start = offset > 0 ? 0 : ids.length - 1
    const index = from === -1 ? start : Math.min(Math.max(from + offset, 0), ids.length - 1)
    select(ids[index], isExtending && from !== -1 ? 'range' : 'only')
    return ids[index]
  }

  function selectAll() {
    setSelected(getIds())
  }

  function clear() {
    setSelected([])
  }

  watch(getIds, (ids) => {
    const existing = new Set(ids)
    if ([...unref(selected)].some((id) => !existing.has(id))) {
      setSelected([...unref(selected)].filter((id) => existing.has(id)))
    }
  })

  return { selectedIds, isSelected, select, step, selectAll, clear }
}
