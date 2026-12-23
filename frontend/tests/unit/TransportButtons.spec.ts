import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { unref } from 'vue'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, getAlbumTracks } from './fixtures/library'
import { ContextActionMenu, OcDrop } from './fixtures/table'

vi.mock('@opencloud-eu/web-pkg', () => ({ ContextActionMenu }))

import TransportButtons from '../../src/components/playerBar/TransportButtons.vue'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'

connectEngine(createFakeEngine)

const overkill = await getAlbumTracks('al-overkill')
const {
  playlist,
  queue,
  stopAfterId,
  currentTrack,
  isPlaying,
  append,
  clear,
  stop,
  tuneIn,
  toggleQueued
} = usePlayer()

const showHint = (el: HTMLElement, { value }: { value: string }) => {
  el.dataset.hint = value
}

const mountButtons = (props = {}) =>
  mount(TransportButtons, {
    props,
    attachTo: document.body,
    global: {
      components: { OcDrop },
      stubs: { OcButton: { template: '<button><slot /></button>' }, OcIcon: true },
      directives: { OcTooltip: { mounted: showHint, updated: showHint } }
    }
  })

type Wrapper = ReturnType<typeof mountButtons>

const getToggle = (wrapper: Wrapper) => wrapper.find('[data-testid="music-player-toggle"]')
const getMenu = (wrapper: Wrapper) => wrapper.find('[data-testid="music-player-stop-menu"]')
const getActions = (wrapper: Wrapper) =>
  wrapper.findAll('[data-action]').map((action) => action.text())

const hold = async (wrapper: Wrapper, ms = 600) => {
  await getToggle(wrapper).trigger('pointerdown', { button: 0 })
  await vi.advanceTimersByTimeAsync(ms)
  await getToggle(wrapper).trigger('pointerup')
  await getToggle(wrapper).trigger('click')
}

describe('TransportButtons', () => {
  enableAutoUnmount(afterEach)

  beforeEach(async () => {
    vi.useFakeTimers()
    await stop()
    await clear()
    await append(overkill)
  })

  afterEach(async () => {
    await stop()
    await clear()
    vi.useRealTimers()
  })

  it('offers nothing about the playlist while a station plays', async () => {
    await tuneIn(bob)
    const wrapper = mountButtons()
    for (const label of ['Previous track', 'Next track']) {
      expect(wrapper.find(`[aria-label="${label}"]`).attributes()).toHaveProperty('disabled')
    }
    await hold(wrapper)
    expect(getActions(wrapper)).toEqual(['Stop now'])
    await stop()
  })

  it('toggles between play and pause with a click', async () => {
    const wrapper = mountButtons()
    expect(getToggle(wrapper).attributes('aria-label')).toBe('Pause')

    await getToggle(wrapper).trigger('click')
    expect(unref(isPlaying)).toBe(false)
    expect(getToggle(wrapper).attributes('aria-label')).toBe('Play')
  })

  it('offers the ways to stop when its button is held, and plays on', async () => {
    const wrapper = mountButtons()
    expect(getToggle(wrapper).attributes('aria-haspopup')).toBe('menu')

    await hold(wrapper)
    expect(getMenu(wrapper).attributes('data-at-pointer')).toBe('true')
    expect(getActions(wrapper)).toEqual(['Stop now', 'Stop after this track'])
    expect(unref(isPlaying)).toBe(true)
  })

  it('takes the entry the held button is let go on', async () => {
    const wrapper = mountButtons()
    await getToggle(wrapper).trigger('pointerdown', { button: 0, clientX: 200, clientY: 400 })
    await vi.advanceTimersByTimeAsync(600)

    await wrapper.find('[data-action="stop"]').trigger('pointerup', { clientX: 210, clientY: 340 })

    expect(unref(currentTrack)).toBeUndefined()
  })

  it('takes no entry of a menu that opens beneath the pointer', async () => {
    const wrapper = mountButtons()
    await getToggle(wrapper).trigger('pointerdown', { button: 0, clientX: 200, clientY: 400 })
    await vi.advanceTimersByTimeAsync(600)

    await wrapper.find('[data-action="stop"]').trigger('pointerup', { clientX: 202, clientY: 401 })

    expect(unref(currentTrack)).toBeDefined()
    expect(getActions(wrapper)).toEqual(['Stop now', 'Stop after this track'])
  })

  it('keeps its hint out of the way of the menu', async () => {
    const wrapper = mountButtons()
    expect(getToggle(wrapper).attributes('data-hint')).toBe('Pause, hold to stop')

    await hold(wrapper)

    expect(getToggle(wrapper).attributes('data-hint')).toBe('')
  })

  it('pauses when the button is let go in time', async () => {
    const wrapper = mountButtons()
    await hold(wrapper, 200)
    await vi.advanceTimersByTimeAsync(600)
    expect(getMenu(wrapper).exists()).toBe(false)
    expect(unref(isPlaying)).toBe(false)
  })

  it('offers the ways to stop on a right click', async () => {
    const wrapper = mountButtons()
    await getToggle(wrapper).trigger('contextmenu')
    expect(getMenu(wrapper).exists()).toBe(true)
  })

  it('stops at once', async () => {
    const wrapper = mountButtons()
    await hold(wrapper)
    await wrapper.find('[data-action="stop"]').trigger('click')
    expect(unref(currentTrack)).toBeUndefined()
    expect(unref(playlist)).toHaveLength(overkill.length)
  })

  it('stops after the current track, or goes on after it again', async () => {
    const wrapper = mountButtons()
    await hold(wrapper)
    await wrapper.find('[data-action="stop-after-track"]').trigger('click')
    expect(unref(stopAfterId)).toBe(unref(playlist)[0].id)
    expect(wrapper.find('[data-action="stop-after-track"]').text()).toBe(
      'Keep playing after this track'
    )

    await wrapper.find('[data-action="stop-after-track"]').trigger('click')
    expect(unref(stopAfterId)).toBeUndefined()
  })

  it('stops after the queue when something waits there', async () => {
    const [, stayClean, payYourPrice] = unref(playlist).map(({ id }) => id)
    toggleQueued([payYourPrice, stayClean])
    const wrapper = mountButtons()
    await hold(wrapper)
    expect(getActions(wrapper)).toEqual([
      'Stop now',
      'Stop after this track',
      'Stop after the queue'
    ])

    await wrapper.find('[data-action="stop-after-queue"]').trigger('click')
    expect(unref(stopAfterId)).toBe(unref(queue).at(-1))
    expect(wrapper.find('[data-action="stop-after-queue"]').text()).toBe(
      'Keep playing after the queue'
    )
    expect(wrapper.find('[data-action="stop-after-track"]').text()).toBe('Stop after this track')
  })

  it('has nothing to stop when nothing plays', async () => {
    await stop()
    await clear()
    const wrapper = mountButtons()
    expect(getToggle(wrapper).attributes('aria-haspopup')).toBeUndefined()

    await getToggle(wrapper).trigger('pointerdown', { button: 0 })
    await vi.advanceTimersByTimeAsync(600)
    expect(getMenu(wrapper).exists()).toBe(false)
  })

  it('offers no ways to stop where that is switched off', async () => {
    const wrapper = mountButtons({ stopMenu: false })
    await getToggle(wrapper).trigger('pointerdown', { button: 0 })
    await vi.advanceTimersByTimeAsync(600)
    expect(getMenu(wrapper).exists()).toBe(false)
  })
})
