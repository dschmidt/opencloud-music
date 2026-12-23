<template>
  <div class="ext:relative ext:overflow-x-clip" data-testid="music-progress">
    <input
      v-if="currentTrack && capabilities.seek"
      type="range"
      min="0"
      :max="currentTrack.duration"
      step="1"
      :value="shownPosition"
      :aria-label="$gettext('Seek')"
      :aria-valuetext="time"
      class="ext:peer ext:absolute ext:inset-x-0 ext:top-1/2 ext:z-10 ext:m-0 ext:h-5 ext:w-full ext:-translate-y-1/2 ext:cursor-pointer ext:opacity-0 ext:active:cursor-grabbing"
      data-testid="music-player-seek"
      @input="onScrub"
      @change="onScrubEnd"
    />
    <div
      class="music-player-progress ext:pointer-events-none ext:transition-transform ext:duration-150 ext:peer-hover:scale-150 ext:peer-focus-visible:scale-150 ext:peer-active:scale-150"
      :style="{ transformOrigin: `${shownProgress ?? 0}% 50%` }"
      data-testid="music-progress-bar"
    >
      <custom-component-target
        :extension-point="progressBarExtensionPoint"
        :component-props="{
          progress: shownProgress,
          active: !!currentTrack,
          updateInterval: scrubPosition === null ? progressInterval : undefined
        }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { progressBarExtensionPoint } from '@opencloud-eu/web-pkg'
import { CustomComponentTarget } from '../../compat'
import { useRadioTrack } from '../../player/nowPlaying/useRadioTrack'
import { formatDuration, usePlayer } from '../../player/usePlayer'

const { radioTrack, radioTrackPosition } = useRadioTrack()
const { currentTrack, progress, progressInterval, position, capabilities, seek } = usePlayer()

// the bar only shows a progress, so the slider lies on top of it and the bar follows it. while
// the slider is used the bar grows around the point of the progress.
const scrubPosition = defineModel<number | null>('scrubPosition', { default: null })
const shownPosition = computed(() => unref(scrubPosition) ?? unref(position))
const shownProgress = computed(() => {
  const track = unref(currentTrack)
  const scrubbed = unref(scrubPosition)
  const { duration } = unref(radioTrack) ?? {}
  if (duration && unref(radioTrackPosition) !== undefined) {
    return ((unref(radioTrackPosition) as number) / duration) * 100
  }
  return track && scrubbed !== null ? (scrubbed / track.duration) * 100 : unref(progress)
})
const time = computed(() => {
  const track = unref(currentTrack)
  return track ? `${formatDuration(unref(shownPosition))} / ${formatDuration(track.duration)}` : ''
})

function onScrub(event: Event) {
  scrubPosition.value = Number((event.target as HTMLInputElement).value)
}

async function onScrubEnd(event: Event) {
  await seek(Number((event.target as HTMLInputElement).value))
  scrubPosition.value = null
}
</script>

<style>
@media (prefers-reduced-motion: reduce) {
  .music-player-progress {
    transition: none;
  }
}
</style>
