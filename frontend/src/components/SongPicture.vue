<template>
  <span class="ext:block ext:overflow-hidden">
    <canvas v-show="isLoaded" ref="canvas" :width="size" :height="size" class="ext:size-full" />
    <slot v-if="!isLoaded" />
  </span>
</template>

<script setup lang="ts">
import { ref, unref, useTemplateRef, watch } from 'vue'
import { useRadioPage } from '../player/radioPage'

/**
 * Shows a picture from another website. OpenCloud Web does not allow those, so the page for the
 * radio stations loads it, and it gets painted here. The slot stands in for a missing one.
 */
const { url, size } = defineProps<{ url: string; size: number }>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const isLoaded = ref(false)
const getPage = useRadioPage()

async function load(address: string) {
  const page = await getPage()
  const image = page.document.createElement('img')
  image.referrerPolicy = 'no-referrer'
  image.src = address
  await image.decode()
  return image
}

watch(
  () => url,
  async (address) => {
    const image = await load(address).catch((): undefined => undefined)
    if (address !== url) {
      return
    }
    isLoaded.value = !!image
    if (image) {
      const { naturalWidth: width, naturalHeight: height } = image
      const edge = Math.min(width, height)
      unref(canvas)
        ?.getContext('2d')
        ?.drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, size, size)
    }
  },
  { immediate: true, flush: 'post' }
)
</script>
