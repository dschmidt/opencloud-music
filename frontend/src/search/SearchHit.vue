<template>
  <div
    class="ext:flex ext:w-full ext:min-w-0 ext:items-center ext:gap-1"
    :data-testid="`music-search-hit-${hit.kind}`"
  >
    <button
      type="button"
      class="ext:min-w-0 ext:flex-1 ext:cursor-pointer ext:text-left"
      data-testid="music-search-hit-show"
      @click="show"
    >
      <span class="ext:flex ext:min-w-0 ext:items-center ext:gap-2.5">
        <span
          v-if="hit.kind === 'artist'"
          class="ext:flex ext:size-8 ext:shrink-0 ext:items-center ext:justify-center ext:rounded-full ext:bg-role-surface-container-high ext:text-role-on-surface-variant"
        >
          <oc-icon name="user-voice" fill-type="line" size="small" />
        </span>
        <cover-image v-else :cover-art="hit.coverArt" class="ext:size-8 ext:shrink-0 ext:rounded" />
        <span class="ext:min-w-0">
          <span class="ext:block ext:truncate" v-text="hit.name" />
          <span
            class="ext:block ext:truncate ext:text-xs ext:text-role-on-surface-variant"
            v-text="hit.detail"
          />
        </span>
      </span>
    </button>
    <span class="ext:flex ext:shrink-0 ext:items-center ext:gap-2">
      <oc-button
        v-for="action in actions"
        :key="action.name"
        v-oc-tooltip="action.label"
        appearance="raw"
        :aria-label="`${action.label}: ${hit.name}`"
        :data-testid="`music-search-hit-${action.name}`"
        @click="add(action)"
      >
        <oc-icon :name="action.icon" fill-type="line" size="small" />
      </oc-button>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useMessages, useRouter } from '@opencloud-eu/web-pkg'
import CoverImage from '../components/CoverImage.vue'
import { activeBrowser, collectionFilter } from '../components/browser/browserState'
import type { Track } from '../library/types'
import { usePlayer } from '../player/usePlayer'
import type { Hit } from './searchProvider'

const { searchResult } = defineProps<{ searchResult: { id: string; data: unknown } }>()

interface HitAction {
  name: string
  icon: string
  label: string
  /** what it tells once it is done */
  done: string
  add: (tracks: Track[]) => Promise<unknown>
}

const hit = computed(() => searchResult.data as Hit)
const router = useRouter()
const { showMessage, showErrorMessage } = useMessages()
const { append, playNow, enqueue } = usePlayer()

const actions: HitAction[] = [
  { name: 'play', icon: 'play', label: 'Play', done: 'plays', add: playNow },
  { name: 'queue', icon: 'play-list-add', label: 'Add to queue', done: 'plays next', add: enqueue },
  { name: 'append', icon: 'add', label: 'Add to playlist', done: 'is in the playlist', add: append }
]

async function add({ add: addTracks, done }: HitAction) {
  try {
    await addTracks(await hit.value.getTracks())
    showMessage({ title: `${hit.value.name} ${done}` })
  } catch (reason) {
    showErrorMessage({
      title: `${hit.value.name} could not be added to the playlist`,
      errors: [reason instanceof Error ? reason : new Error(String(reason))]
    })
  }
}

/** the collection of the Music app, narrowed down to the hit */
function show() {
  collectionFilter.value = hit.value.name
  activeBrowser.value = 'collection'
  return router.push({ name: 'music-index' })
}
</script>
