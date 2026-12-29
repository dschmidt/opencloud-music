<template>
  <footer
    class="music-player-bar ext:shrink-0 ext:border-t ext:border-role-outline-variant ext:bg-role-surface"
    :aria-label="$gettext('Player')"
    data-testid="music-player-bar"
  >
    <seek-bar v-model:scrub-position="scrubPosition" />

    <div
      class="music-player-controls ext:grid ext:items-center ext:gap-x-4 ext:gap-y-1 ext:px-4 ext:py-2"
    >
      <now-playing>
        <template v-if="currentTrack" #cover>
          <oc-button
            appearance="raw"
            no-hover
            class="music-player-details ext:shrink-0 ext:rounded-md"
            :aria-label="detailsLabel"
            :aria-pressed="showsCurrentDetails"
            data-testid="music-player-details"
            @click="toggleCurrentDetails"
          >
            <current-cover class="ext:size-11 ext:rounded-md" data-testid="music-player-cover" />
          </oc-button>
        </template>
      </now-playing>

      <div class="music-player-transport ext:flex ext:items-center ext:gap-1">
        <oc-button
          v-oc-tooltip="$gettext('Shuffle')"
          appearance="raw"
          class="ext:p-2"
          :aria-label="$gettext('Shuffle')"
          :aria-pressed="isShuffled"
          :class="{ [pressedClass]: isShuffled }"
          @click="toggleShuffle"
        >
          <oc-icon name="shuffle" fill-type="line" size="small" />
        </oc-button>
        <transport-buttons />
        <oc-button
          v-oc-tooltip="repeatLabels[repeatMode]"
          appearance="raw"
          class="ext:p-2"
          :aria-label="repeatLabels[repeatMode]"
          :aria-pressed="repeatMode !== 'off'"
          :class="{ [pressedClass]: repeatMode !== 'off' }"
          data-testid="music-player-repeat"
          @click="cycleRepeat"
        >
          <oc-icon
            :name="repeatMode === 'track' ? 'repeat-one' : 'repeat'"
            fill-type="line"
            size="small"
          />
        </oc-button>
      </div>

      <div class="ext:flex ext:items-center ext:justify-end ext:gap-1">
        <oc-button
          v-if="canCast"
          v-oc-tooltip="$gettext('Play on another device')"
          appearance="raw"
          class="ext:p-2"
          :aria-label="$gettext('Play on another device')"
          data-testid="music-player-cast"
          @click="chooseCastDevice"
        >
          <oc-icon name="cast" fill-type="line" size="small" />
        </oc-button>
        <div
          v-if="capabilities.volume === 'slider'"
          class="ext:flex ext:items-center ext:gap-1"
          data-testid="music-player-volume-area"
          @wheel.prevent="onVolumeWheel"
        >
          <oc-button
            v-oc-tooltip="muteLabel"
            appearance="raw"
            class="music-player-volume-inline ext:p-2"
            :aria-label="muteLabel"
            data-testid="music-player-mute"
            @click="toggleMute"
          >
            <oc-icon :name="volumeIcon" fill-type="line" size="small" />
          </oc-button>
          <div class="music-player-volume-inline ext:flex ext:w-24 ext:items-center">
            <oc-range
              :label="$gettext('Volume')"
              :min="0"
              :max="100"
              :model-value="Math.round(volume * 100)"
              hide-label
              data-testid="music-player-volume"
              @update:model-value="setVolume($event / 100)"
            />
          </div>
          <oc-button
            id="music-player-volume-toggle"
            v-oc-tooltip="isVolumeOpen ? '' : $gettext('Volume')"
            appearance="raw"
            class="music-player-volume-folded ext:p-2"
            :aria-label="$gettext('Volume')"
            data-testid="music-player-volume-toggle"
          >
            <oc-icon :name="volumeIcon" fill-type="line" size="small" />
          </oc-button>
          <oc-drop
            class="music-player-volume-folded ext:w-auto"
            drop-id="music-player-volume-drop"
            toggle="#music-player-volume-toggle"
            position="top"
            :offset="volumeDropOffset"
            padding-size="remove"
            popup-type="dialog"
            :is-menu="false"
            enforce-drop-on-mobile
            @show-drop="isVolumeOpen = true"
            @hide-drop="isVolumeOpen = false"
          >
            <div
              class="ext:flex ext:flex-col ext:items-center ext:gap-1 ext:px-1 ext:pt-3 ext:pb-0.5"
            >
              <div class="music-player-volume-upright">
                <oc-range
                  :label="$gettext('Volume')"
                  :min="0"
                  :max="100"
                  :model-value="Math.round(volume * 100)"
                  hide-label
                  data-testid="music-player-volume-upright"
                  @update:model-value="setVolume($event / 100)"
                />
              </div>
              <oc-button
                appearance="raw"
                class="ext:p-2"
                :aria-label="muteLabel"
                data-testid="music-player-mute-folded"
                @click="toggleMute"
              >
                <oc-icon :name="volumeIcon" fill-type="line" size="small" />
              </oc-button>
            </div>
          </oc-drop>
        </div>
        <span
          class="music-player-time ext:mx-4 ext:text-sm ext:whitespace-nowrap ext:text-role-on-surface-variant ext:tabular-nums"
          data-testid="music-player-time"
          v-text="time"
        />
        <oc-button
          v-if="canOpenWindow"
          v-oc-tooltip="windowLabel"
          appearance="raw"
          class="ext:p-2"
          :aria-label="windowLabel"
          :aria-pressed="!!playerWindow"
          :disabled="!currentTrack"
          data-testid="music-player-window-toggle"
          @click="togglePlayerWindow"
        >
          <oc-icon
            :name="playerWindow ? 'picture-in-picture-exit' : 'picture-in-picture'"
            fill-type="line"
            size="small"
          />
        </oc-button>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed, ref, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useSideBar } from '@opencloud-eu/web-pkg'
import { callNative, hasNativeMedia } from '../../app/native'
import { canOpenPlayerWindow, playerWindow, togglePlayerWindow } from '../../player/playerWindow'
import { formatDuration, usePlayer } from '../../player/usePlayer'
import { useRadioTrack } from '../../player/nowPlaying/useRadioTrack'
import CurrentCover from '../CurrentCover.vue'
import NowPlaying from './NowPlaying.vue'
import SeekBar from './SeekBar.vue'
import TransportButtons from './TransportButtons.vue'
import { usePlaylistSelection } from '../playlist/playlistSelection'

const {
  isStation,
  currentTrack,
  isShuffled,
  toggleShuffle,
  repeatMode,
  cycleRepeat,
  position,
  capabilities,
  volume,
  setVolume,
  toggleMute
} = usePlayer()

const { radioTrack, radioTrackPosition } = useRadioTrack()
const { $gettext } = useGettext()

const canCast = hasNativeMedia()
const chooseCastDevice = () => callNative('choose_cast_device').catch(console.error)

const repeatLabels = computed(() => ({
  off: $gettext('Repeat: off'),
  playlist: $gettext('Repeat: playlist'),
  track: $gettext('Repeat: track')
}))
const pressedClass =
  'ext:rounded-full ext:bg-role-tertiary-container ext:text-role-on-tertiary-container'

const scrubPosition = ref<number | null>(null)
const shownPosition = computed(() => unref(scrubPosition) ?? unref(position))
const time = computed(() => {
  const track = unref(currentTrack)
  if (!track) {
    return ''
  }
  if (!track.station) {
    return `${formatDuration(unref(shownPosition))} / ${formatDuration(track.duration)}`
  }
  const { duration } = unref(radioTrack) ?? {}
  const seconds = unref(radioTrackPosition)
  return duration && seconds !== undefined
    ? `${$gettext('Live')} · ${formatDuration(seconds)} / ${formatDuration(duration)}`
    : $gettext('Live')
})

const onVolumeWheel = ({ deltaY }: WheelEvent) =>
  setVolume(Math.round((unref(volume) - Math.sign(deltaY) * 0.05) * 100) / 100)
const muteLabel = computed(() => (unref(volume) ? $gettext('Mute') : $gettext('Unmute')))
// the hint of the button would lie on top of the slider it opens
const isVolumeOpen = ref(false)
// The fold-out opens on top of its button, so its mute button takes the place of that one and the
// slider grows out of it: the height of the button, the padding below it and the border of the drop.
const volumeDropOffset = -(32 + 2 + 1)
const volumeIcon = computed(() => {
  if (!unref(volume)) {
    return 'volume-mute'
  }
  return unref(volume) < 0.5 ? 'volume-down' : 'volume-up'
})

const canOpenWindow = canOpenPlayerWindow()
const windowLabel = computed(() =>
  unref(playerWindow) ? $gettext('Close the player window') : $gettext('Open the player window')
)

const sideBarStore = useSideBar()
const { isCurrentDetailed, selectCurrent } = usePlaylistSelection()
const detailsLabel = computed(() =>
  unref(isStation) ? $gettext('Station details') : $gettext('Current track details')
)
const showsCurrentDetails = computed(() => sideBarStore.isSideBarOpen && unref(isCurrentDetailed))

function toggleCurrentDetails() {
  if (unref(showsCurrentDetails)) {
    sideBarStore.toggleSideBar()
    return
  }
  selectCurrent()
  sideBarStore.openSideBar()
}
</script>

<style>
/* The bar arranges itself by its own width: the window tells little about it, with a navigation
   and a side bar next to it. What plays keeps its room: the volume folds away behind its button
   and the time goes.
   Plain CSS, because every extension brings utilities of the same names, and those of one that
   loads later win over a variant of ours. In pixels, as the spacing of OpenCloud Web is. */
.music-player-bar {
  container-type: inline-size;
}

.music-player-bar .music-player-controls {
  grid-template-columns: 1fr auto 1fr;
}

.music-player-details {
  transition: opacity 150ms;
}

.music-player-details:hover {
  opacity: 0.8;
}

@container (width < 840px) {
  .music-player-bar .music-player-controls {
    grid-template-columns: 1fr auto;
  }

  .music-player-bar .music-player-transport {
    order: 1;
    grid-column: span 2;
    justify-content: center;
  }
}

@container (width >= 570px) {
  .music-player-bar .music-player-volume-folded {
    display: none;
  }
}

@container (width < 570px) {
  .music-player-bar .music-player-volume-inline {
    display: none;
  }
}

@container (width < 480px) {
  .music-player-bar .music-player-time {
    display: none;
  }
}

/* a range of OpenCloud Web lies flat, so the fold-out turns one */
.music-player-volume-upright {
  position: relative;
  width: 24px;
  height: 112px;
}

.music-player-volume-upright .oc-range-wrapper {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 96px;
  transform: translate(-50%, -50%) rotate(-90deg);
}
</style>
