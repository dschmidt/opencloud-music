import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { detectServer } from '../../src/standalone/detectServer'
import { answersBeforeSignIn, stubFetch } from './fixtures/servers'

let fetch: ReturnType<typeof stubFetch>
beforeEach(() => {
  fetch = stubFetch(answersBeforeSignIn)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('detect server', () => {
  it('names a Subsonic server, which the player talks to directly', async () => {
    expect(await detectServer('https://navidrome.test/')).toEqual({
      kind: 'found',
      protocol: 'subsonic',
      name: 'navidrome',
      version: '0.65.0',
      apiUrl: 'https://navidrome.test/',
      asksForAppToken: false
    })
  })

  it('names an OpenCloud, which the player reaches through the shell', async () => {
    expect(await detectServer('https://cloud.test')).toEqual({
      kind: 'found',
      protocol: 'opencloud',
      name: 'OpenCloud',
      version: '9.4.0',
      apiUrl: new URL('/opencloud/Y2xvdWQ', window.location.href).href,
      asksForAppToken: true
    })
  })

  it('takes OpenCloud Music in front of an OpenCloud for a Subsonic server with app tokens', async () => {
    expect(await detectServer('https://music-cloud.test')).toEqual({
      kind: 'found',
      protocol: 'subsonic',
      name: 'OpenCloud Music',
      version: '1.2.0',
      apiUrl: 'https://music-cloud.test/',
      asksForAppToken: true
    })
  })

  it('finds nothing where the shell finds nothing, or when it does not answer', async () => {
    expect(await detectServer('https://website.test')).toEqual({ kind: 'none' })
    expect(await detectServer('https://gone.test')).toEqual({ kind: 'none' })
  })

  it('does not ask for something that is no address', async () => {
    expect(await detectServer('navidrome')).toEqual({ kind: 'none' })
    expect(await detectServer('ftp://navidrome.test')).toEqual({ kind: 'none' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
