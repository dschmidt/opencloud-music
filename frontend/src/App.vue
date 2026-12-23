<template>
  <main class="ext:flex ext:size-full ext:flex-col ext:overflow-hidden">
    <div class="ext:flex ext:min-h-0 ext:flex-1">
      <div class="ext:relative ext:min-w-0 ext:flex-1">
        <logo-watermark
          class="ext:pointer-events-none ext:absolute ext:end-10 ext:bottom-10 ext:w-72 ext:text-role-on-surface ext:opacity-5"
        />
        <div class="ext:relative ext:size-full ext:overflow-auto">
          <router-view />
        </div>
      </div>
      <side-bar
        v-if="sideBarStore.isSideBarOpen"
        :available-panels="panels"
        :panel-context="{}"
        :loading="false"
      >
        <template #rootHeader>
          <h2 class="ext:m-0 ext:px-2 ext:text-lg ext:font-semibold" v-text="detailsTitle" />
        </template>
      </side-bar>
    </div>
    <player-bar />
    <drag-ghost />
  </main>
</template>

<script setup lang="ts">
import { computed, markRaw, onBeforeUnmount, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { SideBar, useSideBar, type SideBarPanel } from '@opencloud-eu/web-pkg'
import DragGhost from './components/DragGhost.vue'
import LogoWatermark from './components/playlist/LogoWatermark.vue'
import PlayerBar from './components/playerBar/PlayerBar.vue'
import TrackDetailsPanel from './components/TrackDetailsPanel.vue'
import { usePlaylistSelection } from './components/playlist/playlistSelection'

const { $gettext } = useGettext()
const sideBarStore = useSideBar()
// OpenCloud Web 9.0 keeps it open for the next app
onBeforeUnmount(() => sideBarStore.closeSideBar())
const { isCurrentSelected } = usePlaylistSelection()
const detailsTitle = computed(() =>
  unref(isCurrentSelected) ? $gettext('Current track details') : $gettext('Track details')
)

const panels: SideBarPanel<unknown, unknown, unknown>[] = [
  {
    name: 'track-details',
    icon: 'information',
    title: () => unref(detailsTitle),
    isVisible: () => true,
    isRoot: () => true,
    component: markRaw(TrackDetailsPanel)
  }
]
</script>
