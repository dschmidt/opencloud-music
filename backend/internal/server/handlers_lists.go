package server

import (
	"cmp"
	"context"
	"math/rand/v2"
	"net/http"
	"slices"
	"strconv"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// maxFiles is how far OpenSearch can go into the result of a search.
const maxFiles = 10000

// GetAlbumList2 lists albums in the requested order. Lists that need plays,
// ratings or stars are empty, OpenCloud Music doesn't store any.
//
// (GET /rest/getAlbumList2)
func (s *Server) GetAlbumList2(w http.ResponseWriter, r *http.Request, params opensubsonic.GetAlbumList2Params) {
	query := allSongs
	switch params.Type {
	case "byGenre":
		if params.Genre == nil || *params.Genre == "" {
			opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, "genre is required for byGenre")
			return
		}
		query += " AND audio.genre:" + opencloud.Quote(*params.Genre)
	case "byYear":
		if params.FromYear == nil || params.ToYear == nil {
			opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, "fromYear and toYear are required for byYear")
			return
		}
		from, to := min(*params.FromYear, *params.ToYear), max(*params.FromYear, *params.ToYear)
		query += " AND audio.year>=" + strconv.Itoa(from) + " AND audio.year<=" + strconv.Itoa(to)
	case "frequent", "highest", "starred":
		opensubsonic.Write(w, r, "albumList2", opensubsonic.AlbumList2{Album: &[]opensubsonic.AlbumID3{}})
		return
	}

	albums, err := s.albums(r.Context(), query)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	offset, size := countOr(0, params.Offset), pageSize(params.Size)
	switch params.Type {
	case "newest", "recent":
		if albums, err = s.newestFirst(r.Context(), query, albums, offset+size); err != nil {
			s.writeError(w, r, err)
			return
		}
	case "random":
		shuffle(albums)
	case "byYear":
		slices.SortStableFunc(albums, func(a, b album) int {
			if *params.FromYear > *params.ToYear {
				a, b = b, a
			}
			return cmp.Compare(a.year, b.year)
		})
	case "alphabeticalByName":
		slices.SortStableFunc(albums, func(a, b album) int { return compareNames(a.name, b.name) })
	case "alphabeticalByArtist":
		slices.SortStableFunc(albums, func(a, b album) int { return compareNames(a.artist, b.artist) })
	}
	opensubsonic.Write(w, r, "albumList2", opensubsonic.AlbumList2{
		Album: new(convertAll(page(albums, offset, size), album.toID3)),
	})
}

// newestFirst moves the albums with the latest files to the front, until the
// first `want` places are filled.
func (s *Server) newestFirst(ctx context.Context, query string, albums []album, want int) ([]album, error) {
	type key struct{ artist, name string }
	rest := make(map[key]album, len(albums))
	for _, a := range albums {
		rest[key{a.artist, a.name}] = a
	}
	sorted := make([]album, 0, len(albums))
	for from := 0; from < maxFiles && len(sorted) < want && len(rest) > 0; from += maxPage {
		found, err := s.opencloud.Search(ctx, opencloud.Search{
			Query: query, From: from, Size: maxPage, SortBy: []string{"-lastModifiedDateTime"},
		})
		if err != nil {
			return nil, err
		}
		for _, song := range found.Files {
			k := key{song.Audio.GetArtist(), song.Audio.GetAlbum()}
			if a, ok := rest[k]; ok {
				sorted = append(sorted, a)
				delete(rest, k)
			}
		}
		if len(found.Files) < maxPage {
			break
		}
	}
	for _, a := range albums {
		if _, ok := rest[key{a.artist, a.name}]; ok {
			sorted = append(sorted, a)
		}
	}
	return sorted, nil
}

// GetRandomSongs returns random songs of the library or of a genre.
//
// (GET /rest/getRandomSongs)
func (s *Server) GetRandomSongs(w http.ResponseWriter, r *http.Request, params opensubsonic.GetRandomSongsParams) {
	query := allSongs
	if params.Genre != nil && *params.Genre != "" {
		query += " AND audio.genre:" + opencloud.Quote(*params.Genre)
	}
	songs, err := s.randomPage(r.Context(), query)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	shuffle(songs)
	opensubsonic.Write(w, r, "randomSongs", opensubsonic.Songs{
		Song: new(convertAll(page(songs, 0, pageSize(params.Size)), toChild)),
	})
}

// randomPage returns the songs from a random position on. A library beyond
// maxFiles is narrowed to random artists first, to reach every song.
func (s *Server) randomPage(ctx context.Context, query string) ([]*libregraph.DriveItem, error) {
	library, err := s.opencloud.Search(ctx, opencloud.Search{
		Query: query, Aggregations: []libregraph.AggregationOption{opencloud.Terms("audio.artist")},
	})
	if err != nil {
		return nil, err
	}
	search, total := opencloud.Search{Query: query, Size: maxPage}, library.Total
	if total > maxFiles {
		search.Query, search.Filters, total = randomArtists(query, library)
	}
	// Half a page beyond both ends, or the first and the last songs hardly ever play.
	from := rand.IntN(max(total, 1)) - maxPage/2
	search.From = max(min(from, total-maxPage), 0)
	found, err := s.opencloud.Search(ctx, search)
	if err != nil {
		return nil, err
	}
	return found.Files, nil
}

// randomArtists narrows a query to at least one page of songs, if there are as
// many, and returns their number. Songs without an artist are in no group, they
// get their share of the draws.
func randomArtists(query string, library *opencloud.Result) (string, []string, int) {
	artists := opencloud.Buckets(library.Aggregations, "audio.artist")
	untagged := library.Total
	for _, a := range artists {
		untagged -= int(a.GetCount())
	}
	if rand.IntN(library.Total) < untagged {
		return query + " AND NOT audio.artist:*", nil, min(untagged, maxFiles)
	}

	shuffle(artists)
	var tokens []string
	songs := 0
	for _, a := range artists {
		if len(tokens) == maxPage || songs >= maxFiles/2 {
			break
		}
		tokens = append(tokens, a.GetAggregationFilterToken())
		songs += int(a.GetCount())
	}
	return query, []string{"audio.artist:or(" + strings.Join(tokens, ",") + ")"}, min(songs, maxFiles)
}

func shuffle[T any](items []T) {
	rand.Shuffle(len(items), func(i, j int) { items[i], items[j] = items[j], items[i] })
}

// GetSongsByGenre returns the songs of a genre.
//
// (GET /rest/getSongsByGenre)
func (s *Server) GetSongsByGenre(w http.ResponseWriter, r *http.Request, params opensubsonic.GetSongsByGenreParams) {
	found, err := s.opencloud.Search(r.Context(), opencloud.Search{
		Query: allSongs + " AND audio.genre:" + opencloud.Quote(params.Genre),
		From:  countOr(0, params.Offset),
		Size:  pageSize(params.Count),
	})
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "songsByGenre", opensubsonic.Songs{Song: new(convertAll(found.Files, toChild))})
}

// Search3 returns the songs that match the query by relevance, and their
// artists and albums. An empty query matches everything, album by album: some
// players load the library that way.
//
// (GET /rest/search3)
func (s *Server) Search3(w http.ResponseWriter, r *http.Request, params opensubsonic.Search3Params) {
	search := opencloud.Search{
		Query:  allSongs,
		From:   countOr(0, params.SongOffset),
		SortBy: []string{"audio.artist", "audio.album", "audio.disc", "audio.track", "name"},
	}
	if text := strings.TrimSpace(params.Query); text != "" && text != `""` {
		quoted := opencloud.Quote(text)
		search.Query += " AND (content:" + quoted + " OR audio.title:" + quoted +
			" OR audio.artist:" + quoted + " OR audio.album:" + quoted + ")"
		search.SortBy = nil
	}

	artistCount, albumCount := countOr(20, params.ArtistCount), countOr(20, params.AlbumCount)
	var artists []artist
	if artistCount > 0 || albumCount > 0 {
		var err error
		if artists, err = s.artists(r.Context(), search.Query); err != nil {
			s.writeError(w, r, err)
			return
		}
	}
	songs, err := s.songs(r.Context(), search, min(countOr(20, params.SongCount), maxFiles))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "searchResult3", opensubsonic.SearchResult3{
		Artist: new(convertAll(page(artists, countOr(0, params.ArtistOffset), artistCount), artist.toID3)),
		Album:  new(convertAll(page(albumsOf(artists), countOr(0, params.AlbumOffset), albumCount), album.toID3)),
		Song:   new(convertAll(songs, toChild)),
	})
}

// songs returns up to count songs. OpenCloud answers with at most maxPage files,
// so a longer list takes several requests.
func (s *Server) songs(ctx context.Context, search opencloud.Search, count int) ([]*libregraph.DriveItem, error) {
	var songs []*libregraph.DriveItem
	for len(songs) < count {
		search.Size = min(count-len(songs), maxPage)
		found, err := s.opencloud.Search(ctx, search)
		if err != nil {
			return nil, err
		}
		songs = append(songs, found.Files...)
		if len(found.Files) < search.Size {
			break
		}
		search.From += search.Size
	}
	return songs, nil
}
