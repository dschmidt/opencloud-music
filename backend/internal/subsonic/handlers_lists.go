package subsonic

import (
	"context"
	"math/rand/v2"
	"net/http"
	"sort"
	"strconv"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// albumEntry builds the generated AlbumID3 shape from the fields we
// have available from a terms/aggregation response. Fields not
// derivable from aggregations (Created, DiscTitles, …) stay at their
// zero values — clients tolerate that.
func albumEntry(artist, album string, songCount int64, durationSeconds int64) model.AlbumID3 {
	id := albumID(artist, album)
	return model.AlbumID3{
		Id:        id,
		Name:      album,
		Artist:    ptr(artist),
		ArtistId:  ptr(artistID(artist)),
		SongCount: int(songCount),
		CoverArt:  ptr(id),
		Duration:  int(durationSeconds),
		// Created is required by the spec but aggregations don't carry
		// it; leave at zero-value (clients tolerate 0001-01-01).
	}
}

// GetAlbumList2 implements a subset of the `type` values:
//
//   - random / alphabeticalByName / alphabeticalByArtist / byGenre /
//     byYear: computed from a single nested aggregation
//     (audio.artist → audio.album → sum(audio.duration)), no per-track
//     data fetched.
//   - newest / recent: the same albums, ordered by driveItem mtime.
//
// Everything else returns an empty list rather than an error so
// clients don't flag the server as broken.
//
// (GET /rest/getAlbumList2)
func (s *Server) GetAlbumList2(w http.ResponseWriter, r *http.Request, params model.GetAlbumList2Params) {
	if !s.requireAuth(w, r) {
		return
	}
	size := 20
	if params.Size != nil && *params.Size > 0 {
		size = *params.Size
	}
	if size > 500 {
		size = 500
	}
	offset := 0
	if params.Offset != nil && *params.Offset > 0 {
		offset = *params.Offset
	}

	query := kqlAudio
	switch string(params.Type) {
	case "byGenre":
		if params.Genre == nil || *params.Genre == "" {
			proto.WriteError(w, proto.ErrMissingParam, "genre is required for byGenre")
			return
		}
		query += " AND audio.genre:" + quote(*params.Genre)
	case "byYear":
		if params.FromYear == nil || params.ToYear == nil {
			proto.WriteError(w, proto.ErrMissingParam, "fromYear and toYear are required for byYear")
			return
		}
		// Subsonic allows fromYear > toYear (descending order); the
		// filter is the same inclusive range either way.
		lo, hi := *params.FromYear, *params.ToYear
		if lo > hi {
			lo, hi = hi, lo
		}
		query += " AND audio.year>=" + strconv.Itoa(lo) + " AND audio.year<=" + strconv.Itoa(hi)
	}

	out, err := s.albumList(r.Context(), query, string(params.Type), offset, size)
	if err != nil {
		s.logger.Warn().Err(err).Str("type", string(params.Type)).Msg("getAlbumList2: failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list albums")
		return
	}

	proto.WriteResponse(w, model.GetAlbumList2SuccessResponse{
		Status:        model.GetAlbumList2SuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		AlbumList2:    model.AlbumList2{Album: ptr(out)},
	})
}

const (
	hitsPage = 500
	// OpenSearch answers no more than the first 10000 hits of a query.
	maxHits = 10000
)

type albumRow struct {
	artist, album   string
	songCount       int64
	durationSeconds int64
}

func (s *Server) albumList(ctx context.Context, query, listType string, offset, size int) ([]model.AlbumID3, error) {
	// Aggregate: terms(audio.artist) → terms(audio.album) → sum(duration).
	artistOpt := buildAggregation("audio.artist",
		buildAggregation("audio.album",
			buildMetric("audio.duration", "sum"),
		),
	)
	aggs, err := s.graph.SearchAggregateWithOptions(ctx, query,
		[]libregraph.AggregationOption{artistOpt})
	if err != nil {
		return nil, err
	}

	var all []albumRow
	for _, a := range aggs {
		if a.Field == nil || *a.Field != "audio.artist" {
			continue
		}
		for _, artistBucket := range a.Buckets {
			artist := derefBucket(artistBucket.Key)
			if artist == "" {
				continue
			}
			for _, sub := range artistBucket.LibreGraphSubAggregations {
				if sub.Field == nil || *sub.Field != "audio.album" {
					continue
				}
				for _, albumBucket := range sub.Buckets {
					album := derefBucket(albumBucket.Key)
					if album == "" {
						continue
					}
					d := int64(0)
					for _, m := range albumBucket.LibreGraphSubAggregations {
						if m.Field != nil && *m.Field == "audio.duration" && m.LibreGraphMetric != nil && m.LibreGraphMetric.Value != nil {
							d = int64(*m.LibreGraphMetric.Value / 1000)
						}
					}
					all = append(all, albumRow{
						artist:          artist,
						album:           album,
						songCount:       derefInt64(albumBucket.Count),
						durationSeconds: d,
					})
				}
			}
		}
	}

	switch listType {
	case "newest", "recent":
		if all, err = s.newestFirst(ctx, query, all, offset+size); err != nil {
			return nil, err
		}
	case "random":
		rand.Shuffle(len(all), func(i, j int) { all[i], all[j] = all[j], all[i] })
	case "alphabeticalByName":
		sort.SliceStable(all, func(i, j int) bool {
			return strings.ToLower(all[i].album) < strings.ToLower(all[j].album)
		})
	case "alphabeticalByArtist":
		sort.SliceStable(all, func(i, j int) bool {
			return strings.ToLower(all[i].artist) < strings.ToLower(all[j].artist)
		})
	}

	if offset < len(all) {
		all = all[offset:]
	} else {
		all = nil
	}
	if size < len(all) {
		all = all[:size]
	}

	out := make([]model.AlbumID3, 0, len(all))
	for _, a := range all {
		out = append(out, albumEntry(a.artist, a.album, a.songCount, a.durationSeconds))
	}
	return out, nil
}

// newestFirst moves the albums with the latest files to the front, until the
// first `want` places are filled.
func (s *Server) newestFirst(ctx context.Context, query string, albums []albumRow, want int) ([]albumRow, error) {
	type key struct{ artist, album string }
	rest := make(map[key]albumRow, len(albums))
	for _, a := range albums {
		rest[key{a.artist, a.album}] = a
	}
	out := make([]albumRow, 0, len(albums))
	for from := int32(0); from < maxHits && len(out) < want && len(rest) > 0; from += hitsPage {
		hits, err := s.graph.SearchHits(ctx, query, from, hitsPage, "-lastModifiedDateTime")
		if err != nil {
			return nil, err
		}
		for _, h := range hits.Hits {
			if h.Resource == nil {
				continue
			}
			artist, album := albumKeyFromSong(h.Resource)
			if a, ok := rest[key{artist, album}]; ok {
				out = append(out, a)
				delete(rest, key{artist, album})
			}
		}
		if len(hits.Hits) < hitsPage {
			break
		}
	}
	for _, a := range albums {
		if _, ok := rest[key{a.artist, a.album}]; ok {
			out = append(out, a)
		}
	}
	return out, nil
}

// PostGetAlbumList2 mirrors GetAlbumList2.
//
// (POST /rest/getAlbumList2)
func (s *Server) PostGetAlbumList2(w http.ResponseWriter, r *http.Request) {
	// Read required params out of the form body and delegate.
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	p := model.GetAlbumList2Params{Type: model.AlbumListType(r.PostForm.Get("type"))}
	if v := r.PostForm.Get("size"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			p.Size = &n
		}
	}
	if v := r.PostForm.Get("offset"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			p.Offset = &n
		}
	}
	if v := r.PostForm.Get("genre"); v != "" {
		p.Genre = &v
	}
	s.GetAlbumList2(w, r, p)
}

// GetRandomSongs returns a random subset of a random page of audio hits.
//
// (GET /rest/getRandomSongs)
func (s *Server) GetRandomSongs(w http.ResponseWriter, r *http.Request, params model.GetRandomSongsParams) {
	if !s.requireAuth(w, r) {
		return
	}
	size := 10
	if params.Size != nil && *params.Size > 0 {
		size = *params.Size
	}
	if size > 500 {
		size = 500
	}
	query := kqlAudio
	if params.Genre != nil && *params.Genre != "" {
		query += " AND audio.genre:" + quote(*params.Genre)
	}
	hits, err := s.randomPage(r.Context(), query)
	if err != nil {
		s.logger.Warn().Err(err).Msg("getRandomSongs: search failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list random songs")
		return
	}
	items := make([]*libregraph.DriveItem, 0, len(hits.Hits))
	for _, h := range hits.Hits {
		if h.Resource != nil {
			items = append(items, h.Resource)
		}
	}
	rand.Shuffle(len(items), func(i, j int) { items[i], items[j] = items[j], items[i] })
	if size < len(items) {
		items = items[:size]
	}
	songs := make([]model.Child, 0, len(items))
	for _, it := range items {
		songs = append(songs, driveItemToChild(it))
	}
	proto.WriteResponse(w, model.GetRandomSongsSuccessResponse{
		Status:        model.GetRandomSongsSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		RandomSongs:   model.Songs{Song: ptr(songs)},
	})
}

// randomPage returns the hits from a random position on. A library beyond
// maxHits is narrowed to random artists first, to reach every song.
func (s *Server) randomPage(ctx context.Context, query string) (*libregraph.SearchHitsContainer, error) {
	req := graph.NewRequest(query, 0, 0)
	req.Aggregations = []libregraph.AggregationOption{buildAggregation("audio.artist")}
	library, err := s.graph.Search(ctx, req)
	if err != nil {
		return nil, err
	}
	total := library.GetTotal()
	var filters []string
	if total > maxHits {
		query, filters, total = randomArtists(query, library)
	}
	// Half a page beyond both ends, or the first and the last songs hardly ever play.
	from := rand.Int64N(max(total, 1)) - hitsPage/2
	req = graph.NewRequest(query, int32(max(min(from, total-hitsPage), 0)), hitsPage)
	req.AggregationFilters = filters
	return s.graph.Search(ctx, req)
}

// randomArtists narrows a query to at least one page of songs, if there are as
// many. Songs without an artist are in no bucket, they get their share of the
// draws.
func randomArtists(query string, library *libregraph.SearchHitsContainer) (string, []string, int64) {
	var artists []libregraph.SearchBucket
	for _, a := range library.Aggregations {
		artists = append(artists, a.Buckets...)
	}
	untagged := library.GetTotal()
	for _, a := range artists {
		untagged -= a.GetCount()
	}
	if rand.Int64N(library.GetTotal()) < untagged {
		return query + " AND NOT audio.artist:*", nil, min(untagged, maxHits)
	}

	rand.Shuffle(len(artists), func(i, j int) { artists[i], artists[j] = artists[j], artists[i] })
	var tokens []string
	songs := int64(0)
	for _, a := range artists {
		if len(tokens) == hitsPage || songs >= maxHits/2 {
			break
		}
		tokens = append(tokens, a.GetAggregationFilterToken())
		songs += a.GetCount()
	}
	return query, []string{"audio.artist:or(" + strings.Join(tokens, ",") + ")"}, min(songs, maxHits)
}

// PostGetRandomSongs mirrors GetRandomSongs.
//
// (POST /rest/getRandomSongs)
func (s *Server) PostGetRandomSongs(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	p := model.GetRandomSongsParams{}
	if v := r.PostForm.Get("size"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			p.Size = &n
		}
	}
	if v := r.PostForm.Get("genre"); v != "" {
		p.Genre = &v
	}
	s.GetRandomSongs(w, r, p)
}

// GetSongsByGenre runs a genre-filtered audio search and returns the
// hits as songs (order follows server defaults).
//
// (GET /rest/getSongsByGenre)
func (s *Server) GetSongsByGenre(w http.ResponseWriter, r *http.Request, params model.GetSongsByGenreParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Genre == "" {
		proto.WriteError(w, proto.ErrMissingParam, "genre is required")
		return
	}
	size := 10
	if params.Count != nil && *params.Count > 0 {
		size = *params.Count
	}
	if size > 500 {
		size = 500
	}
	offset := int32(0)
	if params.Offset != nil {
		offset = int32(*params.Offset)
	}
	hits, err := s.graph.SearchHits(r.Context(), kqlAudio+" AND audio.genre:"+quote(params.Genre), offset, int32(size))
	if err != nil {
		s.logger.Warn().Err(err).Str("genre", params.Genre).Msg("getSongsByGenre: search failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list songs")
		return
	}
	songs := make([]model.Child, 0, len(hits.Hits))
	for _, h := range hits.Hits {
		if h.Resource == nil {
			continue
		}
		songs = append(songs, driveItemToChild(h.Resource))
	}
	proto.WriteResponse(w, model.GetSongsByGenreSuccessResponse{
		Status:        model.GetSongsByGenreSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		SongsByGenre:  model.Songs{Song: ptr(songs)},
	})
}

// PostGetSongsByGenre mirrors GetSongsByGenre.
//
// (POST /rest/getSongsByGenre)
func (s *Server) PostGetSongsByGenre(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	p := model.GetSongsByGenreParams{Genre: r.PostForm.Get("genre")}
	if v := r.PostForm.Get("count"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			p.Count = &n
		}
	}
	if v := r.PostForm.Get("offset"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			p.Offset = &n
		}
	}
	s.GetSongsByGenre(w, r, p)
}

// Search3 issues two queries concurrently: one aggregation that
// delivers the artist/album dimensions (with real runtimes) and a
// hits query that produces the song-list. Artist and album dimensions
// now come from a nested aggregation — accurate across the full
// matched corpus rather than capped at whatever fits in the scan
// window.
//
// (GET /rest/search3)
func (s *Server) Search3(w http.ResponseWriter, r *http.Request, params model.Search3Params) {
	if !s.requireAuth(w, r) {
		return
	}
	artistCount, artistOffset := pageParam(params.ArtistCount, 20), pageParam(params.ArtistOffset, 0)
	albumCount, albumOffset := pageParam(params.AlbumCount, 20), pageParam(params.AlbumOffset, 0)
	songCount, songOffset := pageParam(params.SongCount, 20), pageParam(params.SongOffset, 0)

	q := strings.TrimSpace(params.Query)
	query := kqlAudio
	if q != "" && q != `""` {
		// content: matches Tika's extracted text body (tokenised,
		// lowercased, stemmed) — forgiving for codecs where Tika
		// embeds tags into the content stream. The audio.* branches
		// are the exact-match fallback for keyword-analysed fields.
		query += " AND (content:" + quote(q) +
			" OR audio.title:" + quote(q) +
			" OR audio.artist:" + quote(q) +
			" OR audio.album:" + quote(q) + ")"
	}

	// Nested aggregation: terms(audio.artist) -> terms(audio.album)
	// -> sum(audio.duration). Gives us correct albumCount per artist
	// and total runtime per album in one round trip. Aggregations have no
	// offset, so the pages are cut below. Players that only want songs ask
	// for 0 artists and albums.
	var aggs []libregraph.SearchAggregation
	if artistCount > 0 || albumCount > 0 {
		artistOpt := buildAggregation("audio.artist",
			buildAggregation("audio.album",
				buildMetric("audio.duration", "sum"),
			),
		)
		var aggErr error
		aggs, aggErr = s.graph.SearchAggregateWithOptions(r.Context(), query,
			[]libregraph.AggregationOption{artistOpt})
		if aggErr != nil {
			s.logger.Warn().Err(aggErr).Msg("search3: aggregate failed")
			proto.WriteError(w, proto.ErrGeneric, "search failed")
			return
		}
	}

	hits, hitsErr := s.graph.SearchHits(r.Context(), query, int32(songOffset), int32(songCount))
	if hitsErr != nil {
		s.logger.Warn().Err(hitsErr).Msg("search3: hits failed")
		proto.WriteError(w, proto.ErrGeneric, "search failed")
		return
	}

	artists := make([]model.ArtistID3, 0)
	albums := make([]model.AlbumID3, 0)
	for _, a := range aggs {
		if a.Field == nil || *a.Field != "audio.artist" {
			continue
		}
		for _, artistBucket := range a.Buckets {
			artist := derefBucket(artistBucket.Key)
			if artist == "" {
				continue
			}
			artistAlbums := 0
			for _, sub := range artistBucket.LibreGraphSubAggregations {
				if sub.Field != nil && *sub.Field == "audio.album" {
					artistAlbums = len(sub.Buckets)
					for _, albumBucket := range sub.Buckets {
						album := derefBucket(albumBucket.Key)
						if album == "" {
							continue
						}
						duration := int64(0)
						for _, m := range albumBucket.LibreGraphSubAggregations {
							if m.Field != nil && *m.Field == "audio.duration" && m.LibreGraphMetric != nil && m.LibreGraphMetric.Value != nil {
								duration = int64(*m.LibreGraphMetric.Value / 1000)
							}
						}
						albums = append(albums, albumEntry(artist, album,
							derefInt64(albumBucket.Count), duration))
					}
				}
			}
			artists = append(artists, model.ArtistID3{
				Id:         artistID(artist),
				Name:       artist,
				AlbumCount: ptr(artistAlbums),
				CoverArt:   ptr(artistID(artist)),
			})
		}
	}

	songs := make([]model.Child, 0, songCount)
	for _, h := range hits.Hits {
		if h.Resource == nil {
			continue
		}
		if len(songs) >= songCount {
			break
		}
		songs = append(songs, driveItemToChild(h.Resource))
	}

	proto.WriteResponse(w, model.Search3SuccessResponse{
		Status:        model.Search3SuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		SearchResult3: model.SearchResult3{
			Artist: ptr(page(artists, artistOffset, artistCount)),
			Album:  ptr(page(albums, albumOffset, albumCount)),
			Song:   ptr(songs),
		},
	})
}

// pageParam reads an optional count or offset. Negative values are 0.
func pageParam(v *int, fallback int) int {
	if v == nil {
		return fallback
	}
	return max(*v, 0)
}

func page[T any](items []T, offset, count int) []T {
	start := min(offset, len(items))
	return items[start:min(start+count, len(items))]
}

// PostSearch3 mirrors Search3.
//
// (POST /rest/search3)
func (s *Server) PostSearch3(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	p := model.Search3Params{Query: r.PostForm.Get("query")}
	for _, spec := range []struct {
		key string
		dst **int
	}{
		{"artistCount", &p.ArtistCount},
		{"artistOffset", &p.ArtistOffset},
		{"albumCount", &p.AlbumCount},
		{"albumOffset", &p.AlbumOffset},
		{"songCount", &p.SongCount},
		{"songOffset", &p.SongOffset},
	} {
		if v := r.PostForm.Get(spec.key); v != "" {
			if n, err := strconv.Atoi(v); err == nil {
				*spec.dst = &n
			}
		}
	}
	s.Search3(w, r, p)
}
