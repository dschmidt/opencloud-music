<template>
  <oc-tree
    ref="tree"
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
      <span v-if="node.play || node.coverArt" class="ext:relative ext:flex ext:shrink-0">
        <playback-icon
          v-if="node.isCurrent"
          class="ext:absolute ext:end-full ext:top-1/2 ext:me-2 ext:-translate-y-1/2"
        />
        <cover-image
          :cover-art="node.coverArt"
          :is-station="!!node.play"
          icon-size="xsmall"
          class="ext:rounded-xs"
          :class="node.play ? 'ext:size-6' : 'ext:size-5'"
        />
      </span>
      <span
        v-if="node.prefix"
        class="ext:min-w-[2ch] ext:shrink-0 ext:text-end ext:text-role-on-surface-variant ext:tabular-nums"
        v-text="node.prefix"
      />
      <span class="ext:min-w-0 ext:grow ext:truncate" :title="node.label" v-text="node.label" />
      <oc-button
        v-oc-tooltip="$gettext('Show context menu')"
        appearance="raw"
        tabindex="-1"
        class="music-browser-menu-button ext:shrink-0"
        :aria-label="$gettext('Show context menu of %{name}', { name: node.label })"
        aria-haspopup="menu"
        data-testid="music-browser-menu-button"
        @click="showMenu(node, $event)"
      >
        <oc-icon name="more-2" size="small" />
      </oc-button>
    </template>
  </oc-tree>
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

<script setup lang="ts">
import { computed, ref, shallowRef, unref, useTemplateRef } from 'vue'
import { useGettext } from 'vue3-gettext'
import {
  ContextActionMenu,
  createVirtualCursorElement,
  useMessages,
  type Action,
  type MenuSection
} from '@opencloud-eu/web-pkg'
import { OcDrop, OcTree } from '../../compat'
import type { Track } from '../../library/types'
import { startDrag } from '../../player/dragging'
import { usePlayer } from '../../player/usePlayer'
import CoverImage from '../CoverImage.vue'
import PlaybackIcon from '../PlaybackIcon.vue'
import type { BrowserNode } from './browserState'

const { nodes, getSections = () => [] } = defineProps<{
  nodes: BrowserNode[]
  label: string
  /** what the menu offers for nodes on top of what every tree does */
  getSections?: (nodes: BrowserNode[]) => MenuSection[]
}>()
const expanded = defineModel<string[]>('expanded', { default: (): string[] => [] })

const { $gettext, $ngettext } = useGettext()
const { append, replace, enqueue } = usePlayer()
const { showErrorMessage } = useMessages()

const toErrors = (reason: unknown) => [reason instanceof Error ? reason : new Error(String(reason))]

// the tree asks on every expand. only then the user wants to see what is there now.
const loadChildren = (node: BrowserNode, { reason }: { reason: string }) =>
  node.loadChildren?.(reason === 'expand')

function onLoadError(node: BrowserNode, reason: unknown) {
  showErrorMessage({
    title: $gettext('%{name} could not be loaded', { name: node.label }),
    errors: toErrors(reason)
  })
}

const tree = useTemplateRef<{ reloadChildren: (node: BrowserNode) => void }>('tree')
defineExpose({
  /** loads what is below the expanded nodes again, and keeps it in sight meanwhile */
  reload() {
    nodes
      .filter(({ id }) => unref(expanded).includes(id))
      .forEach((node) => unref(tree)?.reloadChildren(node))
  }
})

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
  const tracks = await Promise.all(
    getConcerned(node).map((concerned) => concerned.getTracks?.() ?? [])
  )
  return tracks.flat()
}

async function addTracks(node: BrowserNode, add: (tracks: Track[]) => Promise<unknown>) {
  try {
    await add(await getTracks(node))
  } catch (reason) {
    showErrorMessage({
      title: $gettext('%{name} could not be added to the playlist', { name: node.label }),
      errors: toErrors(reason)
    })
  }
}

const open = (node: BrowserNode) => (node.play ? node.play() : addTracks(node, append))

const menu = useTemplateRef<InstanceType<typeof OcDrop>>('menu')
const menuNode = shallowRef<BrowserNode>()

const playAction: Action = {
  name: 'play',
  icon: 'play',
  label: () => $gettext('Play'),
  isVisible: () => true,
  handler: async () => {
    await unref(menuNode)?.play?.()
  }
}
const getAction = (
  name: string,
  icon: string,
  label: () => string,
  add: (tracks: Track[]) => Promise<unknown>
): Action => ({
  name,
  icon,
  label,
  isVisible: () => true,
  handler: () => {
    const node = unref(menuNode)
    return node && addTracks(node, add)
  }
})
const playlistSection: MenuSection = {
  name: 'playlist',
  items: [
    getAction('replace', 'play-list-2', () => $gettext('Replace playlist'), replace),
    getAction('append', 'add', () => $gettext('Add to playlist'), append),
    getAction('queue', 'play-list-add', () => $gettext('Add to queue'), enqueue)
  ]
}
const menuNodes = computed(() => {
  const node = unref(menuNode)
  return node ? getConcerned(node) : []
})
const menuSections = computed((): MenuSection[] => [
  ...(unref(menuNodes).length === 1 && unref(menuNodes)[0].play
    ? [{ name: 'playback', items: [playAction] }]
    : []),
  ...(unref(menuNodes).some((node) => node.getTracks) ? [playlistSection] : []),
  ...getSections(unref(menuNodes))
])

const menuTitle = computed(() => {
  const count = unref(menuNodes).length
  return count > 1
    ? $ngettext('%{count} item', '%{count} items', count, { count })
    : (unref(menuNode)?.label ?? '')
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

function getItemProps(node: BrowserNode) {
  const { children, divider, disc, isCurrent } = node
  const subdivider =
    disc === undefined ? undefined : $gettext('Disc %{number}', { number: String(disc) })
  shownNodes.set(node.id, node)
  return {
    isExpandable: !!(children || node.loadChildren),
    class: [rowClass, divider && `${dividerClass} ext:before:end-0`, subdivider && dividerClass],
    'aria-current': isCurrent ? 'true' : undefined,
    'data-divider': divider ?? subdivider,
    draggable: node.getTracks ? 'true' : undefined,
    onDragstart: (event: DragEvent) =>
      startDrag(
        event,
        { getTracks: () => getTracks(node) },
        getConcerned(node).map(({ label }) => label)
      ),
    onContextmenu: (event: MouseEvent) => showMenu(node, event),
    onDblclick: (event: MouseEvent) => {
      if (!isOnControl(event)) {
        open(node)
        selectedIds.value = []
      }
    },
    onKeydown: (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isOnControl(event)) {
        event.preventDefault()
        event.stopPropagation()
        open(node)
      }
    }
  }
}
</script>

<style>
.music-browser-row[aria-current] {
  font-weight: 600;
  background-color: color-mix(in srgb, var(--oc-role-tertiary) 20%, transparent);
}

/* plain CSS: utilities of an extension that loads later win over a variant of ours */
@media (pointer: fine) {
  .music-browser-row:not(:hover) .music-browser-menu-button {
    display: none;
  }
}
</style>
