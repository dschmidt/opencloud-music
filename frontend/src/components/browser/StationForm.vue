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
    <div v-if="canSaveCover" data-testid="music-station-cover">
      <span class="ext:mb-0.5 ext:block" v-text="$gettext('Cover')" />
      <div class="ext:flex ext:items-center ext:gap-2">
        <img
          v-if="pictureUrl"
          :src="pictureUrl"
          alt=""
          class="ext:size-11 ext:shrink-0 ext:rounded-md ext:object-cover"
          @error="pictureUrl = undefined"
        />
        <cover-image
          v-else
          :cover-art="coverArt"
          is-station
          class="ext:size-11 ext:shrink-0 ext:rounded-md"
        />
        <input
          ref="fileInput"
          type="file"
          :accept="pictureTypes.join()"
          tabindex="-1"
          hidden
          data-testid="music-station-cover-file"
          @change="onFile"
        />
        <oc-button
          size="small"
          data-testid="music-station-cover-upload"
          @click="fileInput?.click()"
        >
          <span v-text="$gettext('Upload')" />
        </oc-button>
        <oc-button
          size="small"
          data-testid="music-station-cover-pick"
          @click="pickPicture((id) => setCover(id))"
        >
          <span v-text="$gettext('Choose from OpenCloud')" />
        </oc-button>
        <oc-button
          v-if="coverArt || picture"
          size="small"
          appearance="raw"
          data-testid="music-station-cover-remove"
          @click="setCover('')"
        >
          <span v-text="$gettext('Remove')" />
        </oc-button>
      </div>
      <span
        v-if="isWrongFile"
        role="alert"
        class="ext:mt-1 ext:block ext:text-sm ext:text-role-error"
        v-text="$gettext('This file cannot be a cover. Choose a picture, for example JPEG or PNG.')"
      />
    </div>
    <button type="submit" hidden />
  </form>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, unref, useTemplateRef, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Modal } from '@opencloud-eu/web-pkg'
import type { Station } from '../../library/types'
import { useLibrary } from '../../library/useLibrary'
import { pictureTypes, usePicturePicker } from '../../library/usePicturePicker'
import CoverImage from '../CoverImage.vue'

const { station = undefined, save } = defineProps<{
  modal: Modal
  station?: Station
  save: (edited: Omit<Station, 'id'>, picture?: File) => Promise<void>
}>()
const emit = defineEmits<{
  confirm: []
  'update:confirmDisabled': [isDisabled: boolean]
}>()

const { $gettext } = useGettext()

const name = ref(station?.name ?? '')
const streamUrl = ref(station?.streamUrl ?? '')
const homePageUrl = ref(station?.homePageUrl ?? '')
const coverArt = ref(station?.coverArt)

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
/** the picture to upload, which has no ID before that */
const picture = shallowRef<File>()
const pictureUrl = ref<string>()
const isWrongFile = ref(false)

const releasePicture = () => unref(pictureUrl) && URL.revokeObjectURL(unref(pictureUrl)!)
onBeforeUnmount(releasePicture)

function setCover(id: string, file?: File) {
  releasePicture()
  coverArt.value = id
  picture.value = file
  pictureUrl.value = file && URL.createObjectURL(file)
  isWrongFile.value = false
}

function onFile({ target }: Event) {
  const input = target as HTMLInputElement
  const file = input.files?.[0]
  if (file && pictureTypes.includes(file.type)) {
    setCover('', file)
  } else {
    isWrongFile.value = !!file
  }
  input.value = ''
}

const pickPicture = usePicturePicker()
const canSaveCover = ref(false)
useLibrary()
  .canSaveStationCovers()
  .then((can) => (canSaveCover.value = can))
  .catch(console.error)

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
    save(
      {
        name: unref(name).trim(),
        streamUrl: unref(streamUrl).trim(),
        homePageUrl: unref(homePageUrl).trim() || undefined,
        coverArt: unref(coverArt) === station?.coverArt ? undefined : unref(coverArt)
      },
      unref(picture)
    )
})
</script>
