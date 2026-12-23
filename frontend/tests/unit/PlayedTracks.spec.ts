import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import PlayedTracks from '../../src/components/PlayedTracks.vue'

const minute = 60_000
const { playedTracks } = vi.hoisted(() => ({ playedTracks: { value: [] as object[] } }))
vi.mock('../../src/player/nowPlaying/useRadioTrack', () => ({
  useRadioTrack: () => ({ playedTracks: ref(playedTracks.value) })
}))

const mountTracks = () =>
  mount(PlayedTracks, {
    global: { stubs: { CoverImage: true, OcButton: { template: '<button><slot /></button>' } } }
  })

describe('PlayedTracks', () => {
  it('shows nothing before a song ended', () => {
    playedTracks.value = []
    expect(mountTracks().find('section').exists()).toBe(false)
  })

  it('shows the last songs and how long ago they started, and more of them on demand', async () => {
    const now = Date.now()
    playedTracks.value = Array.from({ length: 20 }, (_, index) => ({
      title: `Song ${index + 1}`,
      artist: 'Helloween',
      duration: index ? undefined : 227,
      startedAt: now - (index + 1) * 5 * minute
    }))
    const wrapper = mountTracks()
    const rows = () => wrapper.findAll('[data-testid="music-played-track"]')
    expect(rows()).toHaveLength(5)
    expect(rows()[0].text()).toContain('Song 1')
    expect(rows()[0].find('time').text()).toBe('5 min. ago')
    expect(rows()[0].find('time').attributes('title')).toMatch(/^Started at .+ \(3:47\)$/)
    expect(rows()[1].find('time').attributes('title')).not.toContain('(')

    const more = () => wrapper.find('[data-testid="music-played-tracks-more"]')
    await more().trigger('click')
    expect(rows()).toHaveLength(15)
    expect(rows()[14].find('time').text()).toBe('1 hr. ago')
    await more().trigger('click')
    expect(rows()).toHaveLength(20)
    expect(more().exists()).toBe(false)
  })
})
