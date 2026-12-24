import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, RouterLinkStub } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, unref, type Component } from 'vue'
import { createLibrary, type Library } from '../../src/library/library'
import { createFakeEngine } from './fixtures/fakeEngine'
import { createFakeService } from './fixtures/library'
import { ContextActionMenu, OcDrop } from './fixtures/table'

const route = ref({ name: 'music-index' })
const showErrorMessage = vi.fn()
vi.mock('@opencloud-eu/web-pkg', () => ({
  useRoute: () => route,
  useMessages: () => ({ showErrorMessage }),
  createVirtualCursorElement: ({ clientX, clientY }: MouseEvent) => ({ clientX, clientY }),
  useModals: () => ({ dispatchModal: vi.fn() }),
  useClientService: () => ({}),
  useSpacesStore: () => ({}),
  ContextActionMenu
}))

let service: ReturnType<typeof createFakeService>
let library: Library
vi.mock('../../src/library/useLibrary', () => ({ useLibrary: () => library }))

import LibraryBrowser from '../../src/components/browser/LibraryBrowser.vue'
import { setStandaloneConfig } from '../../src/standalone/config'
import {
  activeTab,
  isCollapsed,
  collectionFilter,
  collectionIndexes,
  expandedCollection,
  type BrowserNode
} from '../../src/components/browser/browserState'
import { getDragged, ghost, type Dragged } from '../../src/player/dragging'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { createDataTransfer } from './fixtures/dataTransfer'

connectEngine(createFakeEngine)
enableAutoUnmount(afterEach)

const reloadChildren = vi.fn()
const OcTree = defineComponent({
  props: {
    data: Array,
    expanded: Array,
    selected: Array,
    multiple: Boolean,
    itemProps: Function,
    loadChildren: Function
  },
  emits: ['loadError', 'update:selected', 'update:expanded'],
  methods: { reloadChildren },
  render() {
    const nodes = (this.data ?? []) as BrowserNode[]
    return h(
      'div',
      nodes.map((node) => h('div', { key: node.id }, this.$slots.item?.({ node })))
    )
  }
})

// lets the requests answer and the filter wait for the end of the typing
const settle = async () => {
  await vi.advanceTimersByTimeAsync(300)
  await nextTick()
}

const mountBrowser = async (
  components: Record<string, Component> = { OcTree },
  attachTo?: HTMLElement
) => {
  const wrapper = mount(LibraryBrowser, {
    attachTo,
    global: {
      components: { OcDrop, ...components },
      stubs: { RouterLink: RouterLinkStub, OcIcon: true },
      directives: { OcTooltip: {} }
    }
  })
  await settle()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountBrowser>>

const clickTab = (wrapper: Wrapper, tab: string) =>
  wrapper.find(`[data-testid="music-browser-tab-${tab}"]`).trigger('click')

const getTree = (wrapper: Wrapper) => wrapper.findComponent(OcTree)
const getNodes = (wrapper: Wrapper) => getTree(wrapper).props('data') as BrowserNode[]
const getExpanded = (wrapper: Wrapper) => getTree(wrapper).props('expanded')
const getItemProps = (wrapper: Wrapper, node: BrowserNode) =>
  getTree(wrapper).props('itemProps')?.(node)

// what the tree shows below a node: what the node brings along or what the tree loads for it
const getChildren = async (wrapper: Wrapper, node: BrowserNode, reason = 'show') =>
  node.children ??
  ((await getTree(wrapper).props('loadChildren')?.(node, { reason })) as BrowserNode[])

const getLabels = (nodes: BrowserNode[] = []) => nodes.map(({ label }) => label)
const getMessage = (wrapper: Wrapper) =>
  wrapper.find('[data-testid="music-collection-message"]').text()

const filter = async (wrapper: Wrapper, text: string) => {
  await wrapper.find('[data-testid="music-collection-filter"]').setValue(text)
  await settle()
}

const getPlaylistTitles = () => unref(usePlayer().playlist).map(({ track }) => track.title)

const eventOn = (tagName: string) => {
  const target = document.createElement(tagName)
  return { target, preventDefault: vi.fn(), stopPropagation: vi.fn() }
}

const doubleClick = async (wrapper: Wrapper, node: BrowserNode, tagName = 'span') => {
  getItemProps(wrapper, node).onDblclick(eventOn(tagName))
  await settle()
}

// the tree asks for the properties of the nodes it shows, and tells which of them are selected
const select = async (wrapper: Wrapper, nodes: BrowserNode[], selected: string[]) => {
  nodes.forEach((node) => getItemProps(wrapper, node))
  getTree(wrapper).vm.$emit('update:selected', selected)
  await nextTick()
}

const drag = async (wrapper: Wrapper, node: BrowserNode) => {
  const event = Object.assign(new Event('dragstart'), { dataTransfer: createDataTransfer() })
  getItemProps(wrapper, node).onDragstart(event)
  const dragged = getDragged(event as unknown as DragEvent) as Extract<
    Dragged,
    { getTracks: unknown }
  >
  return (await dragged.getTracks()).map(({ title }) => title)
}

describe('LibraryBrowser', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    service = createFakeService()
    library = createLibrary(service.http)
    showErrorMessage.mockClear()
    reloadChildren.mockClear()
    route.value = { name: 'music-index' }
    activeTab.value = 'collection'
    isCollapsed.value = false
    collectionFilter.value = ''
    collectionIndexes.value = undefined
    expandedCollection.value = []
    await usePlayer().stop()
    await usePlayer().clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads the collection again when its tab gets opened again', async () => {
    const wrapper = await mountBrowser()
    await getChildren(wrapper, getNodes(wrapper)[1])
    getTree(wrapper).vm.$emit('update:expanded', ['ar-motorhead'])
    await nextTick()
    service.requests.length = 0

    activeTab.value = 'radio'
    await settle()
    expect(service.requests).not.toContain('getArtists')
    activeTab.value = 'collection'
    await nextTick()
    expect(getLabels(getNodes(wrapper))).toHaveLength(3)
    await settle()
    expect(service.requests).toContain('getArtists')
    expect(reloadChildren).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'ar-motorhead' })
    )
    await getChildren(wrapper, getNodes(wrapper)[1], 'reload')
    expect(service.requests).toContain('getArtist ar-motorhead')
  })

  it('searches again when the tab of a filtered collection gets opened again', async () => {
    const wrapper = await mountBrowser()
    await filter(wrapper, 'overkill')
    getTree(wrapper).vm.$emit('update:expanded', [])
    service.requests.length = 0

    activeTab.value = 'radio'
    await settle()
    activeTab.value = 'collection'
    await settle()
    expect(service.requests).toContain('search3 overkill*')
    expect(getExpanded(wrapper)).toEqual([])
  })

  it('switches to the radio stations and keeps the collection', async () => {
    const wrapper = await mountBrowser()
    expect(service.requests).toEqual(['getArtists'])
    await wrapper.find('[data-testid="music-browser-tab-radio"]').trigger('click')
    await settle()
    expect(service.requests).toContain('getInternetRadioStations')
    expect(wrapper.find('[data-testid="music-browser-title"]').text()).toBe('Radio')
    const [collection, radio] = wrapper.findAllComponents(OcTree)
    expect(getLabels(collection.props('data') as BrowserNode[])).toHaveLength(3)

    const [bob] = radio.props('data') as BrowserNode[]
    radio.props('itemProps')?.(bob).onDblclick(eventOn('span'))
    await settle()
    expect(unref(usePlayer().currentTrack)?.title).toBe('Radio BOB')
    expect(getPlaylistTitles()).toEqual([])
    const [playing, other] = radio.props('data') as BrowserNode[]
    expect(radio.props('itemProps')?.(playing)).toMatchObject({ 'aria-current': 'true' })
    expect(radio.props('itemProps')?.(other)['aria-current']).toBeUndefined()
    expect(radio.props('itemProps')?.(other).draggable).toBeUndefined()
  })

  describe('collection', () => {
    it('shows the artists below the letters the server sorts them under', async () => {
      const wrapper = await mountBrowser()
      const nodes = getNodes(wrapper)
      expect(getLabels(nodes)).toEqual(['Judas Priest', 'Motörhead', 'Saxon'])
      expect(nodes.map(({ divider }) => divider)).toEqual(['J', 'M', 'S'])
      expect(getItemProps(wrapper, nodes[1])['data-divider']).toBe('M')
    })

    it('loads the albums of an artist and lists them by year', async () => {
      const wrapper = await mountBrowser()
      const albums = await getChildren(wrapper, getNodes(wrapper)[1])
      expect(getLabels(albums)).toEqual(['Overkill', 'Ace of Spades'])
      expect(albums[0].prefix).toBe('1979')
      expect(albums[0].coverArt).toBe('al-overkill')
      expect(albums[0].divider).toBeUndefined()
    })

    it('loads the tracks of an album with their numbers', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      const tracks = await getChildren(wrapper, overkill)
      expect(tracks).toHaveLength(3)
      expect([tracks[1].prefix, tracks[1].label]).toEqual(['2', 'Stay Clean'])
      expect(getItemProps(wrapper, overkill).isExpandable).toBe(true)
      expect(getItemProps(wrapper, tracks[1]).isExpandable).toBe(false)
    })

    it('asks the server again only when the user expands a node', async () => {
      const wrapper = await mountBrowser()
      const [, motorhead] = getNodes(wrapper)
      await getChildren(wrapper, motorhead)
      await getChildren(wrapper, motorhead)
      expect(service.requests).toEqual(['getArtists', 'getArtist ar-motorhead'])

      await getChildren(wrapper, motorhead, 'expand')
      expect(service.requests).toHaveLength(3)
    })

    it('tells when what is below a node cannot be loaded', async () => {
      const wrapper = await mountBrowser()
      getTree(wrapper).vm.$emit('loadError', getNodes(wrapper)[1], new Error('getArtist is down'))
      expect(showErrorMessage).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Motörhead could not be loaded' })
      )
    })

    it('tells when there is no music', async () => {
      service = createFakeService({ isEmpty: true })
      library = createLibrary(service.http)
      const wrapper = await mountBrowser()
      expect(getTree(wrapper).exists()).toBe(false)
      expect(getMessage(wrapper)).toContain('No music yet')
    })

    it('shows a spinner until the collection is there', async () => {
      vi.spyOn(library, 'getArtistIndexes').mockReturnValue(new Promise(() => {}))
      const wrapper = await mountBrowser()
      expect(wrapper.find('[data-testid="music-collection-loading"]').exists()).toBe(true)
      expect(getTree(wrapper).exists()).toBe(false)

      collectionIndexes.value = []
      await nextTick()
      expect(wrapper.find('[data-testid="music-collection-loading"]').exists()).toBe(false)
    })

    it('tells when the collection cannot be loaded', async () => {
      service.failing.add('getArtists')
      const wrapper = await mountBrowser()
      expect(getMessage(wrapper)).toBe('The collection could not be loaded: getArtists is down')
    })
  })

  describe('appending to the playlist', () => {
    it('appends a track on a double click', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      const tracks = await getChildren(wrapper, overkill)
      await doubleClick(wrapper, tracks[1])
      expect(getPlaylistTitles()).toEqual(['Stay Clean'])
    })

    it('appends all tracks of an album', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      await doubleClick(wrapper, overkill)
      expect(getPlaylistTitles()).toEqual(['Overkill', 'Stay Clean', "(I Won't) Pay Your Price"])
    })

    it('appends all tracks of an artist, album by album as the tree lists them', async () => {
      const wrapper = await mountBrowser()
      await doubleClick(wrapper, getNodes(wrapper)[1])
      expect(getPlaylistTitles()).toEqual([
        'Overkill',
        'Stay Clean',
        "(I Won't) Pay Your Price",
        'Ace of Spades',
        'Love Me Like a Reptile'
      ])
    })

    it('appends on Enter and keeps the key from the tree', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      const [first] = await getChildren(wrapper, overkill)
      const event = { ...eventOn('div'), key: 'Enter' }
      getItemProps(wrapper, first).onKeydown(event)
      await settle()
      expect(getPlaylistTitles()).toEqual(['Overkill'])
      expect(event.stopPropagation).toHaveBeenCalled()
    })

    it('leaves a double click on a control of the item to that control', async () => {
      const wrapper = await mountBrowser()
      await doubleClick(wrapper, getNodes(wrapper)[1], 'button')
      expect(getPlaylistTitles()).toEqual([])
    })

    it('tells when the tracks cannot be loaded', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      service.failing.add('getAlbum')
      await doubleClick(wrapper, overkill)
      expect(getPlaylistTitles()).toEqual([])
      expect(showErrorMessage).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Overkill could not be added to the playlist' })
      )
    })
  })

  describe('selecting several nodes', () => {
    const getTracksOfOverkill = async (wrapper: Wrapper) => {
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      return getChildren(wrapper, overkill)
    }

    it('lets the tree select several nodes', async () => {
      const wrapper = await mountBrowser()
      expect(getTree(wrapper).props('multiple')).toBe(true)
    })

    it('appends all selected nodes when one of them gets appended', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await select(wrapper, tracks, [tracks[0].id, tracks[2].id])
      await doubleClick(wrapper, tracks[2])
      expect(getPlaylistTitles()).toEqual(['Overkill', "(I Won't) Pay Your Price"])
    })

    it('selects nothing any more after a double click appended', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await select(wrapper, tracks, [tracks[0].id, tracks[2].id])
      await doubleClick(wrapper, tracks[2])
      expect(getTree(wrapper).props('selected')).toEqual([])
    })

    it('appends only a node that is not among the selected ones', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await select(wrapper, tracks, [tracks[0].id, tracks[2].id])
      await doubleClick(wrapper, tracks[1])
      expect(getPlaylistTitles()).toEqual(['Stay Clean'])
    })
  })

  describe('menu', () => {
    const getTracksOfOverkill = async (wrapper: Wrapper) => {
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      return getChildren(wrapper, overkill)
    }

    const rightClick = async (wrapper: Wrapper, node: BrowserNode) => {
      const event = { preventDefault: vi.fn(), clientX: 40, clientY: 80 }
      getItemProps(wrapper, node).onContextmenu(event)
      await nextTick()
      return event
    }

    const pick = async (wrapper: Wrapper, action: string) => {
      await wrapper.find(`[data-action="${action}"]`).trigger('click')
      await settle()
    }

    it('opens from the button of a node as well, for a device without a right click', async () => {
      const wrapper = await mountBrowser()
      const artist = getNodes(wrapper)[1]
      getItemProps(wrapper, artist)

      await wrapper.findAll('[data-testid="music-browser-menu-button"]')[1].trigger('click')

      expect(wrapper.find('#music-browser-menu').attributes('data-at-pointer')).toBe('true')
      expect(getTree(wrapper).props('selected')).toEqual([artist.id])
      await pick(wrapper, 'append')
      expect(getPlaylistTitles().length).toBeGreaterThan(0)
    })

    it('names what it is about, which the drawer of a small screen covers', async () => {
      const wrapper = await mountBrowser()
      const [, artist, other] = getNodes(wrapper)

      await rightClick(wrapper, artist)
      expect(wrapper.find('#music-browser-menu').attributes('data-title')).toBe(artist.label)

      getItemProps(wrapper, other)
      getTree(wrapper).vm.$emit('update:selected', [artist.id, other.id])
      await rightClick(wrapper, artist)
      expect(wrapper.find('#music-browser-menu').attributes('data-title')).toBe('2 items')
    })

    it('opens at the pointer for the node that gets right-clicked and selects it', async () => {
      const wrapper = await mountBrowser()
      const [, stayClean] = await getTracksOfOverkill(wrapper)
      expect(wrapper.find('#music-browser-menu').exists()).toBe(false)

      const event = await rightClick(wrapper, stayClean)
      expect(event.preventDefault).toHaveBeenCalled()
      expect(wrapper.find('#music-browser-menu').attributes('data-at-pointer')).toBe('true')
      expect(wrapper.findAll('[data-action]').map((action) => action.text())).toEqual([
        'Replace playlist',
        'Add to playlist',
        'Add to queue'
      ])
      expect(getTree(wrapper).props('selected')).toEqual([stayClean.id])
    })

    it('adds the node to the playlist', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await rightClick(wrapper, tracks[0])
      await pick(wrapper, 'append')
      await rightClick(wrapper, tracks[2])
      await pick(wrapper, 'append')
      expect(getPlaylistTitles()).toEqual(['Overkill', "(I Won't) Pay Your Price"])
    })

    it('puts the node in place of the playlist', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await doubleClick(wrapper, tracks[0])
      await rightClick(wrapper, tracks[1])
      await pick(wrapper, 'replace')
      expect(getPlaylistTitles()).toEqual(['Stay Clean'])
      expect(unref(usePlayer().currentTrack)?.title).toBe('Stay Clean')
    })

    it('lets the node play next', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await select(wrapper, tracks, [tracks[0].id, tracks[1].id])
      await doubleClick(wrapper, tracks[0])
      await rightClick(wrapper, tracks[2])
      await pick(wrapper, 'queue')

      const { playlist, queue } = usePlayer()
      expect(getPlaylistTitles()).toEqual(['Overkill', "(I Won't) Pay Your Price", 'Stay Clean'])
      expect(unref(queue)).toEqual([unref(playlist)[1].id])
    })

    it('takes all selected nodes when one of them gets right-clicked', async () => {
      const wrapper = await mountBrowser()
      const tracks = await getTracksOfOverkill(wrapper)
      await select(wrapper, tracks, [tracks[0].id, tracks[2].id])
      await rightClick(wrapper, tracks[2])
      await pick(wrapper, 'append')
      expect(getPlaylistTitles()).toEqual(['Overkill', "(I Won't) Pay Your Price"])
    })

    it('tells when the tracks of the node could not be loaded', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      service.failing.add('getAlbum')
      await rightClick(wrapper, overkill)
      await pick(wrapper, 'replace')
      expect(showErrorMessage).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Overkill could not be added to the playlist' })
      )
    })
  })

  describe('dragging', () => {
    it('makes its nodes draggable', async () => {
      const wrapper = await mountBrowser()
      expect(getItemProps(wrapper, getNodes(wrapper)[1]).draggable).toBe('true')
    })

    it('brings the tracks of the dragged node along', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      expect(await drag(wrapper, overkill)).toEqual([
        'Overkill',
        'Stay Clean',
        "(I Won't) Pay Your Price"
      ])
      expect(getPlaylistTitles()).toEqual([])
    })

    it('brings the tracks of all selected nodes along when one of them gets dragged', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      const tracks = await getChildren(wrapper, overkill)
      await select(wrapper, tracks, [tracks[0].id, tracks[1].id])
      expect(await drag(wrapper, tracks[1])).toEqual(['Overkill', 'Stay Clean'])
      expect(await drag(wrapper, tracks[2])).toEqual(["(I Won't) Pay Your Price"])
    })

    it('names all dragged nodes for the picture at the pointer', async () => {
      const wrapper = await mountBrowser()
      const [overkill] = await getChildren(wrapper, getNodes(wrapper)[1])
      await drag(wrapper, overkill)
      expect(unref(ghost)?.names).toEqual(['Overkill'])

      const tracks = await getChildren(wrapper, overkill)
      await select(wrapper, tracks, [tracks[0].id, tracks[1].id])
      await drag(wrapper, tracks[1])
      expect(unref(ghost)?.names).toEqual(['Overkill', 'Stay Clean'])
    })
  })

  describe('filter', () => {
    it('shows an artist whose name matches with all its tracks, closed', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'motör')
      const nodes = getNodes(wrapper)
      expect(getLabels(nodes)).toEqual(['Motörhead'])
      expect(nodes[0].divider).toBe('M')
      expect(getLabels(nodes[0].children)).toEqual(['Overkill', 'Ace of Spades'])
      expect(nodes[0].children?.[0].children).toHaveLength(3)
      expect(getExpanded(wrapper)).toEqual([])
    })

    it('takes everything from the search of the server', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'Saxon')
      expect(service.requests.slice(1)).toEqual(['search3 saxon*'])
      expect(getLabels(getNodes(wrapper))).toEqual(['Saxon'])
    })

    it('shows the albums that match below their artists', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'steel')
      const nodes = getNodes(wrapper)
      expect(getLabels(nodes)).toEqual(['Judas Priest', 'Saxon'])
      expect(nodes.map(({ divider }) => divider)).toEqual(['J', 'S'])
      expect(getLabels(nodes[0].children)).toEqual(['British Steel'])
      expect(nodes[0].children?.[0].children).toHaveLength(3)
      expect(getExpanded(wrapper)).toEqual(['ar-judas-priest', 'ar-saxon'])
    })

    it('finds a track by its title and opens the tree down to it', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'clean')
      const [motorhead] = getNodes(wrapper)
      const [overkill] = motorhead.children ?? []
      expect(getLabels(motorhead.children)).toEqual(['Overkill'])
      expect(overkill.prefix).toBe('1979')
      expect(overkill.children?.map(({ prefix, label }) => [prefix, label])).toEqual([
        ['2', 'Stay Clean']
      ])
      expect(getExpanded(wrapper)).toEqual(['ar-motorhead', 'ar-motorhead/al-overkill'])
    })

    it('appends only what the filter shows', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'law')
      await doubleClick(wrapper, getNodes(wrapper)[0])
      expect(getPlaylistTitles()).toEqual(['Breaking the Law'])
    })

    it('searches once the typing stops', async () => {
      const wrapper = await mountBrowser()
      const input = wrapper.find('[data-testid="music-collection-filter"]')
      await input.setValue('st')
      await vi.advanceTimersByTimeAsync(100)
      await input.setValue('steel')
      await settle()
      expect(service.requests.filter((request) => request.startsWith('search3'))).toEqual([
        'search3 steel*'
      ])
    })

    it('shows the collection again without a filter', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'steel')
      await filter(wrapper, '')
      expect(getLabels(getNodes(wrapper))).toEqual(['Judas Priest', 'Motörhead', 'Saxon'])
    })

    it('tells when it shows only a part of what matches', async () => {
      library = createLibrary(service.http, { searchPageSize: 2, searchLimit: 4 })
      const wrapper = await mountBrowser()
      await filter(wrapper, 'e')
      expect(wrapper.find('[data-testid="music-collection-cut"]').text()).toBe(
        'Showing the first 4 tracks that match.'
      )
    })

    it('leaves a result closed that is too large to overlook', async () => {
      service = createFakeService({ largeAlbum: 201 })
      library = createLibrary(service.http)
      const wrapper = await mountBrowser()
      await filter(wrapper, 'stripe')
      const nodes = getNodes(wrapper)
      expect(getLabels(nodes)).toEqual(['Zebra'])
      expect(nodes[0].children?.[0].children).toHaveLength(201)
      expect(getExpanded(wrapper)).toEqual([])
    })

    it('tells when nothing matches', async () => {
      const wrapper = await mountBrowser()
      await filter(wrapper, 'xyz')
      expect(getTree(wrapper).exists()).toBe(false)
      expect(getMessage(wrapper)).toBe('Nothing matches the filter.')
    })

    it('shows a spinner while it searches', async () => {
      const wrapper = await mountBrowser()
      const isSearching = () => wrapper.find('[data-testid="music-collection-searching"]').exists()
      const input = wrapper.find('[data-testid="music-collection-filter"]')
      expect(isSearching()).toBe(false)

      await input.setValue('ste')
      expect(isSearching()).toBe(true)
      await input.setValue('steel')
      await settle()
      expect(isSearching()).toBe(false)

      await input.setValue('stee')
      expect(isSearching()).toBe(true)
      await input.setValue('')
      expect(isSearching()).toBe(false)
    })

    it('tells when the search fails', async () => {
      const wrapper = await mountBrowser()
      service.failing.add('search3')
      await filter(wrapper, 'steel')
      expect(wrapper.find('[data-testid="music-collection-searching"]').exists()).toBe(false)
      expect(getMessage(wrapper)).toBe('The search failed: search3 is down')
    })
  })

  it('keeps its clicks from the navigation of a small screen, which closes on one', async () => {
    const wrapper = await mountBrowser()
    const onClick = vi.fn()
    wrapper.element.parentElement?.addEventListener('click', onClick)

    await wrapper.find('[data-testid="music-browser-tab-collection"]').trigger('click')
    expect(onClick).not.toHaveBeenCalled()

    await wrapper.findComponent(RouterLinkStub).trigger('click')
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('collapses to its tabs with a click on the active one, and opens with any', async () => {
    const wrapper = await mountBrowser()
    const panel = wrapper.find<HTMLElement>('#music-browser-panel')
    const click = (tab: string) => clickTab(wrapper, tab)
    const isOpen = () => panel.element.style.display !== 'none'
    expect(isOpen()).toBe(true)

    await click('collection')
    expect(isOpen()).toBe(false)
    expect(
      wrapper.find('[data-testid="music-browser-tab-collection"]').attributes('aria-expanded')
    ).toBe('false')
    await click('collection')
    expect(isOpen()).toBe(true)

    await click('collection')
    await click('radio')
    expect(isOpen()).toBe(true)
    expect(unref(activeTab)).toBe('radio')
  })

  it('loads what it shows again when it gets opened again', async () => {
    const wrapper = await mountBrowser()
    await getChildren(wrapper, getNodes(wrapper)[1])
    getTree(wrapper).vm.$emit('update:expanded', ['ar-motorhead'])
    await nextTick()
    const click = async (tab: string) => {
      service.requests.length = 0
      await clickTab(wrapper, tab)
      await settle()
    }

    await click('collection')
    expect(service.requests).toEqual([])
    await click('collection')
    expect(service.requests).toContain('getArtists')
    expect(reloadChildren).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'ar-motorhead' })
    )

    await click('radio')
    await click('radio')
    expect(service.requests).toEqual([])
    await click('radio')
    expect(service.requests).toContain('getInternetRadioStations')
  })

  it('asks the server again for what is expanded when the navigation gets rendered again', async () => {
    const RenderingTree = defineComponent({
      ...OcTree,
      mounted() {
        const [, node] = (this.data ?? []) as BrowserNode[]
        if (node) {
          this.loadChildren?.(node, { reason: 'show' })
        }
      }
    })
    const first = await mountBrowser()
    await getChildren(first, getNodes(first)[1])
    first.unmount()
    service.requests.length = 0

    await mountBrowser({ OcTree: RenderingTree })
    expect(service.requests).toContain('getArtists')
    expect(service.requests).toContain('getArtist ar-motorhead')
  })

  it('loads nothing until it gets opened', async () => {
    isCollapsed.value = true
    const wrapper = await mountBrowser()
    expect(service.requests).toEqual([])

    await clickTab(wrapper, 'collection')
    await settle()
    expect(service.requests.filter((request) => request === 'getArtists')).toHaveLength(1)
  })

  it('stays open in the navigation of a small screen', async () => {
    isCollapsed.value = true
    const wrapper = await mountBrowser()
    expect(wrapper.find<HTMLElement>('#music-browser-panel').element.style.display).toBe('none')
    wrapper.unmount()

    const navigation = document.createElement('dialog')
    const inDialog = await mountBrowser({ OcTree }, navigation)
    const panel = inDialog.find<HTMLElement>('#music-browser-panel')
    expect(panel.element.style.display).toBe('')
    await clickTab(inDialog, 'collection')
    expect(panel.element.style.display).toBe('')
    await clickTab(inDialog, 'radio')
    await clickTab(inDialog, 'collection')
    expect(unref(isCollapsed)).toBe(true)
  })

  it('names the browser the tab shows', async () => {
    const wrapper = await mountBrowser()
    expect(wrapper.find('[data-testid="music-browser-title"]').text()).toBe('Collection')
  })

  it('links to the page about connecting a player and back to the playlist', async () => {
    const wrapper = await mountBrowser()
    const link = wrapper.findComponent(RouterLinkStub)
    expect(link.props('to')).toEqual({ name: 'music-connect' })
    route.value = { name: 'music-connect' }
    await nextTick()
    expect(link.props('to')).toEqual({ name: 'music-index' })
  })

  it('has no page about connecting a player when it is one itself', async () => {
    setStandaloneConfig({})
    const wrapper = await mountBrowser()
    expect(wrapper.findComponent(RouterLinkStub).exists()).toBe(false)
    setStandaloneConfig(undefined)
  })
})
