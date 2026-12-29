import type { Album, Artist, ArtistIndex, Station, Track } from './types'

/** sends a request to an endpoint of the Subsonic API, such as `getArtists` */
export interface Http {
  get<T>(
    endpoint: string,
    config?: { params?: Record<string, unknown>; responseType?: 'blob' }
  ): Promise<{ data: T }>
}

interface Envelope {
  status?: string
  error?: { message?: string }
}

interface Song {
  id: string
  title: string
  artist?: string
  album?: string
  artistId?: string
  albumId?: string
  year?: number
  track?: number
  discNumber?: number
  duration?: number
  coverArt?: string
  contentType?: string
}

/** nothing but the status */
type Empty = object

interface Answers {
  ping: Empty
  getArtists: { artists?: { index?: { name: string; artist?: { id: string; name: string }[] }[] } }
  getArtist: { artist?: { album?: Album[] } }
  getAlbum: { album?: { song?: Song[] } }
  getInternetRadioStations: { internetRadioStations?: { internetRadioStation?: Station[] } }
  createInternetRadioStation: Empty
  getOpenSubsonicExtensions: { openSubsonicExtensions?: { name: string }[] }
  updateInternetRadioStation: Empty
  deleteInternetRadioStation: Empty
  search3: { searchResult3?: { artist?: Artist[]; album?: Album[]; song?: Song[] } }
}

const toTrack = (song: Song): Track => ({
  id: song.id,
  title: song.title,
  artist: song.artist ?? '',
  album: song.album ?? '',
  artistId: song.artistId,
  albumId: song.albumId,
  year: song.year,
  number: song.track,
  disc: song.discNumber,
  duration: song.duration ?? 0,
  coverArt: song.coverArt,
  contentType: song.contentType
})

export const toStationTrack = (station: Station): Track => ({
  id: station.id,
  title: station.name,
  artist: '',
  album: '',
  duration: 0,
  coverArt: station.coverArt,
  station
})

export function createSubsonic(http: Http) {
  async function call<E extends keyof Answers>(endpoint: E, params?: Record<string, unknown>) {
    const { data } = await http.get<{ 'subsonic-response'?: Envelope & Answers[E] }>(endpoint, {
      params: { f: 'json', ...params }
    })
    const response = data['subsonic-response']
    if (response?.status !== 'ok') {
      throw new Error(response?.error?.message ?? `${endpoint} failed`)
    }
    return response
  }

  async function hasExtension(extension: string) {
    const { openSubsonicExtensions = [] } = await call('getOpenSubsonicExtensions')
    return openSubsonicExtensions.some(({ name }) => name === extension)
  }

  return {
    /** throws the message of the server when it refuses the credentials */
    async ping() {
      await call('ping')
    },

    async getArtistIndexes(): Promise<ArtistIndex[]> {
      const { artists } = await call('getArtists')
      return (artists?.index ?? []).map(({ name, artist = [] }) => ({
        name,
        artists: artist.map(({ id, name }) => ({ id, name }))
      }))
    },

    async getAlbums(artistId: string): Promise<Album[]> {
      const { artist } = await call('getArtist', { id: artistId })
      return (artist?.album ?? []).map(({ id, name, artist, year, coverArt }) => ({
        id,
        name,
        artist,
        year,
        coverArt
      }))
    },

    async getTracks(albumId: string): Promise<Track[]> {
      const { album } = await call('getAlbum', { id: albumId })
      return (album?.song ?? []).map(toTrack)
    },

    async search(query: string, limit: number, offset = 0): Promise<Track[]> {
      const { searchResult3 } = await call('search3', {
        query,
        songCount: limit,
        songOffset: offset,
        artistCount: 0,
        albumCount: 0
      })
      return (searchResult3?.song ?? []).map(toTrack)
    },

    /**
     * artists, albums and tracks that match, at most `count` of each. `folderId` leaves those
     * below one music folder.
     */
    async find(
      query: string,
      count: { artists: number; albums: number; tracks: number },
      folderId?: string
    ) {
      const { searchResult3 } = await call('search3', {
        query,
        musicFolderId: folderId,
        artistCount: count.artists,
        albumCount: count.albums,
        songCount: count.tracks
      })
      return {
        artists: (searchResult3?.artist ?? []).map(({ id, name }): Artist => ({ id, name })),
        albums: (searchResult3?.album ?? []).map(({ id, name, artist, year, coverArt }): Album => ({
          id,
          name,
          artist,
          year,
          coverArt
        })),
        tracks: (searchResult3?.song ?? []).map(toTrack)
      }
    },

    async getStations(): Promise<Station[]> {
      const { internetRadioStations } = await call('getInternetRadioStations')
      return (internetRadioStations?.internetRadioStation ?? []).map(
        ({ id, name, streamUrl, homePageUrl, coverArt }) => ({
          id,
          name,
          streamUrl,
          homePageUrl,
          coverArt
        })
      )
    },

    /** whether the server takes covers for stations, the specification only knows how to read them */
    canSaveStationCovers: () => hasExtension('opencloudRadioCoverArt'),

    /** whether the server is our own, which keeps the stations in a file of the user */
    isOpenCloudServer: () => hasExtension('opencloudServer'),

    /**
     * changes the station with that ID, or adds one when there is none
     *
     * An empty cover removes the one of the station, undefined keeps it.
     */
    async saveStation({
      id,
      name,
      streamUrl,
      homePageUrl = '',
      coverArt
    }: Omit<Station, 'id'> & { id?: string }) {
      const params = { name, streamUrl, homepageUrl: homePageUrl, coverArt }
      await (id === undefined
        ? call('createInternetRadioStation', params)
        : call('updateInternetRadioStation', { id, ...params }))
    },

    async deleteStation(id: string) {
      await call('deleteInternetRadioStation', { id })
    },

    /** a missing picture comes as an error envelope, not as a picture */
    async getCover(coverArt: string, size: number): Promise<Blob | undefined> {
      const { data } = await http.get<Blob>('getCoverArt', {
        params: { id: coverArt, size },
        responseType: 'blob'
      })
      return data.type.startsWith('image/') ? data : undefined
    }
  }
}
