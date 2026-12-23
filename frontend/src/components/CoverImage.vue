<template>
  <img v-if="url" :src="url" alt="" class="ext:object-cover" />
  <span
    v-else
    class="ext:flex ext:items-center ext:justify-center ext:bg-role-surface-container-high ext:text-role-on-surface-variant"
  >
    <oc-icon :name="isStation ? 'broadcast' : 'music-2'" fill-type="line" :size="iconSize" />
  </span>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useLibrary } from '../library/useLibrary'

const {
  coverArt = undefined,
  size = 96,
  isStation = false,
  iconSize = 'small'
} = defineProps<{
  coverArt?: string
  /** the edge of the picture to ask for, in pixels */
  size?: number
  iconSize?: string
  isStation?: boolean
}>()

const library = useLibrary()
const url = ref<string>()

watch(
  [() => coverArt, () => coverArt && library.getCoverVersion(coverArt)],
  async ([id], [previousId], onCleanup) => {
    if (id !== previousId) {
      url.value = undefined
    }
    if (!id) {
      return
    }
    let isOutdated = false
    onCleanup(() => {
      isOutdated = true
    })
    const loaded = await library.getCoverUrl(id, size)
    if (!isOutdated) {
      url.value = loaded
    }
  },
  { immediate: true }
)
</script>
