<template>
  <span class="ext:flex ext:min-w-0 ext:items-center ext:gap-3 ext:text-start">
    <slot name="cover"
      ><current-cover
        class="ext:size-11 ext:shrink-0 ext:rounded-md"
        data-testid="music-player-cover"
    /></slot>
    <span v-if="currentTrack" class="ext:min-w-0">
      <span
        class="ext:block ext:truncate ext:font-semibold"
        data-testid="music-player-title"
        v-text="radioTrack?.title ?? currentTrack.title"
      />
      <span
        class="ext:block ext:truncate ext:text-sm ext:text-role-on-surface-variant"
        data-testid="music-player-subtitle"
        v-text="subtitle"
      />
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { usePlayer } from '../../player/usePlayer'
import { useRadioTrack } from '../../player/nowPlaying/useRadioTrack'
import CurrentCover from '../CurrentCover.vue'

const { currentTrack } = usePlayer()
const { radioTrack } = useRadioTrack()
const { $gettext } = useGettext()

const subtitle = computed(() => {
  const track = unref(currentTrack)
  if (!track?.station) {
    return `${track?.artist} · ${track?.album}`
  }
  return unref(radioTrack)
    ? [unref(radioTrack)?.artist, track.title].filter(Boolean).join(' · ')
    : $gettext('Internet radio')
})
</script>
