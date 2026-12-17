package subsonic

import (
	"errors"
	"net/http"
	"net/url"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// resolveSong fetches the driveItem for a Subsonic song ID.
func (s *Server) resolveSong(r *http.Request, id string) (*libregraph.DriveItem, error) {
	return s.graph.GetDriveItem(r.Context(), id)
}

// Stream serves the file of a song.
//
// (GET /rest/stream)
func (s *Server) Stream(w http.ResponseWriter, r *http.Request, params model.StreamParams) {
	if !s.requireAuth(w, r) {
		return
	}
	if params.Id == "" {
		proto.WriteError(w, proto.ErrMissingParam, "id is required")
		return
	}
	s.serveFile(w, r, params.Id, nil)
}

// serveFile answers with the file that has the given resource ID, or with a
// Subsonic error.
func (s *Server) serveFile(w http.ResponseWriter, r *http.Request, id string, query url.Values) {
	err := s.proxy.Serve(w, r, id, query)
	switch {
	case err == nil:
	case errors.Is(err, graph.ErrNotFound):
		proto.WriteError(w, proto.ErrNotFound, "not found")
	case errors.Is(err, graph.ErrUnauthorized):
		proto.WriteError(w, proto.ErrBadCredentials, "wrong username or app token")
	default:
		s.logger.Warn().Err(err).Str("id", id).Msg("serving a file failed")
		proto.WriteError(w, proto.ErrGeneric, "OpenCloud did not deliver the file")
	}
}

// PostStream mirrors Stream for POST clients.
//
// (POST /rest/stream)
func (s *Server) PostStream(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	s.Stream(w, r, model.StreamParams{Id: r.PostForm.Get("id")})
}

// Download is the non-transcoded equivalent of Stream. Since we don't
// transcode anyway they share an implementation.
//
// (GET /rest/download)
func (s *Server) Download(w http.ResponseWriter, r *http.Request, params model.DownloadParams) {
	s.Stream(w, r, model.StreamParams{Id: params.Id})
}

// PostDownload mirrors Download for POST clients.
//
// (POST /rest/download)
func (s *Server) PostDownload(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		proto.WriteError(w, proto.ErrGeneric, "could not parse form body")
		return
	}
	s.Stream(w, r, model.StreamParams{Id: r.PostForm.Get("id")})
}
