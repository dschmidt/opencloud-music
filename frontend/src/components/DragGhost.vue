<template>
  <Teleport v-if="ghost" to="body">
    <div
      class="ext:pointer-events-none ext:fixed ext:top-0 ext:left-0 ext:z-[10000] ext:flex ext:flex-col ext:items-center"
      :style="{ transform: `translate(${ghost.x + 16}px, ${ghost.y + 16}px)` }"
      aria-hidden="true"
      data-testid="music-drag-ghost"
    >
      <div v-if="albums.length" class="ext:relative" :style="stackStyle">
        <cover-image
          v-for="({ key, coverArt }, index) in albums"
          :key="key"
          :cover-art="coverArt"
          class="ext:absolute ext:rounded-md ext:border ext:border-role-surface ext:shadow-md/30"
          :style="getCoverStyle(index)"
          icon-size="large"
          data-testid="music-drag-ghost-cover"
        />
      </div>
      <span
        class="ext:relative ext:max-w-72 ext:truncate ext:rounded-md ext:bg-role-inverse-surface ext:px-2 ext:py-1 ext:text-xs ext:text-role-inverse-on-surface ext:shadow-sm/20"
        :class="{ 'ext:-mt-3': albums.length }"
        data-testid="music-drag-ghost-label"
        v-text="label"
      />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import CoverImage from './CoverImage.vue'
import { ghost } from '../player/dragging'

const { $ngettext } = useGettext()

const maxCovers = 4
const coverSize = 84
const shift = { x: 28, y: 14 }

const tracks = computed(() => unref(ghost)?.tracks ?? [])

/** the albums of what is dragged, each with the cover of its first track */
const allAlbums = computed(() => {
  const covers = new Map<string, string | undefined>()
  for (const { albumId, artist, album, coverArt } of unref(tracks)) {
    const key = albumId ?? `${artist}/${album}`
    if (!covers.has(key)) {
      covers.set(key, coverArt)
    }
  }
  return [...covers].map(([key, coverArt]) => ({ key, coverArt }))
})
const albums = computed(() => unref(allAlbums).slice(0, maxCovers))

const stackStyle = computed(() => {
  const hidden = unref(albums).length - 1
  return {
    width: `${coverSize + hidden * shift.x}px`,
    height: `${coverSize + hidden * shift.y}px`
  }
})
const getCoverStyle = (index: number) => ({
  left: `${index * shift.x}px`,
  top: `${index * shift.y}px`,
  width: `${coverSize}px`,
  height: `${coverSize}px`
})

const label = computed(() => {
  const [first, ...more] = unref(tracks)
  if (!first) {
    const [name, ...others] = unref(ghost)?.names ?? []
    return others.length
      ? $ngettext('%{name} and %{count} more', '%{name} and %{count} more', others.length, {
          name,
          count: others.length
        })
      : name
  }
  if (!more.length) {
    return first.title
  }
  const count = unref(tracks).length
  const albumCount = unref(allAlbums).length
  return albumCount === 1
    ? $ngettext('%{count} track from %{album}', '%{count} tracks from %{album}', count, {
        count,
        album: first.album
      })
    : $ngettext(
        '%{count} track from %{albumCount} albums',
        '%{count} tracks from %{albumCount} albums',
        count,
        { count, albumCount }
      )
})
</script>
