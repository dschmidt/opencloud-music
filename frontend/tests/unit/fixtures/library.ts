import { createSubsonic, toStationTrack, type Http } from '../../../src/library/subsonic'
import type { Station } from '../../../src/library/types'

type Song = [title: string, duration: number]

interface FixtureAlbum {
  id: string
  name: string
  year: number
  songs: Song[]
  hasCover?: boolean
}

interface FixtureArtist {
  id: string
  name: string
  albums: FixtureAlbum[]
}

// the albums are in the order the server sends them: by name
const fixedArtists: FixtureArtist[] = [
  {
    id: 'ar-judas-priest',
    name: 'Judas Priest',
    albums: [
      {
        id: 'al-british-steel',
        name: 'British Steel',
        year: 1980,
        songs: [
          ['Rapid Fire', 248],
          ['Metal Gods', 240],
          ['Breaking the Law', 155]
        ]
      },
      {
        id: 'al-painkiller',
        name: 'Painkiller',
        year: 1990,
        songs: [
          ['Painkiller', 366],
          ['Hell Patrol', 217]
        ]
      }
    ]
  },
  {
    id: 'ar-motorhead',
    name: 'Motörhead',
    albums: [
      {
        id: 'al-ace-of-spades',
        name: 'Ace of Spades',
        year: 1980,
        hasCover: false,
        songs: [
          ['Ace of Spades', 169],
          ['Love Me Like a Reptile', 203]
        ]
      },
      {
        id: 'al-overkill',
        name: 'Overkill',
        year: 1979,
        songs: [
          ['Overkill', 312],
          ['Stay Clean', 160],
          ["(I Won't) Pay Your Price", 176]
        ]
      }
    ]
  },
  {
    id: 'ar-saxon',
    name: 'Saxon',
    albums: [
      {
        id: 'al-wheels-of-steel',
        name: 'Wheels of Steel',
        year: 1980,
        songs: [
          ['Motorcycle Man', 239],
          ['747 (Strangers in the Night)', 298]
        ]
      }
    ]
  }
]

const toSongs = (artist: FixtureArtist, album: FixtureAlbum) =>
  album.songs.map(([title, duration], index) => ({
    id: `${album.id}-${index + 1}`,
    title,
    artist: artist.name,
    artistId: artist.id,
    album: album.name,
    albumId: album.id,
    year: album.year,
    track: index + 1,
    duration,
    coverArt: `${album.id}-${index + 1}`,
    contentType: 'audio/flac'
  }))

// an artist with one album of as many songs as asked for
const toLargeArtist = (songCount: number): FixtureArtist => ({
  id: 'ar-zebra',
  name: 'Zebra',
  albums: [
    {
      id: 'al-stripes',
      name: 'Stripes',
      year: 2000,
      songs: Array.from({ length: songCount }, (_, index): Song => [`Stripe ${index + 1}`, 100])
    }
  ]
})

const fixedStations: Station[] = [
  { id: 'st-wacken', name: 'Wacken Radio', streamUrl: 'https://wacken.test/live' },
  {
    id: 'st-bob',
    name: 'Radio BOB',
    streamUrl: 'http://bob.test/live',
    homePageUrl: 'https://bob.test',
    coverArt: 'al-overkill'
  }
]

export const [wacken, bob] = fixedStations.map(toStationTrack)

const ok = (answer: object) => ({ data: { 'subsonic-response': { status: 'ok', ...answer } } })
const failed = (message: string) => ({
  data: { 'subsonic-response': { status: 'failed', error: { code: 70, message } } }
})

/**
 * Answers like the music service does. `requests` lists what was asked for, `failing` names
 * endpoints that answer with an error. `largeAlbum` adds an artist with that many songs.
 */
export function createFakeService({ isEmpty = false, largeAlbum = 0 } = {}) {
  let stations: Station[] = isEmpty ? [] : [...fixedStations]
  const requests: string[] = []
  const failing = new Set<string>()
  const artists = largeAlbum ? [...fixedArtists, toLargeArtist(largeAlbum)] : fixedArtists
  const allSongs = artists.flatMap((artist) =>
    artist.albums.flatMap((album) => toSongs(artist, album))
  )

  const answer = (endpoint: string, params: Record<string, unknown>): { data: unknown } => {
    const id = String(params.id ?? '')
    if (failing.has(endpoint)) {
      return failed(`${endpoint} is down`)
    }
    switch (endpoint) {
      case 'getArtists':
        return ok({
          artists: {
            index: (isEmpty ? [] : artists).map(({ id, name }) => ({
              name: name[0],
              artist: [{ id, name }]
            }))
          }
        })
      case 'getArtist': {
        const artist = artists.find((candidate) => candidate.id === id)
        return artist
          ? ok({
              artist: {
                album: artist.albums.map(({ id, name, year }) => ({
                  id,
                  name,
                  year,
                  artist: artist.name,
                  coverArt: id
                }))
              }
            })
          : failed('Artist not found')
      }
      case 'getAlbum': {
        const artist = artists.find(({ albums }) => albums.some((album) => album.id === id))
        const album = artist?.albums.find((candidate) => candidate.id === id)
        return artist && album
          ? ok({ album: { song: toSongs(artist, album) } })
          : failed('Album not found')
      }
      case 'search3': {
        const query = String(params.query).replace(/\*$/, '')
        const songs = allSongs.filter(({ title, artist, album }) =>
          [title, artist, album].some((text) => text.toLowerCase().includes(query))
        )
        const offset = Number(params.songOffset ?? 0)
        const found = artists.filter(({ id }) => songs.some(({ artistId }) => artistId === id))
        const albums = found.flatMap((artist) =>
          artist.albums
            .filter(({ id }) => songs.some(({ albumId }) => albumId === id))
            .map(({ id, name, year }) => ({ id, name, year, artist: artist.name, coverArt: id }))
        )
        return ok({
          searchResult3: {
            artist: found
              .slice(0, Number(params.artistCount))
              .map(({ id, name }) => ({ id, name })),
            album: albums.slice(0, Number(params.albumCount)),
            song: songs.slice(offset, offset + Number(params.songCount))
          }
        })
      }
      case 'getCoverArt': {
        const album = artists
          .flatMap(({ albums }) => albums)
          .find((candidate) => id.startsWith(candidate.id))
        return album && album.hasCover !== false
          ? { data: new Blob(['picture'], { type: 'image/jpeg' }) }
          : { data: new Blob(['{}'], { type: 'application/json' }) }
      }
      case 'getOpenSubsonicExtensions':
        return ok({
          openSubsonicExtensions: ['opencloudServer', 'opencloudRadioCoverArt'].map((name) => ({
            name,
            versions: [1]
          }))
        })
      case 'getInternetRadioStations':
        return ok({ internetRadioStations: { internetRadioStation: stations } })
      case 'createInternetRadioStation':
      case 'updateInternetRadioStation': {
        const station = {
          id: id || `st-${stations.length + 1}`,
          name: String(params.name),
          streamUrl: String(params.streamUrl),
          homePageUrl: String(params.homepageUrl) || undefined,
          coverArt:
            params.coverArt === undefined
              ? stations.find((other) => other.id === id)?.coverArt
              : String(params.coverArt) || undefined
        }
        stations = [...stations.filter((other) => other.id !== station.id), station]
        return ok({})
      }
      case 'deleteInternetRadioStation':
        stations = stations.filter((station) => station.id !== id)
        return ok({})
      default:
        return failed(`${endpoint} is not supported`)
    }
  }

  const http: Http = {
    get<T>(url: string, config?: { params?: Record<string, unknown> }) {
      const endpoint = url.split('/').at(-1) ?? ''
      const params = config?.params ?? {}
      requests.push(
        [endpoint, params.id ?? params.query, params.musicFolderId].filter(Boolean).join(' ')
      )
      return Promise.resolve(answer(endpoint, params) as { data: T })
    }
  }

  return { http, requests, failing }
}

export const getAlbumTracks = (albumId: string) =>
  createSubsonic(createFakeService().http).getTracks(albumId)
