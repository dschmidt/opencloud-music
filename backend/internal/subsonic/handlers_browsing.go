package subsonic

import (
	"cmp"
	"math"
	"net/http"
	"slices"
	"sort"
	"strings"
	"unicode"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// Every audio query in the library scope is prefixed with this KQL
// snippet — the Graph search endpoint covers all mediatypes otherwise.
const kqlAudio = "mediatype:audio"

// buildAggregation constructs a libregraph.AggregationOption for a
// terms aggregation on `field` with optional sub-aggregations attached.
// It has no size, so OpenCloud returns every bucket. Keeps callers from having to wire the
// bucket-definition / pointer dance by hand every time.
func buildAggregation(field string, subs ...libregraph.AggregationOption) libregraph.AggregationOption {
	opt := libregraph.NewAggregationOption(field)
	bd := libregraph.NewBucketDefinition("keyAsString")
	desc := false
	bd.IsDescending = &desc
	minCount := int32(1)
	bd.MinimumCount = &minCount
	opt.BucketDefinition = bd
	if len(subs) > 0 {
		opt.LibreGraphSubAggregations = subs
	}
	return *opt
}

// buildMetric constructs a libregraph.AggregationOption for a scalar
// metric (sum/avg/min/max) over `field`. The result's `value` carries
// the reduced scalar instead of a bucket list.
func buildMetric(field, kind string) libregraph.AggregationOption {
	opt := libregraph.NewAggregationOption(field)
	opt.LibreGraphMetricDefinition = libregraph.NewMetricDefinition(kind)
	return *opt
}

// requireAuth is the shared guard for every browsing endpoint. Returns
// true when the caller has credentials on context; otherwise emits
// error 10 and returns false.
func (s *Server) requireAuth(w http.ResponseWriter, r *http.Request) bool {
	if _, ok := auth.FromContext(r.Context()); ok {
		return true
	}
	proto.WriteError(w, proto.ErrMissingParam, "u (username) and p (app token) are required")
	return false
}

// GetMusicFolders exposes a single, merged logical folder covering every
// drive the user has access to. Subsonic clients treat `musicFolderId`
// as an optional filter; since we merge spaces anyway it is ignored by
// subsequent calls.
//
// (GET /rest/getMusicFolders)
func (s *Server) GetMusicFolders(w http.ResponseWriter, r *http.Request) {
	if !s.requireAuth(w, r) {
		return
	}
	proto.WriteResponse(w, model.GetMusicFoldersSuccessResponse{
		Status:        model.GetMusicFoldersSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		MusicFolders: model.MusicFolders{
			MusicFolder: ptr([]model.MusicFolder{
				{Id: 1, Name: ptr("Music")},
			}),
		},
	})
}

// PostGetMusicFolders mirrors GetMusicFolders.
//
// (POST /rest/getMusicFolders)
func (s *Server) PostGetMusicFolders(w http.ResponseWriter, r *http.Request) {
	s.GetMusicFolders(w, r)
}

// artistIndexKey returns the letter Subsonic clients group artists
// under. Non-letter leading characters fall into "#".
func artistIndexKey(name string) string {
	for _, r := range name {
		switch {
		case unicode.IsLetter(r):
			return strings.ToUpper(string(r))
		case unicode.IsDigit(r):
			return "#"
		}
	}
	return "#"
}

// GetArtists aggregates all distinct audio.artist values across the
// user's libraries. We intentionally ignore audio.artist: a lot
// of music files don't set it, and merging the two aggregations
// risked miscounts. The Subsonic response is keyed by first letter;
// we compute that index locally.
//
// (GET /rest/getArtists)
func (s *Server) GetArtists(w http.ResponseWriter, r *http.Request, _ model.GetArtistsParams) {
	if !s.requireAuth(w, r) {
		return
	}
	// One aggregation on audio.artist with nested sub-aggregations
	// for the distinct albums and the sum of track durations. Single
	// Graph round trip produces everything the Subsonic response
	// needs — no N+1, no per-artist follow-up query.
	artistOpt := buildAggregation("audio.artist",
		buildAggregation("audio.album"),
		buildMetric("audio.duration", "sum"),
	)
	aggs, err := s.graph.SearchAggregateWithOptions(r.Context(), kqlAudio,
		[]libregraph.AggregationOption{artistOpt})
	if err != nil {
		s.logger.Warn().Err(err).Msg("getArtists: aggregate failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list artists")
		return
	}
	grouped := map[string][]model.ArtistID3{}
	for _, a := range aggs {
		if a.Field == nil || *a.Field != "audio.artist" {
			continue
		}
		for _, b := range a.Buckets {
			name := derefBucket(b.Key)
			if name == "" {
				continue
			}
			albumCount := 0
			for _, sub := range b.LibreGraphSubAggregations {
				if sub.Field != nil && *sub.Field == "audio.album" {
					albumCount = len(sub.Buckets)
				}
			}
			letter := artistIndexKey(name)
			grouped[letter] = append(grouped[letter], model.ArtistID3{
				Id:         artistID(name),
				Name:       name,
				AlbumCount: ptr(albumCount),
				CoverArt:   ptr(artistID(name)),
			})
		}
	}
	indexes := make([]model.IndexID3, 0, len(grouped))
	keys := make([]string, 0, len(grouped))
	for k := range grouped {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		artists := grouped[k]
		sort.Slice(artists, func(i, j int) bool {
			return strings.ToLower(artists[i].Name) < strings.ToLower(artists[j].Name)
		})
		indexes = append(indexes, model.IndexID3{
			Name:   k,
			Artist: ptr(artists),
		})
	}
	proto.WriteResponse(w, model.GetArtistsSuccessResponse{
		Status:        model.GetArtistsSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		Artists: model.ArtistsID3{
			IgnoredArticles: ptr(""),
			Index:           ptr(indexes),
		},
	})
}

// PostGetArtists mirrors GetArtists.
//
// (POST /rest/getArtists)
func (s *Server) PostGetArtists(w http.ResponseWriter, r *http.Request) {
	s.GetArtists(w, r, model.GetArtistsParams{})
}

// GetArtist returns the albums by a single artist. The ID is the
// reversible `ar-<base64>` form produced by getArtists.
//
// (GET /rest/getArtist)
func (s *Server) GetArtist(w http.ResponseWriter, r *http.Request, params model.GetArtistParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Id == "" {
		proto.WriteError(w, proto.ErrMissingParam, "id is required")
		return
	}
	name, err := decodeArtistID(params.Id)
	if err != nil {
		proto.WriteError(w, proto.ErrNotFound, "artist not found")
		return
	}
	// Single aggregation: group tracks by audio.album, sum
	// audio.duration per album. No per-track data needed for the
	// artist-detail view — we only render the album list.
	req := graph.NewRequest(kqlAudio, 0, 0)
	req.Aggregations = []libregraph.AggregationOption{
		buildAggregation("audio.album", buildMetric("audio.duration", "sum")),
	}
	req.AggregationFilters = []string{graph.Exactly("audio.artist", name)}
	found, err := s.graph.Search(r.Context(), req)
	if err != nil {
		s.logger.Warn().Err(err).Str("artist", name).Msg("getArtist: aggregate failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list albums")
		return
	}
	albums := make([]model.AlbumID3, 0)
	for _, a := range found.Aggregations {
		if a.Field == nil || *a.Field != "audio.album" {
			continue
		}
		for _, b := range a.Buckets {
			album := derefBucket(b.Key)
			if album == "" {
				continue
			}
			durationSeconds := int64(0)
			for _, sub := range b.LibreGraphSubAggregations {
				if sub.Field != nil && *sub.Field == "audio.duration" && sub.LibreGraphMetric != nil && sub.LibreGraphMetric.Value != nil {
					durationSeconds = int64(*sub.LibreGraphMetric.Value / 1000)
				}
			}
			albums = append(albums, albumEntry(name, album, derefInt64(b.Count), durationSeconds))
		}
	}
	sort.Slice(albums, func(i, j int) bool {
		return strings.ToLower(albums[i].Name) < strings.ToLower(albums[j].Name)
	})
	proto.WriteResponse(w, model.GetArtistSuccessResponse{
		Status:        model.GetArtistSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		Artist: model.ArtistWithAlbumsID3{
			Id:         params.Id,
			Name:       name,
			AlbumCount: ptr(len(albums)),
			CoverArt:   ptr(params.Id),
			Album:      albums,
		},
	})
}

// PostGetArtist mirrors GetArtist.
//
// (POST /rest/getArtist)
func (s *Server) PostGetArtist(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	s.GetArtist(w, r, model.GetArtistParams{Id: r.PostForm.Get("id")})
}

// GetAlbum returns every track for a specific (artist, album) pair.
//
// (GET /rest/getAlbum)
func (s *Server) GetAlbum(w http.ResponseWriter, r *http.Request, params model.GetAlbumParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Id == "" {
		proto.WriteError(w, proto.ErrMissingParam, "id is required")
		return
	}
	artist, album, err := decodeAlbumID(params.Id)
	if err != nil {
		proto.WriteError(w, proto.ErrNotFound, "album not found")
		return
	}
	req := graph.NewRequest(kqlAudio, 0, 500)
	req.AggregationFilters = []string{graph.Exactly("audio.artist", artist), graph.Exactly("audio.album", album)}
	hits, err := s.graph.Search(r.Context(), req)
	if err != nil {
		s.logger.Warn().Err(err).Str("album", album).Msg("getAlbum: search failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list album tracks")
		return
	}

	tracks := albumTracks(hits.Hits)
	songs := make([]model.Child, 0, len(tracks))
	for _, t := range tracks {
		songs = append(songs, driveItemToChild(t))
	}
	totalSeconds := 0
	for _, t := range tracks {
		if t.Audio != nil && t.Audio.Duration != nil {
			totalSeconds += int(*t.Audio.Duration / 1000)
		}
	}
	payload := model.AlbumID3WithSongs{
		Id:        params.Id,
		Name:      album,
		Artist:    ptr(artist),
		ArtistId:  ptr(artistID(artist)),
		SongCount: len(songs),
		Duration:  totalSeconds,
		CoverArt:  ptr(params.Id),
		Song:      songs,
	}
	if len(tracks) > 0 && tracks[0].Audio != nil {
		if tracks[0].Audio.Year != nil {
			payload.Year = ptr(int(*tracks[0].Audio.Year))
		}
		if tracks[0].Audio.Genre != nil {
			payload.Genre = tracks[0].Audio.Genre
		}
	}
	proto.WriteResponse(w, model.GetAlbumSuccessResponse{
		Status:        model.GetAlbumSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		Album:         payload,
	})
}

// PostGetAlbum mirrors GetAlbum.
//
// (POST /rest/getAlbum)
func (s *Server) PostGetAlbum(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	s.GetAlbum(w, r, model.GetAlbumParams{Id: r.PostForm.Get("id")})
}

// GetGenres aggregates all distinct audio.genre values and surfaces
// per-genre track count and distinct album count in a single Graph
// round trip.
//
// (GET /rest/getGenres)
func (s *Server) GetGenres(w http.ResponseWriter, r *http.Request) {
	if !s.requireAuth(w, r) {
		return
	}
	genreOpt := buildAggregation("audio.genre",
		buildAggregation("audio.album"),
	)
	aggs, err := s.graph.SearchAggregateWithOptions(r.Context(), kqlAudio,
		[]libregraph.AggregationOption{genreOpt})
	if err != nil {
		s.logger.Warn().Err(err).Msg("getGenres: aggregate failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to list genres")
		return
	}
	var genres []model.Genre
	for _, a := range aggs {
		if a.Field == nil || *a.Field != "audio.genre" {
			continue
		}
		for _, b := range a.Buckets {
			name := derefBucket(b.Key)
			if name == "" {
				continue
			}
			albumCount := 0
			for _, sub := range b.LibreGraphSubAggregations {
				if sub.Field != nil && *sub.Field == "audio.album" {
					albumCount = len(sub.Buckets)
				}
			}
			genres = append(genres, model.Genre{
				Value:      name,
				SongCount:  int(derefInt64(b.Count)),
				AlbumCount: albumCount,
			})
		}
	}
	proto.WriteResponse(w, model.GetGenresSuccessResponse{
		Status:        model.GetGenresSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		Genres:        model.Genres{Genre: ptr(genres)},
	})
}

// PostGetGenres mirrors GetGenres.
//
// (POST /rest/getGenres)
func (s *Server) PostGetGenres(w http.ResponseWriter, r *http.Request) {
	s.GetGenres(w, r)
}

type trackKey struct {
	disc, track int32
	title       string
}

// albumTracks puts the songs of an album in order. A song that exists in
// several spaces is listed once, with the highest bitrate.
func albumTracks(hits []libregraph.SearchHit) []*libregraph.DriveItem {
	var tracks []*libregraph.DriveItem
	seen := map[trackKey]int{}
	for _, h := range hits {
		item := h.Resource
		if item == nil {
			continue
		}
		key := trackKey{item.Audio.GetDisc(), item.Audio.GetTrack(), audioTitle(item)}
		i, ok := seen[key]
		switch {
		case !ok:
			seen[key] = len(tracks)
			tracks = append(tracks, item)
		case item.Audio.GetBitrate() > tracks[i].Audio.GetBitrate():
			tracks[i] = item
		}
	}
	slices.SortStableFunc(tracks, func(a, b *libregraph.DriveItem) int {
		return cmp.Or(
			cmp.Compare(a.Audio.GetDisc(), b.Audio.GetDisc()),
			cmp.Compare(trackOrLast(a), trackOrLast(b)),
			cmp.Compare(a.GetName(), b.GetName()),
		)
	})
	return tracks
}

func trackOrLast(item *libregraph.DriveItem) int32 {
	return cmp.Or(item.Audio.GetTrack(), math.MaxInt32)
}

func derefBucket(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func derefInt64(p *int64) int64 {
	if p == nil {
		return 0
	}
	return *p
}

// GetSong looks up a single track by its resource ID and returns the
// Subsonic song shape (see convert.go for field mapping).
//
// (GET /rest/getSong)
func (s *Server) GetSong(w http.ResponseWriter, r *http.Request, params model.GetSongParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Id == "" {
		proto.WriteError(w, proto.ErrMissingParam, "id is required")
		return
	}
	item, err := s.resolveSong(r, params.Id)
	if err != nil {
		s.logger.Warn().Err(err).Str("id", params.Id).Msg("getSong: lookup failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to resolve song")
		return
	}
	if item == nil {
		proto.WriteError(w, proto.ErrNotFound, "song not found")
		return
	}
	proto.WriteResponse(w, model.GetSongSuccessResponse{
		Status:        model.GetSongSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		Song:          driveItemToChild(item),
	})
}

// PostGetSong mirrors GetSong for POST clients.
//
// (POST /rest/getSong)
func (s *Server) PostGetSong(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	s.GetSong(w, r, model.GetSongParams{Id: r.PostForm.Get("id")})
}
