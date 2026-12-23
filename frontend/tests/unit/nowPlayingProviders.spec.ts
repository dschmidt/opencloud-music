import { describe, expect, it } from 'vitest'
import { icecast } from '../../src/player/nowPlaying/providers/icecast'
import { icy } from '../../src/player/nowPlaying/providers/icy'
import { quantumCast } from '../../src/player/nowPlaying/providers/quantumCast'
import type { NowPlayingProvider } from '../../src/player/nowPlaying/providers/nowPlayingProvider'

const streamUrl = 'https://radio.test/live'
const { signal } = new AbortController()

const getTrack = (
  provider: NowPlayingProvider,
  answer: (url: string, init?: RequestInit) => Response,
  headers: HeadersInit = {}
) => {
  const request = ((url: string, init?: RequestInit) =>
    Promise.resolve(answer(url, init))) as typeof fetch
  const stream = { url: streamUrl, headers: new Headers(headers), request }
  expect(provider.matches(stream)).toBe(true)
  return provider.getTrack(stream, { signal })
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
    ['Motörhead - Overkill', { title: 'Motörhead - Overkill' }],
    ['Radio Test', undefined],
    ['', undefined]
  ])('reads the title "%s" out of the stream', async (title, expected) => {
    const interval = 32
    const text = new TextEncoder().encode(`StreamTitle='${title}';`)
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

  it('asks QuantumCast only for its own stations', () => {
    const stream = { url: streamUrl, headers: new Headers(), request: fetch }
    expect(quantumCast.matches(stream)).toBe(false)
  })

  it('fails for a station that Icecast does not list', async () => {
    const answer = () => Response.json({ icestats: { source: [] } })
    await expect(getTrack(icecast, answer)).rejects.toThrow('does not list /live')
  })
})
