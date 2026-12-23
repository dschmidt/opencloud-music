import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLibrary, type Library } from '../../src/library/library'
import { createFakeService } from './fixtures/library'

describe('library', () => {
  let service: ReturnType<typeof createFakeService>
  let library: Library

  beforeEach(() => {
    service = createFakeService()
    library = createLibrary(service.http)
    URL.createObjectURL = vi.fn(() => 'blob:cover')
  })

  it('reads the artists with the letter they are sorted under', async () => {
    const [first, second] = await library.getArtistIndexes()
    expect(first).toEqual({ name: 'J', artists: [{ id: 'ar-judas-priest', name: 'Judas Priest' }] })
    expect(second.artists[0].name).toBe('Motörhead')
  })

  it('reads the tracks of an album', async () => {
    const tracks = await library.getTracks('al-overkill')
    expect(tracks[1]).toEqual({
      id: 'al-overkill-2',
      title: 'Stay Clean',
      artist: 'Motörhead',
      artistId: 'ar-motorhead',
      album: 'Overkill',
      albumId: 'al-overkill',
      year: 1979,
      number: 2,
      duration: 160,
      coverArt: 'al-overkill-2',
      contentType: 'audio/flac'
    })
  })

  it('asks for the albums of an artist and the tracks of an album once', async () => {
    await library.getAlbums('ar-saxon')
    await library.getAlbums('ar-saxon')
    await library.getTracks('al-overkill')
    await library.getTracks('al-overkill')
    expect(service.requests).toEqual(['getArtist ar-saxon', 'getAlbum al-overkill'])
  })

  it('asks for a cover again once it is forgotten, in every size', async () => {
    await library.getCoverUrl('al-overkill', 96)
    await library.getCoverUrl('al-overkill', 512)
    await library.getCoverUrl('al-overkill', 96)
    expect(service.requests).toHaveLength(2)

    library.forgetCover('al-overkill')
    expect(library.getCoverVersion('al-overkill')).toBe(1)
    await library.getCoverUrl('al-overkill', 96)
    await library.getCoverUrl('al-overkill', 512)
    expect(service.requests).toHaveLength(4)
  })

  it('fails with what the service says and asks again the next time', async () => {
    service.failing.add('getArtist')
    await expect(library.getAlbums('ar-saxon')).rejects.toThrow('getArtist is down')

    service.failing.delete('getArtist')
    expect(await library.getAlbums('ar-saxon')).toHaveLength(1)
  })

  describe('search', () => {
    it('asks for words that start like the text', async () => {
      const { tracks, isCut } = await library.search('Stay')
      expect(service.requests).toEqual(['search3 stay*'])
      expect(tracks.map(({ title }) => title)).toEqual(['Stay Clean'])
      expect(isCut).toBe(false)
    })

    it('collects page by page all that was found', async () => {
      library = createLibrary(service.http, { searchPageSize: 5, searchLimit: 100 })
      const { tracks, isCut } = await library.search('e')
      expect(tracks).toHaveLength(12)
      expect(new Set(tracks.map(({ id }) => id)).size).toBe(12)
      expect(service.requests).toHaveLength(3)
      expect(isCut).toBe(false)
    })

    it('gives up at the limit and tells', async () => {
      library = createLibrary(service.http, { searchPageSize: 2, searchLimit: 4 })
      const { tracks, isCut } = await library.search('e')
      expect(tracks).toHaveLength(4)
      expect(service.requests).toHaveLength(2)
      expect(isCut).toBe(true)
    })

    it('stops asking when nobody waits for the result any more', async () => {
      library = createLibrary(service.http, { searchPageSize: 2, searchLimit: 100 })
      const controller = new AbortController()
      const result = library.search('e', controller.signal)
      controller.abort()
      await result
      expect(service.requests).toHaveLength(1)
    })
  })

  it('gives the URL of a picture, none for an album without one', async () => {
    expect(await library.getCoverUrl('al-overkill', 96)).toBe('blob:cover')
    expect(await library.getCoverUrl('al-ace-of-spades', 96)).toBeUndefined()
  })
})
