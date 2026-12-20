<template>
  <template v-if="tree">
    <component
      :is="tree"
      v-model:expanded="expanded"
      v-model:selected="selectedIds"
      multiple
      :aria-label="label"
      :data="nodes"
      :item-props="getItemProps"
      :load-children="loadChildren"
      @load-error="onLoadError"
    >
      <template #item="{ node }">
        <oc-icon
          v-if="node.icon"
          :name="node.icon"
          fill-type="line"
          size="small"
          class="ext:shrink-0"
        />
        <cover-image
          v-if="node.coverArt"
          :cover-art="node.coverArt"
          icon-size="xsmall"
          class="ext:size-5 ext:shrink-0 ext:rounded-xs"
        />
        <span
          v-if="node.prefix"
          class="ext:min-w-[2ch] ext:shrink-0 ext:text-end ext:text-role-on-surface-variant ext:tabular-nums"
          v-text="node.prefix"
        />
        <span class="ext:min-w-0 ext:grow ext:truncate" :title="node.label" v-text="node.label" />
        <oc-button
          v-oc-tooltip="'Show context menu'"
          appearance="raw"
          tabindex="-1"
          class="music-browser-menu-button ext:shrink-0"
          :aria-label="`Show context menu of ${node.label}`"
          aria-haspopup="menu"
          data-testid="music-browser-menu-button"
          @click="showMenu(node, $event)"
        >
          <oc-icon name="more-2" size="small" />
        </oc-button>
      </template>
    </component>
    <oc-drop
      ref="menu"
      drop-id="music-browser-menu"
      :title="menuTitle"
      mode="manual"
      padding-size="small"
      close-on-click
    >
      <context-action-menu :menu-sections="menuSections" :action-options="{}" />
    </oc-drop>
  </template>
  <p
    v-else
    class="ext:m-0 ext:px-2 ext:text-sm ext:text-role-on-surface-variant"
    data-testid="music-browser-no-tree"
  >
    Browsing needs a newer OpenCloud Web.
  </p>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, ref, shallowRef, unref, useTemplateRef } from 'vue'
import {
  ContextActionMenu,
  createVirtualCursorElement,
  useMessages,
  type Action,
  type MenuSection
} from '@opencloud-eu/web-pkg'
import type { Track } from '../../library/types'
import { startDrag } from '../../player/dragging'
import { usePlayer } from '../../player/usePlayer'
import CoverImage from '../CoverImage.vue'
import type { BrowserNode } from './browserState'

defineProps<{ nodes: BrowserNode[]; label: string }>()
const expanded = defineModel<string[]>('expanded', { default: (): string[] => [] })

// `OcTree` came after OpenCloud Web 9.0.0, it is only there when OpenCloud Web registered it
const tree = getCurrentInstance()?.appContext.components.OcTree

const { append, replace, enqueue } = usePlayer()
const { showErrorMessage } = useMessages()

const toErrors = (reason: unknown) => [reason instanceof Error ? reason : new Error(String(reason))]

// the tree asks on every expand. only then the user wants to see what is there now.
const loadChildren = (node: BrowserNode, { reason }: { reason: string }) =>
  node.loadChildren?.(reason === 'expand')

function onLoadError(node: BrowserNode, reason: unknown) {
  showErrorMessage({ title: `${node.label} could not be loaded`, errors: toErrors(reason) })
}

const selectedIds = ref<string[]>([])
const shownNodes = new Map<string, BrowserNode>()

// what happens to a selected node happens to all of them
function getConcerned(node: BrowserNode) {
  const ids = unref(selectedIds)
  if (!ids.includes(node.id)) {
    return [node]
  }
  return ids.map((id) => shownNodes.get(id)).filter((selectedNode) => !!selectedNode)
}

async function getTracks(node: BrowserNode) {
  const tracks = await Promise.all(getConcerned(node).map((concerned) => concerned.getTracks()))
  return tracks.flat()
}

async function addTracks(node: BrowserNode, add: (tracks: Track[]) => Promise<unknown>) {
  try {
    await add(await getTracks(node))
  } catch (reason) {
    showErrorMessage({
      title: `${node.label} could not be added to the playlist`,
      errors: toErrors(reason)
    })
  }
}

const appendTracks = (node: BrowserNode) => addTracks(node, append)

interface Menu {
  show: (options?: { anchorElement?: HTMLElement; move?: boolean }) => unknown
}
const menu = useTemplateRef<Menu>('menu')
const menuNode = shallowRef<BrowserNode>()

const getAction = (
  name: string,
  icon: string,
  label: string,
  add: (tracks: Track[]) => Promise<unknown>
): Action => ({
  name,
  icon,
  label: () => label,
  isVisible: () => true,
  handler: () => {
    const node = unref(menuNode)
    return node && addTracks(node, add)
  }
})
const menuSections: MenuSection[] = [
  {
    name: 'playlist',
    items: [
      getAction('replace', 'play-list-2', 'Replace playlist', replace),
      getAction('append', 'add', 'Add to playlist', append),
      getAction('queue', 'play-list-add', 'Add to queue', enqueue)
    ]
  }
]

const menuTitle = computed(() => {
  const node = unref(menuNode)
  const concerned = node ? getConcerned(node) : []
  return concerned.length > 1 ? `${concerned.length} items` : (node?.label ?? '')
})

function showMenu(node: BrowserNode, event: MouseEvent) {
  event.preventDefault()
  if (!unref(selectedIds).includes(node.id)) {
    selectedIds.value = [node.id]
  }
  menuNode.value = node
  unref(menu)?.show({ anchorElement: createVirtualCursorElement(event), move: true })
}

const isOnControl = (event: Event) => !!(event.target as HTMLElement).closest('button')

const rowClass = 'music-browser-row ext:select-none'
// `OcTree` renders items only, so a divider is drawn above the row of the item it belongs to
const dividerClass =
  'ext:relative ext:mt-8 ext:before:pointer-events-none ext:before:absolute ext:before:start-[var(--oc-tree-item-indent,0px)] ext:before:bottom-full ext:before:mb-1 ext:before:border-b ext:before:border-role-outline-variant ext:before:px-2 ext:before:pb-0.5 ext:before:text-xs ext:before:font-semibold ext:before:text-role-on-surface-variant ext:before:content-[attr(data-divider)]'

// as in Amarok: a click selects, a double click or Enter appends to the playlist
function getItemProps(node: BrowserNode) {
  const { children, divider, subdivider } = node
  shownNodes.set(node.id, node)
  return {
    isExpandable: !!(children || node.loadChildren),
    class: [rowClass, divider && `${dividerClass} ext:before:end-0`, subdivider && dividerClass],
    'data-divider': divider ?? subdivider,
    draggable: 'true',
    onDragstart: (event: DragEvent) =>
      startDrag(
        event,
        { getTracks: () => getTracks(node) },
        getConcerned(node).map(({ label }) => label)
      ),
    onContextmenu: (event: MouseEvent) => showMenu(node, event),
    onDblclick: (event: MouseEvent) => {
      if (!isOnControl(event)) {
        appendTracks(node)
        selectedIds.value = []
      }
    },
    onKeydown: (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isOnControl(event)) {
        event.preventDefault()
        event.stopPropagation()
        appendTracks(node)
      }
    }
  }
}
</script>

<style>
/* plain CSS: utilities of an extension that loads later win over a variant of ours */
@media (pointer: fine) {
  .music-browser-row:not(:hover) .music-browser-menu-button {
    display: none;
  }
}
</style>
