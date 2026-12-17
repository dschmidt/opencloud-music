import { expect, test } from '@playwright/test'
import { credentials, subsonic } from './subsonic'

const testAlbum = async (request, name = 'Test Album') => {
  const { albumList2 } = await subsonic(request, 'getAlbumList2', { type: 'newest' })
  const { id } = albumList2.album.find((album) => album.name === name)
  return (await subsonic(request, 'getAlbum', { id })).album
}

test('rejects a wrong app token', async ({ request }) => {
  const { status, error } = await subsonic(request, 'ping', { p: 'wrong' })
  expect(status).toBe('failed')
  expect(error.code).toBe(40)
})

test('lists the album with its tags', async ({ request }) => {
  const album = await testAlbum(request)
  expect(album).toMatchObject({ name: 'Test Album', artist: 'Test Artist', songCount: 3 })
  expect(album.song.map((song) => song.title)).toEqual(['First Tone', 'Second Tone', 'Third Tone'])
})

test('finds a song', async ({ request }) => {
  const { searchResult3 } = await subsonic(request, 'search3', { query: 'Second' })
  expect(searchResult3.song.map((song) => song.title)).toEqual(['Second Tone'])
})

test('streams a part of every song', async ({ request }) => {
  for (const { id, title } of (await testAlbum(request)).song) {
    const response = await request.get('/rest/stream', {
      params: { ...credentials(), id },
      headers: { Range: 'bytes=0-1023' }
    })
    expect(response.status(), title).toBe(206)
    expect(response.headers()['content-type'], title).toMatch(/^audio\//)
    expect(await response.body(), title).toHaveLength(1024)
  }
})

test('serves the album cover', async ({ request }) => {
  const { coverArt } = await testAlbum(request)
  const response = await request.get('/rest/getCoverArt', { params: { ...credentials(), id: coverArt, size: '300' } })
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/^image\//)
})

test('streams a song requested by POST', async ({ request }) => {
  const { id, size } = (await testAlbum(request)).song[0]
  const response = await request.post('/rest/stream', { form: { ...credentials(), id } })
  expect(response.status()).toBe(200)
  expect(await response.body()).toHaveLength(size)
})

test('answers with a Subsonic error if there is no file', async ({ request }) => {
  const { coverArt, song } = await testAlbum(request, 'Bare Album')
  const unknown = `${song[0].id.split('!')[0]}!00000000-0000-0000-0000-000000000000`
  for (const [endpoint, params, code] of [
    ['getCoverArt', { id: song[0].id }, 70],
    ['getCoverArt', { id: coverArt }, 70],
    ['stream', { id: unknown }, 70],
    ['download', { id: 'nonsense' }, 70],
    ['stream', { id: song[0].id, p: 'wrong' }, 40]
  ] as const) {
    const { status, error } = await subsonic(request, endpoint, params)
    expect(status, `${endpoint} ${params.id}`).toBe('failed')
    expect(error.code, `${endpoint} ${params.id}`).toBe(code)
  }
})
