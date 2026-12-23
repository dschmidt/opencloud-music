<template>
  <section v-if="playedSongs.length" class="ext:mt-6" data-testid="music-played-songs">
    <h3 class="ext:m-0 ext:mb-2 ext:text-base ext:font-semibold" v-text="$gettext('Last played')" />
    <ol class="ext:m-0 ext:flex ext:list-none ext:flex-col ext:gap-2 ext:p-0">
      <li
        v-for="{ song, at } in shownSongs"
        :key="at"
        class="ext:flex ext:items-center ext:gap-3"
        data-testid="music-played-song"
      >
        <song-picture
          v-if="song.pictureUrl"
          :url="song.pictureUrl"
          :size="96"
          class="ext:size-10 ext:shrink-0 ext:rounded-md"
        >
          <cover-image is-station class="ext:size-full" />
        </song-picture>
        <cover-image v-else is-station class="ext:size-10 ext:shrink-0 ext:rounded-md" />
        <span class="ext:min-w-0 ext:grow">
          <span class="ext:block ext:truncate" :title="song.title" v-text="song.title" />
          <span
            v-if="song.artist"
            class="ext:block ext:truncate ext:text-sm ext:text-role-on-surface-variant"
            :title="song.artist"
            v-text="song.artist"
          />
        </span>
        <time
          class="ext:shrink-0 ext:text-sm ext:text-role-on-surface-variant ext:tabular-nums"
          :datetime="new Date(at).toISOString()"
          :title="getStart(song, at)"
          v-text="formatAgo(at, now, $language.current)"
        />
      </li>
    </ol>
    <oc-button
      v-if="shownSongs.length < playedSongs.length"
      appearance="raw"
      class="ext:mt-3"
      data-testid="music-played-songs-more"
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
import type { RadioTrack } from '../player/nowPlaying/providers/nowPlayingProvider'
import { useCurrentSong } from '../player/nowPlaying/useCurrentSong'
import { formatDuration } from '../player/usePlayer'
import CoverImage from './CoverImage.vue'
import SongPicture from './SongPicture.vue'

const $language = useGettext()
const { $gettext } = $language
const { playedSongs } = useCurrentSong()

function getStart({ duration }: RadioTrack, at: number) {
  const start = $gettext('Started at %{time}', { time: formatTime(at, $language.current) })
  return duration ? `${start} (${formatDuration(duration)})` : start
}

const now = ref(Date.now())
const clock = setInterval(() => {
  now.value = Date.now()
}, 10_000)
onScopeDispose(() => clearInterval(clock))

const limit = ref(5)
const shownSongs = computed(() => unref(playedSongs).slice(0, unref(limit)))
</script>
