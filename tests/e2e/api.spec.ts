import { expect, test } from '@playwright/test'
import { validateXML } from 'xmllint-wasm'
import { credentials, subsonic } from './subsonic'

const testAlbum = async (request, name = 'Test Album') => {
  const { albumList2 } = await subsonic(request, 'getAlbumList2', { type: 'newest' })
  const { id } = albumList2.album.find((album) => album.name === name)
  return (await subsonic(request, 'getAlbum', { id })).album
}

test('rejects a wrong app token', async ({ request }) => {
  for (const endpoint of ['ping', 'tokenInfo', 'getArtists', 'getRandomSongs', 'search3']) {
    const { status, error } = await subsonic(request, endpoint, { p: 'wrong' })
    expect(status, endpoint).toBe('failed')
    expect(error.code, endpoint).toBe(40)
  }
})

test('has no albums in lists that need plays, ratings or stars', async ({ request }) => {
  for (const type of ['frequent', 'highest', 'starred']) {
    const { status, albumList2 } = await subsonic(request, 'getAlbumList2', { type })
    expect(status, type).toBe('ok')
    expect(albumList2.album, type).toEqual([])
  }
})

test('lists the album with its tags', async ({ request }) => {
  const album = await testAlbum(request)
  expect(album).toMatchObject({ name: 'Test Album', artist: 'Test Artist', songCount: 3 })
  expect(album.song.map((song) => song.title)).toEqual(['First Tone', 'Second Tone', 'Third Tone'])
})

test('lists albums with their year', async ({ request }) => {
  const { albumList2 } = await subsonic(request, 'getAlbumList2', { type: 'newest' })
  const year = (name: string) => albumList2.album.find((album) => album.name === name).year
  expect(year('Test Album')).toBe(2026)
  expect(year('Bare Album')).toBeUndefined()
})

test('lists every song of an album without track numbers', async ({ request }) => {
  const album = await testAlbum(request, 'Bare Album')
  expect(album.song.map((song) => song.title)).toEqual(['No Cover', 'Also Bare'])
})

test('browses from the spaces down to a song', async ({ request }) => {
  const { musicFolders } = await subsonic(request, 'getMusicFolders')
  const space = musicFolders.musicFolder.find(({ name }) => name === 'Admin')
  const { indexes } = await subsonic(request, 'getIndexes', { musicFolderId: space.id })
  const folder = indexes.index.flatMap(({ artist }) => artist).find(({ name }) => name === 'Music')
  const { directory } = await subsonic(request, 'getMusicDirectory', { id: folder.id })
  const titles = directory.child.map((child) => child.title)
  expect(titles).toContain('First Tone')
  expect(titles).not.toContain('Voice Memo')

  const all = await subsonic(request, 'getIndexes')
  expect(all.indexes.index.flatMap(({ artist }) => artist)).toContainEqual(space)
  const root = await subsonic(request, 'getMusicDirectory', { id: space.id })
  expect(root.directory.name).toBe('Admin')
  expect(root.directory.child).toContainEqual(expect.objectContaining({ id: folder.id, isDir: true }))
})

test('narrows the lists down to a folder', async ({ request }) => {
  const { musicFolders } = await subsonic(request, 'getMusicFolders')
  const space = musicFolders.musicFolder.find(({ name }) => name === 'Admin').id
  const { directory } = await subsonic(request, 'getMusicDirectory', { id: space })
  const folder = (title: string) => directory.child.find((child) => child.title === title).id
  const { genre } = (await testAlbum(request)).song[0]
  const count = async (musicFolderId: string) => {
    const { artists } = await subsonic(request, 'getArtists', { musicFolderId })
    const { albumList2 } = await subsonic(request, 'getAlbumList2', { type: 'newest', musicFolderId })
    const { randomSongs } = await subsonic(request, 'getRandomSongs', { musicFolderId })
    const { songsByGenre } = await subsonic(request, 'getSongsByGenre', { genre, musicFolderId })
    return [artists.index, albumList2.album, randomSongs.song, songsByGenre.song].map((list) => list.length > 0)
  }
  expect(await count(space)).toEqual([true, true, true, true])
  expect(await count(folder('Music'))).toEqual([true, true, true, true])
  expect(await count(folder('no-music'))).toEqual([false, false, false, false])
})

test('finds a song', async ({ request }) => {
  const { searchResult3 } = await subsonic(request, 'search3', { query: 'Second' })
  expect(searchResult3.song.map((song) => song.title)).toEqual(['Second Tone'])
})

test('lists the library album by album', async ({ request }) => {
  const titles: string[] = []
  for (let songOffset = 0; ; songOffset += 1000) {
    const page = { query: '', songCount: '1000', songOffset: `${songOffset}` }
    const { status, searchResult3 } = await subsonic(request, 'search3', page)
    expect(status).toBe('ok')
    const tones = searchResult3.song.filter((song) => song.album === 'Test Album')
    titles.push(...tones.map((song) => song.title))
    if (searchResult3.song.length < 1000) break
  }
  expect(titles).toEqual(['First Tone', 'Second Tone', 'Third Tone'])
})

test('tells artists with special characters apart', async ({ request }) => {
  const { artists } = await subsonic(request, 'getArtists')
  const all = artists.index.flatMap(({ artist }) => artist)
  for (const [name, album, song] of [
    ['"Weird Al" Tester', 'Quoted Album', 'Quoted Song'],
    ['*Star', 'Star Album', 'Star Song'],
    ['Star', 'Plain Album', 'Plain Song']
  ]) {
    const { artist } = await subsonic(request, 'getArtist', { id: all.find((a) => a.name === name).id })
    expect(artist.album?.map((a) => a.name), name).toEqual([album])
    const details = await subsonic(request, 'getAlbum', { id: artist.album[0].id })
    expect(details.album.song.map((s) => s.title), name).toEqual([song])
  }
})

test('finds a name with quotes', async ({ request }) => {
  const { searchResult3 } = await subsonic(request, 'search3', { query: '"Weird Al" Tester' })
  expect(searchResult3.song.map((song) => song.title)).toEqual(['Quoted Song'])
})

test('leaves out audio files without an artist', async ({ request }) => {
  const { u, p } = credentials()
  await expect
    .poll(
      async () => {
        const found = await request.post('/graph/v1beta1/search/query', {
          headers: { Authorization: `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}` },
          data: {
            requests: [{ entityTypes: ['driveItem'], query: { queryString: 'audio.title:"Voice Memo"' }, from: 0, size: 1 }]
          }
        })
        return (await found.json()).value?.[0].hitsContainers[0].total
      },
      { message: 'the recording in the search index', timeout: 60_000 }
    )
    .toBe(1)

  const titles = async (endpoint: string, list: string, params: Record<string, string>) =>
    ((await subsonic(request, endpoint, params))[list].song ?? []).map((song) => song.title)
  expect(await titles('search3', 'searchResult3', { query: 'Memo' })).toEqual([])
  expect(await titles('search3', 'searchResult3', { query: '', songCount: '500' })).not.toContain('Voice Memo')
  expect(await titles('getRandomSongs', 'randomSongs', { size: '500' })).not.toContain('Voice Memo')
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

test('keeps the covers of similar names apart', async ({ request }) => {
  const { artists } = await subsonic(request, 'getArtists')
  const all = artists.index.flatMap(({ artist }) => artist)
  const coverOf = async (name: string) => {
    const { artist } = await subsonic(request, 'getArtist', { id: all.find((a) => a.name === name).id })
    const { coverArt } = artist.album[0]
    return Promise.all(
      [artist.coverArt, coverArt].map(async (id) => {
        const response = await request.get('/rest/getCoverArt', { params: { ...credentials(), id } })
        return response.headers()['content-type'].split('/')[0]
      })
    )
  }
  expect(await coverOf('Star')).toEqual(['image', 'image'])
  expect(await coverOf('*Star')).toEqual(['text', 'text'])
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

test('accepts parameters by POST', async ({ request }) => {
  const post = (endpoint: string, params: Record<string, string>) =>
    request.post(`/rest/${endpoint}`, { form: { ...credentials(), f: 'json', ...params } })

  const { openSubsonicExtensions } = await subsonic(request, 'getOpenSubsonicExtensions')
  expect(openSubsonicExtensions).toContainEqual({ name: 'formPost', versions: [1] })
  expect(openSubsonicExtensions).toContainEqual({ name: 'opencloudServer', versions: [1] })

  const years = { type: 'byYear', fromYear: '2026', toYear: '2026' }
  const { albumList2 } = (await (await post('getAlbumList2', years)).json())['subsonic-response']
  expect(albumList2.album.map((album) => album.name)).toEqual(['Test Album'])

  const { coverArt } = await testAlbum(request)
  const size = async (params: Record<string, string>) =>
    (await (await post('getCoverArt', { id: coverArt, ...params })).body()).length
  expect(await size({ size: '32' })).toBeLessThan(await size({ size: '300' }))
})

test('answers unsupported endpoints and missing parameters with a Subsonic error', async ({ request }) => {
  for (const [endpoint, code] of [
    ['getPlaylist', 70],
    ['nonsense', 70],
    ['getAlbum', 10],
    ['getAlbumList2', 10]
  ] as const) {
    const { status, error } = await subsonic(request, endpoint)
    expect(status, endpoint).toBe('failed')
    expect(error.code, endpoint).toBe(code)
  }
})

test('tells players that the user is an admin', async ({ request }) => {
  expect((await subsonic(request, 'getUser', { username: 'admin' })).user.adminRole).toBe(true)
})

test('creates, changes and deletes a radio station', async ({ request }) => {
  const stations = async () =>
    (await subsonic(request, 'getInternetRadioStations')).internetRadioStations.internetRadioStation.filter(
      ({ name }) => name.startsWith('API')
    )
  const station = { name: 'API', streamUrl: 'http://radio.example.com/', homepageUrl: 'https://example.com/' }
  await subsonic(request, 'createInternetRadioStation', station)
  const [{ id, ...created }] = await stations()
  expect(created).toEqual({ name: 'API', streamUrl: station.streamUrl, homePageUrl: station.homepageUrl })
  await subsonic(request, 'updateInternetRadioStation', { ...station, id, name: 'API 2' })
  expect(await stations()).toMatchObject([{ id, name: 'API 2' }])
  expect((await subsonic(request, 'deleteInternetRadioStation', { id })).status).toBe('ok')
  expect(await stations()).toEqual([])
})

test('answers in XML that fits the Subsonic schema', async ({ request }) => {
  const schema = await request.get(
    'https://raw.githubusercontent.com/airsonic/airsonic/5ccca059d5cfe3dd19734c27861b434ea21b43d8/subsonic-rest-api/src/main/resources/subsonic-rest-api.xsd'
  )
  // Ours is the ID of a space, see docs/site/developers/api-support.md
  const adapted = (await schema.text()).replace(
    /(<xs:complexType name="MusicFolder">\s*<xs:attribute name="id" type=")xs:int"/,
    '$1xs:string"'
  )
  const { id, artistId, song } = await testAlbum(request)
  const { musicFolders } = await subsonic(request, 'getMusicFolders')
  const musicFolderId = musicFolders.musicFolder[0].id
  const endpoints: [string, Record<string, string>?][] = [
    ['getAlbum', { id }],
    ['getAlbumList2', { type: 'newest' }],
    ['getArtist', { id: artistId }],
    ['getArtists'],
    ['getBookmarks'],
    ['getChatMessages'],
    ['getGenres'],
    ['getIndexes', { musicFolderId }],
    ['getInternetRadioStations'],
    ['getLicense'],
    ['getMusicDirectory', { id: musicFolderId }],
    ['getMusicFolders'],
    ['getNewestPodcasts'],
    ['getNowPlaying'],
    ['getPlaylists'],
    ['getPodcasts'],
    ['getRandomSongs'],
    ['getSong', { id: song[0].id }],
    ['getSongsByGenre', { genre: song[0].genre }],
    ['getUser', { username: 'admin' }],
    ['nonsense'],
    ['ping'],
    ['search3', { query: 'Test' }]
  ]
  const xml = await Promise.all(
    endpoints.map(async ([endpoint, params]) => {
      const response = await request.get(`/rest/${endpoint}`, { params: { ...credentials(), ...params } })
      // OpenSubsonic adds these three attributes
      const contents = (await response.text()).replace(/<subsonic-response[^>]*>/, (tag) =>
        tag.replace(/ (openSubsonic|serverVersion|type)="[^"]*"/g, '')
      )
      return { fileName: endpoint, contents }
    })
  )
  expect((await validateXML({ xml, schema: adapted })).errors).toEqual([])
  expect(xml.find(({ fileName }) => fileName === 'search3')!.contents).toContain('title="First Tone"')
})
