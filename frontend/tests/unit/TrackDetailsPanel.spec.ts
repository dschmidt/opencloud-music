import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { unref } from 'vue'
import TrackDetailsPanel from '../../src/components/TrackDetailsPanel.vue'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { usePlaylistSelection } from '../../src/components/playlist/playlistSelection'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, getAlbumTracks } from './fixtures/library'

connectEngine(createFakeEngine)

const mountPanel = () => mount(TrackDetailsPanel, { global: { stubs: { CoverImage: true } } })

describe('TrackDetailsPanel', () => {
  it('shows the selected entries of the playlist, and what plays without one', async () => {
    const { append, playlist, stop } = usePlayer()
    const { select, clear } = usePlaylistSelection()
    await append(await getAlbumTracks('al-overkill'))
    const wrapper = mountPanel()
    const summary = () => wrapper.find('[data-testid="music-track-details-summary"]')
    const [first, second] = unref(playlist)
    expect(wrapper.find('dd').text()).toBe(first.track.title)
    await stop()
    expect(summary().text()).toBe('Select a track in the playlist to see its details.')

    select(first.id)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('dd').text()).toBe(first.track.title)

    select(second.id, 'toggle')
    await wrapper.vm.$nextTick()
    expect(summary().text()).toMatch(/^2 tracks, \d+:\d\d$/)
    clear()
  })

  it('shows the station that plays until an entry gets selected', async () => {
    const { append, playlist, tuneIn, stop } = usePlayer()
    const { select, clear, isCurrentDetailed } = usePlaylistSelection()
    await append(await getAlbumTracks('al-overkill'))
    await tuneIn(bob)
    const wrapper = mountPanel()
    const values = () => wrapper.findAll('dd').map((value) => value.text())
    expect(values()).toEqual(['Radio BOB', 'http://bob.test/live', 'https://bob.test'])
    expect(wrapper.find('a').attributes('href')).toBe('https://bob.test')
    expect(unref(isCurrentDetailed)).toBe(true)

    const [entry] = unref(playlist)
    select(entry.id)
    await wrapper.vm.$nextTick()
    expect(values()[0]).toBe(entry.track.title)
    expect(unref(isCurrentDetailed)).toBe(false)

    clear()
    await stop()
    expect(wrapper.findAll('dd')).toHaveLength(0)
  })
})
