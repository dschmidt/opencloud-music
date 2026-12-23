<template>
  <div class="ext:flex ext:min-h-0 ext:grow ext:flex-col" data-testid="music-collection-browser">
    <div class="ext:relative ext:px-2 ext:pb-2">
      <input
        v-model="collectionFilter"
        type="search"
        :placeholder="$gettext('Filter')"
        :aria-label="$gettext('Filter the collection')"
        class="ext:w-full ext:rounded-lg ext:border ext:border-role-outline-variant ext:bg-role-surface ext:px-2.5 ext:py-1.5 ext:text-sm ext:text-role-on-surface"
        data-testid="music-collection-filter"
      />
      <oc-spinner
        v-if="isSearching"
        size="small"
        :aria-label="$gettext('Searching…')"
        class="ext:absolute! ext:end-10 ext:top-2"
        data-testid="music-collection-searching"
      />
    </div>
    <!-- positioned, so it takes the clicks where it runs beneath the boxes of the navigation -->
    <div
      class="music-browser-list ext:relative ext:min-h-0 ext:grow ext:overflow-y-auto ext:px-1 ext:pb-(--music-browser-overlap)"
    >
      <div v-if="isLoading" class="ext:flex ext:justify-center ext:pt-4">
        <oc-spinner
          :aria-label="$gettext('Loading the collection…')"
          data-testid="music-collection-loading"
        />
      </div>
      <p
        v-else-if="message"
        class="ext:m-0 ext:px-2 ext:text-sm ext:text-role-on-surface-variant"
        data-testid="music-collection-message"
        v-text="message"
      />
      <browser-tree
        v-else
        :key="treeKey"
        ref="tree"
        v-model:expanded="expanded"
        :label="$gettext('Collection')"
        :nodes="nodes"
      />
      <p
        v-if="found?.isCut"
        class="ext:m-0 ext:px-2 ext:pt-2 ext:text-sm ext:text-role-on-surface-variant"
        data-testid="music-collection-cut"
        v-text="
          $ngettext(
            'Showing the first track that matches.',
            'Showing the first %{count} tracks that match.',
            found.count,
            { count: found.count }
          )
        "
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, unref, useTemplateRef, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Album, Artist, Track } from '../../library/types'
import { useLibrary } from '../../library/useLibrary'
import BrowserTree from './BrowserTree.vue'
import {
  collectionFilter,
  collectionIndexes,
  expandedCollection,
  fold,
  toTrackNodes,
  type BrowserNode
} from './browserState'

const { $gettext, $ngettext } = useGettext()
const { isShown } = defineProps<{ isShown: boolean }>()

const library = useLibrary()
const loadError = ref<string>()
const searchError = ref<string>()

const getMessage = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
const byYear = (a: { year?: number }, b: { year?: number }) => (a.year ?? 9999) - (b.year ?? 9999)
const toPrefix = (year?: number) => (year === undefined ? undefined : String(year))

async function load() {
  library.forgetCollection()
  try {
    collectionIndexes.value = await library.getArtistIndexes()
    loadError.value = undefined
  } catch (reason) {
    loadError.value = getMessage(reason)
  }
}
// not in onMounted: it forgets the known albums before the tree asks for the expanded ones
load()

const tree = useTemplateRef<InstanceType<typeof BrowserTree>>('tree')
const searchCount = ref(0)
watch(
  () => isShown,
  () => {
    if (isShown) {
      load()
      unref(tree)?.reload()
      searchCount.value++
    }
  }
)

const getAlbums = async (artistId: string, isFresh = false) =>
  [...(await library.getAlbums(artistId, isFresh))].sort(byYear)

const toAlbumNode = (album: Album): BrowserNode => ({
  id: album.id,
  label: album.name,
  coverArt: album.coverArt,
  prefix: toPrefix(album.year),
  getTracks: () => library.getTracks(album.id),
  loadChildren: async (isFresh) => toTrackNodes(await library.getTracks(album.id, isFresh))
})

const toArtistNode = (artist: Artist): BrowserNode => ({
  id: artist.id,
  label: artist.name,
  icon: 'user-voice',
  getTracks: () => library.getArtistTracks(artist.id),
  loadChildren: async (isFresh) => (await getAlbums(artist.id, isFresh)).map(toAlbumNode)
})

// the artists the server lists, in its order and below its letters, as far as they get a node
const listArtists = (toNode: (artist: Artist) => BrowserNode | undefined) =>
  (unref(collectionIndexes) ?? []).flatMap(({ name, artists }) =>
    artists
      .map(toNode)
      .filter((node) => node !== undefined)
      .map((node, position): BrowserNode => (position === 0 ? { ...node, divider: name } : node))
  )

const artistNodes = computed(() => listArtists(toArtistNode))

const term = computed(() => unref(collectionFilter).trim())
const isSearching = ref(false)
const search = shallowRef<{ term: string; tracks: Track[]; isCut: boolean }>()

watch(
  [term, searchCount],
  ([text], _previous, onCleanup) => {
    searchError.value = undefined
    isSearching.value = !!text
    if (!text) {
      search.value = undefined
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const result = await library.search(text, signal)
        if (!signal.aborted) {
          search.value = { term: text, ...result }
        }
      } catch (reason) {
        if (!signal.aborted) {
          searchError.value = getMessage(reason)
        }
      }
      if (!signal.aborted) {
        isSearching.value = false
      }
    }, 250)
    onCleanup(() => {
      controller.abort()
      clearTimeout(timer)
    })
  },
  { immediate: true }
)

function groupBy<T>(items: T[], getKey: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    groups.set(getKey(item), [...(groups.get(getKey(item)) ?? []), item])
  }
  return groups
}

// with more tracks than this a result stays closed: opened it would be thousands of rows
const OPENS_UP_TO = 200

// The tracks that were found, below their artists and albums. What matches by its name stays
// closed with all that was found below it, a track that matches opens what it is in.
const found = computed(() => {
  const result = unref(search)
  if (!result) {
    return undefined
  }
  const matches = (text: string) => fold(text).includes(fold(result.term))
  const expanded: string[] = []

  const toFoundArtistNode = (id: string, label: string, tracks: Track[]): BrowserNode => {
    const albums = [...groupBy(tracks, ({ albumId, album }) => albumId ?? album).values()]
      .map((albumTracks) => [...albumTracks].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)))
      .sort(([a], [b]) => byYear(a, b))
    const isOpen = result.tracks.length <= OPENS_UP_TO && !matches(label)
    if (isOpen) {
      expanded.push(id)
    }
    return {
      id,
      label,
      icon: 'user-voice',
      getTracks: () => albums.flat(),
      children: albums.map((albumTracks): BrowserNode => {
        const [{ album, albumId, year }] = albumTracks
        const albumNodeId = `${id}/${albumId ?? album}`
        if (isOpen && !matches(album)) {
          expanded.push(albumNodeId)
        }
        return {
          id: albumNodeId,
          label: album || $gettext('Unknown album'),
          coverArt: albumId,
          prefix: toPrefix(year),
          getTracks: () => albumTracks,
          children: toTrackNodes(albumTracks)
        }
      })
    }
  }

  const tracksByArtist = groupBy(result.tracks, ({ artistId, artist }) => artistId ?? artist)
  const nodes = listArtists((artist) => {
    const tracks = tracksByArtist.get(artist.id)
    tracksByArtist.delete(artist.id)
    return tracks && toFoundArtistNode(artist.id, artist.name, tracks)
  })
  // what is left has no artist the collection lists, e.g. because the song names none
  for (const [key, tracks] of tracksByArtist) {
    nodes.push(
      toFoundArtistNode(`unlisted/${key}`, tracks[0].artist || $gettext('Unknown artist'), tracks)
    )
  }

  return { nodes, expanded, isCut: result.isCut, count: result.tracks.length }
})

const nodes = computed(() => unref(found)?.nodes ?? unref(artistNodes))
// a tree keeps the nodes it loaded below a node, so what was found gets a tree of its own
const treeKey = computed(() => (unref(found) ? 'search' : 'collection'))

const expandedFound = ref<string[]>([])
watch(search, (result, previous) => {
  if (result?.term !== previous?.term) {
    expandedFound.value = unref(found)?.expanded ?? []
  }
})

const expanded = computed({
  get: () => (unref(found) ? unref(expandedFound) : unref(expandedCollection)),
  set: (ids) => {
    const target = unref(found) ? expandedFound : expandedCollection
    target.value = ids
  }
})

const isLoading = computed(
  () =>
    !unref(collectionIndexes) &&
    unref(loadError) === undefined &&
    unref(searchError) === undefined &&
    !unref(found)
)
const message = computed(() => {
  const result = unref(found)
  const loadReason = unref(loadError)
  if (loadReason !== undefined) {
    return $gettext('The collection could not be loaded: %{reason}', { reason: loadReason })
  }
  const searchReason = unref(searchError)
  if (searchReason !== undefined) {
    return $gettext('The search failed: %{reason}', { reason: searchReason })
  }
  if (result) {
    return result.nodes.length ? undefined : $gettext('Nothing matches the filter.')
  }
  return unref(artistNodes).length
    ? undefined
    : $gettext('No music yet. Songs in your OpenCloud show up here.')
})
</script>
