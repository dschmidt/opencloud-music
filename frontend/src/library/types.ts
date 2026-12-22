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

/** an internet radio station */
export interface Station {
  id: string
  name: string
  streamUrl: string
  homePageUrl?: string
  coverArt?: string
}

export interface EditedStation extends Omit<Station, 'id' | 'coverArt'> {
  /** the address of the new cover: empty removes the cover, undefined keeps it */
  coverArtUrl?: string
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
  /** set when the track is the program of a station: it plays live and has no duration */
  station?: Station
}
