import '@opencloud-eu/extension-sdk/tailwind.css'
import {
  defineWebApplication,
  type AppMenuItemExtension,
  type ClassicApplicationScript,
  type CustomComponentExtension,
  type Extension,
  type SearchExtension,
  progressBarExtensionPoint,
  useMessages
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { computed, markRaw, unref } from 'vue'
import { useGettext, type Language } from 'vue3-gettext'
import translations from '../l10n/translations.json'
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

type Gettext = Pick<Language, '$gettext'>

const getAppInfo = ({ $gettext }: Gettext) => ({
  name: $gettext('Music'),
  id: appId,
  icon: { src: iconUrl }
})

const meta = { authContext: 'hybrid', hasSideBar: false }

const menuItem = ({ $gettext }: Gettext, icon = { src: iconUrl }): AppMenuItemExtension => ({
  id: `app.${appId}.menuItem`,
  type: 'appMenuItem',
  label: () => $gettext('Music'),
  icon,
  priority: 50,
  path: urlJoin(appId)
})

function setupPlaceholder(gettext: Gettext): ClassicApplicationScript {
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
  return {
    appInfo: getAppInfo(gettext),
    translations,
    routes,
    extensions: computed<Extension[]>(() => [menuItem(gettext)])
  }
}

function setupPlayer(gettext: Gettext): ClassicApplicationScript {
  const { $gettext } = gettext
  const getUrl = useStreamUrl()
  const { showErrorMessage } = useMessages()
  connectEngine(() => {
    const engine = createAudioEngine({ getUrl })
    engine.onError(({ track }: EngineItem, error: Error) => {
      console.error(error)
      showErrorMessage({
        title: $gettext('"%{title}" could not be played', { title: track.title }),
        desc: error.message || $gettext('The browser cannot play this file.'),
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
          meta: { title: $gettext('Music') }
        },
        {
          name: `${appId}-connect`,
          path: 'connect',
          component: ConnectPlayer,
          meta: { title: $gettext('Connect a player') }
        }
      ]
    }
  ]

  const libraryBrowser: CustomComponentExtension = {
    id: `app.${appId}.sidebar-nav.library-browser`,
    extensionPointIds: [`app.${appId}.sidebar-nav.main`],
    type: 'customComponent',
    content: markRaw(LibraryBrowser)
  }

  const search: SearchExtension = {
    id: `app.${appId}.search`,
    extensionPointIds: ['app.search.provider'],
    type: 'search',
    searchProvider: createSearchProvider(library, gettext)
  }

  const miniPlayer: CustomComponentExtension = {
    id: `app.${appId}.mini-player`,
    extensionPointIds: ['app.runtime.snackbars'],
    type: 'customComponent',
    content: markRaw(MiniPlayer)
  }

  const { isPlaying } = usePlayer()
  const extensions = computed<Extension[]>(() => [
    menuItem(gettext, { src: unref(isPlaying) ? playingIconUrl : iconUrl }),
    libraryBrowser,
    search,
    miniPlayer
  ])

  return {
    appInfo: { ...getAppInfo(gettext), sidebarNav: { defaultWidth: 'max' } },
    translations,
    routes,
    extensions
  }
}

export default defineWebApplication({
  // the one check for what OpenCloud Web brings: the progress bar extension point came last, an
  // older Web hands over undefined for it
  setup: () => {
    const gettext = useGettext()
    return progressBarExtensionPoint ? setupPlayer(gettext) : setupPlaceholder(gettext)
  }
})
