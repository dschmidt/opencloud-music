import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import DragGhost from '../../src/components/DragGhost.vue'
import { startDrag, type Dragged } from '../../src/player/dragging'
import type { Track } from '../../src/library/types'
import { createDataTransfer } from './fixtures/dataTransfer'

const CoverImage = defineComponent({
  props: { coverArt: { type: String, default: undefined } },
  render() {
    return h('i', { 'data-cover': this.coverArt })
  }
})

const getGhost = () => document.body.querySelector<HTMLElement>('[data-testid="music-drag-ghost"]')
const getLabel = () =>
  document.body.querySelector('[data-testid="music-drag-ghost-label"]')?.textContent
const getCovers = () =>
  [...document.body.querySelectorAll('[data-testid="music-drag-ghost-cover"]')].map((cover) =>
    cover.getAttribute('data-cover')
  )

const getTrack = (title: string, album: string): Track => ({
  id: `tr-${title}`,
  title,
  artist: 'Motörhead',
  album,
  albumId: `al-${album}`,
  duration: 180,
  coverArt: `co-${title}`
})
const overkill = [getTrack('Overkill', 'Overkill'), getTrack('Stay Clean', 'Overkill')]
const bomber = [getTrack('Dead Men Tell No Tales', 'Bomber'), getTrack('Lawman', 'Bomber')]

const drag = async (payload: Dragged, names: string[], tracks?: Track[]) => {
  const source = document.body.appendChild(document.createElement('div'))
  const dataTransfer = createDataTransfer()
  source.addEventListener('dragstart', (event) =>
    startDrag(event as DragEvent, payload, names, tracks)
  )
  source.dispatchEvent(
    Object.assign(new Event('dragstart'), { dataTransfer, clientX: 100, clientY: 40 })
  )
  await flushPromises()
  return { source, setDragImage: dataTransfer.setDragImage }
}
const dragEntries = (tracks: Track[]) =>
  drag(
    { entryIds: tracks.map((_, index) => index) },
    tracks.map(({ title }) => title),
    tracks
  )

describe('DragGhost', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    mount(DragGhost, { attachTo: document.body, global: { stubs: { CoverImage } } })
  })

  it('shows a dragged track with its cover and its title', async () => {
    expect(getGhost()).toBeNull()

    await dragEntries(overkill.slice(0, 1))
    expect(getCovers()).toEqual(['co-Overkill'])
    expect(getLabel()).toBe('Overkill')
  })

  it('names the album when all dragged tracks are from it', async () => {
    await dragEntries(overkill)
    expect(getCovers()).toEqual(['co-Overkill'])
    expect(getLabel()).toBe('2 tracks from Overkill')
  })

  it('stacks the covers of the albums and counts tracks and albums', async () => {
    await dragEntries([...overkill, ...bomber])
    expect(getCovers()).toEqual(['co-Overkill', 'co-Dead Men Tell No Tales'])
    expect(getLabel()).toBe('4 tracks from 2 albums')
  })

  it('stacks four covers at most', async () => {
    const albums = ['Overkill', 'Bomber', 'Ace of Spades', 'Iron Fist', 'Another Perfect Day']
    await dragEntries(albums.map((album) => getTrack(album, album)))
    expect(getCovers()).toHaveLength(4)
    expect(getLabel()).toBe('5 tracks from 5 albums')
  })

  it('names what is dragged until its tracks are loaded', async () => {
    let load: (tracks: Track[]) => void = () => {}
    const loading = new Promise<Track[]>((resolve) => (load = resolve))
    await drag({ getTracks: () => loading }, ['Overkill', 'Bomber', 'Ace of Spades'])
    expect(getCovers()).toEqual([])
    expect(getLabel()).toBe('Overkill and 2 more')

    load([...overkill, ...bomber])
    await flushPromises()
    expect(getCovers()).toHaveLength(2)
    expect(getLabel()).toBe('4 tracks from 2 albums')
  })

  it('keeps the name when the tracks can not be loaded', async () => {
    await drag({ getTracks: () => Promise.reject(new Error('gone')) }, ['Overkill'])
    expect(getCovers()).toEqual([])
    expect(getLabel()).toBe('Overkill')
  })

  it('follows the pointer in place of the picture a browser takes', async () => {
    const { setDragImage } = await dragEntries(overkill)
    expect(setDragImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), 0, 0)
    expect(getGhost()?.style.transform).toBe('translate(116px, 56px)')

    document.dispatchEvent(Object.assign(new Event('dragover'), { clientX: 300, clientY: 200 }))
    await flushPromises()
    expect(getGhost()?.style.transform).toBe('translate(316px, 216px)')
  })

  it('is gone when the drag ends', async () => {
    const { source } = await dragEntries(overkill)
    source.dispatchEvent(new Event('dragend'))
    await flushPromises()
    expect(getGhost()).toBeNull()
  })
})
