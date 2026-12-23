<template>
  <span class="ext:flex ext:min-w-0 ext:items-center ext:gap-3 ext:text-start">
    <cover-image
      :cover-art="currentTrack?.coverArt"
      :is-station="!!currentTrack?.station"
      class="ext:size-11 ext:shrink-0 ext:rounded-md"
      data-testid="music-player-cover"
    />
    <span v-if="currentTrack" class="ext:min-w-0">
      <span
        class="ext:block ext:truncate ext:font-semibold"
        data-testid="music-player-title"
        v-text="currentTrack.title"
      />
      <span
        class="ext:block ext:truncate ext:text-sm ext:text-role-on-surface-variant"
        v-text="
          currentTrack.station
            ? $gettext('Internet radio')
            : `${currentTrack.artist} · ${currentTrack.album}`
        "
      />
    </span>
  </span>
</template>

<script setup lang="ts">
import { useGettext } from 'vue3-gettext'
import { usePlayer } from '../../player/usePlayer'
import CoverImage from '../CoverImage.vue'

const { currentTrack } = usePlayer()
const { $gettext } = useGettext()
</script>
