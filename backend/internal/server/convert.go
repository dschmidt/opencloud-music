package server

import (
	"encoding/base64"
	"path"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// A song has the resource ID of its file. Artists and albums only exist as tags
// of songs, so their IDs contain the names.
const (
	artistIDPrefix = "ar-"
	albumIDPrefix  = "al-"
	idSeparator    = "\x00"
)

func artistID(name string) string { return artistIDPrefix + encodeNames(name) }

func albumID(artist, name string) string { return albumIDPrefix + encodeNames(artist, name) }

func encodeNames(names ...string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strings.Join(names, idSeparator)))
}

func decodeArtistID(id string) (string, error) {
	names, err := decodeNames(id, artistIDPrefix, 1)
	if err != nil {
		return "", err
	}
	return names[0], nil
}

func decodeAlbumID(id string) (artist, name string, err error) {
	names, err := decodeNames(id, albumIDPrefix, 2)
	if err != nil {
		return "", "", err
	}
	return names[0], names[1], nil
}

func decodeNames(id, prefix string, count int) ([]string, error) {
	encoded, ok := strings.CutPrefix(id, prefix)
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	names := strings.Split(string(raw), idSeparator)
	if !ok || err != nil || len(names) != count {
		return nil, opencloud.ErrNotFound
	}
	return names, nil
}

// toChild describes a song, which the Subsonic API calls a child.
func toChild(item *libregraph.DriveItem) opensubsonic.Child {
	audio := item.Audio
	if audio == nil {
		audio = &libregraph.Audio{}
	}
	child := opensubsonic.Child{
		Id:         item.GetId(),
		Type:       new(opensubsonic.Music),
		IsVideo:    new(false),
		Title:      title(item),
		Album:      audio.Album,
		Genre:      audio.Genre,
		Year:       toInt(audio.Year),
		DiscNumber: toInt(audio.Disc),
		Track:      toInt(audio.Track),
		BitRate:    toInt(audio.Bitrate),
		Size:       toInt(item.Size),
		CoverArt:   new(item.GetId()),
	}
	if audio.Duration != nil {
		child.Duration = new(int(*audio.Duration / 1000))
	}
	if audio.GetArtist() != "" {
		child.Artist = audio.Artist
		child.ArtistId = new(artistID(*audio.Artist))
		if audio.GetAlbum() != "" {
			child.AlbumId = new(albumID(*audio.Artist, *audio.Album))
		}
	}
	if ext := path.Ext(item.GetName()); len(ext) > 1 {
		child.Suffix = new(ext[1:])
	}
	if item.File != nil {
		child.ContentType = item.File.MimeType
	}
	return child
}

func title(item *libregraph.DriveItem) string {
	if title := item.Audio.GetTitle(); title != "" {
		return title
	}
	return strings.TrimSuffix(item.GetName(), path.Ext(item.GetName()))
}

func toInt[T int32 | int64](v *T) *int {
	if v == nil {
		return nil
	}
	return new(int(*v))
}
