import { describe, expect, it } from 'vitest'
import { findSources } from '../../src/player/nowPlaying/sources'

const streamUrl = 'https://radio.test/live'
const { signal } = new AbortController()

const getSongs = async (request: (url: string, init?: RequestInit) => Response) => {
  const fetchFake = ((url: string, init?: RequestInit) =>
    Promise.resolve(request(url, init))) as typeof fetch
  const sources = await findSources(streamUrl, fetchFake, signal)
  return Promise.all(
    sources.map((source) => source(signal).catch((error: Error) => error.constructor.name))
  )
}

const nothing = () => new Response('', { status: 404 })

describe('the sources of a song', () => {
  it('asks QuantumCast for the channel the stream names', async () => {
    const answer = {
      artist: 'Helloween',
      song: 'Eagle Fly Free',
      start_timestamp: 1797993148,
      duration: 303,
      cover: 'https://covers.test/keeper.jpg'
    }
    const [song] = await getSongs((url) => {
      if (url === streamUrl) {
        return new Response('', { headers: { 'x-audalaxy-channelkey': 'sammet' } })
      }
      return url === 'https://api.streamabc.net/metadata/channel/sammet.json'
        ? Response.json(answer)
        : nothing()
    })
    expect(song).toEqual({
      title: 'Eagle Fly Free',
      artist: 'Helloween',
      startedAt: 1797993148000,
      duration: 303,
      pictureUrl: 'https://covers.test/keeper.jpg'
    })
  })

  it('knows no song while QuantumCast answers without one', async () => {
    const [song] = await getSongs((url) =>
      url === streamUrl
        ? new Response('', { headers: { 'x-audalaxy-channelkey': 'sammet' } })
        : new Response(null, { status: 204 })
    )
    expect(song).toBeUndefined()
  })

  it('finds the stream on the status page of Icecast', async () => {
    const [song] = await getSongs((url) =>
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
    const [, song] = await getSongs((url, init) => {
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
})
