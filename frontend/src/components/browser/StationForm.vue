<template>
  <form
    class="ext:flex ext:flex-col ext:gap-4"
    data-testid="music-station-form"
    @submit.prevent="emit('confirm')"
  >
    <oc-text-input
      id="music-station-name"
      v-model="name"
      :label="$gettext('Name')"
      required-mark
      data-testid="music-station-name"
    />
    <oc-text-input
      id="music-station-stream"
      v-model="streamUrl"
      :label="$gettext('Address of the stream')"
      :description-message="streamHint"
      :error-message="getAddressError(streamUrl)"
      required-mark
      data-testid="music-station-stream"
    />
    <oc-text-input
      id="music-station-homepage"
      v-model="homePageUrl"
      :label="$gettext('Homepage')"
      :error-message="getAddressError(homePageUrl)"
      data-testid="music-station-homepage"
    />
    <button type="submit" hidden />
  </form>
</template>

<script setup lang="ts">
import { computed, ref, unref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Modal } from '@opencloud-eu/web-pkg'
import type { Station } from '../../library/types'

const { station = undefined, save } = defineProps<{
  modal: Modal
  station?: Station
  save: (edited: Omit<Station, 'id'>) => Promise<void>
}>()
const emit = defineEmits<{
  confirm: []
  'update:confirmDisabled': [isDisabled: boolean]
}>()

const { $gettext } = useGettext()

const name = ref(station?.name ?? '')
const streamUrl = ref(station?.streamUrl ?? '')
const homePageUrl = ref(station?.homePageUrl ?? '')

const isWebAddress = (text: string) => /^https?:\/\/[^/\s]+\S*$/i.test(text.trim())
const getAddressError = (text: string) =>
  text.trim() && !isWebAddress(text)
    ? $gettext('An address starts with https:// or http://')
    : undefined
const streamHint = computed(() =>
  /^http:/i.test(unref(streamUrl).trim())
    ? $gettext('Browsers only play stations over https, so the player tries https:// here.')
    : undefined
)

const isValid = computed(
  () =>
    !!unref(name).trim() &&
    isWebAddress(unref(streamUrl)) &&
    (!unref(homePageUrl).trim() || isWebAddress(unref(homePageUrl)))
)
watch(isValid, (value) => emit('update:confirmDisabled', !value), { immediate: true })

defineExpose({
  onConfirm: () =>
    save({
      name: unref(name).trim(),
      streamUrl: unref(streamUrl).trim(),
      homePageUrl: unref(homePageUrl).trim() || undefined
    })
})
</script>
