import { describe, expect, it, vi } from 'vitest'
import type { AppMenuItemExtension } from '@opencloud-eu/web-pkg'
import { createApp, unref } from 'vue'
import translations from '../../l10n/translations.json'
import { gettext } from './fixtures/gettext'

vi.mock('../../src/player/streamUrl', () => ({
  useStreamUrl: () => vi.fn(),
  useCastMedia: () => vi.fn()
}))
vi.mock('../../src/player/radioPage', () => ({ useRadioPage: () => vi.fn() }))
vi.mock('../../src/player/mediaSession', () => ({ connectMediaSession: vi.fn() }))
vi.mock('../../src/library/radioUpdates', () => ({ connectRadioUpdates: vi.fn() }))
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => ({}) }))
vi.mock('@opencloud-eu/web-pkg', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessages: () => ({ showErrorMessage: vi.fn() }),
  useExtensionRegistry: () => ({ requestExtensions: (): unknown[] => [] })
}))

const setup = async () => {
  const { default: app } = await import('../../src/index')
  const { default: App } = await import('../../src/App.vue')
  const { default: ConnectPlayer } = await import('../../src/views/ConnectPlayer.vue')
  const { default: CurrentPlaylist } =
    await import('../../src/components/playlist/CurrentPlaylist.vue')
  const script = createApp({})
    .use(gettext)
    .runWithContext(() => app.setup({ applicationConfig: {} }))
  return { ...script, App, ConnectPlayer, CurrentPlaylist }
}

describe('the app', () => {
  it('plays, with the connect page beside it', async () => {
    const { routes, extensions, App, ConnectPlayer, CurrentPlaylist } = await setup()

    expect(routes).toEqual([
      expect.objectContaining({
        path: '/',
        component: App,
        children: [
          expect.objectContaining({ path: '', component: CurrentPlaylist }),
          expect.objectContaining({ path: 'connect', component: ConnectPlayer })
        ]
      })
    ])
    expect(unref(extensions).map(({ id }) => id)).toEqual([
      'app.music.menuItem',
      'app.music.sidebar-nav.library-browser',
      'app.music.search',
      'app.music.mini-player'
    ])
  })

  it('brings its translations and names itself in the language of the user', async () => {
    const { extensions, translations: brought } = await setup()
    const [menuItem] = unref(extensions) as AppMenuItemExtension[]

    expect(brought).toEqual(translations)
    expect(menuItem.label()).toBe('Music')
    gettext.current = 'de'
    expect(menuItem.label()).toBe('Musik')
  })
})
