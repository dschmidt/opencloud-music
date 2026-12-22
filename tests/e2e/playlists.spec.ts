import { expect, test, type APIRequestContext } from '@playwright/test'
import { credentials, deletePlaylists, subsonic } from './subsonic'

const authorization = () => {
  const { u, p } = credentials()
  return `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`
}

const webdav = (request: APIRequestContext, method: string, path: string, data?: string) =>
  request.fetch(`/dav/spaces/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method,
    data,
    headers: { Authorization: authorization() }
  })

const testSongs = async (request: APIRequestContext) => {
  const { searchResult3 } = await subsonic(request, 'search3', { query: 'Tone' })
  const id = (title: string) => searchResult3.song.find((song) => song.title === title).id
  return { first: id('First Tone'), second: id('Second Tone'), third: id('Third Tone') }
}

const names = async (request: APIRequestContext) =>
  (await subsonic(request, 'getPlaylists')).playlists.playlist.map(({ name }) => name)

const titles = async (request: APIRequestContext, id: string) =>
  (await subsonic(request, 'getPlaylist', { id })).playlist.entry.map(({ title }) => title)

test.afterEach(({ request }) => deletePlaylists(request, 'API'))

test('creates, changes and deletes a playlist', async ({ request }) => {
  const { first, second, third } = await testSongs(request)
  const { playlist } = await subsonic(request, 'createPlaylist', { name: 'API/Test', songId: [third, first] })
  const { id } = playlist
  expect(playlist).toMatchObject({ name: 'API/Test', songCount: 2, owner: 'admin', readonly: false, public: false })
  await subsonic(request, 'createPlaylist', { name: 'API/Test' })
  expect((await names(request)).filter((name) => name === 'API/Test')).toHaveLength(2)

  const update = (params: Record<string, string | string[]>) =>
    subsonic(request, 'updatePlaylist', { playlistId: id, ...params })
  await update({ songIndexToRemove: '0', songIdToAdd: [second, second] })
  expect(await titles(request, id)).toEqual(['First Tone', 'Second Tone', 'Second Tone'])
  await update({ name: 'API renamed', comment: 'For testing' })
  expect(await names(request)).toContain('API renamed')

  const file = await webdav(request, 'GET', `${first.split('!')[0]}/.apps/music/playlists/API renamed.jspf`)
  const entry = (title: string, songId: string) => ({
    location: [expect.stringContaining(`/dav/spaces/${songId.replace('!', '%21')}`)],
    title,
    creator: 'Test Artist',
    album: 'Test Album',
    duration: expect.any(Number)
  })
  expect(await file.json()).toEqual({
    playlist: {
      title: 'API renamed',
      annotation: 'For testing',
      track: [entry('First Tone', first), entry('Second Tone', second), entry('Second Tone', second)]
    }
  })

  expect((await subsonic(request, 'deletePlaylist', { id })).status).toBe('ok')
  expect((await subsonic(request, 'getPlaylist', { id })).error.code).toBe(70)
})

test('opens an uploaded M3U playlist right away, and saves it as a new one', async ({ request }) => {
  const { first } = await testSongs(request)
  const path = `${first.split('!')[0]}/Music/API uploaded.m3u8`
  const upload = await webdav(request, 'PUT', path, '#EXTM3U\r\n01-first.mp3\r\n#EXTINF:9,Band - Gone\r\ngone.mp3\r\n')
  try {
    const id = upload.headers()['oc-fileid']
    const { playlist } = await subsonic(request, 'getPlaylist', { id })
    expect(playlist).toMatchObject({ readonly: true, entry: [{ id: first }, { title: 'Gone', artist: 'Band' }] })
    expect((await subsonic(request, 'updatePlaylist', { playlistId: id, songIdToAdd: first })).error.code).toBe(50)

    const songId = playlist.entry.map((song) => song.id)
    const copy = await subsonic(request, 'createPlaylist', { name: 'API copy', songId })
    expect(copy.playlist).toMatchObject({ readonly: false, entry: [{ id: first }, { title: 'Gone' }] })
  } finally {
    await webdav(request, 'DELETE', path)
  }
})

test('creates a playlist in a project space', async ({ request }) => {
  const { first } = await testSongs(request)
  const graph = (method: string, path: string, data?: object, headers = {}) =>
    request.fetch(`/graph/v1.0${path}`, { method, data, headers: { Authorization: authorization(), ...headers } })
  const space = await (await graph('POST', '/drives', { name: `Band ${Date.now()}` })).json()
  try {
    const params = { name: 'Rehearsal', musicFolderId: space.id, songId: first }
    const { playlist } = await subsonic(request, 'createPlaylist', params)
    expect(playlist.id).toContain(space.id)
    expect(await titles(request, playlist.id)).toEqual(['First Tone'])
  } finally {
    await graph('DELETE', `/drives/${encodeURIComponent(space.id)}`)
    await graph('DELETE', `/drives/${encodeURIComponent(space.id)}`, undefined, { Purge: 'T' })
  }
})
