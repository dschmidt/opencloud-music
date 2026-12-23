import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, unref } from 'vue'
import { createFakeEngine } from './fixtures/fakeEngine'
import { gettext } from './fixtures/gettext'
import { getAlbumTracks } from './fixtures/library'
import { ContextActionMenu, ContextMenuQuickAction, OcDrop, OcTable } from './fixtures/table'

const showErrorMessage = vi.fn()
vi.mock('@opencloud-eu/web-pkg', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessages: () => ({ showErrorMessage }),
  ContextActionMenu,
  ContextMenuQuickAction
}))

import { usePlaylistSelection } from '../../src/components/playlist/playlistSelection'
import CurrentPlaylist from '../../src/components/playlist/CurrentPlaylist.vue'
import { ghost, startDrag } from '../../src/player/dragging'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import type { Track } from '../../src/library/types'
import { createDataTransfer } from './fixtures/dataTransfer'

connectEngine(createFakeEngine)

const overkill = await getAlbumTracks('al-overkill')
const britishSteel = await getAlbumTracks('al-british-steel')
const [overkillTitle, stayClean, payYourPrice] = overkill.map(({ title }) => title)

const mountPlaylist = () =>
  mount(CurrentPlaylist, {
    attachTo: document.body,
    global: {
      components: { OcDrop, OcTable },
      stubs: {
        OcButton: { template: '<button><slot /></button>' },
        OcIcon: { props: ['name'], template: '<i :data-icon="name" />' }
      },
      directives: { OcTooltip: {} }
    }
  })

type Wrapper = ReturnType<typeof mountPlaylist>

const getRows = (wrapper: Wrapper) => wrapper.findAll('tbody tr')
const getTitles = () => unref(usePlayer().playlist).map(({ track }) => track.title)
const getSelected = (wrapper: Wrapper) =>
  getRows(wrapper)
    .filter((row) => row.classes('oc-table-highlighted'))
    .map((row) => row.findAll('td')[1].text())
const getMenuActions = (wrapper: Wrapper) =>
  wrapper.findAll('[data-action]').map((action) => action.attributes('data-action'))

const press = async (key: string, modifiers: KeyboardEventInit = {}) => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...modifiers }))
  await flushPromises()
}

// happy-dom leaves the data and the position of a drag event out
const dragEvent = (type: string, dataTransfer: DataTransfer, clientY = 0) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer, clientY })

// every row of happy-dom is at 0, so a drop above that goes in front of a row and one below after it
const dropOn = async (target: Element, dataTransfer: DataTransfer, where: 'before' | 'after') => {
  const clientY = where === 'before' ? -1 : 1
  target.dispatchEvent(dragEvent('dragover', dataTransfer, clientY))
  target.dispatchEvent(dragEvent('drop', dataTransfer, clientY))
  await flushPromises()
}

const dragRow = (wrapper: Wrapper, index: number) => {
  const dataTransfer = createDataTransfer()
  getRows(wrapper)[index].element.dispatchEvent(dragEvent('dragstart', dataTransfer))
  return dataTransfer
}

const dragIn = (dataTransfer: DataTransfer, getTracks: () => Promise<Track[]>) =>
  startDrag(dragEvent('dragstart', dataTransfer) as unknown as DragEvent, { getTracks }, [
    'British Steel'
  ])

describe('CurrentPlaylist', () => {
  enableAutoUnmount(afterEach)

  beforeEach(async () => {
    document.body.innerHTML = ''
    showErrorMessage.mockClear()
    const { stop, clear, append, repeatMode } = usePlayer()
    repeatMode.value = 'off'
    await stop()
    await clear()
    await append(overkill)
  })

  it('lists the tracks of the playlist, and sums them up below', () => {
    const wrapper = mountPlaylist()
    const rows = getRows(wrapper)
    expect(rows).toHaveLength(3)
    expect(rows[1].text()).toContain('Stay Clean')
    expect(rows[1].text()).toContain('Motörhead')
    expect(rows[1].text()).toContain('1979')
    expect(wrapper.find('tfoot [data-testid="music-playlist-summary"]').text()).toBe(
      '3 tracks · 10:48'
    )
  })

  it('follows a change of the language', async () => {
    const wrapper = mountPlaylist()
    const getHeads = () => wrapper.findAll('thead th').map((head) => head.text())
    expect(getHeads()).toContain('Artist')

    gettext.current = 'de'
    await nextTick()
    expect(getHeads()).toContain('Interpret')
    expect(wrapper.find('[data-testid="music-playlist-summary"]').text()).toBe('3 Titel · 10:48')
  })

  it('leaves album and year out while it is narrow', async () => {
    const resized: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(onResize: () => void) {
          resized.push(onResize)
        }
        observe() {}
        disconnect() {}
      }
    )
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    const getColumns = (wrapper: ReturnType<typeof mountPlaylist>) =>
      wrapper.findAll('thead th[aria-sort] button').map((column) => column.text())

    const wrapper = mountPlaylist()
    await nextTick()
    expect(getColumns(wrapper)).toEqual(['Title', 'Artist', 'Length'])

    width.mockReturnValue(900)
    resized.forEach((onResize) => onResize())
    await nextTick()
    expect(getColumns(wrapper)).toEqual(['Title', 'Artist', 'Album', 'Year', 'Length'])

    width.mockRestore()
    vi.unstubAllGlobals()
  })

  it('starts with the first track that gets appended to an empty playlist', () => {
    const wrapper = mountPlaylist()
    const [first, second] = getRows(wrapper)
    expect(first.find('[aria-current="true"]').exists()).toBe(true)
    expect(first.find('[data-icon="volume-up"]').exists()).toBe(true)
    expect(second.find('[aria-current]').exists()).toBe(false)
    expect(second.find('[data-icon="play"]').exists()).toBe(true)
  })

  it('shows no number in front of a track', () => {
    expect(getRows(mountPlaylist())[1].text()).toMatch(/^Stay Clean/)
  })

  it('keeps playing the current track when more tracks get appended', async () => {
    await usePlayer().append(britishSteel.slice(0, 2))
    expect(unref(usePlayer().currentTrack)?.title).toBe('Overkill')
    expect(getRows(mountPlaylist())).toHaveLength(5)
  })

  it('lists a track as often as it got appended', async () => {
    await usePlayer().append(overkill.slice(0, 1))
    const wrapper = mountPlaylist()
    expect(getRows(wrapper)).toHaveLength(4)
    expect(wrapper.findAll('[aria-current="true"]')).toHaveLength(1)
  })

  it('plays a track on a double click', async () => {
    const wrapper = mountPlaylist()
    await getRows(wrapper)[2].find('td:nth-child(3)').trigger('dblclick')
    expect(unref(usePlayer().currentTrack)?.title).toBe(payYourPrice)
    expect(getRows(wrapper)[2].find('[aria-current="true"]').exists()).toBe(true)
  })

  it('plays a track with the button in front of it, which is no click on the row', async () => {
    const wrapper = mountPlaylist()
    const onRowClick = vi.fn()
    getRows(wrapper)[1].element.addEventListener('click', onRowClick)

    await getRows(wrapper)[1].find('[data-testid="music-playlist-play"]').trigger('click')

    expect(unref(usePlayer().currentTrack)?.title).toBe(stayClean)
    expect(onRowClick).not.toHaveBeenCalled()
    expect(getSelected(wrapper)).toEqual([])
  })

  describe('sorting', () => {
    it('sorts by the column whose head gets clicked and the other way round the next time', async () => {
      const wrapper = mountPlaylist()
      const title = wrapper.findAll('th')[1]
      await title.find('button').trigger('click')
      expect(getTitles()).toEqual([payYourPrice, overkillTitle, stayClean])
      expect(title.attributes('aria-sort')).toBe('ascending')

      await title.find('button').trigger('click')
      expect(getTitles()).toEqual([stayClean, overkillTitle, payYourPrice])
      expect(title.attributes('aria-sort')).toBe('descending')
    })

    it('shows no sorting any more after an entry got moved', async () => {
      const wrapper = mountPlaylist()
      const title = wrapper.findAll('th')[1]
      await title.find('button').trigger('click')
      await dropOn(getRows(wrapper)[2].element, dragRow(wrapper, 0), 'after')
      expect(getTitles()).toEqual([overkillTitle, stayClean, payYourPrice])
      expect(title.attributes('aria-sort')).toBe('none')
    })
  })

  describe('selection', () => {
    it('selects the entry that gets clicked', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      await getRows(wrapper)[1].trigger('click')
      expect(getSelected(wrapper)).toEqual([stayClean])
    })

    it('selects one more or less with Ctrl', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      await getRows(wrapper)[2].trigger('click', { ctrlKey: true })
      expect(getSelected(wrapper)).toEqual([overkillTitle, payYourPrice])

      await getRows(wrapper)[0].trigger('click', { ctrlKey: true })
      expect(getSelected(wrapper)).toEqual([payYourPrice])
    })

    it('clears the selection with a click beside the entries', async () => {
      const wrapper = mountPlaylist()
      const { selectedIds } = usePlaylistSelection()
      await getRows(wrapper)[0].trigger('click')
      expect(unref(selectedIds)).toHaveLength(1)
      await wrapper.find('thead').trigger('click')
      expect(unref(selectedIds)).toHaveLength(1)
      await wrapper.find('[data-testid="music-playlist"]').trigger('click')
      expect(unref(selectedIds)).toHaveLength(0)
    })

    it('selects all from the entry selected last with Shift', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[2].trigger('click')
      await getRows(wrapper)[0].trigger('click', { shiftKey: true })
      expect(getSelected(wrapper)).toEqual([overkillTitle, stayClean, payYourPrice])

      await getRows(wrapper)[1].trigger('click', { shiftKey: true })
      expect(getSelected(wrapper)).toEqual([stayClean, payYourPrice])
    })

    it('moves through the playlist with the arrow keys and extends with Shift', async () => {
      const wrapper = mountPlaylist()
      await press('ArrowDown')
      expect(getSelected(wrapper)).toEqual([overkillTitle])

      await press('ArrowDown')
      await press('ArrowDown', { shiftKey: true })
      expect(getSelected(wrapper)).toEqual([stayClean, payYourPrice])

      await press('ArrowUp', { shiftKey: true })
      expect(getSelected(wrapper)).toEqual([stayClean])

      await press('ArrowUp')
      expect(getSelected(wrapper)).toEqual([overkillTitle])
    })

    it('selects all entries with Ctrl+A and none with Escape', async () => {
      const wrapper = mountPlaylist()
      await press('a', { ctrlKey: true })
      expect(getSelected(wrapper)).toHaveLength(3)

      await press('Escape')
      expect(getSelected(wrapper)).toEqual([])
    })

    it('removes the selected entries with Delete and goes on with the one after them', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      await press('Delete')
      expect(getTitles()).toEqual([stayClean, payYourPrice])
      expect(getSelected(wrapper)).toEqual([stayClean])
      expect(unref(usePlayer().currentTrack)?.title).toBe('Overkill')

      await press('Delete')
      await press('Delete')
      expect(getTitles()).toEqual([])
    })

    it('leaves the keys alone while the user types', async () => {
      const wrapper = mountPlaylist()
      const input = document.createElement('input')
      document.body.append(input)
      await getRows(wrapper)[0].trigger('click')
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
      await flushPromises()
      expect(getTitles()).toHaveLength(3)
    })
  })

  describe('menu', () => {
    it('names what it is about, which the drawer of a small screen covers', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].trigger('contextmenu')
      expect(wrapper.find('#music-playlist-menu').attributes('data-title')).toBe(stayClean)

      await getRows(wrapper)[2].trigger('click', { ctrlKey: true })
      await getRows(wrapper)[1].find('[data-testid="menu-button"]').trigger('click')
      expect(getRows(wrapper)[1].find('.oc-drop').attributes('data-title')).toBe('2 tracks')
    })

    it('opens at the pointer for the entry that gets right-clicked and selects it', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].trigger('contextmenu')
      expect(getSelected(wrapper)).toEqual([stayClean])
      expect(wrapper.find('#music-playlist-menu').attributes('data-at-pointer')).toBe('true')
      expect(getRows(wrapper)[1].find('.oc-drop').exists()).toBe(false)
      expect(getMenuActions(wrapper)).toEqual(['play', 'queue', 'stop-after', 'remove'])
    })

    it('opens at the button of an entry', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].find('[data-testid="menu-button"]').trigger('click')
      expect(getSelected(wrapper)).toEqual([stayClean])
      expect(getRows(wrapper)[1].find('.oc-drop').exists()).toBe(true)
      expect(wrapper.find('#music-playlist-menu').exists()).toBe(false)
      expect(getMenuActions(wrapper)).toEqual(['play', 'queue', 'stop-after', 'remove'])
    })

    it('plays the entry', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[2].trigger('contextmenu')
      await wrapper.find('[data-action="play"]').trigger('click')
      expect(unref(usePlayer().currentTrack)?.title).toBe(payYourPrice)
      expect(getSelected(wrapper)).toEqual([payYourPrice])
    })

    it('keeps a selection of several entries and removes them all', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      await getRows(wrapper)[1].trigger('click', { shiftKey: true })
      await getRows(wrapper)[0].trigger('contextmenu')
      expect(getSelected(wrapper)).toEqual([overkillTitle, stayClean])
      expect(getMenuActions(wrapper)).toEqual(['queue', 'remove'])

      await wrapper.find('[data-action="remove"]').trigger('click')
      await flushPromises()
      expect(getTitles()).toEqual([payYourPrice])
      expect(unref(usePlayer().currentTrack)?.title).toBe('Overkill')
    })
  })

  describe('queue', () => {
    const getQueued = (wrapper: Wrapper) =>
      getRows(wrapper).map((row) => row.find('[data-testid="music-playlist-queued"]'))

    it('numbers the entries in the order they got queued', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[2].trigger('contextmenu')
      expect(wrapper.find('[data-action="queue"]').text()).toBe('Add to queue')
      await wrapper.find('[data-action="queue"]').trigger('click')
      await getRows(wrapper)[1].trigger('contextmenu')
      await wrapper.find('[data-action="queue"]').trigger('click')

      const [current, second, third] = getQueued(wrapper)
      expect(current.exists()).toBe(false)
      expect(second.text()).toBe('2')
      expect(third.text()).toBe('1')
      expect(third.attributes('title')).toBe('Number 1 in the queue')
      expect(getRows(wrapper)[2].findAll('td')[1].text()).toContain(payYourPrice)
    })

    it('takes a queued entry out of the queue again', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[2].trigger('contextmenu')
      await wrapper.find('[data-action="queue"]').trigger('click')
      await getRows(wrapper)[2].trigger('contextmenu')
      expect(wrapper.find('[data-action="queue"]').text()).toBe('Remove from queue')

      await wrapper.find('[data-action="queue"]').trigger('click')
      expect(getQueued(wrapper).some((number) => number.exists())).toBe(false)
    })

    it('offers no queue for the entry that plays', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('contextmenu')
      expect(getMenuActions(wrapper)).toEqual(['play', 'stop-after', 'remove'])
    })
  })

  it('marks the track that repeats', async () => {
    const { repeatMode, next } = usePlayer()
    const wrapper = mountPlaylist()
    const getRepeated = () =>
      getRows(wrapper).map((row) => row.find('[data-testid="music-playlist-repeated"]').exists())
    expect(getRepeated()).toEqual([false, false, false])

    repeatMode.value = 'track'
    await flushPromises()
    expect(getRepeated()).toEqual([true, false, false])

    await next()
    await flushPromises()
    expect(getRepeated()).toEqual([false, true, false])
  })

  describe('stop after a track', () => {
    const getStops = (wrapper: Wrapper) =>
      getRows(wrapper).map((row) => row.find('[data-testid="music-playlist-stop-after"]').exists())

    it('marks the entry that playback stops after', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].trigger('contextmenu')
      expect(wrapper.find('[data-action="stop-after"]').text()).toBe('Stop after this track')
      await wrapper.find('[data-action="stop-after"]').trigger('click')
      expect(getStops(wrapper)).toEqual([false, true, false])
    })

    it('takes the mark back', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].trigger('contextmenu')
      await wrapper.find('[data-action="stop-after"]').trigger('click')
      await getRows(wrapper)[1].trigger('contextmenu')
      expect(wrapper.find('[data-action="stop-after"]').text()).toBe(
        'Keep playing after this track'
      )

      await wrapper.find('[data-action="stop-after"]').trigger('click')
      expect(getStops(wrapper)).toEqual([false, false, false])
    })

    it('shares the mark with the number of the queue', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[1].trigger('contextmenu')
      await wrapper.find('[data-action="queue"]').trigger('click')
      await getRows(wrapper)[1].trigger('contextmenu')
      await wrapper.find('[data-action="stop-after"]').trigger('click')

      const queued = getRows(wrapper)[1].find('[data-testid="music-playlist-queued"]')
      const stop = getRows(wrapper)[1].find('[data-testid="music-playlist-stop-after"]')
      expect(queued.text()).toBe('1')
      expect(stop.element.parentElement).toBe(queued.element.parentElement)
    })
  })

  describe('drag and drop', () => {
    it('moves the dragged entry to where it gets dropped', async () => {
      const wrapper = mountPlaylist()
      await dropOn(getRows(wrapper)[2].element, dragRow(wrapper, 0), 'after')
      expect(getTitles()).toEqual([stayClean, payYourPrice, overkillTitle])
      expect(unref(usePlayer().currentTrack)?.title).toBe(overkillTitle)

      await dropOn(getRows(wrapper)[0].element, dragRow(wrapper, 2), 'before')
      expect(getTitles()).toEqual([overkillTitle, stayClean, payYourPrice])
    })

    it('selects an entry that gets dragged', async () => {
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      dragRow(wrapper, 1)
      await flushPromises()
      expect(getSelected(wrapper)).toEqual([stayClean])
    })

    it('moves all selected entries when one of them gets dragged', async () => {
      await usePlayer().append(britishSteel.slice(0, 1))
      const wrapper = mountPlaylist()
      await getRows(wrapper)[0].trigger('click')
      await getRows(wrapper)[2].trigger('click', { ctrlKey: true })
      await dropOn(getRows(wrapper)[3].element, dragRow(wrapper, 2), 'after')
      expect(getTitles()).toEqual([stayClean, 'Rapid Fire', overkillTitle, payYourPrice])
      expect(getSelected(wrapper)).toEqual([overkillTitle, payYourPrice])
    })

    it('hands all dragged entries to the picture at the pointer', async () => {
      const wrapper = mountPlaylist()
      dragRow(wrapper, 1)
      expect(unref(ghost)?.tracks?.map(({ title }) => title)).toEqual([stayClean])

      await getRows(wrapper)[0].trigger('click')
      await getRows(wrapper)[2].trigger('click', { ctrlKey: true })
      dragRow(wrapper, 2)
      expect(unref(ghost)?.tracks?.map(({ title }) => title)).toEqual([overkillTitle, payYourPrice])
    })

    it('shows where a drop goes', async () => {
      const wrapper = mountPlaylist()
      const dataTransfer = dragRow(wrapper, 0)
      const over = dragEvent('dragover', dataTransfer, 1)
      getRows(wrapper)[1].element.dispatchEvent(over)
      await flushPromises()
      expect(over.defaultPrevented).toBe(true)
      expect(wrapper.find('[data-testid="music-playlist-drop-line"]').exists()).toBe(true)

      wrapper.element.dispatchEvent(dragEvent('dragleave', dataTransfer))
      await flushPromises()
      expect(wrapper.find('[data-testid="music-playlist-drop-line"]').exists()).toBe(false)
    })

    it('puts tracks that get dragged in from elsewhere where they get dropped', async () => {
      const wrapper = mountPlaylist()
      const dataTransfer = createDataTransfer()
      dragIn(dataTransfer, async () => britishSteel.slice(0, 2))
      await dropOn(getRows(wrapper)[1].element, dataTransfer, 'before')
      expect(getTitles()).toEqual([
        overkillTitle,
        'Rapid Fire',
        'Metal Gods',
        stayClean,
        payYourPrice
      ])
    })

    it('takes tracks that get dropped on an empty playlist', async () => {
      await usePlayer().stop()
      await usePlayer().clear()
      const wrapper = mountPlaylist()
      const dataTransfer = createDataTransfer()
      dragIn(dataTransfer, async () => britishSteel.slice(0, 1))
      await dropOn(
        wrapper.find('[data-testid="music-playlist-empty"]').element,
        dataTransfer,
        'before'
      )
      expect(getTitles()).toEqual(['Rapid Fire'])
      expect(unref(usePlayer().currentTrack)?.title).toBe('Rapid Fire')
    })

    it('tells when the tracks of a drop could not be loaded', async () => {
      const wrapper = mountPlaylist()
      const dataTransfer = createDataTransfer()
      dragIn(dataTransfer, () => Promise.reject(new Error('gone')))
      await dropOn(getRows(wrapper)[0].element, dataTransfer, 'before')
      expect(getTitles()).toHaveLength(3)
      expect(showErrorMessage).toHaveBeenCalledOnce()
    })

    it('takes no drag of something else', async () => {
      const wrapper = mountPlaylist()
      const dataTransfer = createDataTransfer()
      dataTransfer.setData('text/plain', 'Overkill')
      const over = dragEvent('dragover', dataTransfer, 1)
      getRows(wrapper)[1].element.dispatchEvent(over)
      await flushPromises()
      expect(over.defaultPrevented).toBe(false)
      expect(wrapper.find('[data-testid="music-playlist-drop-line"]').exists()).toBe(false)
    })
  })
})
