import { markRaw } from 'vue'
import type { Language } from 'vue3-gettext'
import type { SearchProvider, SearchResult } from '@opencloud-eu/web-pkg'
import type { Library } from '../library/library'
import type { Track } from '../library/types'
import SearchHit from './SearchHit.vue'

/** something of the collection that the search of OpenCloud Web found */
export interface Hit {
  id: string
  name: string
  kind: 'artist' | 'album' | 'track'
  /** what tells it apart from others of that name */
  detail: string
  coverArt?: string
  /** what it adds to the playlist */
  getTracks: () => Track[] | Promise<Track[]>
}

const COUNT = { artists: 3, albums: 3, tracks: 5 }
const join = (...parts: (string | number | undefined)[]) => parts.filter(Boolean).join(' · ')

/**
 * What the user typed. OpenCloud Web hands a provider the query for its search of files,
 * `name:"*text*"` with more around it, and a double quote of the text comes doubled.
 */
export const getTypedText = (query: string) =>
  (query.match(/name:"\*((?:[^"]|"")*)\*"/)?.[1] ?? '').replaceAll('""', '"')

/** the folder the user searches in, from the same query: `scope:<folder ID>` at its end */
export const getFolderId = (query: string) => query.match(/ scope:(\S+)$/)?.[1]

/** Finds artists, albums and tracks from the search bar of OpenCloud Web. */
export function createSearchProvider(
  library: Library,
  { $gettext }: Pick<Language, '$gettext'>
): SearchProvider {
  async function search(query: string): Promise<SearchResult> {
    const text = getTypedText(query).trim()
    if (!text) {
      return { totalResults: 0, values: [] }
    }
    const { artists, albums, tracks } = await library.find(text, COUNT, getFolderId(query))
    const hits: Hit[] = [
      ...artists.map(({ id, name }): Hit => ({
        id,
        name,
        kind: 'artist',
        detail: $gettext('Artist'),
        getTracks: () => library.getArtistTracks(id)
      })),
      ...albums.map(({ id, name, artist, year, coverArt }): Hit => ({
        id,
        name,
        kind: 'album',
        detail: join($gettext('Album'), artist, year),
        coverArt,
        getTracks: () => library.getTracks(id)
      })),
      ...tracks.map((track): Hit => ({
        id: track.id,
        name: track.title,
        kind: 'track',
        detail: join($gettext('Track'), track.artist, track.album),
        coverArt: track.coverArt,
        getTracks: () => [track]
      }))
    ]
    return {
      totalResults: hits.length,
      values: hits.map((hit) => ({ id: `${hit.kind}:${hit.id}`, data: hit }))
    }
  }

  return {
    id: 'music',
    displayName: $gettext('Music'),
    available: true,
    previewSearch: { available: true, component: markRaw(SearchHit), search }
  }
}
