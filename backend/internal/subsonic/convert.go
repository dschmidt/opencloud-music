package subsonic

import (
	"encoding/base64"
	"errors"
	"path"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
)

// ID prefixes. Songs keep the bare driveItem resource ID — OpenCloud
// returns an ID like "storageId$spaceId!opaqueId" which is already
// unique — while artists and albums get a reversible virtual ID since
// they aren't first-class entities in the search index. We base64-url
// encode the source strings so the ID decodes back into the same
// `(artist, album)` tuple on subsequent getArtist/getAlbum calls
// without needing a server-side lookup table.
const (
	artistIDPrefix = "ar-"
	albumIDPrefix  = "al-"
	idFieldSep     = "\x00" // NUL never appears inside an audio.album field
)

func encode(parts ...string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strings.Join(parts, idFieldSep)))
}

func decode(id, prefix string) ([]string, error) {
	if !strings.HasPrefix(id, prefix) {
		return nil, errors.New("subsonic: wrong id prefix")
	}
	raw, err := base64.RawURLEncoding.DecodeString(id[len(prefix):])
	if err != nil {
		return nil, err
	}
	return strings.Split(string(raw), idFieldSep), nil
}

func artistID(albumArtist string) string       { return artistIDPrefix + encode(albumArtist) }
func albumID(albumArtist, album string) string { return albumIDPrefix + encode(albumArtist, album) }

// decodeArtistID recovers the albumArtist string from a virtual ar-* ID.
func decodeArtistID(id string) (string, error) {
	parts, err := decode(id, artistIDPrefix)
	if err != nil || len(parts) != 1 {
		return "", errors.New("invalid artist id")
	}
	return parts[0], nil
}

// decodeAlbumID recovers the (albumArtist, album) tuple from a virtual al-* ID.
func decodeAlbumID(id string) (artist, album string, err error) {
	parts, err := decode(id, albumIDPrefix)
	if err != nil || len(parts) != 2 {
		return "", "", errors.New("invalid album id")
	}
	return parts[0], parts[1], nil
}

// albumKeyFromSong returns the (artist, album) tuple used to group
// DriveItems into albums. We rely exclusively on audio.artist — see
// GetArtists for why audio.albumArtist is intentionally ignored.
func albumKeyFromSong(item *libregraph.DriveItem) (artist, album string) {
	if item.Audio == nil {
		return "", ""
	}
	if item.Audio.Artist != nil {
		artist = *item.Audio.Artist
	}
	if item.Audio.Album != nil {
		album = *item.Audio.Album
	}
	return
}

// discTrack returns a sortable key for a DriveItem within an album
// (disc * 1000 + track). Missing disc/track numbers sort to the end.
func discTrack(item *libregraph.DriveItem) int {
	d, t := 0, 1_000_000
	if item.Audio != nil {
		if item.Audio.Disc != nil {
			d = int(*item.Audio.Disc)
		}
		if item.Audio.Track != nil {
			t = int(*item.Audio.Track)
		}
	}
	return d*1000 + t
}

// driveItemToChild projects a Graph DriveItem + its Audio facet into a
// Subsonic `Child` (the generated type shared by every endpoint that
// returns a track). Missing optional fields stay nil so clients fall
// back to their own placeholders instead of rendering empty strings.
func driveItemToChild(item *libregraph.DriveItem) model.Child {
	id := deref(item.Id)
	c := model.Child{
		Id:       id,
		IsDir:    false,
		IsVideo:  ptr(false),
		Type:     ptr(model.GenericMediaTypeMusic),
		Title:    audioTitle(item),
		CoverArt: ptr(id), // optimistic — getCoverArt proxies or 404s
	}
	if name := deref(item.Name); name != "" {
		if ext := path.Ext(name); len(ext) > 1 {
			c.Suffix = ptr(ext[1:])
		}
	}
	if item.Size != nil {
		c.Size = ptr(int(*item.Size))
	}
	if item.File != nil {
		c.ContentType = item.File.MimeType
	}
	if a := item.Audio; a != nil {
		if a.Album != nil {
			c.Album = a.Album
			if a.Artist != nil {
				c.AlbumId = ptr(albumID(*a.Artist, *a.Album))
			}
		}
		if a.Artist != nil && *a.Artist != "" {
			c.Artist = a.Artist
			c.ArtistId = ptr(artistID(*a.Artist))
		}
		if a.Genre != nil {
			c.Genre = a.Genre
		}
		if a.Year != nil {
			c.Year = ptr(int(*a.Year))
		}
		if a.Track != nil {
			c.Track = ptr(int(*a.Track))
		}
		if a.Disc != nil {
			c.DiscNumber = ptr(int(*a.Disc))
		}
		if a.Duration != nil {
			c.Duration = ptr(int(*a.Duration / 1000)) // Subsonic wants seconds
		}
		if a.Bitrate != nil {
			c.BitRate = ptr(int(*a.Bitrate))
		}
	}
	return c
}

// audioTitle falls back to the filename (sans extension) if the audio
// facet has no title.
func audioTitle(item *libregraph.DriveItem) string {
	if item.Audio != nil && item.Audio.Title != nil && *item.Audio.Title != "" {
		return *item.Audio.Title
	}
	name := deref(item.Name)
	if name == "" {
		return "Unknown"
	}
	if ext := path.Ext(name); ext != "" {
		return name[:len(name)-len(ext)]
	}
	return name
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
