export interface Artist {
  id: string
  name: string
}

export interface ArtistIndex {
  /** the letter its artists are sorted under */
  name: string
  artists: Artist[]
}

export interface Album {
  id: string
  name: string
  artist: string
  year?: number
  coverArt?: string
}

export interface Track {
  id: string
  title: string
  artist: string
  album: string
  artistId?: string
  albumId?: string
  year?: number
  /** its number on the album */
  number?: number
  /** the number of the disc of the album it is on */
  disc?: number
  /** in seconds */
  duration: number
  coverArt?: string
  contentType?: string
}
