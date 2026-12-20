<template>
  <svg
    viewBox="-87 -100 174 177"
    fill="currentColor"
    aria-hidden="true"
    class="music-logo-watermark"
    :class="{ 'is-playing': isPlaying }"
    data-testid="music-watermark"
  >
    <polygon
      points="0,-100 86.6,-50 86.6,52 43.3,77 43.3,27 64.95,14.5 64.95,-36.5 0,-74 -64.95,-36.5 -64.95,14.5 -43.3,27 -43.3,77 -86.6,52 -86.6,-50"
    />
    <rect x="-25.5" y="0" width="11" height="40" />
    <rect x="-5.5" y="-11" width="11" height="62" />
    <rect x="14.5" y="-4" width="11" height="48" />
  </svg>
</template>

<script setup lang="ts">
import { usePlayer } from '../../player/usePlayer'

const { isPlaying } = usePlayer()
</script>

<style>
.music-logo-watermark.is-playing rect {
  transform-box: fill-box;
  transform-origin: 50% 50%;
  animation: music-logo-watermark-bars 3s ease-in-out infinite;
}

.music-logo-watermark.is-playing rect:nth-of-type(1) {
  animation-duration: 2.8s;
  animation-delay: -1.13s;
}

.music-logo-watermark.is-playing rect:nth-of-type(2) {
  animation-duration: 3.4s;
  animation-delay: -2.26s;
}

.music-logo-watermark.is-playing rect:nth-of-type(3) {
  animation-duration: 2.5s;
  animation-delay: -0.69s;
}

@keyframes music-logo-watermark-bars {
  0%,
  100% {
    transform: scaleY(0.55);
  }
  22% {
    transform: scaleY(1.15);
  }
  48% {
    transform: scaleY(0.7);
  }
  74% {
    transform: scaleY(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-logo-watermark.is-playing rect {
    animation: none;
  }
}
</style>
