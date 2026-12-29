import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, reactive, unref } from 'vue'
import { createLibrary } from '../../src/library/library'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, createFakeService, getAlbumTracks } from './fixtures/library'
import { createFakeWindow } from './fixtures/playerWindow'
import { ContextActionMenu, OcDrop } from './fixtures/table'

const sideBar = reactive({
  isSideBarOpen: false,
  toggleSideBar: vi.fn(() => (sideBar.isSideBarOpen = !sideBar.isSideBarOpen)),
  openSideBar: vi.fn(() => (sideBar.isSideBarOpen = true))
})
const progressBarExtensionPoint = { id: 'app.runtime.global-progress-bar' }
const CustomComponentTarget = defineComponent({
  name: 'CustomComponentTarget',
  props: { extensionPoint: Object, componentProps: Object },
  render: () => h('div')
})

const library = createLibrary(createFakeService().http)

// what the cast app registers at the extension point of its button
let castButtons: { id: string; content: object }[] = []

// the player bar with the last track of an album, waiting at its start
const mountPlayerBar = async (
  albumId = 'al-british-steel',
  engineOptions?: Parameters<typeof createFakeEngine>[0]
) => {
  vi.resetModules()
  vi.doMock('@opencloud-eu/web-pkg', () => ({
    progressBarExtensionPoint,
    CustomComponentTarget,
    useSideBar: () => sideBar,
    useExtensionRegistry: () => ({ requestExtensions: () => castButtons }),
    ContextActionMenu
  }))
  vi.doMock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))
  const { connectEngine, usePlayer } = await import('../../src/player/usePlayer')
  connectEngine(() => createFakeEngine(engineOptions))
  const { append, togglePlay, seek } = usePlayer()
  await append((await getAlbumTracks(albumId)).slice(-1))
  await togglePlay()
  await seek(0)

  const { default: PlayerBar } = await import('../../src/components/playerBar/PlayerBar.vue')
  return mount(PlayerBar, {
    global: {
      components: { OcDrop },
      stubs: {
        OcButton: { template: '<button><slot /></button>' },
        OcIcon: { props: ['name'], template: '<i :data-icon="name" />' },
        OcRange: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: `<input type="range" :value="modelValue" @input="$emit('update:modelValue', Number($event.target.value))" />`
        }
      },
      directives: { OcTooltip: {} }
    }
  })
}

describe('PlayerBar', () => {
  beforeEach(() => {
    localStorage.clear()
    sideBar.isSideBarOpen = false
    URL.createObjectURL = vi.fn(() => 'blob:cover')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('hands the progress to the progress bar the user picked', async () => {
    vi.useFakeTimers()
    const wrapper = await mountPlayerBar()
    const target = wrapper.findComponent(CustomComponentTarget)
    expect(target.props('extensionPoint')).toEqual(progressBarExtensionPoint)
    expect(target.props('componentProps')).toEqual({
      progress: 0,
      active: true,
      updateInterval: 0
    })

    await wrapper.find('[data-testid="music-player-toggle"]').trigger('click')
    vi.advanceTimersByTime(31_000)
    await nextTick()
    expect(target.props('componentProps')).toEqual({
      progress: (31.25 / 155) * 100,
      active: true,
      updateInterval: 250
    })
    expect(wrapper.find('[data-testid="music-player-time"]').text()).toBe('0:31 / 2:35')

    await wrapper.find('[data-testid="music-player-toggle"]').trigger('click')
    expect(target.props('componentProps')).toMatchObject({ progress: 20, updateInterval: 0 })
  })

  it('moves the progress bar along while scrubbing and seeks when done', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const target = wrapper.findComponent(CustomComponentTarget)
    const slider = wrapper.find<HTMLInputElement>('[data-testid="music-player-seek"]')

    slider.element.value = '62'
    await slider.trigger('input')
    expect(target.props('componentProps')).toEqual({ progress: 40, active: true })
    expect(wrapper.find('[data-testid="music-player-time"]').text()).toBe('1:02 / 2:35')
    const bar = wrapper.find<HTMLElement>('[data-testid="music-progress-bar"]')
    expect(bar.element.style.transformOrigin).toBe('40% 50%')
    expect(unref(usePlayer().position)).toBe(0)

    await slider.trigger('change')
    expect(unref(usePlayer().position)).toBe(62)
    expect(target.props('componentProps')).toEqual({
      progress: 40,
      active: true,
      updateInterval: 0
    })
  })

  it('shows the current track and toggles between play and pause', async () => {
    const wrapper = await mountPlayerBar()
    expect(wrapper.find('[data-testid="music-player-title"]').text()).toBe('Breaking the Law')
    const toggle = wrapper.find('[data-testid="music-player-toggle"]')
    expect(toggle.attributes('aria-label')).toBe('Play')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-label')).toBe('Pause')
  })

  it('shows the cover of the current track', async () => {
    const wrapper = await mountPlayerBar()
    await flushPromises()
    const cover = wrapper.find('[data-testid="music-player-cover"]')
    expect(cover.attributes('src')).toBe('blob:cover')
  })

  it('shows a placeholder for a track without a cover', async () => {
    const wrapper = await mountPlayerBar('al-ace-of-spades')
    await flushPromises()
    const cover = wrapper.find('[data-testid="music-player-cover"]')
    expect(cover.element.tagName).toBe('SPAN')
  })

  it('sets the volume with its slider', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const slider = wrapper.find<HTMLInputElement>('[data-testid="music-player-volume"]')
    expect(slider.element.value).toBe('100')

    await slider.setValue('40')
    expect(unref(usePlayer().volume)).toBe(0.4)
    expect(slider.element.value).toBe('40')
  })

  it('follows the wheel of the mouse over the volume', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const area = wrapper.find('[data-testid="music-player-volume-area"]')
    await area.trigger('wheel', { deltaY: 120 })
    await area.trigger('wheel', { deltaY: 120 })
    expect(unref(usePlayer().volume)).toBe(0.9)

    await area.trigger('wheel', { deltaY: -120 })
    expect(unref(usePlayer().volume)).toBe(0.95)

    await area.trigger('wheel', { deltaY: -120 })
    await area.trigger('wheel', { deltaY: -120 })
    expect(unref(usePlayer().volume)).toBe(1)
  })

  it('shuffles with its button and tells so', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const { isShuffled } = usePlayer()
    const button = wrapper.find('[aria-label="Shuffle"]')
    expect(button.attributes('aria-pressed')).toBe('false')

    await button.trigger('click')
    expect(unref(isShuffled)).toBe(true)
    expect(button.attributes('aria-pressed')).toBe('true')

    await button.trigger('click')
    expect(unref(isShuffled)).toBe(false)
  })

  it('tells how it repeats and goes through the ways to do so', async () => {
    const wrapper = await mountPlayerBar()
    const repeat = wrapper.find('[data-testid="music-player-repeat"]')
    expect(repeat.attributes()).toMatchObject({
      'aria-label': 'Repeat: off',
      'aria-pressed': 'false'
    })

    await repeat.trigger('click')
    expect(repeat.attributes()).toMatchObject({
      'aria-label': 'Repeat: playlist',
      'aria-pressed': 'true'
    })
    expect(repeat.find('i').attributes('data-icon')).toBe('repeat')

    await repeat.trigger('click')
    expect(repeat.attributes('aria-label')).toBe('Repeat: track')
    expect(repeat.find('i').attributes('data-icon')).toBe('repeat-one')

    await repeat.trigger('click')
    expect(repeat.attributes('aria-label')).toBe('Repeat: off')
  })

  it('goes silent with its button and comes back', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    await usePlayer().setVolume(0.4)
    const mute = wrapper.find('[data-testid="music-player-mute"]')
    expect(mute.attributes('aria-label')).toBe('Mute')
    expect(mute.find('i').attributes('data-icon')).toBe('volume-down')

    await mute.trigger('click')
    expect(unref(usePlayer().volume)).toBe(0)
    expect(mute.attributes('aria-label')).toBe('Unmute')
    expect(mute.find('i').attributes('data-icon')).toBe('volume-mute')

    await mute.trigger('click')
    expect(unref(usePlayer().volume)).toBe(0.4)
  })

  it('has the volume behind a button as well, for a bar without room for the slider', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlayer } = await import('../../src/player/usePlayer')
    const toggle = wrapper.find('[data-testid="music-player-volume-toggle"]')
    expect(wrapper.find('#music-player-volume-drop').exists()).toBe(false)

    await toggle.trigger('click')
    const slider = wrapper.find<HTMLInputElement>('[data-testid="music-player-volume-upright"]')
    await slider.setValue('30')
    expect(unref(usePlayer().volume)).toBe(0.3)
    expect(toggle.find('i').attributes('data-icon')).toBe('volume-down')

    await wrapper.find('[data-testid="music-player-mute-folded"]').trigger('click')
    expect(unref(usePlayer().volume)).toBe(0)
    expect(toggle.find('i').attributes('data-icon')).toBe('volume-mute')
  })

  it('offers seeking and a volume only where the engine has them', async () => {
    const wrapper = await mountPlayerBar(undefined, {
      capabilities: { seek: false, gapless: false, volume: 'system' }
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="music-player-seek"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="music-player-volume-area"]').exists()).toBe(false)
  })

  it('opens the player window where the browser has one to offer', async () => {
    const requestWindow = vi.fn(async () => createFakeWindow())
    vi.stubGlobal('documentPictureInPicture', { requestWindow })
    const wrapper = await mountPlayerBar()
    const toggle = wrapper.find('[data-testid="music-player-window-toggle"]')
    expect(toggle.attributes('aria-label')).toBe('Open the player window')

    await toggle.trigger('click')
    await flushPromises()
    expect(requestWindow).toHaveBeenCalled()
    expect(toggle.attributes('aria-label')).toBe('Close the player window')
  })

  it('offers no player window in a browser that has none', async () => {
    const wrapper = await mountPlayerBar()
    expect(wrapper.find('[data-testid="music-player-window-toggle"]').exists()).toBe(false)
  })

  it('shows the details of the current track, and hides them again', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlaylistSelection } = await import('../../src/components/playlist/playlistSelection')
    const { selectedEntries } = usePlaylistSelection()
    const button = wrapper.find('[data-testid="music-player-details"]')
    expect(button.attributes('aria-pressed')).toBe('false')

    await button.trigger('click')
    expect(sideBar.isSideBarOpen).toBe(true)
    expect(unref(selectedEntries).map(({ track }) => track.title)).toEqual(['Breaking the Law'])
    expect(button.attributes('aria-pressed')).toBe('true')

    await button.trigger('click')
    expect(sideBar.isSideBarOpen).toBe(false)
  })

  it('shows the details of the current track while the sidebar shows others', async () => {
    const wrapper = await mountPlayerBar('al-overkill')
    const { usePlaylistSelection } = await import('../../src/components/playlist/playlistSelection')
    const { usePlayer } = await import('../../src/player/usePlayer')
    const { select, isCurrentDetailed } = usePlaylistSelection()
    const { append, playlist } = usePlayer()
    await append((await getAlbumTracks('al-overkill')).slice(0, 1))
    select(unref(playlist)[1].id)
    sideBar.isSideBarOpen = true
    await nextTick()
    const button = wrapper.find('[data-testid="music-player-details"]')
    expect(button.attributes('aria-pressed')).toBe('false')

    await button.trigger('click')
    expect(sideBar.isSideBarOpen).toBe(true)
    expect(unref(isCurrentDetailed)).toBe(true)
    expect(button.attributes('aria-pressed')).toBe('true')
  })

  it('shows the details of a station while a track is selected', async () => {
    const wrapper = await mountPlayerBar()
    const { usePlaylistSelection } = await import('../../src/components/playlist/playlistSelection')
    const { usePlayer } = await import('../../src/player/usePlayer')
    const { select, detailedTracks } = usePlaylistSelection()
    const { tuneIn, playlist } = usePlayer()
    select(unref(playlist)[0].id)
    await tuneIn(bob)
    const button = wrapper.find('[data-testid="music-player-details"]')
    expect(button.attributes('aria-label')).toBe('Station details')

    await button.trigger('click')
    expect(sideBar.isSideBarOpen).toBe(true)
    expect(unref(detailedTracks)).toEqual([bob])
    expect(button.attributes('aria-pressed')).toBe('true')
  })

  it('renders the button of the cast app and tells it what plays here', async () => {
    castButtons = [
      {
        id: 'cast-button',
        content: {
          props: ['kind', 'localLabel'],
          template: '<button data-testid="cast-button" :data-kind="kind">{{ localLabel }}</button>'
        }
      }
    ]
    const wrapper = await mountPlayerBar()
    castButtons = []

    const button = wrapper.get('[data-testid="cast-button"]')
    expect(button.attributes('data-kind')).toBe('audio')
    expect(button.text()).toBe('This browser')
  })

  it('has no cast button without the cast app', async () => {
    const wrapper = await mountPlayerBar()

    expect(wrapper.find('[data-testid="cast-button"]').exists()).toBe(false)
  })
})
