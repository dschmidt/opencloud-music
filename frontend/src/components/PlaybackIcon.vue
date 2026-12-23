<template>
  <oc-icon
    :name="isPlaying ? 'volume-up' : 'pause'"
    size="small"
    :class="{ 'music-sound-waves': isSounding }"
  />
</template>

<script setup lang="ts">
import { usePlayer } from '../player/usePlayer'

const { isPlaying, isSounding } = usePlayer()
</script>

<style>
@property --music-sound-reach {
  syntax: '<percentage>';
  inherits: false;
  initial-value: 50%;
}

/* The waves of the icon are rings around its center, the speaker is its left half. */
.music-sound-waves {
  mask-image:
    linear-gradient(to right, black 50%, transparent 50%),
    radial-gradient(
      ellipse var(--music-sound-reach) var(--music-sound-reach) at center,
      black 85%,
      transparent
    );
  animation: music-sound-waves 1.6s ease-out infinite;
}

@keyframes music-sound-waves {
  from {
    --music-sound-reach: 16%;
  }
  70%,
  to {
    --music-sound-reach: 60%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-sound-waves {
    mask-image: none;
    animation: none;
  }
}
</style>
