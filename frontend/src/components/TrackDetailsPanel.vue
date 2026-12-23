<template>
  <div class="ext:px-2">
    <template v-if="track">
      <current-cover
        v-if="track.station"
        :size="400"
        icon-size="xxlarge"
        class="ext:mx-auto ext:mb-4 ext:aspect-square ext:w-48 ext:rounded-xl"
      />
      <cover-image
        v-else
        :cover-art="track.coverArt"
        :size="400"
        icon-size="xxlarge"
        class="ext:mx-auto ext:mb-4 ext:aspect-square ext:w-48 ext:rounded-xl"
      />
      <dl class="ext:m-0 ext:grid ext:grid-cols-[auto_1fr] ext:gap-x-4 ext:gap-y-2">
        <template v-for="[label, value] in details" :key="label">
          <dt class="ext:text-role-on-surface-variant" v-text="label" />
          <dd class="ext:m-0 ext:truncate" :title="value">
            <a
              v-if="value === track.station?.homePageUrl"
              :href="value"
              target="_blank"
              rel="noopener noreferrer"
              v-text="value"
            />
            <template v-else>{{ value }}</template>
          </dd>
        </template>
      </dl>
      <played-tracks v-if="track.station" />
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
import { formatTime } from '../player/nowPlaying/formatTime'
import { formatDuration } from '../player/usePlayer'
import { usePlaylistSelection } from './playlist/playlistSelection'
import { useRadioTrack } from '../player/nowPlaying/useRadioTrack'
import CoverImage from './CoverImage.vue'
import CurrentCover from './CurrentCover.vue'
import PlayedTracks from './PlayedTracks.vue'

const language = useGettext()
const { $gettext, $ngettext } = language
const { radioTrack, listeningSince, listenedFor } = useRadioTrack()
const { detailedTracks } = usePlaylistSelection()

const track = computed(() => {
  const [first, ...others] = unref(detailedTracks)
  return others.length ? undefined : first
})

const details = computed(() => {
  const selected = unref(track)
  if (!selected) {
    return []
  }
  const { station } = selected
  const since = unref(listeningSince)
  if (station) {
    return [
      ...(unref(radioTrack) ? [[$gettext('Title'), unref(radioTrack)?.title]] : []),
      ...(unref(radioTrack)?.artist ? [[$gettext('Artist'), unref(radioTrack)?.artist]] : []),
      [$gettext('Station'), station.name],
      ...(since
        ? [
            [$gettext('Tuned in at'), formatTime(since, language.current)],
            [$gettext('Listening time'), formatDuration(unref(listenedFor))]
          ]
        : []),
      [$gettext('Stream'), station.streamUrl],
      ...(station.homePageUrl ? [[$gettext('Homepage'), station.homePageUrl]] : [])
    ]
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
  const tracks = unref(detailedTracks)
  if (!tracks.length) {
    return $gettext('Select a track in the playlist to see its details.')
  }
  const duration = tracks.reduce((sum, { duration }) => sum + duration, 0)
  const count = tracks.length
  return `${$ngettext('%{count} track', '%{count} tracks', count, { count })}, ${formatDuration(duration)}`
})
</script>
