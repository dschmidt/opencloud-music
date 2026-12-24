<template>
  <div class="ext:flex ext:size-full ext:items-center ext:justify-center ext:p-4">
    <form
      class="ext:flex ext:w-full ext:max-w-sm ext:flex-col ext:gap-4"
      data-testid="music-sign-in"
      @submit.prevent="signIn"
    >
      <h2
        class="ext:m-0 ext:text-xl ext:font-semibold"
        v-text="$gettext('Sign in to a music server')"
      />
      <div class="ext:flex ext:items-end ext:gap-2">
        <oc-text-input
          id="music-sign-in-server"
          v-model="serverUrl"
          class="ext:grow"
          :label="$gettext('Server')"
          type="url"
          required
          data-testid="music-sign-in-server"
        />
        <oc-icon
          v-if="found"
          name="checkbox-circle"
          class="music-sign-in-found ext:mb-2"
          :accessible-label="$gettext('Server found')"
          data-testid="music-sign-in-found"
        />
      </div>
      <p
        class="ext:-mt-2 ext:mb-0 ext:flex ext:items-center ext:gap-2 ext:text-sm ext:text-role-on-surface-variant"
        aria-live="polite"
        data-testid="music-sign-in-detected"
      >
        <span v-text="detectedText" />
        <span
          v-if="found"
          class="ext:rounded-sm ext:border ext:border-role-outline-variant ext:px-1"
          data-testid="music-sign-in-protocol"
          v-text="protocolNames[found.protocol]"
        />
      </p>
      <oc-text-input
        id="music-sign-in-username"
        v-model="username"
        :label="$gettext('Username')"
        autocomplete="username"
        required
        data-testid="music-sign-in-username"
      />
      <oc-text-input
        id="music-sign-in-password"
        v-model="password"
        :label="passwordLabel"
        type="password"
        autocomplete="current-password"
        required
        data-testid="music-sign-in-password"
      />
      <p
        v-if="failure"
        class="ext:m-0 ext:text-sm ext:text-role-error"
        role="alert"
        data-testid="music-sign-in-failure"
        v-text="failure"
      />
      <oc-button
        submit="submit"
        appearance="filled"
        :disabled="!canSignIn || isSigningIn"
        data-testid="music-sign-in-submit"
      >
        {{ $gettext('Sign in') }}
      </oc-button>
      <oc-button
        v-if="hasOpenCloudApp"
        appearance="outline"
        :disabled="isSigningIn"
        data-testid="music-sign-in-opencloud-app"
        @click="signInWithApp"
      >
        {{ $gettext('Sign in with the OpenCloud app') }}
      </oc-button>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, unref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { signInWithOpenCloudApp } from '../app/account'
import { hasNativeMedia } from '../app/native'
import { createSubsonic } from '../library/subsonic'
import { getStandaloneConfig } from './config'
import { detectServer, type DetectedServer, type Protocol } from './detectServer'
import { session, type Session } from './session'
import { createSessionHttp } from './sessionHttp'

const DETECT_DELAY_MS = 400

const { $gettext } = useGettext()

const serverUrl = ref(getStandaloneConfig()?.serverUrl ?? '')
const username = ref('')
const password = ref('')
const detected = ref<DetectedServer>()
const failure = ref('')
const isSigningIn = ref(false)

watch(
  serverUrl,
  (url, _, onCleanup) => {
    detected.value = undefined
    let isOutdated = false
    const timer = setTimeout(async () => {
      const found = await detectServer(url)
      if (!isOutdated) {
        detected.value = found
      }
    }, DETECT_DELAY_MS)
    onCleanup(() => {
      isOutdated = true
      clearTimeout(timer)
    })
  },
  { immediate: true }
)

const found = computed(() => {
  const server = unref(detected)
  return server?.kind === 'found' ? server : undefined
})

const protocolNames: Record<Protocol, string> = { subsonic: 'Subsonic', opencloud: 'OpenCloud' }

const detectedText = computed(() => {
  const server = unref(found)
  if (server) {
    return [server.name, server.version].filter(Boolean).join(' ')
  }
  return unref(detected)
    ? $gettext('No music server found at this address.')
    : $gettext('Looking for a music server…')
})

const passwordLabel = computed(() =>
  unref(found)?.asksForAppToken ? $gettext('App token') : $gettext('Password')
)

const canSignIn = computed(() => !!unref(found))

const hasOpenCloudApp = hasNativeMedia()

async function tryToSignIn(getCandidate: () => Promise<Session>) {
  failure.value = ''
  isSigningIn.value = true
  try {
    const candidate = await getCandidate()
    await createSubsonic(createSessionHttp(() => candidate)).ping()
    session.value = candidate
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    isSigningIn.value = false
  }
}

function signIn() {
  const server = unref(found)
  if (!server) {
    return
  }
  return tryToSignIn(() =>
    Promise.resolve({
      serverUrl: unref(serverUrl),
      protocol: server.protocol,
      apiUrl: server.apiUrl,
      username: unref(username),
      password: unref(password)
    })
  )
}

const signInWithApp = () => tryToSignIn(signInWithOpenCloudApp)
</script>

<style>
.music-sign-in-found {
  color: #2e7d32;
}
</style>
