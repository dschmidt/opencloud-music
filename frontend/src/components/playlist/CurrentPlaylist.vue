<template>
  <div
    ref="view"
    class="ext:relative ext:min-h-full ext:p-6"
    data-testid="music-playlist"
    @click="onClick"
    @dblclick="onDoubleClick"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <h1 class="ext:sr-only" v-text="$gettext('Playlist')" />

    <oc-table
      v-if="playlist.length"
      class="music-playlist-table"
      :class="[tableClass, { 'is-playing': isPlaying }]"
      :data="playlist"
      :fields="fields"
      :item-dom-selector="getDomSelector"
      :is-highlighted="isEntrySelected"
      :sort-by="sorting?.sortBy"
      :sort-dir="sorting?.sortDir"
      hover
      sticky
      drag-drop
      @sort="onSort"
      @highlight="onRowClick"
      @contextmenu-clicked="onContextMenu"
      @item-dragged="onDragStart"
    >
      <template #stateHeader>
        <span class="ext:sr-only" v-text="$gettext('Playback')" />
      </template>
      <template #state="{ item }">
        <oc-button
          appearance="raw"
          no-hover
          class="music-reveal ext:text-role-on-surface-variant"
          :aria-label="$gettext('Play %{title}', { title: item.track.title })"
          :aria-current="isCurrent(item) ? 'true' : undefined"
          data-testid="music-playlist-play"
          @click.stop="playEntry(item)"
        >
          <playback-icon v-if="isCurrent(item)" />
          <oc-icon v-else name="play" size="small" />
        </oc-button>
      </template>
      <template #title="{ item }">
        <span class="ext:flex ext:items-center ext:gap-2">
          <span
            :class="`ext:min-w-0 ext:flex-1 ${textClass}`"
            :title="item.track.title"
            v-text="item.track.title"
          />
          <span
            v-if="getQueuePosition(item) || item.id === stopAfterId || isRepeated(item)"
            :class="markClass"
          >
            <span
              v-if="isRepeated(item)"
              class="ext:inline-flex"
              :title="$gettext('This track repeats')"
              data-testid="music-playlist-repeated"
            >
              <oc-icon name="repeat-one" size="xsmall" />
            </span>
            <span
              v-if="getQueuePosition(item)"
              :title="
                $gettext('Number %{position} in the queue', { position: getQueuePosition(item) })
              "
              data-testid="music-playlist-queued"
              v-text="getQueuePosition(item)"
            />
            <span
              v-if="item.id === stopAfterId"
              class="ext:inline-flex"
              :title="$gettext('Playback stops after this track')"
              data-testid="music-playlist-stop-after"
            >
              <oc-icon name="stop" size="xsmall" />
            </span>
          </span>
        </span>
      </template>
      <template #artist="{ item }">
        <span :class="textClass" :title="item.track.artist" v-text="item.track.artist" />
      </template>
      <template #album="{ item }">
        <span :class="textClass" :title="item.track.album" v-text="item.track.album" />
      </template>
      <template #year="{ item }">{{ item.track.year }}</template>
      <template #duration="{ item }">{{ formatDuration(item.track.duration) }}</template>
      <template #actions="{ item }">
        <context-menu-quick-action
          :ref="(quickAction) => setMenu(item.id, quickAction as QuickAction | null)"
          :item="item"
          :resource-dom-selector="getDomSelector"
          :title="menuTitle"
          class="music-reveal"
          @quick-action-clicked="showMenu(item)"
        >
          <template #contextMenu>
            <context-action-menu :menu-sections="menuSections" :action-options="{}" />
          </template>
        </context-menu-quick-action>
      </template>
      <template #footer>
        <p class="ext:m-0 ext:text-center" data-testid="music-playlist-summary" v-text="summary" />
      </template>
    </oc-table>
    <p
      v-else
      class="ext:m-0 ext:rounded-md ext:text-role-on-surface-variant"
      :class="{ 'ext:outline-2 ext:outline-offset-8 ext:outline-role-tertiary': dropTarget }"
      data-testid="music-playlist-empty"
      v-text="
        $gettext(
          'The playlist is empty. Double-click an artist, an album or a track in the collection to add it, or drag it here.'
        )
      "
    />

    <oc-drop
      ref="pointerMenu"
      drop-id="music-playlist-menu"
      :title="menuTitle"
      mode="manual"
      padding-size="small"
      close-on-click
    >
      <context-action-menu :menu-sections="menuSections" :action-options="{}" />
    </oc-drop>

    <div
      v-if="dropTarget && playlist.length"
      class="ext:pointer-events-none ext:absolute ext:inset-x-6 ext:z-20 ext:h-0.5 ext:-translate-y-1/2 ext:rounded-full ext:bg-role-tertiary"
      :style="{ top: `${dropTarget.top}px` }"
      data-testid="music-playlist-drop-line"
    />
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  unref,
  useTemplateRef,
  watch
} from 'vue'
import { useGettext } from 'vue3-gettext'
import {
  ContextActionMenu,
  ContextMenuQuickAction,
  createVirtualCursorElement,
  Key,
  Modifier,
  useKeyboardActions,
  useMessages,
  type Action,
  type MenuSection
} from '@opencloud-eu/web-pkg'
import type { FieldType } from '@opencloud-eu/design-system/helpers'
import { OcDrop } from '../../compat'
import { getDragged, startDrag } from '../../player/dragging'
import {
  formatDuration,
  usePlayer,
  type PlaylistEntry,
  type PlaylistSorting
} from '../../player/usePlayer'
import { usePlaylistSelection } from './playlistSelection'
import PlaybackIcon from '../PlaybackIcon.vue'

const {
  playlist,
  queue,
  stopAfterId,
  sorting,
  currentEntry,
  isPlaying,
  repeatMode,
  playEntry,
  toggleQueued,
  toggleStopAfter,
  insert,
  move,
  sort,
  remove
} = usePlayer()
const { $gettext, $ngettext } = useGettext()
const { showErrorMessage } = useMessages()

const sortable = { type: 'slot', sortable: true, sortDir: 'asc' } as const
const text = { ...sortable, wrap: 'truncate' } as const
const number = { ...sortable, alignH: 'right', tdClass: 'ext:tabular-nums' } as const
const control = { type: 'slot', headerType: 'slot' } as const
// the arrow of a sorted column comes in front of a title at the right, so that title stays in place
const arrowFirst = 'ext:[&_button]:flex-row-reverse'
// the widths are fixed and have room for the arrow of a sorted column, so sorting moves no column
const allFields = computed((): FieldType[] => [
  { name: 'state', title: $gettext('Playback'), ...control, thClass: 'ext:w-8' },
  { name: 'title', title: $gettext('Title'), ...text },
  { name: 'artist', title: $gettext('Artist'), ...text, thClass: 'ext:w-[22%]' },
  { name: 'album', title: $gettext('Album'), ...text },
  { name: 'year', title: $gettext('Year'), ...number, thClass: `ext:w-20 ${arrowFirst}` },
  { name: 'duration', title: $gettext('Length'), ...number, thClass: `ext:w-24 ${arrowFirst}` },
  { name: 'actions', title: $gettext('Actions'), ...control, thClass: 'ext:w-12' }
])

const view = useTemplateRef<HTMLElement>('view')

// A narrow view has room for what tells a track apart. The table gets fewer columns then:
// cells that are only hidden would keep their share of the width.
const narrowBelow = 752
const isNarrow = ref(false)
const fitColumns = () => {
  const width = unref(view)?.clientWidth
  isNarrow.value = !!width && width < narrowBelow
}
const viewObserver = new ResizeObserver(fitColumns)
onMounted(() => {
  fitColumns()
  const element = unref(view)
  if (element) {
    viewObserver.observe(element)
  }
})
onBeforeUnmount(() => viewObserver.disconnect())
const fields = computed(() =>
  unref(allFields).filter(({ name }) => !unref(isNarrow) || !['album', 'year'].includes(name))
)

// the rows belong to the table, so what concerns a whole row is styled from here and in the style below
const tableClass = ['ext:table-fixed', 'ext:select-none', 'ext:[&_tbody_tr]:scroll-mt-12'].join(' ')
const textClass = 'ext:block ext:truncate'
const markClass =
  'ext:-me-2 ext:inline-flex ext:shrink-0 ext:items-center ext:gap-1 ext:rounded-s-full ext:bg-role-tertiary ext:py-1 ext:ps-3 ext:pe-2 ext:text-xs ext:font-semibold ext:text-role-on-tertiary ext:tabular-nums'

const getDomSelector = ({ id }: { id: string | number }) => `entry-${id}`

const countTracks = (count: number) =>
  $ngettext('%{count} track', '%{count} tracks', count, { count })

const summary = computed(() => {
  const entries = unref(playlist)
  const seconds = entries.reduce((sum, { track }) => sum + track.duration, 0)
  return `${countTracks(entries.length)} · ${formatDuration(seconds)}`
})

function isCurrent(entry: PlaylistEntry) {
  return entry.id === unref(currentEntry)?.id
}

const isRepeated = (entry: PlaylistEntry) => unref(repeatMode) === 'track' && isCurrent(entry)

const getQueuePosition = ({ id }: PlaylistEntry) => unref(queue).indexOf(id) + 1

function onSort(sorted: { sortBy: string; sortDir: string }) {
  sort(sorted as PlaylistSorting)
}

const { selectedIds, isSelected, select, step, selectAll, clear: deselect } = usePlaylistSelection()
const isEntrySelected = ({ id }: PlaylistEntry) => isSelected(id)

// the menu of a row opens inside of it
const isOnControl = (event: Event) => !!(event.target as HTMLElement).closest('button, a, .oc-drop')

function getEntryAt(target: EventTarget | null) {
  const row = (target as HTMLElement | null)?.closest?.('tbody tr')
  return row?.parentElement
    ? unref(playlist)[Array.prototype.indexOf.call(row.parentElement.children, row)]
    : undefined
}

function onRowClick([entry, event]: [PlaylistEntry, MouseEvent]) {
  if (isOnControl(event)) {
    return
  }
  if (event.shiftKey) {
    select(entry.id, 'range')
    return
  }
  select(entry.id, event.ctrlKey || event.metaKey ? 'toggle' : 'only')
}

function onClick(event: MouseEvent) {
  const isOnControl = event
    .composedPath()
    .some((node) => node instanceof Element && node.matches('tbody tr, thead, button, .oc-drop'))
  if (!isOnControl) {
    deselect()
  }
}

function onDoubleClick(event: MouseEvent) {
  const entry = getEntryAt(event.target)
  if (entry && !isOnControl(event)) {
    playEntry(entry)
  }
}

async function removeSelected() {
  const ids = unref(selectedIds)
  if (!ids.length) {
    return
  }
  // the selection goes on with what followed, so the next press removes the next entry
  const entries = unref(playlist)
  const isKept = ({ id }: PlaylistEntry) => !isSelected(id)
  const last = entries.findIndex(({ id }) => id === ids.at(-1))
  const following =
    entries.slice(last + 1).find(isKept) ?? entries.slice(0, last).reverse().find(isKept)
  await remove(ids)
  if (following) {
    select(following.id)
  }
}

const playAction: Action = {
  name: 'play',
  icon: 'play',
  label: () => $gettext('Play'),
  isVisible: () => unref(selectedIds).length === 1,
  handler: () => {
    const entry = unref(playlist).find(isEntrySelected)
    return entry && playEntry(entry)
  }
}
const queueAction = computed<Action>(() => {
  const ids = unref(selectedIds).filter((id) => id !== unref(currentEntry)?.id)
  const isQueued = ids.length > 0 && ids.every((id) => unref(queue).includes(id))
  return {
    name: 'queue',
    icon: isQueued ? 'indeterminate-circle' : 'play-list-add',
    label: () => (isQueued ? $gettext('Remove from queue') : $gettext('Add to queue')),
    isVisible: () => ids.length > 0,
    handler: () => toggleQueued(ids)
  }
})
const stopAfterAction = computed<Action>(() => {
  const [id, ...others] = unref(selectedIds)
  return {
    name: 'stop-after',
    icon: 'stop-circle',
    label: () =>
      id === unref(stopAfterId)
        ? $gettext('Keep playing after this track')
        : $gettext('Stop after this track'),
    isVisible: () => id !== undefined && !others.length,
    handler: () => toggleStopAfter(id)
  }
})
const removeAction: Action = {
  name: 'remove',
  icon: 'delete-bin-5',
  label: () => $gettext('Remove from playlist'),
  isVisible: () => true,
  handler: removeSelected
}
const menuSections = computed<MenuSection[]>(() =>
  [
    { name: 'playback', items: [playAction, unref(queueAction), unref(stopAfterAction)] },
    { name: 'playlist', items: [removeAction] }
  ]
    .map(({ name, items }) => ({ name, items: items.filter((action) => action.isVisible()) }))
    .filter(({ items }) => items.length)
)

const menuTitle = computed(() => {
  const selected = unref(playlist).filter(isEntrySelected)
  return selected.length === 1 ? selected[0].track.title : countTracks(selected.length)
})

type QuickAction = InstanceType<typeof ContextMenuQuickAction>
// the menu of a row opens next to its button, towards the table. At the pointer it opens like any other menu.
const menus = new Map<number, QuickAction['drop']>()
const pointerMenu = useTemplateRef<InstanceType<typeof OcDrop>>('pointerMenu')

function setMenu(id: number, quickAction: QuickAction | null) {
  const menu = quickAction?.drop
  if (menu) {
    menus.set(id, menu)
    return
  }
  menus.delete(id)
}

function showMenu(entry: PlaylistEntry, event?: MouseEvent) {
  if (!isSelected(entry.id)) {
    select(entry.id)
  }
  if (event) {
    unref(pointerMenu)?.show({ anchorElement: createVirtualCursorElement(event), move: true })
    return
  }
  menus.get(entry.id)?.show()
}

function onContextMenu(_row: unknown, event: MouseEvent, entry: PlaylistEntry) {
  if ((event.target as HTMLElement).closest('.oc-drop')) {
    return
  }
  event.preventDefault()
  showMenu(entry, event)
}

function reveal(id: number) {
  unref(view)
    ?.querySelector(`.oc-tbody-tr-${getDomSelector({ id })}`)
    ?.scrollIntoView({ block: 'nearest' })
}

function stepTo(offset: 1 | -1, isExtending = false) {
  const id = step(offset, isExtending)
  if (id !== undefined) {
    reveal(id)
  }
}

watch(selectedIds, async (ids) => {
  if (ids.length === 1) {
    await nextTick()
    reveal(ids[0])
  }
})

const keys = useKeyboardActions()
keys.bindKeyAction({ primary: Key.ArrowDown }, () => stepTo(1))
keys.bindKeyAction({ primary: Key.ArrowUp }, () => stepTo(-1))
keys.bindKeyAction({ modifier: Modifier.Shift, primary: Key.ArrowDown }, () => stepTo(1, true))
keys.bindKeyAction({ modifier: Modifier.Shift, primary: Key.ArrowUp }, () => stepTo(-1, true))
keys.bindKeyAction({ modifier: Modifier.Ctrl, primary: Key.A }, selectAll)
keys.bindKeyAction({ primary: Key.Esc }, deselect)
keys.bindKeyAction({ primary: Key.Delete }, removeSelected)
keys.bindKeyAction({ primary: Key.Backspace }, removeSelected)

function onDragStart([entry, event]: [PlaylistEntry, DragEvent]) {
  if (!isSelected(entry.id)) {
    select(entry.id)
  }
  const entries = unref(playlist).filter(({ id }) => isSelected(id))
  startDrag(
    event,
    { entryIds: entries.map(({ id }) => id) },
    entries.map(({ track }) => track.title),
    entries.map(({ track }) => track)
  )
}

/** where a drop goes: in front of the entry with that index, at the height of the line that shows it */
const dropTarget = shallowRef<{ index: number; top: number }>()

// a table only knows drops onto a row, a playlist takes them between two rows
function findDropTarget(event: DragEvent) {
  const element = unref(view)
  const rows = element?.querySelector('tbody')?.children
  if (!element || !rows?.length) {
    return { index: 0, top: 0 }
  }
  const offset = element.getBoundingClientRect().top
  const row = (event.target as HTMLElement).closest?.('tbody tr')
  if (row) {
    const { top, bottom } = row.getBoundingClientRect()
    const isAfter = event.clientY > (top + bottom) / 2
    return {
      index: Array.prototype.indexOf.call(rows, row) + Number(isAfter),
      top: (isAfter ? bottom : top) - offset
    }
  }
  const first = rows[0].getBoundingClientRect().top
  if (event.clientY < first) {
    return { index: 0, top: first - offset }
  }
  return { index: rows.length, top: rows[rows.length - 1].getBoundingClientRect().bottom - offset }
}

function onDragOver(event: DragEvent) {
  const dragged = getDragged(event)
  if (!dragged || !event.dataTransfer) {
    return
  }
  event.preventDefault()
  event.dataTransfer.dropEffect = 'entryIds' in dragged ? 'move' : 'copy'
  const target = findDropTarget(event)
  const shown = unref(dropTarget)
  if (target.index !== shown?.index || target.top !== shown.top) {
    dropTarget.value = target
  }
}

function onDragLeave(event: DragEvent) {
  if (!unref(view)?.contains(event.relatedTarget as Node | null)) {
    dropTarget.value = undefined
  }
}

async function onDrop(event: DragEvent) {
  const dragged = getDragged(event)
  const target = unref(dropTarget)
  dropTarget.value = undefined
  if (!dragged || !target) {
    return
  }
  event.preventDefault()
  const beforeId = unref(playlist)[target.index]?.id
  if ('entryIds' in dragged) {
    move(dragged.entryIds, beforeId)
    return
  }
  try {
    await insert(await dragged.getTracks(), beforeId)
  } catch (reason) {
    showErrorMessage({
      title: $gettext('The tracks could not be added to the playlist'),
      errors: [reason instanceof Error ? reason : new Error(String(reason))]
    })
  }
}
</script>

<style>
@property --music-playlist-tint {
  syntax: '<percentage>';
  inherits: true;
  initial-value: 20%;
}

.music-playlist-table tbody tr:not(.oc-table-highlighted):hover {
  background-color: color-mix(in srgb, var(--oc-role-on-surface) 6%, transparent);
}

/* A control of a row shows while the pointer is on the row, and always where there is none to
   hover with. Plain CSS, because every extension brings utilities of the same names, and those of
   one that loads later win over a variant of ours. */
@media (pointer: fine) {
  .music-playlist-table
    tbody
    tr:not(:hover)
    .music-reveal:not(:focus-visible, [aria-expanded='true'], [aria-current]) {
    opacity: 0;
  }
}

.music-playlist-table tr:has([aria-current]) {
  font-weight: 600;
}

.music-playlist-table tr:has([aria-current]) td {
  background-color: color-mix(
    in srgb,
    var(--oc-role-tertiary) var(--music-playlist-tint),
    transparent
  );
}

.music-playlist-table tr:has([aria-current]) td:first-child {
  border-start-start-radius: 9999px;
  border-end-start-radius: 9999px;
}

.music-playlist-table tr:has([aria-current]) td:last-child {
  border-start-end-radius: 9999px;
  border-end-end-radius: 9999px;
}

.music-playlist-table .oc-drop {
  font-weight: 400;
}

.music-playlist-table.is-playing tr:has([aria-current]) {
  animation: music-playlist-pulse 2.4s ease-in-out infinite;
}

@keyframes music-playlist-pulse {
  50% {
    --music-playlist-tint: 34%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-playlist-table.is-playing tr:has([aria-current]) {
    animation: none;
  }
}
</style>
