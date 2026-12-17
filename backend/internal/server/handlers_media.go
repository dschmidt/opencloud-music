package server

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// Stream serves the file of a song.
//
// (GET /rest/stream)
func (s *Server) Stream(w http.ResponseWriter, r *http.Request, params opensubsonic.StreamParams) {
	s.serveFile(w, r, params.Id, nil)
}

// Download is the same as Stream, because we don't transcode.
//
// (GET /rest/download)
func (s *Server) Download(w http.ResponseWriter, r *http.Request, params opensubsonic.DownloadParams) {
	s.serveFile(w, r, params.Id, nil)
}

// GetCoverArt serves the picture embedded in a song. Artists and albums get
// the one of a representative song.
//
// (GET /rest/getCoverArt)
func (s *Server) GetCoverArt(w http.ResponseWriter, r *http.Request, params opensubsonic.GetCoverArtParams) {
	size := 256
	if params.Size != nil && *params.Size > 0 {
		size = *params.Size
	}
	song, err := s.coverSong(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	edge := strconv.Itoa(size)
	s.serveFile(w, r, song, url.Values{"preview": {"1"}, "x": {edge}, "y": {edge}})
}

// coverSong returns the ID of the song whose picture stands in for the given
// artist, album or song.
func (s *Server) coverSong(ctx context.Context, id string) (string, error) {
	var filters []string
	switch {
	case strings.HasPrefix(id, artistIDPrefix):
		name, err := decodeArtistID(id)
		if err != nil {
			return "", err
		}
		filters = []string{opencloud.Exactly("audio.artist", name)}
	case strings.HasPrefix(id, albumIDPrefix):
		artist, name, err := decodeAlbumID(id)
		if err != nil {
			return "", err
		}
		filters = []string{opencloud.Exactly("audio.artist", artist), opencloud.Exactly("audio.album", name)}
	default:
		return id, nil
	}
	// The index doesn't know which songs embed a picture. Some albums carry it
	// only in the first one.
	found, err := s.opencloud.Search(ctx, opencloud.Search{
		Query: allSongs, Filters: filters, Size: 1, SortBy: []string{"audio.disc", "audio.track"},
	})
	if err != nil {
		return "", err
	}
	if len(found.Files) == 0 {
		return "", opencloud.ErrNotFound
	}
	return found.Files[0].GetId(), nil
}

func (s *Server) serveFile(w http.ResponseWriter, r *http.Request, id string, query url.Values) {
	if err := s.opencloud.ServeFile(w, r, id, query); err != nil {
		s.writeError(w, r, err)
	}
}
