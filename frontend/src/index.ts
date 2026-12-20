import '@opencloud-eu/extension-sdk/tailwind.css'
import {
  defineWebApplication,
  type AppMenuItemExtension,
  type ClassicApplicationScript,
  type ApplicationInformation,
  type CustomComponentExtension,
  type Extension,
  type SearchExtension,
  progressBarExtensionPoint,
  useMessages
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { computed, markRaw, unref } from 'vue'
import iconUrl from './assets/icon.svg'
import playingIconUrl from './assets/icon-playing.svg'
import App from './App.vue'
import { appId } from './appId'
import LibraryBrowser from './components/browser/LibraryBrowser.vue'
import MiniPlayer from './components/miniPlayer/MiniPlayer.vue'
import { useLibrary } from './library/useLibrary'
import { createSearchProvider } from './search/searchProvider'
import { createAudioEngine } from './player/audioEngine'
import type { EngineItem } from './player/engine'
import { connectMediaSession } from './player/mediaSession'
import { useStreamUrl } from './player/streamUrl'
import { connectEngine, usePlayer } from './player/usePlayer'
import ConnectPlayer from './views/ConnectPlayer.vue'
import CurrentPlaylist from './components/playlist/CurrentPlaylist.vue'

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

function setupPlaceholder(): ClassicApplicationScript {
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

function setupPlayer(): ClassicApplicationScript {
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

  const search: SearchExtension = {
    id: `app.${appInfo.id}.search`,
    extensionPointIds: ['app.search.provider'],
    type: 'search',
    searchProvider: createSearchProvider(library)
  }

  const miniPlayer: CustomComponentExtension = {
    id: `app.${appInfo.id}.mini-player`,
    extensionPointIds: ['app.runtime.snackbars'],
    type: 'customComponent',
    content: markRaw(MiniPlayer)
  }

  const { isPlaying } = usePlayer()
  const extensions = computed<Extension[]>(() => [
    menuItem(unref(isPlaying) ? { src: playingIconUrl } : appInfo.icon),
    libraryBrowser,
    search,
    miniPlayer
  ])

  return { appInfo: { ...appInfo, sidebarNav: { defaultWidth: 'max' } }, routes, extensions }
}

export default defineWebApplication({
  // the one check for what OpenCloud Web brings: the progress bar extension point came last, an
  // older Web hands over undefined for it
  setup: () => (progressBarExtensionPoint ? setupPlayer() : setupPlaceholder())
})
