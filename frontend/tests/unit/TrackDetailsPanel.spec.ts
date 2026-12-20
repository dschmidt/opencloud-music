import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { unref } from 'vue'
import TrackDetailsPanel from '../../src/components/TrackDetailsPanel.vue'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { usePlaylistSelection } from '../../src/components/playlist/playlistSelection'
import { createFakeEngine } from './fixtures/fakeEngine'
import { getAlbumTracks } from './fixtures/library'

connectEngine(createFakeEngine)

const mountPanel = () => mount(TrackDetailsPanel, { global: { stubs: { CoverImage: true } } })

describe('TrackDetailsPanel', () => {
  it('shows the selected entries of the playlist', async () => {
    const { append, playlist } = usePlayer()
    const { select, clear } = usePlaylistSelection()
    await append(await getAlbumTracks('al-overkill'))
    const wrapper = mountPanel()
    const summary = () => wrapper.find('[data-testid="music-track-details-summary"]')
    expect(summary().text()).toBe('Select a track in the playlist to see its details.')

    const [first, second] = unref(playlist)
    select(first.id)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('dd').text()).toBe(first.track.title)

    select(second.id, 'toggle')
    await wrapper.vm.$nextTick()
    expect(summary().text()).toMatch(/^2 tracks, \d+:\d\d$/)
    clear()
  })
})
