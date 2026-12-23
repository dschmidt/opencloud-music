import { reactive } from 'vue'
import { createSubsonic, type Http } from './subsonic'
import type { Album, Track } from './types'

function remember<T>(
  known: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>,
  isFresh = false
) {
  let entry = isFresh ? undefined : known.get(key)
  if (!entry) {
    entry = load()
    known.set(key, entry)
    entry.catch(() => known.delete(key))
  }
  return entry
}

/**
 * The collection of the user. It keeps what it loaded for the session, `isFresh` asks the
 * server again.
 */
export function createLibrary(http: Http, { searchPageSize = 500, searchLimit = 5000 } = {}) {
  const subsonic = createSubsonic(http)
  const albums = new Map<string, Promise<Album[]>>()
  const tracks = new Map<string, Promise<Track[]>>()
  const covers = new Map<string, Promise<string | undefined>>()
  const coverVersions = reactive(new Map<string, number>())

  const getAlbums = (artistId: string, isFresh = false) =>
    remember(albums, artistId, () => subsonic.getAlbums(artistId), isFresh)
  const getTracks = (albumId: string, isFresh = false) =>
    remember(tracks, albumId, () => subsonic.getTracks(albumId), isFresh)

  return {
    getArtistIndexes: subsonic.getArtistIndexes,
    getAlbums,
    getTracks,
    /** makes the next call for albums and tracks ask the server again */
    forgetCollection() {
      albums.clear()
      tracks.clear()
    },
    getStations: subsonic.getStations,
    saveStation: subsonic.saveStation,
    canSaveStationCovers: subsonic.canSaveStationCovers,
    isOpenCloudServer: subsonic.isOpenCloudServer,
    deleteStation: subsonic.deleteStation,

    /**
     * The tracks with a word that starts like the text, in title, artist or album. It asks page
     * by page until it has all of them. `isCut` tells that it gave up at `searchLimit`.
     */
    async search(text: string, signal?: AbortSignal) {
      const query = `${text.toLowerCase()}*`
      const found: Track[] = []
      for (;;) {
        const page = await subsonic.search(query, searchPageSize, found.length)
        found.push(...page)
        if (page.length < searchPageSize || signal?.aborted) {
          return { tracks: found, isCut: false }
        }
        if (found.length >= searchLimit) {
          return { tracks: found, isCut: true }
        }
      }
    },

    /**
     * the artists, albums and tracks with a word that starts like the text, a few of each.
     * `folderId` leaves those below one folder.
     */
    find: (
      text: string,
      count: { artists: number; albums: number; tracks: number },
      folderId?: string
    ) => subsonic.find(`${text.toLowerCase()}*`, count, folderId),

    /** the tracks of all albums of an artist, the oldest album first */
    async getArtistTracks(artistId: string) {
      const byYear = [...(await getAlbums(artistId))].sort(
        (a, b) => (a.year ?? 9999) - (b.year ?? 9999)
      )
      return (await Promise.all(byYear.map(({ id }) => getTracks(id)))).flat()
    },

    /** the URL of a picture, `undefined` when there is none */
    getCoverUrl: (coverArt: string, size: number) =>
      remember(covers, `${coverArt}/${size}`, async () => {
        const picture = await subsonic.getCover(coverArt, size).catch((): undefined => undefined)
        return picture && URL.createObjectURL(picture)
      }),
    /** another one than before tells that the picture changed */
    getCoverVersion: (coverArt: string) => coverVersions.get(coverArt) ?? 0,
    forgetCover(coverArt: string) {
      for (const key of covers.keys()) {
        if (key.startsWith(`${coverArt}/`)) {
          covers.delete(key)
        }
      }
      coverVersions.set(coverArt, (coverVersions.get(coverArt) ?? 0) + 1)
    }
  }
}

export type Library = ReturnType<typeof createLibrary>
