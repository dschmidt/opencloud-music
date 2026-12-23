import { describe, expect, it, vi } from 'vitest'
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
      events.readyState = 0
      events.dispatchEvent(new Event('error'))
      send('Overkill')
      expect(onTrack).toHaveBeenCalledTimes(1)

      events.readyState = 2
      events.dispatchEvent(new Event('error'))
      await expect(done).rejects.toThrow('does not know abc123')
    })
  })
})
