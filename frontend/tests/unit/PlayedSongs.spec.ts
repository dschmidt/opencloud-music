import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import PlayedSongs from '../../src/components/PlayedSongs.vue'

const minute = 60_000
const { playedSongs } = vi.hoisted(() => ({ playedSongs: { value: [] as object[] } }))
vi.mock('../../src/player/nowPlaying/useCurrentSong', () => ({
  useCurrentSong: () => ({ playedSongs: ref(playedSongs.value) })
}))

const mountSongs = () =>
  mount(PlayedSongs, {
    global: { stubs: { CoverImage: true, OcButton: { template: '<button><slot /></button>' } } }
  })

describe('PlayedSongs', () => {
  it('shows nothing before a song ended', () => {
    playedSongs.value = []
    expect(mountSongs().find('section').exists()).toBe(false)
  })

  it('shows the last songs and how long ago they started, and more of them on demand', async () => {
    const now = Date.now()
    playedSongs.value = Array.from({ length: 20 }, (_, index) => ({
      song: { title: `Song ${index + 1}`, artist: 'Helloween', duration: index ? undefined : 227 },
      at: now - (index + 1) * 5 * minute
    }))
    const wrapper = mountSongs()
    const rows = () => wrapper.findAll('[data-testid="music-played-song"]')
    expect(rows()).toHaveLength(5)
    expect(rows()[0].text()).toContain('Song 1')
    expect(rows()[0].find('time').text()).toBe('5 min. ago')
    expect(rows()[0].find('time').attributes('title')).toMatch(/^Started at .+ \(3:47\)$/)
    expect(rows()[1].find('time').attributes('title')).not.toContain('(')

    const more = () => wrapper.find('[data-testid="music-played-songs-more"]')
    await more().trigger('click')
    expect(rows()).toHaveLength(15)
    expect(rows()[14].find('time').text()).toBe('1 hr. ago')
    await more().trigger('click')
    expect(rows()).toHaveLength(20)
    expect(more().exists()).toBe(false)
  })
})
