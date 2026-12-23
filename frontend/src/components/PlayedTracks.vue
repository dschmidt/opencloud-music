<template>
  <section v-if="playedTracks.length" class="ext:mt-6" data-testid="music-played-tracks">
    <h3 class="ext:m-0 ext:mb-2 ext:text-base ext:font-semibold" v-text="$gettext('Last played')" />
    <ol class="ext:m-0 ext:flex ext:list-none ext:flex-col ext:gap-2 ext:p-0">
      <li
        v-for="track in shownTracks"
        :key="track.startedAt"
        class="ext:flex ext:items-center ext:gap-3"
        data-testid="music-played-track"
      >
        <remote-picture
          v-if="track.pictureUrl"
          :url="track.pictureUrl"
          :size="96"
          class="ext:size-10 ext:shrink-0 ext:rounded-md"
        >
          <cover-image is-station class="ext:size-full" />
        </remote-picture>
        <cover-image v-else is-station class="ext:size-10 ext:shrink-0 ext:rounded-md" />
        <span class="ext:min-w-0 ext:grow">
          <span class="ext:block ext:truncate" :title="track.title" v-text="track.title" />
          <span
            v-if="track.artist"
            class="ext:block ext:truncate ext:text-sm ext:text-role-on-surface-variant"
            :title="track.artist"
            v-text="track.artist"
          />
        </span>
        <time
          class="ext:shrink-0 ext:text-sm ext:text-role-on-surface-variant ext:tabular-nums"
          :datetime="new Date(track.startedAt).toISOString()"
          :title="getStart(track)"
          v-text="formatAgo(track.startedAt, now, $language.current)"
        />
      </li>
    </ol>
    <oc-button
      v-if="shownTracks.length < playedTracks.length"
      appearance="raw"
      class="ext:mt-3"
      data-testid="music-played-tracks-more"
      @click="limit += 10"
    >
      {{ $gettext('Show more') }}
    </oc-button>
  </section>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { formatAgo, formatTime } from '../player/nowPlaying/formatTime'
import { useRadioTrack, type PlayedTrack } from '../player/nowPlaying/useRadioTrack'
import { formatDuration } from '../player/usePlayer'
import CoverImage from './CoverImage.vue'
import RemotePicture from './RemotePicture.vue'

const $language = useGettext()
const { $gettext } = $language
const { playedTracks } = useRadioTrack()

function getStart({ startedAt, duration }: PlayedTrack) {
  const start = $gettext('Started at %{time}', { time: formatTime(startedAt, $language.current) })
  return duration ? `${start} (${formatDuration(duration)})` : start
}

const now = ref(Date.now())
const clock = setInterval(() => {
  now.value = Date.now()
}, 10_000)
onScopeDispose(() => clearInterval(clock))

const limit = ref(5)
const shownTracks = computed(() => unref(playedTracks).slice(0, unref(limit)))
</script>
