import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, unref } from 'vue'
import { createLibrary } from '../../src/library/library'
import { createFakeEngine } from './fixtures/fakeEngine'
import { createFakeService, getAlbumTracks } from './fixtures/library'
import { createFakeWindow } from './fixtures/playerWindow'
import { ContextActionMenu, OcDrop } from './fixtures/table'

const activeApp = ref('files')
const progressBarExtensionPoint = { id: 'app.runtime.global-progress-bar' }
const CustomComponentTarget = defineComponent({
  name: 'CustomComponentTarget',
  props: { extensionPoint: Object, componentProps: Object },
  render: () => h('div')
})

const library = createLibrary(createFakeService().http)

// the mini player with the last track of an album, waiting at its start
const mountMiniPlayer = async ({ hasTrack = true } = {}) => {
  vi.resetModules()
  vi.doMock('@opencloud-eu/web-pkg', () => ({
    progressBarExtensionPoint,
    CustomComponentTarget,
    useActiveApp: () => activeApp,
    ContextActionMenu
  }))
  vi.doMock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))
  const { connectEngine, usePlayer } = await import('../../src/player/usePlayer')
  connectEngine(createFakeEngine)
  if (hasTrack) {
    const { append, togglePlay, seek } = usePlayer()
    await append((await getAlbumTracks('al-british-steel')).slice(-1))
    await togglePlay()
    await seek(0)
  }

  const { default: MiniPlayer } = await import('../../src/components/miniPlayer/MiniPlayer.vue')
  return mount(MiniPlayer, {
    global: {
      components: { OcDrop },
      stubs: {
        OcButton: {
          props: ['to'],
          template: '<button :data-route="to?.name"><slot /></button>'
        },
        OcIcon: true
      },
      directives: { OcTooltip: {} }
    }
  })
}

const findMiniPlayer = (wrapper: Awaited<ReturnType<typeof mountMiniPlayer>>) =>
  wrapper.find('[data-testid="music-mini-player"]')

describe('MiniPlayer', () => {
  beforeEach(() => {
    localStorage.clear()
    activeApp.value = 'files'
    URL.createObjectURL = vi.fn(() => 'blob:cover')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the current track in another app and toggles between play and pause', async () => {
    const wrapper = await mountMiniPlayer()
    expect(wrapper.find('[data-testid="music-player-title"]').text()).toBe('Breaking the Law')
    const toggle = wrapper.find('[data-testid="music-player-toggle"]')
    expect(toggle.attributes('aria-label')).toBe('Play')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-label')).toBe('Pause')
  })

  it('stays away in the Music app', async () => {
    activeApp.value = 'music'
    const wrapper = await mountMiniPlayer()
    expect(findMiniPlayer(wrapper).exists()).toBe(false)
  })

  it('stays away without a current track', async () => {
    const wrapper = await mountMiniPlayer({ hasTrack: false })
    expect(findMiniPlayer(wrapper).exists()).toBe(false)
  })

  it('leads back to the playlist', async () => {
    const wrapper = await mountMiniPlayer()
    const open = wrapper.find('[data-testid="music-mini-player-open"]')
    expect(open.attributes('data-route')).toBe('music-index')
  })

  it('collapses to the cover and expands again', async () => {
    const wrapper = await mountMiniPlayer()
    await flushPromises()
    await wrapper.find('[data-testid="music-mini-player-collapse"]').trigger('click')
    expect(wrapper.find('[data-testid="music-player-title"]').exists()).toBe(false)
    const expand = wrapper.find('[data-testid="music-mini-player-expand"]')
    expect(expand.find('img').attributes('src')).toBe('blob:cover')

    await expand.trigger('click')
    expect(wrapper.find('[data-testid="music-player-title"]').exists()).toBe(true)
  })

  it('stays collapsed while the user visits the Music app', async () => {
    const wrapper = await mountMiniPlayer()
    await wrapper.find('[data-testid="music-mini-player-collapse"]').trigger('click')
    activeApp.value = 'music'
    await nextTick()
    expect(findMiniPlayer(wrapper).exists()).toBe(false)

    activeApp.value = 'files'
    await nextTick()
    expect(wrapper.find('[data-testid="music-mini-player-expand"]').exists()).toBe(true)
  })

  it('opens the player window where the browser has one to offer', async () => {
    const requestWindow = vi.fn(async () => createFakeWindow())
    vi.stubGlobal('documentPictureInPicture', { requestWindow })
    const wrapper = await mountMiniPlayer()
    await wrapper.find('[data-testid="music-mini-player-window"]').trigger('click')
    expect(requestWindow).toHaveBeenCalled()
  })

  it('moves into the player window and leaves the notification area', async () => {
    const wrapper = await mountMiniPlayer()
    const { playerWindow } = await import('../../src/player/playerWindow')
    const opened = createFakeWindow()
    playerWindow.value = opened
    await nextTick()

    expect(findMiniPlayer(wrapper).exists()).toBe(false)
    const title = opened.document.body.querySelector(
      '[data-testid="music-player-window"] [data-testid="music-player-title"]'
    )
    expect(title?.textContent).toBe('Breaking the Law')
  })

  it('closes the player window when nothing is left to play', async () => {
    await mountMiniPlayer()
    const { playerWindow } = await import('../../src/player/playerWindow')
    const { usePlayer } = await import('../../src/player/usePlayer')
    const opened = createFakeWindow()
    playerWindow.value = opened

    await usePlayer().stop()
    await usePlayer().clear()
    await nextTick()
    expect(opened.close).toHaveBeenCalled()
  })

  it('hands the progress to the progress bar the user picked', async () => {
    const wrapper = await mountMiniPlayer()
    const { usePlayer } = await import('../../src/player/usePlayer')
    await usePlayer().seek(31)
    const target = wrapper.findComponent(CustomComponentTarget)
    expect(target.props('extensionPoint')).toEqual(progressBarExtensionPoint)
    expect(target.props('componentProps')).toEqual({
      progress: 20,
      active: true,
      updateInterval: 0
    })
  })

  it('seeks with the slider on top of the progress bar', async () => {
    const wrapper = await mountMiniPlayer()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const slider = wrapper.find<HTMLInputElement>('[data-testid="music-player-seek"]')

    slider.element.value = '62'
    await slider.trigger('input')
    expect(wrapper.findComponent(CustomComponentTarget).props('componentProps')).toEqual({
      progress: 40,
      active: true
    })
    await slider.trigger('change')
    expect(unref(usePlayer().position)).toBe(62)
  })
})
