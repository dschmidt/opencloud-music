<template>
  <div class="ext:relative ext:min-h-0 ext:grow ext:bg-black" data-testid="music-visualization">
    <canvas
      ref="canvas"
      :data-preset="shown"
      class="ext:absolute ext:inset-0 ext:size-full"
      @click="showNext"
    />
    <p
      v-if="message"
      class="ext:absolute ext:inset-x-0 ext:top-0 ext:m-0 ext:p-2 ext:text-sm ext:text-white"
      data-testid="music-visualization-message"
      v-text="message"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, unref, useTemplateRef } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Visualizer } from 'butterchurn'
import { getGraph } from '../../player/audioGraph'
import { usePlayer } from '../../player/usePlayer'

const { $gettext } = useGettext()
const { currentTrack, capabilities } = usePlayer()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const error = ref<string>()

const message = computed(() => {
  if (unref(error)) {
    return unref(error)
  }
  return unref(currentTrack) && !unref(capabilities).signal
    ? $gettext('This station does not permit a visualization.')
    : undefined
})

// the package is CommonJS: the dev server unwraps its default export, the build does not
const unwrap = <T extends object>(module: T) =>
  'default' in module ? (module.default as T) : module

const blendSeconds = 2
let visualizer: Visualizer | undefined
let presets: object[] = []
const shown = ref<number>()
let frame = 0
let release = () => {}
let isGone = false

const observer = new ResizeObserver(() => {
  const element = unref(canvas)
  if (element?.clientWidth && element.clientHeight) {
    element.width = element.clientWidth
    element.height = element.clientHeight
    visualizer?.setRendererSize(element.width, element.height)
  }
})

function render() {
  visualizer?.render()
  frame = requestAnimationFrame(render)
}

function show(index: number, blend: number) {
  visualizer?.loadPreset(presets[index], blend)
  shown.value = index
}

function showNext() {
  show(((unref(shown) ?? 0) + 1) % presets.length, blendSeconds)
}

onMounted(async () => {
  try {
    const [engine, pack, { context, output }] = await Promise.all([
      import('butterchurn'),
      import('virtual:visualization-presets'),
      getGraph()
    ])
    const element = unref(canvas)
    if (isGone || !element) {
      return
    }
    const { clientWidth: width, clientHeight: height } = element
    Object.assign(element, { width, height })
    const created = unwrap(engine.default).createVisualizer(context, element, {
      width,
      height
    })
    created.connectAudio(output)
    release = () => created.disconnectAudio(output)
    visualizer = created
    presets = pack.default
    show(0, 0)
    observer.observe(element)
    render()
  } catch (reason) {
    console.error(reason)
    error.value = $gettext('The browser cannot show the visualization.')
  }
})

onBeforeUnmount(() => {
  isGone = true
  cancelAnimationFrame(frame)
  observer.disconnect()
  release()
})
</script>
