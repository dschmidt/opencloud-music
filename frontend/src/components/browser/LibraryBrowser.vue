<template>
  <div
    ref="root"
    class="music-library-browser ext:-mt-3 ext:flex ext:h-0 ext:min-h-80 ext:grow"
    :class="{ 'music-library-browser-collapsed': !isOpen }"
    :style="{ '--music-browser-overlap': `${overlap}px` }"
    data-testid="music-browser"
    @click="keepFromNavigation"
  >
    <div
      class="ext:flex ext:w-9 ext:shrink-0 ext:flex-col ext:ps-1 ext:pb-(--music-browser-overlap)"
    >
      <div
        role="tablist"
        aria-orientation="vertical"
        :aria-label="$gettext('Browsers')"
        class="ext:flex ext:flex-col ext:gap-1"
      >
        <button
          v-for="tab in tabs"
          :id="`music-browser-tab-${tab.id}`"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="tab.id === activeTab"
          :aria-expanded="tab.id === activeTab && isOpen"
          aria-controls="music-browser-panel"
          class="ext:flex ext:cursor-pointer ext:flex-col-reverse ext:items-center ext:gap-2 ext:border-y ext:border-s ext:px-0 ext:py-3 ext:text-sm"
          :class="
            tab.id === activeTab && isOpen
              ? 'ext:relative ext:z-10 ext:-me-px ext:rounded-s-xl ext:border-role-surface-container-highest ext:bg-role-surface-container ext:font-semibold ext:text-role-on-surface'
              : 'ext:rounded-lg ext:border-transparent ext:bg-transparent ext:text-role-on-surface-variant ext:hover:bg-role-surface-container-highest'
          "
          :data-testid="`music-browser-tab-${tab.id}`"
          @click="toggle(tab.id)"
        >
          <oc-icon :name="tab.icon" fill-type="line" size="small" />
          <span class="ext:rotate-180 ext:[writing-mode:vertical-rl]" v-text="tab.label" />
        </button>
      </div>
      <!-- the icon changes with the route, before the navigation looks for a link around what got clicked: the click lands on the link itself -->
      <router-link
        v-oc-tooltip="pageLink.label"
        :to="{ name: pageLink.route }"
        :aria-label="pageLink.label"
        class="ext:mt-auto ext:flex ext:justify-center ext:rounded-lg ext:py-2 ext:text-role-on-surface-variant ext:*:pointer-events-none ext:hover:bg-role-surface-container-highest"
        data-testid="music-browser-page-link"
      >
        <oc-icon :name="pageLink.icon" fill-type="line" size="small" />
      </router-link>
    </div>
    <div
      v-show="isOpen"
      id="music-browser-panel"
      role="tabpanel"
      :aria-labelledby="`music-browser-tab-${activeTab}`"
      class="ext:me-2 ext:flex ext:min-w-0 ext:grow ext:flex-col ext:overflow-hidden ext:rounded-e-xl ext:rounded-es-xl ext:border ext:border-role-surface-container-highest ext:bg-role-surface-container ext:ps-1 ext:pt-2"
    >
      <h2
        class="ext:m-0 ext:truncate ext:px-2 ext:pb-2 ext:text-base ext:font-semibold"
        data-testid="music-browser-title"
        v-text="activeLabel"
      />
      <collection-browser
        v-if="wasCollectionShown"
        v-show="activeTab === 'collection'"
        :is-shown="isCollectionShown"
      />
      <radio-browser v-if="activeTab === 'radio' && isOpen" />
      <visualization-panel v-if="activeTab === 'visualization' && isOpen" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, unref, useTemplateRef, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useRoute } from '@opencloud-eu/web-pkg'
import { provideNavScrollArea } from '../../compat'
import CollectionBrowser from './CollectionBrowser.vue'
import RadioBrowser from './RadioBrowser.vue'
import VisualizationPanel from './VisualizationPanel.vue'
import { activeTab, isCollapsed, type TabId } from './browserState'

const { $gettext } = useGettext()
const tabs = computed((): { id: TabId; label: string; icon: string }[] => [
  { id: 'collection', label: $gettext('Collection'), icon: 'album' },
  { id: 'radio', label: $gettext('Radio'), icon: 'broadcast' },
  { id: 'visualization', label: $gettext('Visualization'), icon: 'pulse' }
])

const activeLabel = computed(() => unref(tabs).find(({ id }) => id === unref(activeTab))?.label)

// the navigation of a small screen is a dialog, which has the room and gets closed as a whole
const root = useTemplateRef<HTMLElement>('root')
const canCollapse = ref(true)
onMounted(() => {
  canCollapse.value = !unref(root)?.closest('dialog')
})
const isOpen = computed(() => !unref(isCollapsed) || !unref(canCollapse))

function toggle(id: TabId) {
  if (unref(canCollapse)) {
    isCollapsed.value = unref(isOpen) && id === unref(activeTab)
  }
  activeTab.value = id
}

const isCollectionShown = computed(() => unref(isOpen) && unref(activeTab) === 'collection')
const wasCollectionShown = ref(unref(isCollectionShown))
watch(isCollectionShown, () => {
  wasCollectionShown.value = true
})

const route = useRoute()

const overlap = ref(0)
let bottomObserver: ResizeObserver | undefined
onMounted(() => {
  // TODO: remove with compat/, see https://github.com/dschmidt/opencloud-music/issues/118
  provideNavScrollArea()
  const bottom = document.querySelector<HTMLElement>('.oc-sidebar-nav-scroll-area > :last-child')
  if (!bottom) {
    return
  }
  bottomObserver = new ResizeObserver(() => {
    overlap.value = bottom.offsetHeight
  })
  bottomObserver.observe(bottom)
})
onBeforeUnmount(() => bottomObserver?.disconnect())

// The navigation of a small screen closes on a click on a button or a link inside it. That fits a
// link, which leads to a page, and not what the browser does in place.
function keepFromNavigation(event: MouseEvent) {
  if (!(event.target as Element).closest('a')) {
    event.stopPropagation()
  }
}
const pageLink = computed(() =>
  unref(route).name === 'music-connect'
    ? { route: 'music-index', label: $gettext('Back to the playlist'), icon: 'play-list-2' }
    : { route: 'music-connect', label: $gettext('Connect a player'), icon: 'information' }
)
</script>

<style>
/* the donation card and what else is below the navigation lie on top of the browser, which runs on beneath them */
.oc-sidebar-nav-scroll-area:has(.music-library-browser) {
  position: relative;
}
.oc-sidebar-nav-scroll-area:has(.music-library-browser) > :last-child {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  pointer-events: none;
}
.oc-sidebar-nav-scroll-area:has(.music-library-browser)
  > :last-child
  :is(
    .oc-support-card:not(.oc-support-card-collapsed),
    .oc-support-card-expand,
    .version-check-critical
  ) {
  pointer-events: auto;
}
/* only an update that is critical keeps the version line */
.oc-sidebar-nav-scroll-area:has(.music-library-browser)
  > :last-child
  > :last-child:not(:has(.oc-support-card, .version-check-critical)) {
  display: none;
}
/* a scrollbar without arrow buttons, so it runs into the corner of the card */
.music-browser-list::-webkit-scrollbar {
  width: 8px;
}
.music-browser-list::-webkit-scrollbar-button {
  display: none;
}
.music-browser-list::-webkit-scrollbar-track {
  background: transparent;
}
.music-browser-list::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 4px;
  background: var(--oc-role-outline-variant) padding-box;
}
.music-browser-list::-webkit-scrollbar-thumb:hover {
  background: var(--oc-role-outline) padding-box;
}
@supports not selector(::-webkit-scrollbar) {
  .music-browser-list {
    scrollbar-width: thin;
  }
}

/* collapsed, the navigation is as wide as the tabs, whatever width Web gives it */
#web-nav-sidebar:has(.music-library-browser-collapsed) {
  min-width: 48px !important;
  max-width: 48px !important;
}
#web-nav-sidebar:has(.music-library-browser-collapsed) + .oc-sidebar-nav-resize-handle,
.oc-sidebar-nav-scroll-area:has(.music-library-browser-collapsed) > :last-child {
  display: none;
}

/* the navigation of a small screen has the level of a modal and would lie on top of ours */
.mobile-nav-overlay:has(.music-library-browser) {
  z-index: calc(var(--z-index-modal) - 1);
}
</style>
