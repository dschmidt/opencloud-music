<template>
  <oc-drop v-for="index in 2" :key="index" ref="drops" v-bind="$attrs">
    <slot />
  </oc-drop>
</template>

<script setup lang="ts">
import { unref, useTemplateRef } from 'vue'
import type { OcDrop } from '@opencloud-eu/design-system/components'

type Drop = InstanceType<typeof OcDrop>

defineOptions({ inheritAttrs: false })

const drops = useTemplateRef<Drop[]>('drops')
let current = 0

// There is no other way to tell than the source of the function. The name of the option survives
// the minified build.
const canMove = (drop: Drop) => /\bmove\b/.test(String(drop.show))

// An older Web closes an open drop on a click elsewhere and cannot show it there at the same time,
// so the other one opens.
function show(options?: Parameters<Drop['show']>[0]) {
  if (options?.move && !canMove(unref(drops)![current])) {
    current = 1 - current
  }
  return unref(drops)![current].show(options)
}
const hide = (options?: Parameters<Drop['hide']>[0]) => unref(drops)![current].hide(options)
defineExpose({ show, hide })
</script>
