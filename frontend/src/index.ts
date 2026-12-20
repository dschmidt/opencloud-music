import '@opencloud-eu/extension-sdk/tailwind.css'
import {
  defineWebApplication,
  type AppMenuItemExtension,
  type ApplicationInformation,
  type CustomComponentExtension,
  type Extension,
  useMessages
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { computed, markRaw, unref } from 'vue'
import iconUrl from './assets/icon.svg'
import playingIconUrl from './assets/icon-playing.svg'
import App from './App.vue'
import LibraryBrowser from './components/browser/LibraryBrowser.vue'
import { useLibrary } from './library/useLibrary'
import { createAudioEngine } from './player/audioEngine'
import type { EngineItem } from './player/engine'
import { connectMediaSession } from './player/mediaSession'
import { useStreamUrl } from './player/streamUrl'
import { connectEngine, usePlayer } from './player/usePlayer'
import { progressBarExtensionPoint } from './progressBar'
import ConnectPlayer from './views/ConnectPlayer.vue'
import CurrentPlaylist from './views/CurrentPlaylist.vue'

const appId = 'music'

const appInfo = {
  name: 'Music',
  id: appId,
  icon: { src: iconUrl }
} satisfies ApplicationInformation

const meta = { authContext: 'hybrid', hasSideBar: false }

const menuItem = (icon = appInfo.icon): AppMenuItemExtension => ({
  id: `app.${appInfo.id}.menuItem`,
  type: 'appMenuItem',
  label: () => appInfo.name,
  icon,
  priority: 50,
  path: urlJoin(appInfo.id)
})

function setupPlaceholder() {
  const routes = [
    {
      name: `${appId}-index`,
      path: '/',
      alias: '/connect',
      component: ConnectPlayer,
      props: { placeholder: true },
      meta
    }
  ]
  return { appInfo, routes, extensions: computed<Extension[]>(() => [menuItem()]) }
}

function setupPlayer() {
  const getUrl = useStreamUrl()
  const { showErrorMessage } = useMessages()
  connectEngine(() => {
    const engine = createAudioEngine({ getUrl })
    engine.onError(({ track }: EngineItem, error: Error) => {
      console.error(error)
      showErrorMessage({
        title: `"${track.title}" could not be played`,
        desc: error.message,
        errors: [error]
      })
    })
    return engine
  })
  const library = useLibrary()
  connectMediaSession({ getCoverUrl: (coverArt) => library.getCoverUrl(coverArt, 512) })

  const routes = [
    {
      path: '/',
      component: App,
      meta: { authContext: 'hybrid' },
      children: [
        {
          name: `${appId}-index`,
          path: '',
          component: CurrentPlaylist,
          meta: { title: 'Music' }
        },
        {
          name: `${appId}-connect`,
          path: 'connect',
          component: ConnectPlayer,
          meta: { title: 'Connect a player' }
        }
      ]
    }
  ]

  const libraryBrowser: CustomComponentExtension = {
    id: `app.${appInfo.id}.sidebar-nav.library-browser`,
    extensionPointIds: [`app.${appInfo.id}.sidebar-nav.main`],
    type: 'customComponent',
    content: markRaw(LibraryBrowser)
  }

  const { isPlaying } = usePlayer()
  const extensions = computed<Extension[]>(() => [
    menuItem(unref(isPlaying) ? { src: playingIconUrl } : appInfo.icon),
    libraryBrowser
  ])

  // opencloud-eu/web#4896, older Web ignores it
  const playerAppInfo = { ...appInfo, sidebarNav: { defaultWidth: 'max' as const } }
  return { appInfo: playerAppInfo, routes, extensions }
}

export default defineWebApplication({
  setup: () => (progressBarExtensionPoint ? setupPlayer() : setupPlaceholder())
})
