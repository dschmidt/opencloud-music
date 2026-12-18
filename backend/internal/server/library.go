package server

import (
	"context"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// allSongs is the KQL query for every audio file the user has access to.
const allSongs = "mediatype:audio"

// withArtist narrows a query to the songs: an audio file without an artist is
// a recording or the like. Lists by artist drop those anyway and do without it,
// which is faster. The condition is a double negation at the end of the query,
// because bleve ranks the hits of audio.artist:* by how rare their artist is,
// and OpenCloud drops what follows a negation in brackets.
func withArtist(query string) string {
	return query + " AND NOT (NOT audio.artist:*)"
}

// maxPage is the most entries a Subsonic list can have.
const maxPage = 500

type artist struct {
	name   string
	albums []album
}

type album struct {
	artist, name         string
	songs, seconds, year int
}

// artists returns the artists of the matching songs with their albums, both in
// alphabetical order. OpenCloud puts the songs into groups, so that one request
// is enough for a library of any size.
func (s *Server) artists(ctx context.Context, query string, filters ...string) ([]artist, error) {
	found, err := s.opencloud.Search(ctx, opencloud.Search{
		Query:   query,
		Filters: filters,
		Aggregations: []libregraph.AggregationOption{
			opencloud.Terms("audio.artist", opencloud.Terms("audio.album",
				opencloud.Sum("audio.duration"), opencloud.Max("audio.year"))),
		},
	})
	if err != nil {
		return nil, err
	}
	var artists []artist
	for _, a := range opencloud.Buckets(found.Aggregations, "audio.artist") {
		row := artist{name: a.GetKey()}
		for _, b := range opencloud.Buckets(a.LibreGraphSubAggregations, "audio.album") {
			row.albums = append(row.albums, album{
				artist:  a.GetKey(),
				name:    b.GetKey(),
				songs:   int(b.GetCount()),
				seconds: int(opencloud.MetricOf(b.LibreGraphSubAggregations, "audio.duration") / 1000),
				year:    int(opencloud.MetricOf(b.LibreGraphSubAggregations, "audio.year")),
			})
		}
		artists = append(artists, row)
	}
	return artists, nil
}

func (s *Server) albums(ctx context.Context, query string, filters ...string) ([]album, error) {
	artists, err := s.artists(ctx, query, filters...)
	return albumsOf(artists), err
}

func albumsOf(artists []artist) []album {
	var albums []album
	for _, a := range artists {
		albums = append(albums, a.albums...)
	}
	return albums
}

func (a artist) toID3() opensubsonic.ArtistID3 {
	id := artistID(a.name)
	return opensubsonic.ArtistID3{Id: id, Name: a.name, AlbumCount: new(len(a.albums)), CoverArt: &id}
}

func (a album) toID3() opensubsonic.AlbumID3 {
	id := albumID(a.artist, a.name)
	album := opensubsonic.AlbumID3{
		Id:        id,
		Name:      a.name,
		Artist:    &a.artist,
		ArtistId:  new(artistID(a.artist)),
		SongCount: a.songs,
		Duration:  a.seconds,
		CoverArt:  &id,
	}
	if a.year > 0 {
		album.Year = &a.year
	}
	return album
}

// convertAll converts a list. It is never nil, because players expect a list even
// if there is nothing in it.
func convertAll[T, U any](items []T, convert func(T) U) []U {
	converted := make([]U, 0, len(items))
	for _, item := range items {
		converted = append(converted, convert(item))
	}
	return converted
}

// pageSize reads an optional size, which is 10 unless the player asks for more.
func pageSize(size *int) int {
	if size == nil || *size <= 0 {
		return 10
	}
	return min(*size, maxPage)
}

// countOr reads an optional count or offset. Negative values are 0.
func countOr(fallback int, v *int) int {
	if v == nil {
		return fallback
	}
	return max(*v, 0)
}

func page[T any](items []T, offset, count int) []T {
	start := min(offset, len(items))
	return items[start:min(start+count, len(items))]
}
