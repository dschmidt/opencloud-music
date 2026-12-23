import { describe, expect, it, vi } from 'vitest'
import { azuraCastApi, azuraCastEvents } from '../../src/player/nowPlaying/providers/azuraCast'
import { icecast } from '../../src/player/nowPlaying/providers/icecast'
import { icy } from '../../src/player/nowPlaying/providers/icy'
import { quantumCast } from '../../src/player/nowPlaying/providers/quantumCast'
import type {
  NowPlayingProvider,
  RadioTrack,
  Stream
} from '../../src/player/nowPlaying/providers/nowPlayingProvider'
import { zeno } from '../../src/player/nowPlaying/providers/zeno'

const streamUrl = 'https://radio.test/live'

const createStream = (stream: Partial<Stream> = {}): Stream => ({
  address: streamUrl,
  url: streamUrl,
  headers: new Headers(),
  request: vi.fn(),
  openEvents: vi.fn(),
  ...stream
})

/** the first track a provider tells */
const getTrack = (
  provider: NowPlayingProvider,
  answer: (url: string, init?: RequestInit) => Response,
  headers: HeadersInit = {}
) => {
  const request = ((url: string, init?: RequestInit) =>
    Promise.resolve(answer(url, init))) as typeof fetch
  const stream = createStream({ headers: new Headers(headers), request })
  expect(provider.matches(stream)).toBe(true)
  const following = new AbortController()
  return new Promise<RadioTrack | undefined>((resolve, reject) => {
    const onTrack = (track?: RadioTrack) => {
      following.abort()
      resolve(track)
    }
    provider.follow(stream, { signal: following.signal, onTrack }).catch(reject)
  })
}
const sammet = { 'x-audalaxy-channelkey': 'sammet' }

const nothing = () => new Response('', { status: 404 })

describe('the providers of a song', () => {
  it('asks QuantumCast for the channel the stream names', async () => {
    const answer = {
      artist: 'Helloween',
      song: 'Eagle Fly Free',
      start_timestamp: 1797993148,
      duration: 303,
      cover: 'https://covers.test/keeper.jpg'
    }
    const song = await getTrack(
      quantumCast,
      (url) =>
        url === 'https://api.streamabc.net/metadata/channel/sammet.json'
          ? Response.json(answer)
          : nothing(),
      sammet
    )
    expect(song).toEqual({
      title: 'Eagle Fly Free',
      artist: 'Helloween',
      startedAt: 1797993148000,
      duration: 303,
      pictureUrl: 'https://covers.test/keeper.jpg'
    })
  })

  it('knows no song while QuantumCast answers without one', async () => {
    const song = await getTrack(quantumCast, () => new Response(null, { status: 204 }), sammet)
    expect(song).toBeUndefined()
  })

  it('leaves out what QuantumCast sends in another form', async () => {
    const answer = {
      artist: 7,
      song: ' Eagle Fly Free ',
      start_timestamp: '1797993148',
      duration: 303,
      cover: 'http://covers.test/keeper.jpg'
    }
    const song = await getTrack(quantumCast, () => Response.json(answer), sammet)
    expect(song).toEqual({ title: 'Eagle Fly Free' })
  })

  it('finds the only stream of an Icecast', async () => {
    const source = { listenurl: 'http://radio.test:8000/live', title: 'Overkill' }
    const song = await getTrack(icecast, () => Response.json({ icestats: { source } }))
    expect(song).toEqual({ title: 'Overkill' })
  })

  it('finds the stream on the status page of Icecast', async () => {
    const song = await getTrack(icecast, (url) =>
      url === 'https://radio.test/status-json.xsl'
        ? Response.json({
            icestats: {
              source: [
                { listenurl: 'http://radio.test:8000/other', title: 'Other' },
                { listenurl: 'http://radio.test:8000/live', title: 'Overkill', artist: 'Motörhead' }
              ]
            }
          })
        : new Response('')
    )
    expect(song).toEqual({ title: 'Overkill', artist: 'Motörhead' })
  })

  it.each([
    ["StreamTitle='Motörhead - Overkill';", { title: 'Motörhead - Overkill' }],
    [
      "StreamTitle='Overkill';StreamUrl='http://covers.test/1.jpg';",
      { title: 'Overkill', pictureUrl: 'https://covers.test/1.jpg' }
    ],
    ["StreamTitle='Overkill';StreamUrl='Tigers Blood';", { title: 'Overkill' }],
    ["StreamTitle='Radio Test';StreamUrl='https://radio.test';", undefined],
    ["StreamTitle='';", undefined]
  ])('reads %s out of the stream', async (metadata, expected) => {
    const interval = 32
    const text = new TextEncoder().encode(metadata)
    const blocks = Math.ceil(text.length / 16)
    const bytes = new Uint8Array(interval + 1 + blocks * 16 + interval)
    bytes[interval] = blocks
    bytes.set(text, interval + 1)
    const song = await getTrack(icy, (url, init) => {
      if (url !== streamUrl) {
        return nothing()
      }
      const isAsked = !!init?.headers
      return new Response(bytes, {
        headers: isAsked ? { 'icy-metaint': String(interval), 'icy-name': 'Radio Test' } : {}
      })
    })
    expect(song).toEqual(expected)
  })

  it('keeps the song until the second failure in a row', async () => {
    vi.useFakeTimers()
    const answers = [true, false, true, false, false]
    const request = (async () =>
      answers.shift() ? Response.json({ song: 'Overkill' }) : nothing()) as unknown as typeof fetch
    const following = new AbortController()
    const onTrack = vi.fn()
    const done = quantumCast.follow(createStream({ headers: new Headers(sammet), request }), {
      signal: following.signal,
      onTrack
    })
    await vi.advanceTimersByTimeAsync(4 * 30_000)
    following.abort()
    await done
    vi.useRealTimers()
    expect(onTrack.mock.calls.map(([track]) => track?.title)).toEqual([
      'Overkill',
      'Overkill',
      'Overkill',
      'Overkill',
      undefined
    ])
  })

  it('asks QuantumCast only for its own stations', () => {
    expect(quantumCast.matches(createStream())).toBe(false)
  })

  it('fails for a station that Icecast does not list', async () => {
    const answer = () => Response.json({ icestats: { source: [] } })
    await expect(getTrack(icecast, answer)).rejects.toThrow('does not list /live')
  })

  describe('Zeno.FM', () => {
    const open = () => {
      const events = Object.assign(new EventTarget(), { CLOSED: 2, readyState: 1, close: vi.fn() })
      const openEvents = vi.fn(() => events as unknown as EventSource)
      const address = 'https://stream.zeno.fm/abc123'
      const stream = createStream({ address, url: 'https://elsewhere.test/abc123', openEvents })
      const following = new AbortController()
      const onTrack = vi.fn()
      const done = zeno.follow(stream, { signal: following.signal, onTrack })
      const send = (streamTitle: string) =>
        events.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ streamTitle }) }))
      return { stream, events, openEvents, following, onTrack, done, send }
    }

    it('tells every change until it gets stopped', async () => {
      const { stream, events, openEvents, following, onTrack, done, send } = open()
      expect(zeno.matches(stream)).toBe(true)
      expect(zeno.matches(createStream())).toBe(false)
      expect(openEvents).toHaveBeenCalledWith(
        'https://api.zeno.fm/mounts/metadata/subscribe/abc123'
      )
      send('Motörhead - Overkill')
      send('')
      expect(onTrack.mock.calls).toEqual([[{ title: 'Motörhead - Overkill' }], [undefined]])

      following.abort()
      await done
      expect(events.close).toHaveBeenCalled()
    })

    it('fails when the service refuses, not when the connection breaks off', async () => {
      const { events, onTrack, done, send } = open()
      send('Overkill')
      events.readyState = 0
      events.dispatchEvent(new Event('error'))
      send('Ace of Spades')
      expect(onTrack).toHaveBeenCalledTimes(2)

      events.readyState = 2
      events.dispatchEvent(new Event('error'))
      await expect(done).rejects.toThrow('does not tell about the station')
    })

    it('fails when no message comes', async () => {
      vi.useFakeTimers()
      const { events, done } = open()
      const failed = expect(done).rejects.toThrow('does not tell about the station')
      await vi.advanceTimersByTimeAsync(10_000)
      await failed
      expect(events.close).toHaveBeenCalled()
      vi.useRealTimers()
    })

    it('fails when there is no connection at all', async () => {
      const { events, done } = open()
      events.readyState = 0
      events.dispatchEvent(new Event('error'))
      await expect(done).rejects.toThrow('does not tell about the station')
      expect(events.close).toHaveBeenCalled()
    })
  })

  describe('AzuraCast', () => {
    const follow = () => {
      const events = Object.assign(new EventTarget(), { CLOSED: 2, readyState: 1, close: vi.fn() })
      const openEvents = vi.fn((_url: string) => events as unknown as EventSource)
      const stream = createStream({ url: 'https://azura.test/listen/rock/radio.mp3', openEvents })
      expect(azuraCastEvents.matches(stream)).toBe(true)
      const onTrack = vi.fn()
      const done = azuraCastEvents.follow(stream, { signal: new AbortController().signal, onTrack })
      const send = (message: unknown) =>
        events.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
      return { openEvents, onTrack, done, send }
    }
    const publish = (song: object, np: object = {}) => ({
      data: { np: { now_playing: { played_at: 1000, duration: 200, song }, ...np } }
    })
    const connect = (publications?: object[]) => ({
      connect: { subs: { 'station:rock': { publications } } }
    })

    it('tells what plays now and every change', () => {
      const { openEvents, onTrack, send } = follow()
      const url = new URL(openEvents.mock.calls[0][0])
      expect(url.origin + url.pathname).toBe('https://azura.test/api/live/nowplaying/sse')
      expect(JSON.parse(url.searchParams.get('cf_connect') ?? '')).toEqual({
        subs: { 'station:rock': { recover: true } }
      })

      const art = 'https://azura.test/art/1.jpg'
      send(connect([publish({ title: 'Overkill', artist: 'Motörhead', art })]))
      send({})
      send({ pub: publish({ title: 'Bomber', artist: '', art: '/static/img/generic_song.jpg' }) })
      const times = { startedAt: 1_000_000, duration: 200 }
      expect(onTrack.mock.calls).toEqual([
        [{ title: 'Overkill', artist: 'Motörhead', ...times, pictureUrl: art }],
        [{ title: 'Bomber', ...times }]
      ])
    })

    it('leaves out the picture for songs without one', () => {
      const { onTrack, send } = follow()
      const art = 'https://azura.test/static/img/generic_song.jpg'
      send(connect([publish({ title: 'Overkill', art })]))
      expect(onTrack.mock.calls[0][0].pictureUrl).toBeUndefined()
    })

    it('tells no song while the station is offline', () => {
      const { onTrack, send } = follow()
      send(connect([publish({ title: 'Station Offline' }, { is_online: false })]))
      expect(onTrack).toHaveBeenCalledWith(undefined)
    })

    it('fails when AzuraCast does not tell about the station', async () => {
      const { done, send } = follow()
      send(connect())
      await expect(done).rejects.toThrow()
    })

    it('gets asked when it sends no changes', async () => {
      const song = { title: 'Overkill', artist: 'Motörhead', art: '' }
      const request = vi.fn((_url: string) =>
        Promise.resolve(Response.json(publish(song).data.np))
      ) as unknown as typeof fetch
      const stream = createStream({ url: 'https://azura.test/listen/rock/radio.mp3', request })
      const following = new AbortController()
      const track = await new Promise((onTrack) => {
        azuraCastApi.follow(stream, { signal: following.signal, onTrack })
      })
      following.abort()
      expect(vi.mocked(request).mock.calls[0][0]).toBe('https://azura.test/api/nowplaying/rock')
      expect(track).toEqual({
        title: 'Overkill',
        artist: 'Motörhead',
        startedAt: 1_000_000,
        duration: 200
      })
    })

    it('does not match other addresses', () => {
      expect(azuraCastEvents.matches(createStream())).toBe(false)
    })
  })
})
