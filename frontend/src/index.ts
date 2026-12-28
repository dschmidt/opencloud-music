import '@opencloud-eu/extension-sdk/tailwind.css'
import {
  defineWebApplication,
  type AppMenuItemExtension,
  type ClassicApplicationScript,
  type CustomComponentExtension,
  type Extension,
  type SearchExtension,
  useMessages
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import { computed, markRaw, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import translations from '../l10n/translations.json'
import iconUrl from './assets/icon.svg'
import playingIconUrl from './assets/icon-playing.svg'
import App from './App.vue'
import { appId } from './appId'
import LibraryBrowser from './components/browser/LibraryBrowser.vue'
import { useStations } from './components/browser/useStations'
import MiniPlayer from './components/miniPlayer/MiniPlayer.vue'
import { connectRadioUpdates } from './library/radioUpdates'
import type { Track } from './library/types'
import { useLibrary } from './library/useLibrary'
import { createSearchProvider } from './search/searchProvider'
import { createAudioEngine } from './player/audioEngine'
import { addToGraph } from './player/audioGraph'
import type { EngineItem } from './player/engine'
import { connectMediaSession } from './player/mediaSession'
import { connectRadioTrack } from './player/nowPlaying/useRadioTrack'
import { useRadioPage } from './player/radioPage'
import { useStreamUrl } from './player/streamUrl'
import { connectEngine, usePlayer } from './player/usePlayer'
import ConnectPlayer from './views/ConnectPlayer.vue'
import CurrentPlaylist from './components/playlist/CurrentPlaylist.vue'

function setup(): ClassicApplicationScript {
  const gettext = useGettext()
  const { $gettext } = gettext
  const getUrl = useStreamUrl()
  const { showErrorMessage } = useMessages()
  const library = useLibrary()
  const getCoverUrl = (coverArt: string) => library.getCoverUrl(coverArt, 512)
  connectMediaSession({ getCoverUrl })
  // the browser asks the page that plays about the media, for a station that is the one in the frame
  const getRadioPage = useRadioPage()
  let stationPage: Window | undefined
  const createStationAudio = async (cors: boolean) => {
    const page = await getRadioPage()
    if (page !== window && page !== stationPage) {
      stationPage = page
      connectMediaSession({ session: page.navigator.mediaSession, getCoverUrl })
    }
    const audio = page.document.createElement('audio')
    if (cors) {
      audio.crossOrigin = 'anonymous'
      addToGraph(audio)
    }
    return audio
  }
  connectRadioTrack(async () => {
    const page = await getRadioPage()
    return {
      request: (input, init) =>
        page.fetch(input, {
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          ...init
        }),
      openEvents: (url) => new page.EventSource(url)
    }
  })
  const { stations, load, reloadCover } = useStations()
  connectRadioUpdates({
    hasStations: () => !!unref(stations),
    isOpenCloudServer: library.isOpenCloudServer,
    onStations: load,
    onFile: reloadCover
  })
  const createAudio = () => {
    const audio = new Audio()
    audio.crossOrigin = 'anonymous'
    addToGraph(audio)
    return audio
  }
  const getFailure = ({ station }: Track) => {
    if (!station) {
      return $gettext('The browser cannot play this file.')
    }
    return station.streamUrl.startsWith('https:')
      ? $gettext('The station cannot be reached, or the browser cannot play it.')
      : $gettext(
          'Browsers only play stations over https, and this one does not seem to offer that.'
        )
  }
  connectEngine(() => {
    const engine = createAudioEngine({ getUrl, createAudio, createStationAudio })
    engine.onError(({ track }: EngineItem, error: Error) => {
      console.error(error)
      showErrorMessage({
        title: $gettext('"%{title}" could not be played', { title: track.title }),
        desc: track.station ? getFailure(track) : error.message || getFailure(track),
        errors: [error]
      })
    })
    return engine
  })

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
  const menuItem = computed<AppMenuItemExtension>(() => ({
    id: `app.${appId}.menuItem`,
    type: 'appMenuItem',
    label: () => $gettext('Music'),
    icon: { src: unref(isPlaying) ? playingIconUrl : iconUrl },
    priority: 50,
    path: urlJoin(appId)
  }))
  const extensions = computed<Extension[]>(() => [
    unref(menuItem),
    libraryBrowser,
    search,
    miniPlayer
  ])

  return {
    appInfo: {
      name: $gettext('Music'),
      id: appId,
      icon: { src: iconUrl },
      sidebarNav: { defaultWidth: 'max' }
    },
    translations,
    routes,
    extensions
  }
}

export default defineWebApplication({ setup })
