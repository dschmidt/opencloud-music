<template>
  <div
    class="ext:flex ext:h-full ext:items-start ext:justify-center ext:overflow-auto ext:p-8 ext:pt-24"
  >
    <div
      class="ext:w-full ext:max-w-xl ext:overflow-hidden ext:rounded-xl ext:border ext:border-role-outline-variant"
    >
      <h1 class="ext:m-0" data-testid="music-title">
        <img :src="bannerUrl" alt="OpenCloud Music" class="ext:block ext:w-full" />
      </h1>

      <div class="ext:space-y-4 ext:p-6 ext:text-sm">
        <p
          v-if="placeholder"
          class="ext:rounded-lg ext:bg-role-secondary-container ext:px-4 ext:py-3 ext:text-role-on-secondary-container"
          data-testid="music-placeholder"
        >
          {{
            $gettext(
              'This is the old Music App placeholder. The full app will become available when you update to OpenCloud 9.4 or newer.'
            )
          }}
        </p>
        <p>
          <span v-text="hint[0]" />
          <router-link :to="appTokens" class="ext:underline">{{
            $gettext('app token')
          }}</router-link>
          <span v-text="hint[1]" />
        </p>

        <p
          class="ext:rounded-lg ext:bg-role-surface-container ext:px-4 ext:py-3"
          data-testid="music-status"
        >
          <template v-if="loading">{{ $gettext('Checking backend connection…') }}</template>
          <template v-else-if="error">
            <span class="ext:text-role-error" v-text="$gettext('Backend unreachable:')" />
            {{ error }}
          </template>
          <template v-else-if="username">
            <span v-text="connected[0]" />
            <strong v-text="username" />
            <span v-text="connected[1]" />
          </template>
        </p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useClientService } from '@opencloud-eu/web-pkg'
import bannerUrl from '../assets/banner.svg'

const { placeholder = false } = defineProps<{ placeholder?: boolean }>()

const { $gettext } = useGettext()
const { httpAuthenticated } = useClientService()

const appTokens = {
  name: 'account-extension',
  query: { 'extension-id': 'com.github.opencloud-eu.web.runtime.preferences-panels.app-tokens' }
}

// The text around an element is one message, so a translation can put the element anywhere.
const hint = computed(() =>
  $gettext(
    "The Subsonic-compatible endpoint is active. Configure a Subsonic client with this server's URL and an OpenCloud %{appToken} to start streaming your library."
  ).split('%{appToken}')
)
const connected = computed(() =>
  $gettext('Connected to music backend as %{username}').split('%{username}')
)

const loading = ref(true)
const error = ref<string | null>(null)
const username = ref<string | null>(null)

// Single round-trip check that the music backend is reachable behind
// the OpenCloud proxy and that the Bearer token we hold passes through
// to Graph. `tokenInfo` echoes back the username the token resolves
// to; we surface it so the user immediately sees whose library is
// being served.
interface TokenInfoResponse {
  'subsonic-response'?: {
    status?: string
    tokenInfo?: { username?: string }
    error?: { message?: string }
  }
}

onMounted(async () => {
  try {
    const { data } = await httpAuthenticated.get<TokenInfoResponse>(
      '/api/music/rest/tokenInfo?f=json'
    )
    const resp = data['subsonic-response']
    if (resp?.status === 'ok' && resp.tokenInfo?.username) {
      username.value = resp.tokenInfo.username
    } else {
      error.value = resp?.error?.message ?? $gettext('unexpected response shape')
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
})
</script>
