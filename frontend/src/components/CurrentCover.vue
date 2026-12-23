<template>
  <song-picture v-if="song?.pictureUrl" :url="song.pictureUrl" :size="size">
    <cover-image v-bind="cover" class="ext:size-full" />
  </song-picture>
  <cover-image v-else v-bind="cover" />
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useCurrentSong } from '../player/nowPlaying/useCurrentSong'
import { usePlayer } from '../player/usePlayer'
import CoverImage from './CoverImage.vue'
import SongPicture from './SongPicture.vue'

/** the cover of what plays: a station shows the one of its song, if it tells one */
const { size = 96, iconSize = undefined } = defineProps<{ size?: number; iconSize?: string }>()

const { currentTrack, isStation } = usePlayer()
const { song } = useCurrentSong()
const cover = computed(() => ({
  coverArt: unref(currentTrack)?.coverArt,
  isStation: unref(isStation),
  size,
  iconSize
}))
</script>
