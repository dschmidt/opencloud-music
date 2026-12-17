package subsonic

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// coverPreviewDefaultSize is the thumbnail edge we request from
// OpenCloud when the client doesn't supply one. 256px lines up with
// most Subsonic clients' default list-row heights at @2x.
const coverPreviewDefaultSize = 256

// GetCoverArt serves the picture embedded in a song. Artists and albums get
// the one of a representative song.
//
// (GET /rest/getCoverArt)
func (s *Server) GetCoverArt(w http.ResponseWriter, r *http.Request, params model.GetCoverArtParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Id == "" {
		proto.WriteError(w, proto.ErrMissingParam, "id is required")
		return
	}
	size := coverPreviewDefaultSize
	if params.Size != nil && *params.Size > 0 {
		size = *params.Size
	}

	song, err := s.coverSong(r.Context(), params.Id)
	if err != nil {
		s.logger.Warn().Err(err).Str("id", params.Id).Msg("getCoverArt: resolution failed")
		proto.WriteError(w, proto.ErrGeneric, "failed to resolve cover art")
		return
	}
	if song == "" {
		proto.WriteError(w, proto.ErrNotFound, "no cover art for id")
		return
	}
	edge := strconv.Itoa(size)
	s.serveFile(w, r, song, url.Values{"preview": {"1"}, "x": {edge}, "y": {edge}})
}

// PostGetCoverArt mirrors GetCoverArt.
//
// (POST /rest/getCoverArt)
func (s *Server) PostGetCoverArt(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	p := model.GetCoverArtParams{Id: r.PostForm.Get("id")}
	s.GetCoverArt(w, r, p)
}

// coverSong returns the ID of the song whose picture stands in for the given
// artist, album or song, or "" if there is none.
func (s *Server) coverSong(ctx context.Context, id string) (string, error) {
	var query string
	switch {
	case strings.HasPrefix(id, artistIDPrefix):
		name, err := decodeArtistID(id)
		if err != nil {
			return "", err
		}
		query = kqlAudio + " AND audio.artist:" + quote(name)
	case strings.HasPrefix(id, albumIDPrefix):
		artist, album, err := decodeAlbumID(id)
		if err != nil {
			return "", err
		}
		query = kqlAudio + " AND audio.artist:" + quote(artist) + " AND audio.album:" + quote(album)
	default:
		return id, nil
	}
	// The index doesn't know which songs embed a picture. Some albums carry it
	// only in the first one.
	hits, err := s.graph.SearchHits(ctx, query, 0, 1, "audio.disc", "audio.track")
	if err != nil || len(hits.Hits) == 0 {
		return "", err
	}
	return hits.Hits[0].Resource.GetId(), nil
}
