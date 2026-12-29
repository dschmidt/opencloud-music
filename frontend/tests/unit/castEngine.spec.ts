import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CastMedia } from '../../src/cast/castPkg'
import { MAX_FAILURES_IN_A_ROW } from '../../src/player/audioEngine'
import { canPlay, createCastEngine, type CastEngine } from '../../src/player/castEngine'
import type { EngineItem, EngineState } from '../../src/player/engine'
import { createFakeCastSession, type FakeCastSession } from './fixtures/fakeCastSession'
import { getAlbumTracks } from './fixtures/library'

const [first, second, third] = (await getAlbumTracks('al-overkill')).map(
  (track, id): EngineItem => ({ id, track })
)

const toMedia = ({ id, title, duration }: EngineItem['track']): CastMedia => ({
  url: `https://cloud.test/${id}`,
  mimeType: 'audio/flac',
  title,
  duration
})

const start = new Date('2026-01-01T12:00:00Z').getTime()

describe('cast engine', () => {
  let session: FakeCastSession
  let getMedia: ReturnType<typeof vi.fn<(track: EngineItem['track']) => Promise<CastMedia>>>
  let engine: CastEngine
  let state: EngineState
  let errors: string[]
  let ended: string[]

  const settle = () => new Promise((resolve) => setTimeout(resolve))

  function connect(options?: Parameters<typeof createFakeCastSession>[0]) {
    session = createFakeCastSession(options)
    engine = createCastEngine({ session, getMedia })
    engine.subscribe((newState) => {
      state = newState
    })
    engine.onError((item, error) =>
      errors.push(`${item.track.title}: ${error.message} (${error.reason})`)
    )
    engine.onEnded((item) => ended.push(item.track.title))
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(start)
    errors = []
    ended = []
    getMedia = vi.fn((track) => Promise.resolve(toMedia(track)))
    connect()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('hands the device an item, where it starts and whether it plays', async () => {
    engine.load(first, { autoplay: true, position: 42 })
    expect(state).toEqual({
      itemId: 0,
      nextItemId: undefined,
      isPlaying: true,
      position: { seconds: 42, at: start, rate: 0 },
      volume: 0.5,
      capabilities: { seek: true, gapless: false, volume: 'slider' }
    })

    await settle()
    expect(session.show).toHaveBeenCalledWith(toMedia(first.track), {
      position: 42,
      autoplay: true
    })
  })

  it('lets an item wait on the device', async () => {
    await engine.load(first)
    await settle()

    expect(session.show).toHaveBeenCalledWith(toMedia(first.track), {
      position: 0,
      autoplay: false
    })
    expect(state.isPlaying).toBe(false)
  })

  it('tells its whole state when it gets asked', async () => {
    await engine.load(first, { autoplay: true, position: 42 })
    await engine.setNext(second)
    await settle()

    expect(await engine.getState()).toEqual(state)
    expect(state).toMatchObject({ itemId: 0, nextItemId: 1, isPlaying: true })
  })

  it('follows what the device does, whoever asked it to', async () => {
    await engine.load(first, { autoplay: true })
    await settle()

    vi.setSystemTime(start + 17_000)
    session.tell({ position: 17 })
    expect(state).toMatchObject({
      isPlaying: true,
      position: { seconds: 17, at: start + 17_000, rate: 1 }
    })

    session.tell({ status: 'paused' })
    expect(state.isPlaying).toBe(false)

    session.playback.volume.value = 0.8
    expect(state.volume).toBe(0.8)
  })

  it('lets the time pass only while the device plays the item', async () => {
    engine.load(first, { autoplay: true })
    expect(state.position.rate).toBe(0)

    await settle()
    expect(state.position.rate).toBe(1)

    session.tell({ status: 'paused', position: 5 })
    expect(state.position).toEqual({ seconds: 5, at: start, rate: 0 })
  })

  it('stays as it was asked to while the device loads', async () => {
    await engine.load(first, { autoplay: true, position: 40 })
    await settle()

    session.tell({ status: 'loading', position: 0 })

    expect(state).toMatchObject({ isPlaying: true, position: { seconds: 40 } })
  })

  it('pauses, plays on, seeks and sets the volume of the device', async () => {
    await engine.load(first, { autoplay: true })
    await settle()

    await engine.pause()
    expect(session.playback.pause).toHaveBeenCalledTimes(1)
    expect(state.isPlaying).toBe(false)

    await engine.play()
    expect(session.playback.play).toHaveBeenCalledTimes(1)
    expect(state.isPlaying).toBe(true)

    await engine.seek(120)
    expect(session.playback.seek).toHaveBeenCalledWith(120)
    expect(state.position.seconds).toBe(120)

    await engine.setVolume(0.2)
    expect(session.playback.setVolume).toHaveBeenCalledWith(0.2)
    expect(state.volume).toBe(0.2)
  })

  it('lets the time move on from the moment it plays on', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    session.tell({ status: 'paused', position: 50 })
    session.playback.play.mockImplementationOnce(() => Promise.resolve())

    vi.setSystemTime(start + 60_000)
    await engine.play()

    expect(state.position).toEqual({ seconds: 50, at: start + 60_000, rate: 1 })
  })

  it('starts playing when it was asked to before the item reached the device', async () => {
    let arrive: (media: CastMedia) => void = () => undefined
    getMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))
    await engine.load(first)

    await engine.play()
    expect(session.playback.play).not.toHaveBeenCalled()
    arrive(toMedia(first.track))
    await settle()

    expect(session.show).toHaveBeenCalledTimes(1)
    expect(session.show.mock.lastCall?.[1]).toMatchObject({ autoplay: true })
    expect(state.isPlaying).toBe(true)
  })

  it('starts where it was moved to before the item reached the device', async () => {
    let arrive: (media: CastMedia) => void = () => undefined
    getMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))
    await engine.load(first, { autoplay: true })

    await engine.seek(30)
    arrive(toMedia(first.track))
    await settle()

    expect(session.show.mock.lastCall?.[1]).toEqual({ position: 30, autoplay: true })
    expect(state.position.seconds).toBe(30)
  })

  it('lets no time pass while the device loads, and keeps the time it paused at', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    session.tell({ status: 'loading' })
    expect(state.position.rate).toBe(0)

    session.tell({ status: 'playing', position: 40 })
    vi.setSystemTime(start + 10_000)
    session.playback.pause.mockReturnValueOnce(new Promise(() => undefined))
    engine.pause()

    expect(state.position).toEqual({ seconds: 50, at: start + 10_000, rate: 0 })
  })

  it('goes on with the next item when the device is through with one', async () => {
    await engine.load(first, { autoplay: true })
    await engine.setNext(second)
    await settle()
    expect(state.nextItemId).toBe(1)
    expect(state.capabilities.gapless).toBe(false)

    session.finish()
    expect(state).toMatchObject({
      itemId: 1,
      nextItemId: undefined,
      isPlaying: true,
      position: { seconds: 0 }
    })
    expect(ended).toEqual([first.track.title])

    await settle()
    expect(session.show).toHaveBeenLastCalledWith(toMedia(second.track), {
      position: 0,
      autoplay: true
    })
  })

  it('comes to rest after the last item, and hands it over again to play it', async () => {
    await engine.load(first, { autoplay: true })
    await settle()

    session.finish()
    expect(state).toMatchObject({ itemId: 0, isPlaying: false, position: { seconds: 0, rate: 0 } })
    expect(ended).toEqual([first.track.title])

    await engine.play()
    await settle()
    expect(session.show).toHaveBeenCalledTimes(2)
    expect(session.playback.play).not.toHaveBeenCalled()
    expect(state).toMatchObject({ itemId: 0, isPlaying: true })
  })

  it('lets go of everything when it gets no item', async () => {
    await engine.load(first, { autoplay: true })
    await settle()

    await engine.load(undefined)

    expect(session.playback.stop).toHaveBeenCalledTimes(1)
    expect(state).toMatchObject({
      itemId: undefined,
      isPlaying: false,
      position: { seconds: 0, rate: 0 }
    })
  })

  it('ignores what the device still tells about another item', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    let arrive: (media: CastMedia) => void = () => undefined
    getMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))

    await engine.load(second, { autoplay: true })
    session.tell({ position: 99 })
    expect(state).toMatchObject({ itemId: 1, position: { seconds: 0 } })

    session.tell({ status: 'ended' })
    expect(ended).toEqual([])
    arrive(toMedia(second.track))
    await settle()
    expect(state).toMatchObject({ itemId: 1, isPlaying: true })
  })

  it('rests when someone else takes the device over', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    session.tell({ position: 50 })

    session.playback.state.value = {
      media: { url: 'https://elsewhere.test/video.mp4', mimeType: 'video/mp4' },
      status: 'playing',
      position: 0,
      at: Date.now()
    }

    expect(state).toMatchObject({
      itemId: 0,
      isPlaying: false,
      position: { seconds: 50, rate: 0 }
    })
  })

  it('rests when the device drops the item, and takes the device back to play on', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    session.tell({ position: 50 })

    session.playback.state.value = null
    expect(state).toMatchObject({ itemId: 0, isPlaying: false, position: { seconds: 50 } })

    await engine.play()
    await settle()
    expect(session.show).toHaveBeenLastCalledWith(toMedia(first.track), {
      position: 50,
      autoplay: true
    })
    expect(state).toMatchObject({ itemId: 0, isPlaying: true, position: { seconds: 50 } })
  })

  it('tells about an item the device cannot play and goes on', async () => {
    session.show.mockRejectedValueOnce(new Error('LOAD_FAILED'))
    await engine.load(first, { autoplay: true })
    await engine.setNext(second)
    await settle()

    expect(errors).toEqual([`${first.track.title}: LOAD_FAILED (other)`])
    expect(state).toMatchObject({ itemId: 1, isPlaying: true })

    session.tell({ status: 'failed' })
    expect(errors).toEqual([
      `${first.track.title}: LOAD_FAILED (other)`,
      `${second.track.title}: The device cannot play this file. (format)`
    ])
  })

  it('gives up after some failures in a row', async () => {
    session.show.mockRejectedValue(new Error('LOAD_FAILED'))
    const items = [first, second, third]
    engine.subscribe(({ itemId, nextItemId }) => {
      if (itemId !== undefined && nextItemId === undefined) {
        engine.setNext(items[(itemId + 1) % items.length])
      }
    })

    await engine.load(first, { autoplay: true })
    await settle()

    expect(errors).toHaveLength(MAX_FAILURES_IN_A_ROW)
    expect(state.isPlaying).toBe(false)
  })

  it('takes what the device does for the truth when it does not follow', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    session.playback.pause.mockRejectedValueOnce(new Error('gone'))

    await engine.pause()

    expect(state.isPlaying).toBe(true)
  })

  describe('volume', () => {
    it('leaves the volume to the device when it hands it an item', async () => {
      connect({ volume: 0.3 })

      await engine.load(first, { autoplay: true })
      await settle()

      expect(session.playback.setVolume).not.toHaveBeenCalled()
      expect(state.volume).toBe(0.3)
    })

    it('starts with the volume of every device, whatever the last one had', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setVolume(0.2)
      engine.release()

      connect({ volume: 0.9 })
      await engine.load(first, { autoplay: true })
      await settle()

      expect(session.playback.setVolume).not.toHaveBeenCalled()
      expect((await engine.getState()).volume).toBe(0.9)
    })

    it('goes silent and comes back to the volume that was heard last', async () => {
      await engine.toggleMute()
      expect(session.playback.setVolume).toHaveBeenLastCalledWith(0)
      expect(state.volume).toBe(0)

      await engine.toggleMute()
      expect(session.playback.setVolume).toHaveBeenLastCalledWith(0.5)
      expect(state.volume).toBe(0.5)
    })

    it('comes back to a volume that someone else set on the device', async () => {
      session.playback.volume.value = 0.8
      session.playback.volume.value = 0

      await engine.toggleMute()

      expect(session.playback.setVolume).toHaveBeenCalledTimes(1)
      expect(session.playback.setVolume).toHaveBeenCalledWith(0.8)
    })

    it('has no volume to come back to on a device that was silent all along', async () => {
      connect({ volume: 0 })

      await engine.toggleMute()

      expect(session.playback.setVolume).not.toHaveBeenCalled()
    })
  })

  describe('on a device that goes on with the next item by itself', () => {
    beforeEach(() => {
      connect({ takesNext: true })
    })

    it('tells that the next item starts without a gap', async () => {
      expect((await engine.getState()).capabilities).toEqual({
        seek: true,
        gapless: true,
        volume: 'slider'
      })
    })

    it('hands the device the next item once it has the current one', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      expect(session.playback.setNext).not.toHaveBeenCalled()

      await settle()
      expect(session.playback.setNext).toHaveBeenCalledTimes(1)
      expect(session.playback.setNext).toHaveBeenCalledWith(toMedia(second.track))
      expect(session.show.mock.invocationCallOrder[0]).toBeLessThan(
        session.playback.setNext?.mock.invocationCallOrder[0] ?? 0
      )
    })

    it('tells the device when nothing follows any more', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()

      await engine.setNext(undefined)
      await settle()

      expect(session.playback.setNext).toHaveBeenLastCalledWith(undefined)
      expect(state.nextItemId).toBeUndefined()
    })

    it('hands the device only the item it was told last', async () => {
      await engine.load(first, { autoplay: true })
      await settle()
      session.playback.setNext?.mockClear()
      let arrive: (media: CastMedia) => void = () => undefined
      getMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))

      await engine.setNext(second)
      await engine.setNext(third)
      await settle()
      arrive(toMedia(second.track))
      await settle()

      expect(session.playback.setNext).toHaveBeenCalledTimes(1)
      expect(session.playback.setNext).toHaveBeenCalledWith(toMedia(third.track))
    })

    it('follows the device when it goes on with the next item', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()

      vi.setSystemTime(start + 312_000)
      session.finish()

      expect(state).toMatchObject({
        itemId: 1,
        nextItemId: undefined,
        isPlaying: true,
        position: { seconds: 0, at: start + 312_000, rate: 1 }
      })
      expect(ended).toEqual([first.track.title])
      expect(session.show).toHaveBeenCalledTimes(1)

      await engine.setNext(third)
      await settle()
      expect(session.playback.setNext).toHaveBeenLastCalledWith(toMedia(third.track))

      session.finish()
      expect(state).toMatchObject({ itemId: 2, isPlaying: true })
      expect(ended).toEqual([first.track.title, second.track.title])
      expect(session.show).toHaveBeenCalledTimes(1)
    })

    it('hands the next item over itself when the device did not take it', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      session.playback.setNext?.mockRejectedValueOnce(new Error('QUEUE_FAILED'))
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      expect(log).toHaveBeenCalledTimes(1)
      expect(errors).toEqual([])

      session.finish()
      await settle()

      expect(session.show).toHaveBeenLastCalledWith(toMedia(second.track), {
        position: 0,
        autoplay: true
      })
      expect(state).toMatchObject({ itemId: 1, isPlaying: true })
      expect(ended).toEqual([first.track.title])
    })

    it('tells the new state before it tells that an item ended', async () => {
      const order: string[] = []
      engine.subscribe(({ itemId }) => order.push(`item ${itemId}`))
      engine.onEnded((item) => order.push(`ended ${item.id}`))
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      order.length = 0

      session.finish()

      expect(order).toEqual(['item 1', 'ended 0'])
    })

    it('plays the item that follows now when the device goes on with an older one', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      getMedia.mockReturnValueOnce(new Promise(() => undefined))
      await engine.setNext(third)
      await settle()

      session.finish()
      await settle()

      expect(session.show.mock.lastCall?.[0]).toEqual(toMedia(third.track))
      expect(state).toMatchObject({ itemId: 2, isPlaying: true })
      expect(ended).toEqual([first.track.title])
    })

    it('stops a device that goes on with an item when nothing follows any more', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      session.playback.setNext?.mockRejectedValueOnce(new Error('offline'))
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      await engine.setNext(undefined)
      await settle()

      session.finish()
      await settle()

      expect(session.playback.stop).toHaveBeenCalled()
      expect(state).toMatchObject({ itemId: 0, isPlaying: false })
      expect(ended).toEqual([first.track.title])
    })
  })

  describe('released', () => {
    it('stops following the device', async () => {
      await engine.load(first, { autoplay: true })
      await settle()

      engine.release()
      session.tell({ position: 77 })
      session.playback.volume.value = 0.9

      expect(state.position.seconds).toBe(0)
      expect(state.volume).toBe(0.5)
    })

    it('keeps an item from the device that was still on its way', async () => {
      let arrive: (media: CastMedia) => void = () => undefined
      getMedia.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))
      await engine.load(first, { autoplay: true })

      engine.release()
      arrive(toMedia(first.track))
      await settle()

      expect(session.show).not.toHaveBeenCalled()
    })
  })

  it('plays on sessions that show media and steer it', () => {
    const { show, playback, ...bare } = session

    expect(canPlay(session)).toBe(true)
    expect(canPlay({ ...bare, show })).toBe(false)
    expect(canPlay({ ...bare, playback })).toBe(false)
    expect(canPlay(null)).toBe(false)
  })
})
