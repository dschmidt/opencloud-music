<template>
  <oc-drop
    v-for="index in 2"
    :key="index"
    ref="drops"
    :drop-id="`${menuId}-${index}`"
    :title="title"
    mode="manual"
    padding-size="small"
    close-on-click
  >
    <slot />
  </oc-drop>
</template>

<script setup lang="ts">
import { unref, useTemplateRef } from 'vue'
import { createVirtualCursorElement } from '@opencloud-eu/web-pkg'
import type { OcDrop } from '@opencloud-eu/design-system/components'

defineProps<{ menuId: string; title: string }>()

// An open drop closes on a right click elsewhere and cannot open there at the same time, so the
// other one does. TODO: use a single one with `move` where Web has it, see #118.
const drops = useTemplateRef<InstanceType<typeof OcDrop>[]>('drops')
let next = 0
function show(event: MouseEvent) {
  unref(drops)?.[next].show({ anchorElement: createVirtualCursorElement(event) })
  next = 1 - next
}
defineExpose({ show })
</script>
