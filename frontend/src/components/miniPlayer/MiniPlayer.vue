<template>
  <div
    v-if="isOutside && currentTrack"
    class="ext:mt-2 ext:flex ext:justify-end"
    data-testid="music-mini-player"
  >
    <oc-button
      v-if="isCollapsed"
      v-oc-tooltip="'Expand the player'"
      appearance="raw"
      :class="`ext:p-1 ${boxClass}`"
      aria-label="Expand the player"
      data-testid="music-mini-player-expand"
      @click="isCollapsed = false"
    >
      <cover-image :cover-art="currentTrack.coverArt" class="ext:size-11 ext:rounded-md" />
    </oc-button>
    <section
      v-else
      :class="`music-mini-player ext:max-w-lg ext:overflow-hidden ${boxClass}`"
      aria-label="Music"
    >
      <custom-component-target
        :extension-point="progressBarExtensionPoint"
        :component-props="progressProps"
      />
      <div class="ext:flex ext:items-center ext:gap-1 ext:p-2">
        <oc-button
          v-oc-tooltip="'Open the playlist'"
          type="router-link"
          :to="{ name: 'music-index' }"
          appearance="raw"
          justify-content="left"
          class="ext:min-w-0 ext:flex-1"
          data-testid="music-mini-player-open"
        >
          <now-playing />
        </oc-button>
        <transport-buttons />
        <oc-button
          v-oc-tooltip="'Collapse the player'"
          appearance="raw"
          class="ext:p-2"
          aria-label="Collapse the player"
          data-testid="music-mini-player-collapse"
          @click="isCollapsed = true"
        >
          <oc-icon name="arrow-down-s" fill-type="line" />
        </oc-button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, unref } from 'vue'
import {
  CustomComponentTarget,
  progressBarExtensionPoint,
  useActiveApp
} from '@opencloud-eu/web-pkg'
import { CLOCK_MS, usePlayer } from '../../player/usePlayer'
import CoverImage from '../CoverImage.vue'
import NowPlaying from '../playerBar/NowPlaying.vue'
import TransportButtons from '../playerBar/TransportButtons.vue'

const { currentTrack, progress, isPlaying } = usePlayer()
const progressProps = computed(() => ({
  progress: unref(progress),
  active: true,
  updateInterval: unref(isPlaying) ? CLOCK_MS : undefined
}))

const activeApp = useActiveApp()
const isOutside = computed(() => unref(activeApp) !== 'music')
const isCollapsed = ref(false)

const boxClass =
  'ext:rounded-xl ext:border ext:border-role-surface-container-highest ext:bg-role-surface ext:shadow-sm/10'
</script>

<style>
/* plain CSS: utilities of an extension that loads later win over a variant of ours */
.music-mini-player {
  width: 100%;
}

@media (width >= 40rem) {
  .music-mini-player {
    width: var(--container-md, 28rem);
  }
}
</style>
