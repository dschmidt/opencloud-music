<template>
  <div class="ext:px-2">
    <template v-if="track">
      <cover-image
        :cover-art="track.coverArt"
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
    </template>
    <p
      v-else
      class="ext:m-0 ext:text-role-on-surface-variant"
      data-testid="music-track-details-summary"
      v-text="summary"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { formatDuration } from '../player/usePlayer'
import { usePlaylistSelection } from './playlist/playlistSelection'
import CoverImage from './CoverImage.vue'

const { $gettext, $ngettext } = useGettext()
const { selectedEntries } = usePlaylistSelection()

const track = computed(() => {
  const [entry, ...others] = unref(selectedEntries)
  return others.length ? undefined : entry?.track
})

const details = computed(() => {
  const selected = unref(track)
  if (!selected) {
    return []
  }
  return [
    [$gettext('Title'), selected.title],
    [$gettext('Artist'), selected.artist],
    [$gettext('Album'), selected.album],
    ...(selected.year === undefined ? [] : [[$gettext('Year'), String(selected.year)]]),
    [$gettext('Duration'), formatDuration(selected.duration)]
  ]
})

const summary = computed(() => {
  const entries = unref(selectedEntries)
  if (!entries.length) {
    return $gettext('Select a track in the playlist to see its details.')
  }
  const duration = entries.reduce((sum, { track }) => sum + track.duration, 0)
  const count = entries.length
  return `${$ngettext('%{count} track', '%{count} tracks', count, { count })}, ${formatDuration(duration)}`
})
</script>
