import { afterEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { createSessionHttp, restUrl, sessionUrl } from '../../src/standalone/sessionHttp'
import { stubFetch } from './fixtures/servers'

const session = {
  serverUrl: 'https://navidrome.test/',
  protocol: 'subsonic' as const,
  apiUrl: 'https://navidrome.test/',
  username: 'lemmy',
  password: 'ace of ♠'
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('session http', () => {
  it('names the API version and the client in every request', () => {
    const url = new URL(restUrl('https://navidrome.test//', 'ping', { f: 'json', skip: undefined }))
    expect(url.origin + url.pathname).toBe('https://navidrome.test/rest/ping')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      f: 'json',
      v: '1.16.1',
      c: 'opencloud-music'
    })
  })

  it('sends the password hex encoded, so that any character gets through', () => {
    const url = new URL(sessionUrl(session, 'stream', { id: 'tr-1' }))
    expect(url.searchParams.get('u')).toBe('lemmy')
    expect(url.searchParams.get('p')).toBe('enc:616365206f6620e299a0')
    expect(url.searchParams.get('id')).toBe('tr-1')
  })

  it('asks the server of the session and reads the answer', async () => {
    const fetch = stubFetch({
      'https://navidrome.test/rest/getArtists': () =>
        new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }))
    })
    const { data } = await createSessionHttp(() => session).get('getArtists', {
      params: { f: 'json' }
    })
    expect(data).toEqual({ 'subsonic-response': { status: 'ok' } })
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('f')).toBe('json')
  })

  it('reads a picture as a blob', async () => {
    stubFetch({
      'https://navidrome.test/rest/getCoverArt': () =>
        new Response(new Blob(['png'], { type: 'image/png' }))
    })
    const { data } = await createSessionHttp(() => session).get<Blob>('getCoverArt', {
      responseType: 'blob'
    })
    expect(data.type).toBe('image/png')
  })

  it('fails without a session and on an error status', async () => {
    await expect(createSessionHttp(() => undefined).get('ping')).rejects.toThrow('Not signed in')
    stubFetch({ 'https://navidrome.test/': () => new Response('', { status: 502 }) })
    await expect(createSessionHttp(() => session).get('ping')).rejects.toThrow(
      'Request failed with status code 502'
    )
  })

  it('sends a token in a header and keeps the credentials out of the URL', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } })))
    vi.stubGlobal('fetch', fetch)
    await createSessionHttp(() => ({ ...session, token: 'tkn' })).get('getArtists')
    const [url, init] = fetch.mock.calls[0]
    expect(new URL(url).searchParams.has('u')).toBe(false)
    expect(new URL(url).searchParams.has('p')).toBe(false)
    expect(init.headers).toEqual({ Authorization: 'Bearer tkn' })
  })

  it('renews a token the server no longer takes, and asks again', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }))
      )
    vi.stubGlobal('fetch', fetch)
    const renewToken = vi.fn().mockResolvedValue('fresh')
    await createSessionHttp(() => ({ ...session, token: 'old', renewToken })).get('getArtists')
    expect(renewToken).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[1][1].headers).toEqual({ Authorization: 'Bearer fresh' })
  })
})
