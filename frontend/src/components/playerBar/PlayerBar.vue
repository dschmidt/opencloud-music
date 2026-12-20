<template>
  <footer
    class="music-player-bar ext:shrink-0 ext:border-t ext:border-role-outline-variant ext:bg-role-surface"
    aria-label="Player"
    data-testid="music-player-bar"
  >
    <div class="ext:relative ext:overflow-x-clip" data-testid="music-progress">
      <input
        v-if="currentTrack && capabilities.seek"
        type="range"
        min="0"
        :max="currentTrack.duration"
        step="1"
        :value="shownPosition"
        aria-label="Seek"
        :aria-valuetext="time"
        class="ext:peer ext:absolute ext:inset-x-0 ext:top-1/2 ext:z-10 ext:m-0 ext:h-5 ext:w-full ext:-translate-y-1/2 ext:cursor-pointer ext:opacity-0 ext:active:cursor-grabbing"
        data-testid="music-player-seek"
        @input="onScrub"
        @change="onScrubEnd"
      />
      <div
        class="music-player-progress ext:pointer-events-none ext:transition-transform ext:duration-150 ext:peer-hover:scale-150 ext:peer-focus-visible:scale-150 ext:peer-active:scale-150"
        :style="{ transformOrigin: `${shownProgress ?? 0}% 50%` }"
        data-testid="music-progress-bar"
      >
        <custom-component-target
          :extension-point="progressBarExtensionPoint"
          :component-props="{
            progress: shownProgress,
            active: !!currentTrack,
            updateInterval: isPlaying && scrubPosition === null ? CLOCK_MS : undefined
          }"
        />
      </div>
    </div>

    <div
      class="music-player-controls ext:grid ext:items-center ext:gap-x-4 ext:gap-y-1 ext:px-4 ext:py-2"
    >
      <now-playing />

      <div class="music-player-transport ext:flex ext:items-center ext:gap-1">
        <oc-button
          v-oc-tooltip="'Shuffle'"
          appearance="raw"
          class="ext:p-2"
          aria-label="Shuffle"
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
              label="Volume"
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
            v-oc-tooltip="isVolumeOpen ? '' : 'Volume'"
            appearance="raw"
            class="music-player-volume-folded ext:p-2"
            aria-label="Volume"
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
                  label="Volume"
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
        <oc-button
          v-oc-tooltip="'Current track details'"
          appearance="raw"
          class="ext:p-2"
          aria-label="Current track details"
          :aria-pressed="showsCurrentDetails"
          data-testid="music-player-details"
          @click="toggleCurrentDetails"
        >
          <oc-icon
            name="information"
            :fill-type="showsCurrentDetails ? 'fill' : 'line'"
            size="small"
          />
        </oc-button>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed, ref, unref } from 'vue'
import { CustomComponentTarget, progressBarExtensionPoint, useSideBar } from '@opencloud-eu/web-pkg'
import { canOpenPlayerWindow, playerWindow, togglePlayerWindow } from '../../player/playerWindow'
import { CLOCK_MS, formatDuration, usePlayer } from '../../player/usePlayer'
import NowPlaying from './NowPlaying.vue'
import TransportButtons from './TransportButtons.vue'
import { usePlaylistSelection } from '../playlist/playlistSelection'

const {
  currentEntry,
  currentTrack,
  isShuffled,
  toggleShuffle,
  repeatMode,
  cycleRepeat,
  progress,
  position,
  isPlaying,
  capabilities,
  volume,
  seek,
  setVolume,
  toggleMute
} = usePlayer()

const repeatLabels = {
  off: 'Repeat: off',
  playlist: 'Repeat: playlist',
  track: 'Repeat: track'
}
const pressedClass =
  'ext:rounded-full ext:bg-role-tertiary-container ext:text-role-on-tertiary-container'

// the bar only shows a progress, so the slider lies on top of it and the bar follows it. while
// the slider is used the bar grows around the point of the progress.
const scrubPosition = ref<number | null>(null)
const shownPosition = computed(() => unref(scrubPosition) ?? unref(position))
const shownProgress = computed(() => {
  const track = unref(currentTrack)
  const scrubbed = unref(scrubPosition)
  return track && scrubbed !== null ? (scrubbed / track.duration) * 100 : unref(progress)
})
const time = computed(() => {
  const track = unref(currentTrack)
  return track ? `${formatDuration(unref(shownPosition))} / ${formatDuration(track.duration)}` : ''
})

function onScrub(event: Event) {
  scrubPosition.value = Number((event.target as HTMLInputElement).value)
}

async function onScrubEnd(event: Event) {
  await seek(Number((event.target as HTMLInputElement).value))
  scrubPosition.value = null
}

const onVolumeWheel = ({ deltaY }: WheelEvent) =>
  setVolume(Math.round((unref(volume) - Math.sign(deltaY) * 0.05) * 100) / 100)
const muteLabel = computed(() => (unref(volume) ? 'Mute' : 'Unmute'))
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
  unref(playerWindow) ? 'Close the player window' : 'Open the player window'
)

const sideBarStore = useSideBar()
const { isCurrentSelected, select } = usePlaylistSelection()
const showsCurrentDetails = computed(() => sideBarStore.isSideBarOpen && unref(isCurrentSelected))

function toggleCurrentDetails() {
  const entry = unref(currentEntry)
  if (!entry || unref(showsCurrentDetails)) {
    sideBarStore.toggleSideBar()
    return
  }
  select(entry.id)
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

@media (prefers-reduced-motion: reduce) {
  .music-player-bar .music-player-progress {
    transition: none;
  }
}
</style>
