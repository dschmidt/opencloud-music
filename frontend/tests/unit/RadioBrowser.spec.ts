import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, unref } from 'vue'
import type { Action, MenuSection, Modal } from '@opencloud-eu/web-pkg'
import { createLibrary, type Library } from '../../src/library/library'
import type { Station } from '../../src/library/types'
import { createFakeEngine } from './fixtures/fakeEngine'
import { createFakeService } from './fixtures/library'

const showErrorMessage = vi.fn()
const dispatchModal = vi.fn<(modal: Omit<Modal, 'id'>) => void>()
vi.mock('@opencloud-eu/web-pkg', () => ({
  useMessages: () => ({ showErrorMessage }),
  useModals: () => ({ dispatchModal })
}))

let service: ReturnType<typeof createFakeService>
let library: Library
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))
const uploadPicture = vi.fn(async (_: File) => 's!logo')
vi.mock('../../src/library/usePictureUpload', () => ({ usePictureUpload: () => uploadPicture }))
vi.mock('../../src/components/browser/BrowserTree.vue', () => ({
  default: defineComponent({
    name: 'BrowserTree',
    props: { nodes: Array, label: String, getSections: Function },
    template: '<div />'
  })
}))

import RadioBrowser from '../../src/components/browser/RadioBrowser.vue'
import { stations, type BrowserNode } from '../../src/components/browser/browserState'
import { useStations } from '../../src/components/browser/useStations'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'

connectEngine(createFakeEngine)

const mountBrowser = async () => {
  const wrapper = mount(RadioBrowser, {
    global: {
      stubs: {
        OcButton: { template: '<button><slot /></button>' },
        OcIcon: true
      }
    }
  })
  await flushPromises()
  const getTree = () => wrapper.findComponent({ name: 'BrowserTree' })
  const getNodes = () => getTree().props('nodes') as BrowserNode[]
  const getActions = (nodes: BrowserNode[]) =>
    (getTree().props('getSections') as (nodes: BrowserNode[]) => MenuSection[])(nodes).flatMap(
      ({ items }) => items as Action[]
    )
  const act = (name: string, nodes: BrowserNode[]) =>
    getActions(nodes)
      .find((action) => action.name === name)
      ?.handler()
  return { wrapper, getNodes, getActions, act }
}

const getNames = (nodes: BrowserNode[]) => nodes.map(({ label }) => label)
const getModal = () => dispatchModal.mock.lastCall?.[0]
const save = (station: Omit<Station, 'id'>, picture?: File) =>
  (
    getModal()?.customComponentAttrs?.().save as (
      station: Omit<Station, 'id'>,
      picture?: File
    ) => Promise<void>
  )(station, picture)

describe('RadioBrowser', () => {
  beforeEach(async () => {
    service = createFakeService()
    library = createLibrary(service.http)
    stations.value = undefined
    showErrorMessage.mockClear()
    dispatchModal.mockClear()
    await usePlayer().stop()
  })

  it('lists the stations by name and plays one', async () => {
    const { getNodes } = await mountBrowser()
    expect(getNames(getNodes())).toEqual(['Radio BOB', 'Wacken Radio'])

    await getNodes()[0].play?.()
    const { currentTrack, isPlaying } = usePlayer()
    expect(unref(currentTrack)?.title).toBe('Radio BOB')
    expect(unref(isPlaying)).toBe(true)
    expect(getNodes().map(({ isCurrent }) => isCurrent)).toEqual([true, false])
  })

  it('tells when there are none and when they cannot be loaded', async () => {
    service = createFakeService({ isEmpty: true })
    library = createLibrary(service.http)
    expect((await mountBrowser()).wrapper.text()).toContain('No stations yet.')

    service.failing.add('getInternetRadioStations')
    expect((await mountBrowser()).wrapper.text()).toContain('getInternetRadioStations is down')
  })

  it('adds a station', async () => {
    const { wrapper, getNodes } = await mountBrowser()
    await wrapper.find('[data-testid="music-radio-add"]').trigger('click')
    expect(getModal()?.title).toBe('Add station')

    const logo = new File(['x'], 'logo.png', { type: 'image/png' })
    await save({ name: 'Metal Only', streamUrl: 'https://metal.test' }, logo)
    expect(uploadPicture).toHaveBeenCalledWith(logo)
    expect(unref(stations)?.find(({ name }) => name === 'Metal Only')?.coverArt).toBe('s!logo')
    await flushPromises()
    expect(getNames(getNodes())).toEqual(['Metal Only', 'Radio BOB', 'Wacken Radio'])
  })

  it('edits a station, also while it plays', async () => {
    const { getNodes, act } = await mountBrowser()
    await getNodes()[0].play?.()
    await act('edit', getNodes().slice(0, 1))
    await save({ name: 'BOB', streamUrl: 'https://bob.test/new' })
    await flushPromises()
    expect(getNames(getNodes())).toEqual(['BOB', 'Wacken Radio'])
    expect(unref(usePlayer().currentTrack)?.station).toMatchObject({
      name: 'BOB',
      streamUrl: 'https://bob.test/new'
    })
  })

  it('follows what others change, also about the station that plays', async () => {
    const { getNodes } = await mountBrowser()
    await getNodes()[0].play?.()
    const { currentTrack } = usePlayer()
    const before = unref(currentTrack)

    await createLibrary(service.http).saveStation({ name: 'New', streamUrl: 'https://new.test' })
    await useStations().load()
    await flushPromises()
    expect(getNames(getNodes())).toEqual(['New', 'Radio BOB', 'Wacken Radio'])
    expect(unref(currentTrack)).toBe(before)

    await createLibrary(service.http).saveStation({
      id: 'st-bob',
      name: 'BOB',
      streamUrl: 'http://bob.test/live'
    })
    await useStations().load()
    expect(unref(currentTrack)?.title).toBe('BOB')
  })

  it('loads the picture of a station again when its file changes', async () => {
    await mountBrowser()
    const { reloadCover } = useStations()
    reloadCover('al-painkiller')
    expect(library.getCoverVersion('al-painkiller')).toBe(0)
    reloadCover('al-overkill')
    expect(library.getCoverVersion('al-overkill')).toBe(1)
  })

  it('keeps the form open when saving fails', async () => {
    const { getNodes, act } = await mountBrowser()
    service.failing.add('updateInternetRadioStation')
    await act('edit', getNodes().slice(0, 1))
    await expect(save({ name: 'BOB', streamUrl: 'https://bob.test' })).rejects.toThrow('is down')
    expect(showErrorMessage).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'The station could not be saved' })
    )
  })

  it('deletes all selected stations once confirmed', async () => {
    const { wrapper, getNodes, getActions, act } = await mountBrowser()
    expect(getActions(getNodes().slice(0, 1)).map(({ name }) => name)).toEqual([
      'homepage',
      'edit',
      'delete'
    ])
    expect(getActions(getNodes()).map(({ name }) => name)).toEqual(['delete'])

    await act('delete', getNodes())
    expect(getNodes()).toHaveLength(2)
    await getModal()?.onConfirm?.(undefined)
    await flushPromises()
    expect(wrapper.text()).toContain('No stations yet.')
  })
})
