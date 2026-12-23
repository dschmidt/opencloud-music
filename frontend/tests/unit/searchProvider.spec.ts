import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, unref } from 'vue'
import { createLibrary, type Library } from '../../src/library/library'
import { createFakeEngine } from './fixtures/fakeEngine'
import { gettext } from './fixtures/gettext'
import { createFakeService } from './fixtures/library'

const push = vi.fn()
const showMessage = vi.fn()
const showErrorMessage = vi.fn()
vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push }),
  useMessages: () => ({ showMessage, showErrorMessage })
}))

let library: Library
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))

import { activeTab, collectionFilter, isCollapsed } from '../../src/components/browser/browserState'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import SearchHit from '../../src/search/SearchHit.vue'
import {
  createSearchProvider,
  getFolderId,
  getTypedText,
  type Hit
} from '../../src/search/searchProvider'

connectEngine(createFakeEngine)

const OcButton = defineComponent({
  emits: ['click'],
  render() {
    return h('button', { onClick: () => this.$emit('click') }, this.$slots.default?.())
  }
})

const search = (text: string) =>
  createSearchProvider(library, gettext).previewSearch.search(
    `(name:"*${text.replaceAll('"', '""')}*" OR content:"${text}")`
  )

const find = async (text: string) => {
  const { values } = await search(text)
  return values.map(({ id, data }) => ({ id, hit: data as Hit }))
}

const mountHit = async (text: string, id: string) => {
  const searchResult = (await find(text)).find((value) => value.id === id)
  return mount(SearchHit, {
    props: { searchResult: { id, data: searchResult.hit } },
    global: {
      stubs: { OcButton, OcIcon: true, CoverImage: true },
      directives: { ocTooltip: {} }
    }
  })
}

const getTitles = () => usePlayer().playlist.value.map(({ track }) => track.title)

describe('search provider', () => {
  let service: ReturnType<typeof createFakeService>

  beforeEach(async () => {
    service = createFakeService()
    library = createLibrary(service.http)
    await usePlayer().stop()
    await usePlayer().clear()
    collectionFilter.value = ''
    vi.clearAllMocks()
  })

  it('finds artists, albums and tracks for what the user typed', async () => {
    const hits = await find('Overkill')
    expect(hits.map(({ id }) => id)).toEqual([
      'artist:ar-motorhead',
      'album:al-overkill',
      'track:al-overkill-1',
      'track:al-overkill-2',
      'track:al-overkill-3'
    ])
    expect(service.requests).toEqual(['search3 overkill*'])
  })

  it('tells what a hit is and where it belongs', async () => {
    const hits = await find('Overkill')
    expect(hits.map(({ hit }) => hit.detail).slice(0, 3)).toEqual([
      'Artist',
      'Album · Motörhead · 1979',
      'Song · Motörhead · Overkill'
    ])
  })

  it('reads what the user typed out of the query for files', () => {
    expect(getTypedText('name:"*over*"')).toBe('over')
    expect(getTypedText('(name:"*ace of*" OR content:"ace of") AND scope:folder-id')).toBe('ace of')
    expect(getTypedText('name:"*the ""best"" of*"')).toBe('the "best" of')
    expect(getTypedText(' scope:folder-id')).toBe('')
  })

  it('searches in the folder the query names', async () => {
    expect(getFolderId('name:"*over*" AND scope:storage$space!folder')).toBe('storage$space!folder')
    expect(getFolderId('name:"*scope:x y*"')).toBeUndefined()

    await createSearchProvider(library, gettext).previewSearch.search(
      'name:"*over*" AND scope:storage$space!folder'
    )
    expect(service.requests).toEqual(['search3 over* storage$space!folder'])
  })

  it('asks nothing without a text', async () => {
    const { values } = await createSearchProvider(library, gettext).previewSearch.search(
      'scope:folder-id'
    )
    expect(values).toEqual([])
    expect(service.requests).toEqual([])
  })

  it('plays the albums of an artist, the oldest first', async () => {
    const hit = await mountHit('Overkill', 'artist:ar-motorhead')
    await hit.get('[data-testid="music-search-hit-play"]').trigger('click')
    await flushPromises()
    expect(getTitles()).toEqual([
      'Overkill',
      'Stay Clean',
      "(I Won't) Pay Your Price",
      'Ace of Spades',
      'Love Me Like a Reptile'
    ])
    expect(showMessage).toHaveBeenCalledWith({ title: 'Motörhead plays' })
  })

  it('plays a hit behind the current track and keeps the playlist', async () => {
    await usePlayer().append(await library.getTracks('al-painkiller'))
    const hit = await mountHit('Overkill', 'track:al-overkill-2')
    await hit.get('[data-testid="music-search-hit-play"]').trigger('click')
    await flushPromises()
    expect(getTitles()).toEqual(['Painkiller', 'Stay Clean', 'Hell Patrol'])
    expect(unref(usePlayer().currentTrack)?.title).toBe('Stay Clean')
  })

  it('adds an album to the playlist', async () => {
    const hit = await mountHit('Overkill', 'album:al-overkill')
    await hit.get('[data-testid="music-search-hit-append"]').trigger('click')
    await flushPromises()
    expect(getTitles()).toEqual(['Overkill', 'Stay Clean', "(I Won't) Pay Your Price"])
  })

  it('lets a track play next', async () => {
    await usePlayer().append(await library.getTracks('al-painkiller'))
    const hit = await mountHit('Overkill', 'track:al-overkill-2')
    await hit.get('[data-testid="music-search-hit-queue"]').trigger('click')
    await flushPromises()
    expect(getTitles()).toEqual(['Painkiller', 'Stay Clean', 'Hell Patrol'])
  })

  it('tells when the tracks of a hit could not be loaded', async () => {
    const hit = await mountHit('Overkill', 'album:al-overkill')
    service.failing.add('getAlbum')
    await hit.get('[data-testid="music-search-hit-play"]').trigger('click')
    await flushPromises()
    expect(showErrorMessage).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Overkill could not be added to the playlist' })
    )
    expect(getTitles()).toEqual([])
  })

  it('shows a hit in the collection of the Music app', async () => {
    isCollapsed.value = true
    const hit = await mountHit('Overkill', 'album:al-overkill')
    await hit.get('[data-testid="music-search-hit-show"]').trigger('click')
    expect(collectionFilter.value).toBe('Overkill')
    expect(activeTab.value).toBe('collection')
    expect(isCollapsed.value).toBe(false)
    expect(push).toHaveBeenCalledWith({ name: 'music-index' })
  })
})
