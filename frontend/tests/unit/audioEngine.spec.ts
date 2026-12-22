import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createAudioEngine,
  MAX_FAILURES_IN_A_ROW,
  RESYNC_INTERVAL,
  URL_MAX_AGE,
  type AudioElement
} from '../../src/player/audioEngine'
import {
  positionAt,
  type EngineItem,
  type EngineState,
  type PlaybackEngine
} from '../../src/player/engine'
import { bob, getAlbumTracks } from './fixtures/library'

/** the URLs of files the browser cannot play */
let brokenUrls: Set<string>

class FakeAudio extends EventTarget {
  src = ''
  currentTime = 0
  duration = NaN
  volume = 1
  paused = true
  ended = false
  preload = ''
  error: MediaError | null = null
  isAllowedToPlay = true

  play() {
    if (!this.isAllowedToPlay) {
      return Promise.reject(new DOMException('', 'NotAllowedError'))
    }
    if (brokenUrls.has(this.src)) {
      this.fail()
      return Promise.reject(new DOMException('', 'NotSupportedError'))
    }
    this.paused = false
    this.ended = false
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }

  pause() {
    if (!this.paused) {
      this.paused = true
      this.dispatchEvent(new Event('pause'))
    }
  }

  load() {
    this.paused = true
    this.ended = false
    this.currentTime = 0
  }

  removeAttribute() {
    this.src = ''
  }

  /** the time passes up to a position */
  reach(position: number) {
    this.currentTime = position
    this.dispatchEvent(new Event('timeupdate'))
  }

  end() {
    this.paused = true
    this.ended = true
    this.dispatchEvent(new Event('pause'))
    this.dispatchEvent(new Event('ended'))
  }

  fail(code = 4) {
    this.error = { code, message: '' } as MediaError
    this.dispatchEvent(new Event('error'))
  }

  wait() {
    this.dispatchEvent(new Event('waiting'))
  }
}

const [first, second, third] = (await getAlbumTracks('al-overkill')).map(
  (track, id): EngineItem => ({ id, track })
)

const station: EngineItem = { id: 9, track: bob }

describe('audio engine', () => {
  let audios: FakeAudio[]
  let getUrl: ReturnType<typeof vi.fn<(track: EngineItem['track']) => Promise<string>>>
  let engine: PlaybackEngine
  let state: EngineState
  let errors: string[]
  let reasons: string[]

  const getPlaying = () => audios.filter(({ paused }) => !paused)
  const settle = () => vi.advanceTimersByTimeAsync(0)
  /** where the state says the item is now */
  const seconds = () => positionAt(state.position, Date.now())

  beforeEach(() => {
    vi.useFakeTimers()
    audios = []
    errors = []
    reasons = []
    brokenUrls = new Set()
    getUrl = vi.fn(({ id }) => Promise.resolve(`https://cloud.test/${id}`))
    engine = createAudioEngine({
      getUrl,
      createAudio: () => {
        const audio = new FakeAudio()
        audios.push(audio)
        return audio as unknown as AudioElement
      }
    })
    engine.subscribe((newState) => {
      state = newState
    })
    engine.onError((item, error) => {
      errors.push(`${item.track.title}: ${error.message}`)
      reasons.push(error.reason)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts an item where it is asked to', async () => {
    await engine.load(first, { position: 42 })
    expect(state).toMatchObject({ itemId: 0, isPlaying: false })
    expect(seconds()).toBe(42)

    await settle()
    expect(audios.find(({ src }) => src)?.currentTime).toBe(42)
    expect(seconds()).toBe(42)
  })

  it('plays the URL of an item and tells where it is and that the time passes', async () => {
    await engine.load(first, { autoplay: true })
    expect(state).toEqual({
      itemId: 0,
      nextItemId: undefined,
      isPlaying: true,
      position: { seconds: 0, at: Date.now(), rate: 1 },
      volume: 1,
      capabilities: { seek: true, signal: true, gapless: false, volume: 'slider' }
    })

    await settle()
    const [audio] = getPlaying()
    expect(audio.src).toBe('https://cloud.test/al-overkill-1')

    vi.advanceTimersByTime(2000)
    expect(seconds()).toBe(2)
  })

  it('sends no state while the time passes, and the whole state when asked', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    const listener = vi.fn()
    engine.subscribe(listener)

    getPlaying()[0].reach(42)
    expect(listener).not.toHaveBeenCalled()
    expect((await engine.getState()).position).toEqual({ seconds: 42, at: Date.now(), rate: 1 })
  })

  it('sends a state now and then while the time passes', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    const listener = vi.fn()
    engine.subscribe(listener)
    const [audio] = getPlaying()

    vi.advanceTimersByTime(RESYNC_INTERVAL - 1000)
    audio.reach(14)
    expect(listener).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    audio.reach(15.2)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(state.position).toEqual({ seconds: 15.2, at: Date.now(), rate: 1 })
  })

  it('tells that the time stands still while the element waits for data', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    const [audio] = getPlaying()
    audio.reach(42)

    audio.wait()
    expect(state).toMatchObject({ isPlaying: true, position: { seconds: 42, rate: 0 } })
    audio.dispatchEvent(new Event('playing'))
    expect(state.position.rate).toBe(1)
  })

  it('waits with an item that is not to be played yet', async () => {
    await engine.load(first)
    await settle()
    expect(state.isPlaying).toBe(false)
    expect(getPlaying()).toHaveLength(0)

    await engine.play()
    expect(state.isPlaying).toBe(true)
    expect(getPlaying()).toHaveLength(1)

    await engine.pause()
    expect(state.isPlaying).toBe(false)
    expect(getPlaying()).toHaveLength(0)
  })

  it('seeks', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    await engine.seek(100)
    expect(getPlaying()[0].currentTime).toBe(100)
    expect(seconds()).toBe(100)
  })

  it('sets the volume of what plays and of what comes next', async () => {
    await engine.load(first, { autoplay: true })
    await engine.setVolume(0.4)
    expect(audios.map(({ volume }) => volume)).toEqual([0.4, 0.4])
    expect(state.volume).toBe(0.4)
  })

  it('plays the item that was asked for last, however long the URLs take', async () => {
    let giveFirstUrl = (_url: string) => {}
    getUrl.mockReturnValueOnce(new Promise((resolve) => (giveFirstUrl = resolve)))
    await engine.load(first, { autoplay: true })
    await engine.load(second, { autoplay: true })
    await settle()
    giveFirstUrl('https://cloud.test/late')
    await settle()

    expect(state.itemId).toBe(1)
    expect(getPlaying().map(({ src }) => src)).toEqual(['https://cloud.test/al-overkill-2'])
  })

  it('tells when the browser refuses to play', async () => {
    audios.forEach((audio) => (audio.isAllowedToPlay = false))
    await engine.load(first, { autoplay: true })
    await settle()
    expect(state.isPlaying).toBe(false)
  })

  it('follows a pause and a resume from outside', async () => {
    await engine.load(first, { autoplay: true })
    await settle()
    const [audio] = getPlaying()

    audio.pause()
    expect(state.isPlaying).toBe(false)
    await audio.play()
    expect(state.isPlaying).toBe(true)
  })

  describe('at the end of an item', () => {
    it('stops at its start when nothing follows', async () => {
      await engine.load(first, { autoplay: true })
      await settle()
      const [audio] = getPlaying()
      audio.reach(312)
      audio.end()

      expect(state).toMatchObject({ itemId: 0, nextItemId: undefined, isPlaying: false })
      expect(seconds()).toBe(0)
    })

    it('goes on with the next item', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      expect(state.nextItemId).toBe(1)

      getPlaying()[0].end()
      await settle()
      expect(state).toMatchObject({ itemId: 1, nextItemId: undefined, isPlaying: true })
      expect(seconds()).toBe(0)
      expect(getPlaying().map(({ src }) => src)).toEqual(['https://cloud.test/al-overkill-2'])
    })

    it('tells about an item it is through with, after it went on or came to rest', async () => {
      const ended: string[] = []
      engine.onEnded(({ id }) => ended.push(`${id} ended, on ${state.itemId}, ${state.isPlaying}`))
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()

      getPlaying()[0].end()
      await settle()
      expect(ended).toEqual(['0 ended, on 1, true'])

      getPlaying()[0].end()
      await settle()
      expect(ended).toEqual(['0 ended, on 1, true', '1 ended, on 1, false'])
    })

    it('loads the next item shortly before and starts it without waiting', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      const [audio] = getPlaying()
      audio.duration = 312

      audio.reach(200)
      await settle()
      expect(getUrl).toHaveBeenCalledTimes(1)

      audio.reach(300)
      await settle()
      expect(getUrl).toHaveBeenCalledTimes(2)
      const loading = audios.find((other) => other !== audio)
      expect(loading?.src).toBe('https://cloud.test/al-overkill-2')
      expect(loading?.paused).toBe(true)

      audio.end()
      expect(getPlaying()).toEqual([loading])
      expect(audio.src).toBe('')
      expect(getUrl).toHaveBeenCalledTimes(2)
    })

    it('drops what it loaded when something else follows now', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      const [audio] = getPlaying()
      audio.reach(300)
      await settle()

      await engine.setNext(third)
      await settle()
      const loading = audios.find((other) => other !== audio)
      expect(loading?.src).toBe('https://cloud.test/al-overkill-3')
    })
  })

  describe('when an item cannot be played', () => {
    it('tells about it and goes on with the next one', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      getPlaying()[0].fail()
      await settle()

      expect(errors).toEqual(['Overkill: '])
      expect(reasons).toEqual(['format'])
      expect(state.itemId).toBe(1)
      expect(state.isPlaying).toBe(true)
    })

    it('tells about an item that has no URL', async () => {
      getUrl.mockRejectedValueOnce(new Error('signing failed'))
      await engine.load(first, { autoplay: true })
      await settle()

      expect(errors).toEqual(['Overkill: signing failed'])
      expect(reasons).toEqual(['other'])
      expect(state.isPlaying).toBe(false)
    })

    it('tells why it failed', async () => {
      await engine.load(first, { autoplay: true })
      await engine.setNext(second)
      await settle()
      getPlaying()[0].fail(2)
      await settle()
      getUrl.mockRejectedValueOnce(
        Object.assign(new Error('refused'), { response: { status: 401 } })
      )
      await engine.load(third, { autoplay: true })
      await settle()
      getUrl.mockRejectedValueOnce(Object.assign(new Error('offline'), { request: {} }))
      await engine.load(first, { autoplay: true })
      await settle()

      expect(reasons).toEqual(['network', 'auth', 'network'])
    })

    it('gets a new URL for one that is old and goes on where it was', async () => {
      await engine.load(first, { autoplay: true })
      await settle()
      const [audio] = getPlaying()
      audio.reach(120)
      vi.advanceTimersByTime(URL_MAX_AGE + 1)
      getUrl.mockResolvedValueOnce('https://cloud.test/renewed')

      audio.fail()
      await settle()
      expect(errors).toEqual([])
      expect(audio.src).toBe('https://cloud.test/renewed')
      expect(audio.currentTime).toBe(120)
      expect(audio.paused).toBe(false)
    })

    it('stops when one after the other fails, also in a playlist that repeats', async () => {
      const items = [first, second, third]
      items.forEach(({ track }) => brokenUrls.add(`https://cloud.test/${track.id}`))
      engine.subscribe(({ itemId, nextItemId }) => {
        const following = items[((itemId ?? 0) + 1) % items.length]
        if (nextItemId !== following.id) {
          engine.setNext(following)
        }
      })

      await engine.load(first, { autoplay: true })
      await settle()

      expect(errors).toHaveLength(MAX_FAILURES_IN_A_ROW)
      expect(state.itemId).toBe(2)
      expect(state.isPlaying).toBe(false)
    })
  })

  describe('with a station', () => {
    const getSources = () => audios.map(({ src }) => src).filter(Boolean)

    const tuneIn = async () => {
      await engine.load(station, { autoplay: true })
      await settle()
      return getPlaying()[0]
    }

    it('plays it live: nothing to seek', async () => {
      const audio = await tuneIn()
      audio.duration = Infinity
      audio.reach(100)
      await settle()
      expect(state).toMatchObject({ itemId: 9, isPlaying: true, capabilities: { seek: false } })
      expect(getSources()).toEqual([`https://cloud.test/${bob.id}`])

      await engine.seek(10)
      expect(audio.currentTime).toBe(100)
    })

    it('drops the connection with a pause and tunes in again after it', async () => {
      const audio = await tuneIn()
      audio.reach(100)
      await engine.pause()
      expect(getSources()).toEqual([])
      expect(state).toMatchObject({ itemId: 9, isPlaying: false })

      await engine.play()
      await settle()
      expect(getPlaying()).toEqual([audio])
      expect(seconds()).toBe(0)
      expect(getUrl).toHaveBeenCalledTimes(2)
    })

    it('drops the connection when the browser pauses it', async () => {
      const audio = await tuneIn()
      audio.pause()
      expect(getSources()).toEqual([])
      expect(state.isPlaying).toBe(false)
    })

    it.each(['end', 'fail'] as const)(
      'tunes in again when the connection breaks off after a while (%s)',
      async (breakOff) => {
        const audio = await tuneIn()
        vi.advanceTimersByTime(URL_MAX_AGE + 1)
        audio[breakOff]()
        await settle()
        expect(state).toMatchObject({ itemId: 9, isPlaying: true })
        expect(getPlaying()).toEqual([audio])
        expect(errors).toEqual([])
      }
    )

    it('makes way for a song', async () => {
      await tuneIn()
      await engine.load(first, { autoplay: true })
      await settle()
      expect(getSources()).toEqual(['https://cloud.test/' + first.track.id])
      expect(state).toMatchObject({ itemId: 0, isPlaying: true, capabilities: { seek: true } })
    })

    it('stops when it cannot be reached', async () => {
      brokenUrls.add(`https://cloud.test/${bob.id}`)
      await tuneIn()
      expect(errors).toHaveLength(1)
      expect(state.isPlaying).toBe(false)
    })

    it('plays in another element, without a signal, when it does not permit to listen', async () => {
      const audio = await tuneIn()
      expect(state.capabilities.signal).toBe(true)
      audio.fail()
      await settle()
      const [plain] = getPlaying()
      expect(plain).not.toBe(audio)
      expect(plain.src).toBe(`https://cloud.test/${bob.id}`)
      expect(state).toMatchObject({ isPlaying: true, capabilities: { signal: false } })
      expect(errors).toEqual([])

      await engine.load(first, { autoplay: true })
      await settle()
      expect(state.capabilities.signal).toBe(true)
    })

    it('plays it with the volume of the player', async () => {
      await engine.setVolume(0.3)
      expect((await tuneIn()).volume).toBe(0.3)
      await engine.setVolume(0.6)
      expect(getPlaying()[0].volume).toBe(0.6)
    })
  })
})
