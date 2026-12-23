<template>
  <oc-button
    appearance="raw"
    class="ext:p-2"
    :aria-label="$gettext('Previous track')"
    :disabled="isStation"
    @click="previous"
  >
    <oc-icon name="skip-back" />
  </oc-button>
  <oc-button
    v-oc-tooltip="isMenuOpen ? '' : toggleHint"
    appearance="filled"
    color-role="tertiary"
    class="ext:size-10 ext:shrink-0 ext:rounded-full"
    :aria-label="toggleLabel"
    :aria-haspopup="hasStopMenu ? 'menu' : undefined"
    data-testid="music-player-toggle"
    @click="onClick"
    @pointerdown="onPress"
    @pointerup="release"
    @pointerleave="release"
    @pointercancel="release"
    @contextmenu="onContextMenu"
  >
    <oc-icon :name="isPlaying ? 'pause' : 'play'" />
  </oc-button>
  <oc-drop
    v-if="stopMenu"
    ref="menu"
    mode="manual"
    padding-size="small"
    close-on-click
    data-testid="music-player-stop-menu"
    @show-drop="isMenuOpen = true"
    @hide-drop="isMenuOpen = false"
  >
    <div ref="menuItems">
      <context-action-menu :menu-sections="menuSections" :action-options="{}" />
    </div>
  </oc-drop>
  <oc-button
    appearance="raw"
    class="ext:p-2"
    :aria-label="$gettext('Next track')"
    :disabled="isStation"
    @click="next"
  >
    <oc-icon name="skip-forward" />
  </oc-button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, unref, useTemplateRef } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { OcDrop } from '@opencloud-eu/design-system/components'
import { ContextActionMenu, type Action, type MenuSection } from '@opencloud-eu/web-pkg'
import { usePlayer } from '../../player/usePlayer'

const { stopMenu = true } = defineProps<{
  /** whether holding the button for play and pause offers the ways to stop */
  stopMenu?: boolean
}>()

const {
  currentEntry,
  currentTrack,
  isStation,
  isPlaying,
  queue,
  stopAfterId,
  stopsAfterQueue,
  togglePlay,
  next,
  previous,
  stop,
  toggleStopAfter,
  toggleStopAfterQueue
} = usePlayer()

const { $gettext } = useGettext()

const hasStopMenu = computed(() => stopMenu && !!unref(currentTrack))
const toggleLabel = computed(() => (unref(isPlaying) ? $gettext('Pause') : $gettext('Play')))
const toggleHint = computed(() => {
  if (!unref(hasStopMenu)) {
    return unref(toggleLabel)
  }
  return unref(isPlaying) ? $gettext('Pause, hold to stop') : $gettext('Play, hold to stop')
})

const menuSections = computed<MenuSection[]>(() => {
  const current = unref(currentEntry)
  const stopsAfterTrack = !!current && current.id === unref(stopAfterId) && !unref(stopsAfterQueue)
  const items: Action[] = [
    {
      name: 'stop',
      icon: 'stop',
      label: () => $gettext('Stop now'),
      isVisible: () => true,
      handler: stop
    },
    {
      name: 'stop-after-track',
      icon: 'stop-circle',
      label: () =>
        stopsAfterTrack
          ? $gettext('Keep playing after this track')
          : $gettext('Stop after this track'),
      isVisible: () => !!current,
      handler: () => current && toggleStopAfter(current.id)
    },
    {
      name: 'stop-after-queue',
      icon: 'play-list-2',
      label: () =>
        unref(stopsAfterQueue)
          ? $gettext('Keep playing after the queue')
          : $gettext('Stop after the queue'),
      isVisible: () => !!current && (unref(stopsAfterQueue) || unref(queue).length > 0),
      handler: toggleStopAfterQueue
    }
  ]
  return [{ name: 'stop', items: items.filter((action) => action.isVisible()) }]
})

const menu = useTemplateRef<InstanceType<typeof OcDrop>>('menu')
const menuItems = useTemplateRef<HTMLElement>('menuItems')
// the hint of the button would lie on top of the menu
const isMenuOpen = ref(false)

const holdMs = 500
/** how far the pointer has to get, in pixels, to count as moved to an entry */
const reach = 10
let holding: ReturnType<typeof setTimeout> | undefined
let wasHeld = false
let pressedAt = { x: 0, y: 0 }

function showMenu(button: EventTarget | null) {
  if (unref(hasStopMenu)) {
    unref(menu)?.show({ anchorElement: button as HTMLElement })
  }
}

function onPress({ button, currentTarget, clientX, clientY }: PointerEvent) {
  wasHeld = false
  if (button !== 0 || !unref(hasStopMenu)) {
    return
  }
  pressedAt = { x: clientX, y: clientY }
  holding = setTimeout(() => {
    wasHeld = true
    showMenu(currentTarget)
    document.addEventListener('pointerup', pickOnRelease, { once: true })
  }, holdMs)
}

// A held button is let go on the entry that is meant, as in the menus of a desktop. The pointer
// has to get there: on a small screen the menu is a drawer that opens right beneath it.
function pickOnRelease({ target, clientX, clientY }: PointerEvent) {
  const hasMoved = Math.hypot(clientX - pressedAt.x, clientY - pressedAt.y) > reach
  const item = (target as Element | null)?.closest<HTMLElement>('button, a')
  if (hasMoved && item && unref(menuItems)?.contains(item)) {
    item.click()
  }
}

const release = () => clearTimeout(holding)
onBeforeUnmount(() => {
  release()
  document.removeEventListener('pointerup', pickOnRelease)
})

// letting go of a held button is a click as well, it must not pause what the menu is about
function onClick() {
  if (wasHeld) {
    wasHeld = false
    return
  }
  togglePlay()
}

function onContextMenu(event: MouseEvent) {
  if (unref(hasStopMenu)) {
    event.preventDefault()
    showMenu(event.currentTarget)
  }
}
</script>
