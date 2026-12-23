import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { detectServer } from '../../src/standalone/detectServer'
import { answersBeforeSignIn, stubFetch } from './fixtures/servers'

beforeEach(() => {
  stubFetch(answersBeforeSignIn)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('detect server', () => {
  it('names a Subsonic server by its answer to a ping without credentials', async () => {
    expect(await detectServer('https://navidrome.test/')).toEqual({
      kind: 'found',
      protocol: 'subsonic',
      name: 'navidrome',
      version: '0.65.0',
      isOpenCloud: false
    })
  })

  it('tells OpenCloud by the answer of OpenCloud Music, an OpenCloud without it plays nothing', async () => {
    expect(await detectServer('https://cloud.test')).toEqual({
      kind: 'found',
      protocol: 'subsonic',
      name: 'OpenCloud Music',
      version: '1.2.0',
      isOpenCloud: true
    })
    expect(await detectServer('https://bare-cloud.test')).toEqual({ kind: 'none' })
  })

  it('finds nothing at another site, an unreachable one or something that is no address', async () => {
    expect(await detectServer('https://website.test')).toEqual({ kind: 'none' })
    expect(await detectServer('https://gone.test')).toEqual({ kind: 'none' })
    expect(await detectServer('navidrome')).toEqual({ kind: 'none' })
    expect(await detectServer('ftp://navidrome.test')).toEqual({ kind: 'none' })
  })
})
