<template>
  <remote-picture v-if="radioTrack?.pictureUrl" :url="radioTrack.pictureUrl" :size="size">
    <cover-image v-bind="cover" class="ext:size-full" />
  </remote-picture>
  <cover-image v-else v-bind="cover" />
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useRadioTrack } from '../player/nowPlaying/useRadioTrack'
import { usePlayer } from '../player/usePlayer'
import CoverImage from './CoverImage.vue'
import RemotePicture from './RemotePicture.vue'

/** the cover of what plays: a station shows the one of its song, if it tells one */
const { size = 96, iconSize = undefined } = defineProps<{ size?: number; iconSize?: string }>()

const { currentTrack, isStation } = usePlayer()
const { radioTrack } = useRadioTrack()
const cover = computed(() => ({
  coverArt: unref(currentTrack)?.coverArt,
  isStation: unref(isStation),
  size,
  iconSize
}))
</script>
