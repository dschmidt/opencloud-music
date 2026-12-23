<template>
  <div class="ext:flex ext:min-h-0 ext:grow ext:flex-col" data-testid="music-radio-browser">
    <div class="ext:px-2 ext:pb-2">
      <oc-button
        size="small"
        class="ext:w-full"
        data-testid="music-radio-add"
        @click="editStation()"
      >
        <oc-icon name="add" size="small" />
        <span v-text="$gettext('Add station')" />
      </oc-button>
    </div>
    <div
      class="music-browser-list ext:relative ext:min-h-0 ext:grow ext:overflow-y-auto ext:px-1 ext:pb-(--music-browser-overlap)"
    >
      <p
        v-if="message"
        class="ext:m-0 ext:px-2 ext:text-sm ext:text-role-on-surface-variant"
        data-testid="music-radio-message"
        v-text="message"
      />
      <browser-tree v-else :label="$gettext('Radio')" :nodes="nodes" :get-sections="getSections" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, markRaw, onMounted, ref, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useMessages, useModals, type Action, type MenuSection } from '@opencloud-eu/web-pkg'
import type { Station } from '../../library/types'
import { toStationTrack } from '../../library/subsonic'
import { useLibrary } from '../../library/useLibrary'
import { usePictureUpload } from '../../library/usePictureUpload'
import { usePlayer } from '../../player/usePlayer'
import BrowserTree from './BrowserTree.vue'
import StationForm from './StationForm.vue'
import { stations, type BrowserNode } from './browserState'

const { $gettext, $ngettext } = useGettext()
const { dispatchModal } = useModals()
const { showErrorMessage } = useMessages()
const { currentTrack, tuneIn, updateStation } = usePlayer()
const library = useLibrary()
const uploadPicture = usePictureUpload()
const loadError = ref<string>()

async function load() {
  try {
    stations.value = await library.getStations()
    loadError.value = undefined
  } catch (reason) {
    loadError.value = reason instanceof Error ? reason.message : String(reason)
  }
}
onMounted(load)

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const nodes = computed(() =>
  [...(unref(stations) ?? [])]
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((station): BrowserNode => ({
      id: station.id,
      label: station.name,
      coverArt: station.coverArt,
      play: () => tuneIn(toStationTrack(station)),
      isCurrent: unref(currentTrack)?.id === station.id
    }))
)

const message = computed(() => {
  const reason = unref(loadError)
  if (reason !== undefined) {
    return $gettext('The stations could not be loaded: %{reason}', { reason })
  }
  if (!unref(stations)) {
    return $gettext('Loading the stations…')
  }
  return unref(stations)?.length ? undefined : $gettext('No stations yet.')
})

/** the modal stays open when it fails, so what the user typed is not lost */
async function change(title: string, request: () => Promise<void>) {
  try {
    await request()
  } catch (reason) {
    const error = reason instanceof Error ? reason : new Error(String(reason))
    showErrorMessage({ title, desc: error.message, errors: [error] })
    throw error
  }
  await load()
}

function editStation(station?: Station) {
  const save = async (edited: Omit<Station, 'id'>, picture?: File) => {
    await change($gettext('The station could not be saved'), async () => {
      const coverArt = picture ? await uploadPicture(picture) : edited.coverArt
      await library.saveStation({ id: station?.id, ...edited, coverArt })
    })
    const saved = unref(stations)?.find(({ id }) => id === station?.id)
    if (saved) {
      updateStation(toStationTrack(saved))
    }
  }
  dispatchModal({
    title: station ? $gettext('Edit station') : $gettext('Add station'),
    confirmText: station ? $gettext('Save') : $gettext('Add'),
    confirmDisabled: true,
    customComponent: markRaw(StationForm),
    customComponentAttrs: () => ({ station, save }),
    focusTrapInitial: '#music-station-name'
  })
}

function deleteStations(concerned: Station[]) {
  const [{ name }] = concerned
  const count = concerned.length
  dispatchModal({
    title: $ngettext('Delete station', 'Delete %{count} stations', count, { count }),
    message: $ngettext(
      '"%{name}" will be gone from your stations, in all of your players.',
      '%{count} stations will be gone, in all of your players.',
      count,
      { name, count }
    ),
    confirmText: $gettext('Delete'),
    onConfirm: () =>
      change($gettext('The stations could not be deleted'), async () => {
        for (const { id } of concerned) {
          await library.deleteStation(id)
        }
      })
  })
}

function getSections(selected: BrowserNode[]): MenuSection[] {
  const concerned = (unref(stations) ?? []).filter(({ id }) =>
    selected.some((node) => node.id === id)
  )
  if (!concerned.length) {
    return []
  }
  const [station, ...others] = concerned
  const items: Action[] = [
    {
      name: 'homepage',
      icon: 'external-link',
      label: () => $gettext('Open homepage'),
      isVisible: () => !others.length && !!station.homePageUrl,
      handler: () => {
        window.open(station.homePageUrl, '_blank', 'noopener')
      }
    },
    {
      name: 'edit',
      icon: 'pencil',
      label: () => $gettext('Edit'),
      isVisible: () => !others.length,
      handler: () => editStation(station)
    },
    {
      name: 'delete',
      icon: 'delete-bin-5',
      label: () => $gettext('Delete'),
      isVisible: () => true,
      handler: () => deleteStations(concerned)
    }
  ]
  return [{ name: 'station', items: items.filter((action) => action.isVisible()) }]
}
</script>
