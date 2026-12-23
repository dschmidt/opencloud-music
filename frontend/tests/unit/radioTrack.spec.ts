import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { unref } from 'vue'
import NowPlaying from '../../src/components/playerBar/NowPlaying.vue'
import { connectRadioTrack, useRadioTrack } from '../../src/player/nowPlaying/useRadioTrack'
import { connectEngine, usePlayer } from '../../src/player/usePlayer'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, wacken } from './fixtures/library'

connectEngine(createFakeEngine)
const { tuneIn, stop, togglePlay } = usePlayer()
const { radioTrack, radioTrackPosition, playedTracks, listeningSince, listenedFor } =
  useRadioTrack()

const start = Date.parse('2026-12-23T03:32:28Z')
const helloween = { artist: 'Helloween', song: 'Eagle Fly Free', startedAt: start, duration: 303 }
const fairWarning = {
  artist: 'Fair Warning',
  song: 'One Step Closer',
  startedAt: start + 303_000,
  duration: 227
}
let current = helloween
let isReadable = true
const request = vi.fn((url: string) => {
  if (!isReadable) {
    return Promise.reject(new TypeError('Failed to fetch'))
  }
  return Promise.resolve(
    url.includes('streamabc')
      ? Response.json({ ...current, start_timestamp: current.startedAt / 1000 })
      : new Response('', { headers: { 'x-audalaxy-channelkey': 'sammet' } })
  )
})
connectRadioTrack(() =>
  Promise.resolve({ request: request as unknown as typeof fetch, openEvents: vi.fn() })
)

const pass = async (seconds: number) => {
  await vi.advanceTimersByTimeAsync(seconds * 1000)
  await flushPromises()
}

describe('the current song of a station', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(start + 60_000)
    current = helloween
    isReadable = true
    request.mockClear()
    await tuneIn(wacken)
    await pass(1)
  })

  afterEach(async () => {
    await stop()
    vi.useRealTimers()
  })

  it('shows with the station, and how far it is', () => {
    expect(unref(radioTrack)).toMatchObject({ title: 'Eagle Fly Free' })
    expect(unref(radioTrackPosition)).toBeCloseTo(61, 0)
    const wrapper = mount(NowPlaying, { global: { stubs: { CurrentCover: true } } })
    expect(wrapper.find('[data-testid="music-player-title"]').text()).toBe('Eagle Fly Free')
    expect(wrapper.find('[data-testid="music-player-subtitle"]').text()).toBe(
      'Helloween · Wacken Radio'
    )
  })

  it('goes on with the next song', async () => {
    await pass(241)
    current = fairWarning
    await pass(5)
    expect(unref(radioTrack)).toMatchObject({ title: 'One Step Closer' })
  })

  it('goes back to the station when no song follows', async () => {
    await pass(260)
    expect(unref(radioTrack)).toBeUndefined()
    current = { ...fairWarning, startedAt: Date.now() }
    await pass(15)
    expect(unref(radioTrack)).toMatchObject({ title: 'One Step Closer' })
  })

  it('keeps the song during a pause without asking for it', async () => {
    await togglePlay()
    await pass(1)
    request.mockClear()
    const played = unref(playedTracks)
    const [since, listened, seconds] = [listeningSince, listenedFor, radioTrackPosition].map(unref)
    await pass(400)
    expect(request).not.toHaveBeenCalled()
    expect(unref(radioTrack)).toMatchObject({ title: 'Eagle Fly Free' })
    expect(unref(radioTrackPosition)).toBe(seconds)
    expect(unref(playedTracks)).toEqual(played)

    current = { ...fairWarning, startedAt: Date.now() }
    await togglePlay()
    await pass(5)
    expect(unref(radioTrack)).toMatchObject({ title: 'One Step Closer' })
    expect(unref(listeningSince)).toBe(since)
    expect(unref(listenedFor)).toBeGreaterThan((listened as number) + 4)
    expect(unref(listenedFor)).toBeLessThan((listened as number) + 7)
  })

  it('leaves a station alone that tells nothing', async () => {
    isReadable = false
    await tuneIn(bob)
    await pass(1)
    expect(unref(radioTrack)).toBeUndefined()
    request.mockClear()
    await pass(120)
    expect(request).not.toHaveBeenCalled()
  })

  it('remembers what each station played, without the current song', async () => {
    const getTitles = () => unref(playedTracks).map(({ title }) => title)
    await tuneIn({
      ...wacken,
      id: 'st-history',
      station: { ...wacken.station!, streamUrl: 'https://history.test' }
    })
    const since = Date.now()
    await pass(1)
    expect(unref(listeningSince)).toBe(since)
    expect(getTitles()).toEqual([])

    await pass(245)
    current = fairWarning
    await pass(16)
    expect(unref(radioTrack)).toMatchObject({ title: 'One Step Closer' })
    expect(getTitles()).toEqual(['Eagle Fly Free'])
    expect(unref(playedTracks)[0].startedAt).toBe(start)

    await pass(240)
    expect(unref(radioTrack)).toBeUndefined()
    expect(getTitles()).toEqual(['One Step Closer', 'Eagle Fly Free'])

    await tuneIn(bob)
    expect(getTitles()).toEqual([])
  })

  it('lists a track without a start of its own once, by when it was heard of', async () => {
    current = { ...helloween, startedAt: 0, duration: 0 }
    await tuneIn({
      ...wacken,
      id: 'st-titles',
      station: { ...wacken.station!, streamUrl: 'https://titles.test' }
    })
    const since = Date.now()
    await pass(95)
    expect(unref(playedTracks)).toEqual([])
    current = { ...fairWarning, startedAt: 0, duration: 0 }
    await pass(30)
    expect(unref(playedTracks)).toHaveLength(1)
    expect(unref(playedTracks)[0]).toMatchObject({ title: 'Eagle Fly Free' })
    expect(unref(playedTracks)[0].startedAt - since).toBeLessThan(1000)
  })
})
