<template>
  <div
    class="ext:flex ext:h-full ext:items-start ext:justify-center ext:overflow-auto ext:p-8 ext:pt-24"
  >
    <div
      class="ext:w-full ext:max-w-xl ext:overflow-hidden ext:rounded-xl ext:border ext:border-role-outline-variant"
    >
      <h1 class="ext:m-0">
        <img :src="bannerUrl" alt="OpenCloud Music" class="ext:block ext:w-full" />
      </h1>
      <p class="ext:m-0 ext:p-6 ext:text-sm" data-testid="music-coming-soon">
        The new Music app is on its way. Until it is here,
        <router-link :to="{ name: 'music-connect' }" class="ext:underline">
          connect a player
        </router-link>
        to stream your library.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import bannerUrl from '../assets/banner.svg'
</script>
