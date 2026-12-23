import type { MaybeRef } from 'vue'
import type { Props as OcTreeItemProps } from './OcTreeItem.vue'

const INDENT_BASE_PX = 8
const INDENT_STEP_PX = 20
const DEEP_INDENT_STEP_PX = 8
const DEEP_INDENT_FROM_LEVEL = 4
// the content a row keeps visible: chevron (24px), gap (2px), icon (20px) and end padding (8px)
const ROW_CONTENT_RESERVE_PX = 54

/** the indentation of a tree level: 20px per level up to level 4, 8px per level beyond it */
export function getTreeIndentPx(level: number) {
  const shallowLevels = Math.min(level, DEEP_INDENT_FROM_LEVEL)
  const deepLevels = Math.max(level - DEEP_INDENT_FROM_LEVEL, 0)
  return shallowLevels * INDENT_STEP_PX + deepLevels * DEEP_INDENT_STEP_PX
}

/**
 * The inline start padding of a row of a tree level. Every level is deeper than its parent, only at
 * extreme depth it stops growing, so the chevron and the icon of a row never get cut off.
 */
export function getTreeIndent(level: number) {
  const indentPx = INDENT_BASE_PX + getTreeIndentPx(level)
  return `min(${indentPx}px, calc(100% - ${ROW_CONTENT_RESERVE_PX}px))`
}

/** the value of a select: an option, or a list of options with `multiple` */
export type SelectValue<T, M extends boolean> = M extends true ? T[] : T

export type TreeNodeId = string | number

/**
 * Why the tree asks for the nodes below a node: the user expanded it (`expand`), it got shown
 * expanded without that, e.g. from the start or with a node above it (`show`), or the tree got
 * asked to load them again (`reload`).
 */
export type TreeLoadReason = 'expand' | 'show' | 'reload'
/**
 * What a user asks for who selects an item of a tree: only that item (`only`), that item more or
 * less (`toggle`, with Ctrl or Meta) or all items up to it (`range`, with Shift).
 */
export type TreeSelectMode = 'only' | 'toggle' | 'range'
/** the names of the properties of a node that hold a value of the given type */
export type TreeNodeKey<T, V> = {
  [K in keyof T & string]-?: T[K] extends V | undefined ? K : never
}[keyof T & string]
/** the properties and attributes of an `oc-tree-item` */
export type TreeItemProps = Partial<OcTreeItemProps> & Record<string, unknown>
/**
 * returns the properties and attributes for the `oc-tree-item` of a node. it is called once per
 * node, and again when reactive state changes that it reads. the values can be refs, e.g. computed
 * ones, so a change only concerns the nodes whose value it changes. it can inject, the refs it
 * returns can't, like in the setup of a component.
 */
export type TreeItemPropsGetter<T> = (
  node: T
) =>
  | ({ [K in keyof OcTreeItemProps]?: MaybeRef<OcTreeItemProps[K]> } & Record<string, unknown>)
  | undefined
