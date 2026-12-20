<template>
  <div v-if="currentTrack" class="ext:px-2">
    <cover-image
      :cover-art="currentTrack.coverArt"
      :size="400"
      icon-size="xxlarge"
      class="ext:mx-auto ext:mb-4 ext:aspect-square ext:w-48 ext:rounded-xl"
    />
    <dl class="ext:m-0 ext:grid ext:grid-cols-[auto_1fr] ext:gap-x-4 ext:gap-y-2">
      <template v-for="[label, value] in details" :key="label">
        <dt class="ext:text-role-on-surface-variant" v-text="label" />
        <dd class="ext:m-0 ext:truncate" v-text="value" />
      </template>
    </dl>
  </div>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { formatDuration, usePlayer } from '../player/usePlayer'
import CoverImage from './CoverImage.vue'

const { currentTrack } = usePlayer()

const details = computed(() => {
  const track = unref(currentTrack)
  if (!track) {
    return []
  }
  return [
    ['Title', track.title],
    ['Artist', track.artist],
    ['Album', track.album],
    ...(track.year === undefined ? [] : [['Year', String(track.year)]]),
    ['Duration', formatDuration(track.duration)]
  ]
})
</script>
