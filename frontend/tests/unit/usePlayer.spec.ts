import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unref } from 'vue'
import type { Track } from '../../src/library/types'
import { connectEngine, handOver, usePlayer } from '../../src/player/usePlayer'
import { createFakeEngine } from './fixtures/fakeEngine'
import { bob, getAlbumTracks, wacken } from './fixtures/library'

connectEngine(createFakeEngine)

const [first, second, third] = await getAlbumTracks('al-overkill')
const [rapidFire, metalGods] = await getAlbumTracks('al-british-steel')
const {
  playlist,
  queue,
  stopAfterId,
  currentEntry,
  currentTrack,
  isPlaying,
  isSounding,
  isShuffled,
  repeatMode,
  position,
  progress,
  volume,
  sorting,
  append,
  replace,
  playNow,
  tuneIn,
  updateStation,
  enqueue,
  insert,
  move,
  sort,
  playEntry,
  toggleQueued,
  toggleStopAfter,
  toggleStopAfterQueue,
  stop,
  toggleShuffle,
  remove,
  clear,
  togglePlay,
  seek,
  setVolume,
  toggleMute,
  next,
  previous
} = usePlayer()

const pass = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)
const getTitles = () => unref(playlist).map(({ track }) => track.title)
const getIds = () => unref(playlist).map(({ id }) => id)

describe('usePlayer', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    repeatMode.value = 'off'
    await stop()
    await clear()
    await append([first, second, third])
  })

  afterEach(async () => {
    await stop()
    await clear()
    vi.useRealTimers()
  })

  it('lets the time of the current track pass while it plays', () => {
    pass(30)
    expect(unref(position)).toBe(30)
  })

  it('has the progress one interval ahead until the track pauses', async () => {
    pass(30)
    expect(unref(progress)).toBeCloseTo((30.25 / first.duration) * 100)

    await togglePlay()
    expect(unref(progress)).toBeCloseTo((30 / first.duration) * 100)
  })

  it('plays a station outside of the playlist', async () => {
    const titles = getTitles()
    await tuneIn(bob)
    expect(getTitles()).toEqual(titles)
    expect(unref(currentTrack)?.title).toBe('Radio BOB')
    expect(unref(currentEntry)).toBeUndefined()
    expect(unref(progress)).toBe(100)

    await next()
    await append([first])
    await clear()
    expect(unref(currentTrack)?.title).toBe('Radio BOB')

    expect(unref(isSounding)).toBe(true)
    await togglePlay()
    expect(unref(isPlaying)).toBe(false)
    expect(unref(isSounding)).toBe(false)
    await tuneIn(bob)
    expect(unref(isPlaying)).toBe(true)
  })

  it.each([
    ['playing tracks', playNow],
    ['replacing the playlist', replace]
  ])('ends a station by %s', async (_, play) => {
    await tuneIn(wacken)
    await play([second])
    expect(unref(currentTrack)?.title).toBe(second.title)
    expect(unref(isPlaying)).toBe(true)
  })

  it('takes over what changed about a station', async () => {
    await tuneIn(bob)
    updateStation({ ...bob, title: 'BOB' })
    expect(unref(currentTrack)?.title).toBe('BOB')
  })

  it('keeps the position while paused', async () => {
    pass(30)
    await togglePlay()
    pass(10)
    expect(unref(position)).toBe(30)

    await togglePlay()
    pass(5)
    expect(unref(position)).toBe(35)
  })

  it('goes on from where it got moved to', async () => {
    pass(30)
    await seek(100)
    expect(unref(position)).toBe(100)
    pass(5)
    expect(unref(position)).toBe(105)
  })

  it('stays where it got moved to while paused', async () => {
    await togglePlay()
    await seek(first.duration + 60)
    pass(5)
    expect(unref(position)).toBe(first.duration)
  })

  it('goes on with the next track when one ends', () => {
    pass(first.duration + 1)
    expect(unref(currentTrack)?.title).toBe(second.title)
    expect(unref(position)).toBe(1)
    expect(unref(isPlaying)).toBe(true)
  })

  it('goes on with what follows in the playlist after it changed', async () => {
    await remove([unref(playlist)[1].id])
    pass(first.duration)
    expect(unref(currentTrack)?.title).toBe(third.title)
  })

  it('stops after the last track', () => {
    pass(first.duration + second.duration + third.duration)
    expect(unref(currentTrack)?.title).toBe(third.title)
    expect(unref(isPlaying)).toBe(false)
    expect(unref(position)).toBe(0)
  })

  it('starts over after the last track when it repeats the playlist', () => {
    repeatMode.value = 'playlist'
    pass(first.duration + second.duration + third.duration + 1)
    expect(unref(currentTrack)?.title).toBe(first.title)
    expect(unref(isPlaying)).toBe(true)
  })

  it('repeats a single track again and again', async () => {
    await stop()
    await clear()
    await append([first])
    repeatMode.value = 'playlist'
    pass(first.duration * 2 + 1)
    expect(unref(isPlaying)).toBe(true)
    expect(unref(position)).toBe(1)
  })

  describe('repeating a track', () => {
    beforeEach(() => {
      repeatMode.value = 'track'
    })

    it('plays the current track again when it ends', () => {
      pass(first.duration * 2 + 1)
      expect(unref(currentTrack)?.title).toBe(first.title)
      expect(unref(isPlaying)).toBe(true)
      expect(unref(position)).toBe(1)
    })

    it('goes to the next track when asked to and repeats that one', async () => {
      await next()
      pass(second.duration + 1)
      expect(unref(currentTrack)?.title).toBe(second.title)
      expect(unref(position)).toBe(1)
    })

    it('lets the queue wait as long as the track repeats', () => {
      const payYourPrice = unref(playlist)[2].id
      toggleQueued([payYourPrice])
      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(first.title)
      expect(unref(queue)).toEqual([payYourPrice])
    })

    it('stops after the track when that was asked for', () => {
      toggleStopAfter(unref(playlist)[0].id)
      pass(first.duration + 1)
      expect(unref(currentTrack)).toBeUndefined()
    })
  })

  it('goes through the ways to repeat', () => {
    const { cycleRepeat } = usePlayer()
    const seen = [1, 2, 3].map(() => {
      cycleRepeat()
      return unref(repeatMode)
    })
    expect(seen).toEqual(['playlist', 'track', 'off'])
  })

  it('keeps playing when skipping to the next track', async () => {
    pass(30)
    await next()
    expect(unref(currentTrack)?.title).toBe(second.title)
    expect(unref(position)).toBe(0)
    expect(unref(isPlaying)).toBe(true)
  })

  describe('order', () => {
    it('puts tracks in front of an entry', async () => {
      await insert([rapidFire], getIds()[1])
      expect(getTitles()).toEqual([first.title, rapidFire.title, second.title, third.title])
      expect(unref(currentTrack)?.title).toBe(first.title)
    })

    it('moves entries in front of another one and keeps their order', () => {
      const [overkill, stayClean, payYourPrice] = getIds()
      move([payYourPrice, overkill], stayClean)
      expect(getTitles()).toEqual([first.title, third.title, second.title])
    })

    it('goes on with what follows the current track after a move', () => {
      const [, stayClean, payYourPrice] = getIds()
      move([payYourPrice], stayClean)
      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(third.title)
    })

    it('moves entries to the end', () => {
      move([getIds()[0]])
      expect(getTitles()).toEqual([second.title, third.title, first.title])
      expect(unref(currentTrack)?.title).toBe(first.title)
    })

    it('moves entries in front of what follows them when one of them is the target', () => {
      const [overkill, stayClean, payYourPrice] = getIds()
      move([overkill, stayClean], overkill)
      expect(getTitles()).toEqual([first.title, second.title, third.title])
      move([overkill, payYourPrice], overkill)
      expect(getTitles()).toEqual([first.title, third.title, second.title])
    })

    it('sorts by a column in both directions', () => {
      sort({ sortBy: 'title', sortDir: 'asc' })
      expect(getTitles()).toEqual([third.title, first.title, second.title])
      expect(unref(sorting)).toEqual({ sortBy: 'title', sortDir: 'asc' })

      sort({ sortBy: 'title', sortDir: 'desc' })
      expect(getTitles()).toEqual([second.title, first.title, third.title])
      expect(unref(currentTrack)?.title).toBe(first.title)
    })

    it('sorts numbers by their value', async () => {
      await append([{ ...rapidFire, duration: 1000 }])
      sort({ sortBy: 'duration', sortDir: 'asc' })
      expect(unref(playlist).map(({ track }) => track.duration)).toEqual([160, 176, 312, 1000])
    })

    it('keeps the order of tracks with the same value', async () => {
      await append([rapidFire])
      sort({ sortBy: 'artist', sortDir: 'asc' })
      expect(getTitles()).toEqual([rapidFire.title, first.title, second.title, third.title])
    })

    it('lists the tracks that lack a value last', async () => {
      await insert([{ ...rapidFire, year: undefined }], getIds()[0])
      sort({ sortBy: 'year', sortDir: 'asc' })
      expect(getTitles().at(-1)).toBe(rapidFire.title)
      sort({ sortBy: 'year', sortDir: 'desc' })
      expect(getTitles().at(-1)).toBe(rapidFire.title)
    })

    it('is sorted until the order changes in another way', async () => {
      sort({ sortBy: 'title', sortDir: 'asc' })
      await remove([getIds()[0]])
      expect(unref(sorting)).toBeDefined()

      move([getIds()[0]])
      expect(unref(sorting)).toBeUndefined()

      sort({ sortBy: 'title', sortDir: 'asc' })
      move([getIds()[0]], getIds()[1])
      expect(unref(sorting)).toBeDefined()

      await append([rapidFire])
      expect(unref(sorting)).toBeUndefined()
    })
  })

  describe('removing what plays', () => {
    const expectPlaying = ({ title }: Track) => {
      expect(unref(currentTrack)?.title).toBe(title)
      expect(unref(isPlaying)).toBe(true)
    }

    it('plays it to its end and goes on with the first one left after it', async () => {
      pass(10)
      const [overkill, stayClean] = getIds()
      await remove([overkill])
      expect(getTitles()).toEqual([second.title, third.title])
      expectPlaying(first)
      expect(unref(position)).toBeCloseTo(10, 0)

      await remove([stayClean])
      pass(first.duration - 10 + 1)
      expectPlaying(third)
    })

    it('goes on with what gets added in its place', async () => {
      const [overkill, stayClean] = getIds()
      await playEntry(unref(playlist)[1])
      await remove([stayClean])
      await enqueue([rapidFire])
      expect(getTitles()).toEqual([first.title, rapidFire.title, third.title])
      await remove([overkill])
      pass(second.duration + 1)
      expectPlaying(rapidFire)
      pass(rapidFire.duration)
      expectPlaying(third)
    })

    it('ends when nothing follows, unless the playlist repeats', async () => {
      await playEntry(unref(playlist)[2])
      await remove([getIds()[2]])
      pass(third.duration + 1)
      expect(unref(currentTrack)).toBeUndefined()

      await playEntry(unref(playlist)[1])
      repeatMode.value = 'playlist'
      await remove([getIds()[1]])
      pass(second.duration + 1)
      expectPlaying(first)
    })

    it('repeats it no more', async () => {
      repeatMode.value = 'track'
      await remove([getIds()[0]])
      pass(first.duration + 1)
      expectPlaying(second)
    })

    it('still stops after it', async () => {
      const [overkill] = getIds()
      toggleStopAfter(overkill)
      await remove([overkill])
      pass(first.duration + 1)
      expect(unref(currentTrack)).toBeUndefined()
      expect(unref(stopAfterId)).toBeUndefined()
    })

    it('steps to the first entry when nothing plays', async () => {
      await stop()
      await previous()
      expect(unref(currentTrack)?.title).toBe(first.title)
    })

    it('steps to the entries around its place', async () => {
      await next()
      await remove([getIds()[1]])
      await previous()
      expectPlaying(first)

      await next()
      expectPlaying(third)
    })

    it('keeps it during a pause, but not at its start', async () => {
      pass(10)
      await togglePlay()
      await remove([getIds()[0]])
      expect(unref(currentTrack)?.title).toBe(first.title)
      await togglePlay()
      expectPlaying(first)

      await next()
      await togglePlay()
      await seek(0)
      await remove([getIds()[0]])
      expect(unref(currentTrack)).toBeUndefined()
    })

    it('plays it to its end when the playlist gets cleared, then what was added since', async () => {
      await clear()
      expectPlaying(first)
      await append([rapidFire])
      expectPlaying(first)
      pass(first.duration + 1)
      expectPlaying(rapidFire)
    })
  })

  describe('tracks that take the place of the playlist', () => {
    it('plays them from the first one', async () => {
      pass(30)
      await replace([rapidFire, metalGods])
      expect(getTitles()).toEqual([rapidFire.title, metalGods.title])
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      expect(unref(isPlaying)).toBe(true)
      expect(unref(position)).toBe(0)
    })

    it('keeps the playlist when there are none', async () => {
      await replace([])
      expect(getTitles()).toEqual([first.title, second.title, third.title])
      expect(unref(currentTrack)?.title).toBe(first.title)
    })
  })

  describe('tracks that play now', () => {
    it('puts them behind the current one, plays the first and keeps the rest', async () => {
      await playNow([rapidFire, metalGods])
      expect(getTitles()).toEqual([
        first.title,
        rapidFire.title,
        metalGods.title,
        second.title,
        third.title
      ])
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      expect(unref(isPlaying)).toBe(true)
      await next()
      await next()
      expect(unref(currentTrack)?.title).toBe(second.title)
    })

    it('plays them at the end of a playlist without a current track', async () => {
      await stop()
      await playNow([rapidFire])
      expect(getTitles()).toEqual([first.title, second.title, third.title, rapidFire.title])
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
    })
  })

  describe('tracks that play next', () => {
    it('puts them behind the current one and goes on behind them', async () => {
      await enqueue([rapidFire, metalGods])
      expect(getTitles()).toEqual([
        first.title,
        rapidFire.title,
        metalGods.title,
        second.title,
        third.title
      ])
      expect(unref(queue)).toHaveLength(2)

      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      pass(rapidFire.duration)
      expect(unref(currentTrack)?.title).toBe(metalGods.title)
      pass(metalGods.duration)
      expect(unref(currentTrack)?.title).toBe(second.title)
      expect(unref(queue)).toEqual([])
    })

    it('puts them behind those that wait already', async () => {
      await enqueue([rapidFire])
      await enqueue([metalGods])
      expect(getTitles().slice(0, 3)).toEqual([first.title, rapidFire.title, metalGods.title])

      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      pass(rapidFire.duration)
      expect(unref(currentTrack)?.title).toBe(metalGods.title)
    })

    it('plays the first of them at once when nothing plays', async () => {
      await stop()
      await clear()
      await enqueue([rapidFire, metalGods])
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      expect(unref(queue)).toEqual([unref(playlist)[1].id])
    })
  })

  describe('stop after a track', () => {
    it('stops when the track ends: nothing is current then', () => {
      toggleStopAfter(getIds()[0])
      pass(first.duration + 1)
      expect(unref(currentTrack)).toBeUndefined()
      expect(unref(isPlaying)).toBe(false)
      expect(unref(stopAfterId)).toBeUndefined()
      expect(unref(playlist)).toHaveLength(3)
    })

    it('stops after a track that plays later', () => {
      toggleStopAfter(getIds()[1])
      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(second.title)

      pass(second.duration)
      expect(unref(currentTrack)).toBeUndefined()
    })

    it('goes on after the track when it is asked for a second time', () => {
      const [overkill] = getIds()
      toggleStopAfter(overkill)
      toggleStopAfter(overkill)
      expect(unref(stopAfterId)).toBeUndefined()

      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(second.title)
    })

    it('stops after one track only', () => {
      const [overkill, stayClean] = getIds()
      toggleStopAfter(overkill)
      toggleStopAfter(stayClean)
      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(second.title)
    })

    it('stops before what waits in the queue', () => {
      const [overkill, , payYourPrice] = getIds()
      toggleQueued([payYourPrice])
      toggleStopAfter(overkill)
      pass(first.duration + 1)
      expect(unref(currentTrack)).toBeUndefined()
      expect(unref(queue)).toEqual([payYourPrice])
    })

    it('forgets about it when another track gets started in the meantime', async () => {
      toggleStopAfter(getIds()[0])
      await next()
      expect(unref(stopAfterId)).toBeUndefined()

      pass(second.duration + 1)
      expect(unref(currentTrack)?.title).toBe(third.title)
    })

    it('forgets about it when the track gets removed', async () => {
      const [, stayClean] = getIds()
      toggleStopAfter(stayClean)
      await remove([stayClean])
      expect(unref(stopAfterId)).toBeUndefined()
    })

    it('starts with the first track again after it stopped', async () => {
      toggleStopAfter(getIds()[1])
      pass(first.duration + second.duration + 2)
      expect(unref(currentTrack)).toBeUndefined()

      await togglePlay()
      expect(unref(currentTrack)?.title).toBe(first.title)
      expect(unref(isPlaying)).toBe(true)
    })
  })

  describe('stop', () => {
    it('ends playback at once: nothing is current then, the playlist stays', async () => {
      pass(30)
      await stop()
      expect(unref(currentTrack)).toBeUndefined()
      expect(unref(isPlaying)).toBe(false)
      expect(getTitles()).toEqual([first.title, second.title, third.title])
    })
  })

  describe('stop after the queue', () => {
    it('stops after the last one that waits', () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([payYourPrice])
      toggleQueued([stayClean])
      toggleStopAfterQueue()
      expect(unref(stopAfterId)).toBe(stayClean)

      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(third.title)
      pass(third.duration)
      expect(unref(currentTrack)?.title).toBe(second.title)
      pass(second.duration)
      expect(unref(currentTrack)).toBeUndefined()
    })

    it('follows the queue as it grows', () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([stayClean])
      toggleStopAfterQueue()
      toggleQueued([payYourPrice])
      expect(unref(stopAfterId)).toBe(payYourPrice)
    })

    it('gives up when nothing waits any more', () => {
      const [, stayClean] = getIds()
      toggleQueued([stayClean])
      toggleStopAfterQueue()
      toggleQueued([stayClean])
      expect(unref(stopAfterId)).toBeUndefined()

      toggleQueued([stayClean])
      expect(unref(stopAfterId)).toBeUndefined()
    })

    it('goes on after the queue when it is asked for a second time', () => {
      const [, stayClean] = getIds()
      toggleQueued([stayClean])
      toggleStopAfterQueue()
      toggleStopAfterQueue()
      expect(unref(stopAfterId)).toBeUndefined()
    })

    it('does nothing with an empty queue', () => {
      toggleStopAfterQueue()
      expect(unref(stopAfterId)).toBeUndefined()
    })
  })

  describe('queue', () => {
    beforeEach(async () => {
      await append([rapidFire])
    })

    it('plays what waits in the queue first and goes on in the playlist after it', () => {
      const [, , payYourPrice] = getIds()
      toggleQueued([payYourPrice])
      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(third.title)
      expect(unref(queue)).toEqual([])

      pass(third.duration)
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
    })

    it('plays the queue in the order it got filled', () => {
      const [, stayClean, payYourPrice, fire] = getIds()
      toggleQueued([fire])
      toggleQueued([stayClean, payYourPrice])
      expect(unref(queue)).toEqual([fire, stayClean, payYourPrice])

      pass(first.duration + 1)
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
      expect(unref(queue)).toEqual([stayClean, payYourPrice])
      pass(rapidFire.duration)
      expect(unref(currentTrack)?.title).toBe(second.title)
    })

    it('queues several entries in the order of the playlist', () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([payYourPrice, stayClean])
      expect(unref(queue)).toEqual([stayClean, payYourPrice])
    })

    it('takes entries out when all of them wait already and adds the missing ones otherwise', () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([payYourPrice])
      toggleQueued([stayClean, payYourPrice])
      expect(unref(queue)).toEqual([payYourPrice, stayClean])

      toggleQueued([stayClean, payYourPrice])
      expect(unref(queue)).toEqual([])
    })

    it('leaves out what plays', () => {
      const [overkill, stayClean] = getIds()
      toggleQueued([overkill, stayClean])
      expect(unref(queue)).toEqual([stayClean])
    })

    it('skips to the queue', async () => {
      const [, , payYourPrice] = getIds()
      toggleQueued([payYourPrice])
      await next()
      expect(unref(currentTrack)?.title).toBe(third.title)
      expect(unref(queue)).toEqual([])
    })

    it('takes an entry out that gets played by hand', async () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([stayClean, payYourPrice])
      await usePlayer().playEntry(unref(playlist)[1])
      expect(unref(queue)).toEqual([payYourPrice])
    })

    it('forgets entries that leave the playlist', async () => {
      const [, stayClean, payYourPrice] = getIds()
      toggleQueued([stayClean, payYourPrice])
      await remove([stayClean])
      expect(unref(queue)).toEqual([payYourPrice])

      await stop()
      await clear()
      expect(unref(queue)).toEqual([])
    })
  })

  describe('shuffle', () => {
    // a random number of 0 turns the four tracks that wait into: third, rapidFire, metalGods, second
    beforeEach(async () => {
      await append([rapidFire, metalGods])
      vi.spyOn(Math, 'random').mockReturnValue(0)
      toggleShuffle()
    })

    afterEach(() => {
      if (unref(isShuffled)) {
        toggleShuffle()
      }
      vi.restoreAllMocks()
    })

    const playToTheEnd = () => {
      const titles: string[] = []
      while (unref(isPlaying)) {
        const track = unref(currentTrack) as typeof first
        titles.push(track.title)
        pass(track.duration)
      }
      return titles
    }

    it('gives every track its turn once, in an order of its own, and stops', () => {
      expect(playToTheEnd()).toEqual([
        first.title,
        third.title,
        rapidFire.title,
        metalGods.title,
        second.title
      ])
    })

    it('goes back to what played before, and on from there again', async () => {
      pass(first.duration)
      await previous()
      expect(unref(currentTrack)?.title).toBe(first.title)

      await next()
      expect(unref(currentTrack)?.title).toBe(third.title)
    })

    it('lets a track take its turn ahead of time, the skipped ones still get theirs', async () => {
      await playEntry(unref(playlist)[1])
      expect(playToTheEnd()).toEqual([second.title, third.title, rapidFire.title, metalGods.title])
    })

    it('gives a new track its turn among those that wait', async () => {
      const [another] = await getAlbumTracks('al-british-steel')
      await append([another])
      const titles = playToTheEnd()
      expect(titles[0]).toBe(first.title)
      expect([...titles].sort()).toEqual([...getTitles()].sort())
    })

    it('goes on in its order when the current track gets removed', async () => {
      await remove([unref(playlist)[0].id])
      expect(playToTheEnd()).toEqual([
        first.title,
        third.title,
        rapidFire.title,
        metalGods.title,
        second.title
      ])
    })

    it('starts over with its order when it repeats the playlist', () => {
      repeatMode.value = 'playlist'
      pass(
        first.duration + second.duration + third.duration + rapidFire.duration + metalGods.duration
      )
      pass(first.duration)
      expect(unref(currentTrack)?.title).toBe(third.title)
    })

    it('goes on in the order of the playlist once it is switched off', () => {
      pass(first.duration)
      toggleShuffle()
      pass(third.duration)
      expect(unref(currentTrack)?.title).toBe(rapidFire.title)
    })
  })

  describe('volume', () => {
    afterEach(async () => {
      await setVolume(1)
      localStorage.clear()
    })

    it('is full at first and stays within its limits', async () => {
      expect(unref(volume)).toBe(1)

      await setVolume(0.4)
      expect(unref(volume)).toBe(0.4)

      await setVolume(7)
      expect(unref(volume)).toBe(1)

      await setVolume(-1)
      expect(unref(volume)).toBe(0)
    })

    it('goes silent and comes back to the volume it had', async () => {
      await setVolume(0.4)
      await toggleMute()
      expect(unref(volume)).toBe(0)

      await toggleMute()
      expect(unref(volume)).toBe(0.4)
    })
  })
})

describe('playback on another device', () => {
  const createRemote = () => createFakeEngine()
  const start = () => playEntry(unref(playlist)[0])

  beforeEach(async () => {
    vi.useFakeTimers()
    await handOver()
    await stop()
    await clear()
    await append([first, second, third])
  })

  afterEach(async () => {
    await handOver()
    await stop()
    await clear()
    vi.useRealTimers()
  })

  it('goes on with the current track where it was, and with the next one after it', async () => {
    await start()
    pass(30)
    const remote = createRemote()

    await handOver(remote)

    expect(await remote.getState()).toMatchObject({
      itemId: unref(playlist)[0].id,
      nextItemId: unref(playlist)[1].id,
      isPlaying: true,
      position: { seconds: 30 }
    })
    expect(unref(isPlaying)).toBe(true)
  })

  it('waits on the device when nothing played', async () => {
    await start()
    pass(30)
    await togglePlay()
    const remote = createRemote()

    await handOver(remote)

    expect(await remote.getState()).toMatchObject({ isPlaying: false, position: { seconds: 30 } })
  })

  it('plays on when a device paused by itself, as one does that another sender takes over', async () => {
    await start()
    const first = createRemote()
    await handOver(first)
    await first.pause()
    expect(unref(isPlaying)).toBe(false)
    const second = createRemote()

    await handOver(second)

    expect(await second.getState()).toMatchObject({ isPlaying: true })
  })

  it('plays on the last device when one hand over follows another at once', async () => {
    await start()
    pass(10)
    const first = createRemote()
    const second = createRemote()

    const moved = handOver(first)
    handOver()
    await handOver(second)
    await moved

    expect(await second.getState()).toMatchObject({ isPlaying: true, position: { seconds: 10 } })
    expect(await first.getState()).toMatchObject({ itemId: undefined })
  })

  it('waits when the caller says so, and stays waiting after it', async () => {
    await start()
    await handOver(createRemote())

    await handOver(undefined, false)
    expect(unref(isPlaying)).toBe(false)

    await handOver(createRemote())
    expect(unref(isPlaying)).toBe(false)
  })

  it('waits on the next device after the playlist came to its end', async () => {
    await clear()
    await append([first])
    await start()
    pass(first.duration + 1)
    expect(unref(isPlaying)).toBe(false)
    const remote = createRemote()

    await handOver(remote)

    expect(await remote.getState()).toMatchObject({ isPlaying: false })
  })

  it('goes on in the page when the device played, and waits there when it did not', async () => {
    await start()
    await handOver(createRemote())
    pass(20)

    await handOver()
    expect(unref(isPlaying)).toBe(true)
    expect(unref(position)).toBe(20)

    await handOver(createRemote())
    await togglePlay()
    await handOver()
    expect(unref(isPlaying)).toBe(false)
  })

  it('hands a station over that is tuned in, from its start', async () => {
    await tuneIn(bob)
    pass(40)
    const remote = createRemote()

    await handOver(remote)

    expect(await remote.getState()).toMatchObject({ isPlaying: true, position: { seconds: 0 } })
    expect(unref(currentTrack)?.id).toBe(bob.id)
  })

  it('keeps the volume of a device apart from the one of the page', async () => {
    await setVolume(0.6)
    const remote = createRemote()
    await handOver(remote)

    await setVolume(0.2)
    await handOver()

    expect(unref(volume)).toBe(0.6)
  })
})

describe('an engine that plays already', () => {
  it('shows what it plays and lets the time pass between its states', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    const { connectEngine, usePlayer: usePlayerAnew } = await import('../../src/player/usePlayer')
    const [track] = await getAlbumTracks('al-overkill')
    const engine = createFakeEngine()
    await engine.load({ id: 7, track }, { autoplay: true, position: 30 })

    connectEngine(() => engine)
    await vi.advanceTimersByTimeAsync(0)
    const { isPlaying, position } = usePlayerAnew()
    expect(unref(isPlaying)).toBe(true)
    expect(unref(position)).toBe(30)

    await vi.advanceTimersByTimeAsync(2000)
    expect(unref(position)).toBe(32)
    vi.useRealTimers()
  })
})
