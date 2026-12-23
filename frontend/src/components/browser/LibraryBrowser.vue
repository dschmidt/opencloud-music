<template>
  <div
    ref="browser"
    class="music-library-browser ext:-mt-3 ext:flex ext:h-0 ext:min-h-80 ext:grow"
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
          :aria-selected="tab.id === activeBrowser"
          aria-controls="music-browser-panel"
          class="ext:flex ext:cursor-pointer ext:flex-col-reverse ext:items-center ext:gap-2 ext:border-y ext:border-s ext:px-0 ext:py-3 ext:text-sm"
          :class="
            tab.id === activeBrowser
              ? 'ext:relative ext:z-10 ext:-me-px ext:rounded-s-xl ext:border-role-surface-container-highest ext:bg-role-surface-container ext:font-semibold ext:text-role-on-surface'
              : 'ext:rounded-lg ext:border-transparent ext:bg-transparent ext:text-role-on-surface-variant ext:hover:bg-role-surface-container-highest'
          "
          :data-testid="`music-browser-tab-${tab.id}`"
          @click="activeBrowser = tab.id"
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
      id="music-browser-panel"
      role="tabpanel"
      :aria-labelledby="`music-browser-tab-${activeBrowser}`"
      class="ext:me-2 ext:flex ext:min-w-0 ext:grow ext:flex-col ext:overflow-hidden ext:rounded-e-xl ext:rounded-es-xl ext:border ext:border-role-surface-container-highest ext:bg-role-surface-container ext:ps-1 ext:pt-2"
    >
      <h2
        class="ext:m-0 ext:truncate ext:px-2 ext:pb-2 ext:text-base ext:font-semibold"
        data-testid="music-browser-title"
        v-text="activeLabel"
      />
      <collection-browser v-show="activeBrowser === 'collection'" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, unref, useTemplateRef } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useRoute } from '@opencloud-eu/web-pkg'
import { findNavScroller } from '../../compat'
import CollectionBrowser from './CollectionBrowser.vue'
import { activeBrowser, type BrowserId } from './browserState'

const { $gettext } = useGettext()
const tabs = computed((): { id: BrowserId; label: string; icon: string }[] => [
  { id: 'collection', label: $gettext('Collection'), icon: 'album' }
])

const activeLabel = computed(() => unref(tabs).find(({ id }) => id === unref(activeBrowser))?.label)

const route = useRoute()

const browser = useTemplateRef<HTMLElement>('browser')
const overlap = ref(0)
let bottomObserver: ResizeObserver | undefined
onMounted(() => {
  const scroller = findNavScroller(unref(browser)!)
  const bottom = scroller?.lastElementChild as HTMLElement | null | undefined
  if (!scroller || !bottom) {
    return
  }
  scroller.classList.add('music-nav-scroller')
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
.music-nav-scroller:has(.music-library-browser) {
  position: relative;
}
.music-nav-scroller:has(.music-library-browser) > :last-child {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  pointer-events: none;
}
.music-nav-scroller:has(.music-library-browser)
  > :last-child
  :is(
    .oc-support-card:not(.oc-support-card-collapsed),
    .oc-support-card-expand,
    .version-check-critical
  ) {
  pointer-events: auto;
}
/* only an update that is critical keeps the version line */
.music-nav-scroller:has(.music-library-browser)
  > :last-child
  > :last-child:not(:has(.oc-support-card, .version-check-critical)) {
  display: none;
}
</style>
