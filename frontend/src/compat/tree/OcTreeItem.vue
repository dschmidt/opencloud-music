<template>
  <li class="oc-tree-item" role="none">
    <div
      ref="row"
      v-oc-tooltip="tooltip"
      v-bind="$attrs"
      class="oc-tree-item-row ext:flex ext:min-h-[32px] ext:items-center ext:gap-0.5 ext:rounded-sm ext:mb-0.5 ext:pe-2"
      :class="rowClass"
      :style="{ '--oc-tree-item-indent': indent, paddingInlineStart: 'var(--oc-tree-item-indent)' }"
    >
      <oc-button
        appearance="raw"
        no-hover
        tabindex="-1"
        aria-hidden="true"
        class="oc-tree-item-toggle ext:size-6 ext:shrink-0 ext:rounded-md ext:text-role-on-surface-variant"
        :class="{ 'ext:invisible': !showsToggle }"
        @mousedown.prevent
        @click="toggle"
      >
        <oc-spinner v-if="isLoading" size="xsmall" />
        <oc-icon
          v-else
          name="arrow-right-s"
          fill-type="line"
          size-class="ext:size-4"
          class="ext:motion-safe:transition-transform ext:motion-safe:duration-200 ext:motion-safe:ease-in-out"
          :class="isExpanded ? 'ext:rotate-90' : 'ext:rtl:-scale-x-100'"
        />
      </oc-button>
      <component
        :is="to ? 'router-link' : 'div'"
        ref="item"
        :to="to"
        role="treeitem"
        draggable="false"
        class="oc-tree-item-link ext:flex ext:min-w-0 ext:grow ext:items-center ext:gap-2.5 ext:py-1 ext:text-base ext:text-inherit"
        :class="{ 'ext:cursor-pointer': isSelectable }"
        :aria-level="level + 1"
        :aria-setsize="setsize"
        :aria-posinset="posinset"
        :aria-expanded="isExpandable ? isExpanded : undefined"
        :aria-busy="isLoading ? 'true' : undefined"
        :aria-current="isCurrent ? 'location' : undefined"
        :aria-selected="isSelectable ? isSelected : undefined"
        :aria-owns="isExpanded && $slots.children ? groupId : undefined"
        v-on="itemListeners"
      >
        <slot />
      </component>
    </div>
    <oc-list
      v-if="isExpanded && $slots.children"
      :id="groupId"
      role="group"
      class="oc-tree-item-children"
    >
      <slot name="children" />
    </oc-list>
  </li>
</template>

<script setup lang="ts">
import { type ComponentPublicInstance, computed, unref, useId, useTemplateRef, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { getTreeIndent, type TreeSelectMode } from './helpers'
import { useTreeAnnouncer } from './useTreeAnnouncer'
import { useTreeItem } from './useTreeItem'

export interface Props {
  /**
   * @docs The level of the item in the tree, starting at 0.
   */
  level: number
  /**
   * @docs The position of the item among the items of its parent, starting at 1.
   * @default 1
   */
  posinset?: number
  /**
   * @docs The number of items of the parent of the item.
   * @default 1
   */
  setsize?: number
  /**
   * @docs The route the item links to. Items without a route can be selected instead.
   */
  to?: string | object
  /**
   * @docs Determines if the children of the item are shown.
   * @default false
   */
  isExpanded?: boolean
  /**
   * @docs Determines if the item can have children. Items known to have none are end nodes of the tree.
   * @default true
   */
  isExpandable?: boolean
  /**
   * @docs Determines if the item shows the control that expands and collapses it. Without it the item keeps the space, so the items of a level stay aligned. Defaults to `isExpandable`.
   */
  hasToggle?: boolean
  /**
   * @docs Determines if the children of the item are being loaded.
   * @default false
   */
  isLoading?: boolean
  /**
   * @docs Determines if the item links to the current location.
   * @default false
   */
  isCurrent?: boolean
  /**
   * @docs Determines if the item is selected. Only applies to items without a route.
   * @default false
   */
  isSelected?: boolean
  /**
   * @docs Determines if the item is highlighted, e.g. as the target of a drop.
   * @default false
   */
  isHighlighted?: boolean
  /**
   * @docs The tooltip of the row of the item.
   */
  tooltip?: string
}

export interface Emits {
  /**
   * @docs Emitted when the item is supposed to show its children.
   */
  (e: 'expand'): void
  /**
   * @docs Emitted when the item is supposed to hide its children.
   */
  (e: 'collapse'): void
  /**
   * @docs Emitted when an item without a route gets selected. The mode tells what the user asked for: only this item (`only`), this item more or less (`toggle`, with Ctrl or Meta) or all items up to this one (`range`, with Shift). A tree that takes one selected item ignores it.
   */
  (e: 'select', mode: TreeSelectMode): void
}

export interface Slots {
  /**
   * @docs Content of the item, e.g. an icon and a name.
   */
  default?: () => unknown
  /**
   * @docs The items below the item, `oc-tree-item` components. Leave the slot out for items without children.
   */
  children?: () => unknown
}

// attributes and listeners apply to the row, e.g. to make it a drag source or a drop target
defineOptions({ inheritAttrs: false })

const {
  level,
  posinset = 1,
  setsize = 1,
  to = undefined,
  isExpanded = false,
  isExpandable = true,
  hasToggle = undefined,
  isLoading = false,
  isCurrent = false,
  isSelected = false,
  isHighlighted = false,
  tooltip = undefined
} = defineProps<Props>()

const emit = defineEmits<Emits>()
defineSlots<Slots>()

const groupId = useId()
const indent = computed(() => getTreeIndent(level))
const showsToggle = computed(() => hasToggle ?? isExpandable)

function toggle() {
  if (isExpanded) {
    emit('collapse')
    return
  }
  emit('expand')
}

// an item without a route can be selected instead of followed
const isSelectable = computed(() => !to)

function select(mode: TreeSelectMode = 'only') {
  emit('select', mode)
}

function getSelectMode({ shiftKey, ctrlKey, metaKey }: MouseEvent): TreeSelectMode {
  if (shiftKey) {
    return 'range'
  }
  return ctrlKey || metaKey ? 'toggle' : 'only'
}

// a click on a control within the content of the item belongs to that control
function isOnControl(event: MouseEvent) {
  const control = (event.target as HTMLElement).closest('a, button, input, select, textarea')
  return !!control && control !== event.currentTarget
}

function onClick(event: MouseEvent) {
  if (!isOnControl(event)) {
    select(getSelectMode(event))
  }
}

// Shift would extend the text selection of the page up to the item, which takes the focus then
function onMousedown(event: MouseEvent) {
  if (event.shiftKey && !isOnControl(event)) {
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).focus()
  }
}

const itemListeners = computed(() =>
  unref(isSelectable) ? { click: onClick, mousedown: onMousedown } : {}
)

const row = useTemplateRef<HTMLElement>('row')
const announce = useTreeAnnouncer()
// the spinner sits in the toggle, which is hidden from assistive technology
const { $gettext } = useGettext()
const loadingAnnouncerId = Symbol()
watch(
  () => isLoading,
  () => announce?.(isLoading ? $gettext('Loading') : '', loadingAnnouncerId)
)

// only the current or selected item stands out. secondary-container is left for highlighted ones.
const rowClass = computed(() => {
  if (isHighlighted) {
    return 'oc-tree-item-highlighted ext:!bg-role-secondary-container ext:text-role-on-secondary-container'
  }
  if (isCurrent || (unref(isSelectable) && isSelected)) {
    return 'active ext:bg-role-surface ext:text-role-on-surface ext:outline ext:outline-role-surface-container-highest'
  }
  return 'ext:text-role-on-surface-variant ext:hover:bg-role-surface-container-highest'
})

// the tree handles the keyboard, the chevron is for the mouse only
const item = useTemplateRef<ComponentPublicInstance | HTMLElement>('item')
const tree = useTreeItem({
  element: () => {
    const element = unref(item)
    return element instanceof HTMLElement ? element : (element?.$el as HTMLElement | undefined)
  },
  isLink: () => !!to,
  controls: {
    isExpandable: () => isExpandable,
    isExpanded: () => isExpanded,
    expand: () => emit('expand'),
    collapse: () => emit('collapse'),
    get select() {
      return unref(isSelectable) ? select : undefined
    }
  }
})
watch([() => isCurrent, () => isSelected], () => tree?.updateTabStop())

defineExpose({ row })
</script>
