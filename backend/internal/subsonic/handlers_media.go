package subsonic

import (
	"net/http"
	"net/url"

	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
)

// Stream serves the file of a song.
//
// (GET /rest/stream)
func (s *Server) Stream(w http.ResponseWriter, r *http.Request, params model.StreamParams) {
	s.serveFile(w, r, params.Id, nil)
}

// serveFile answers with the file that has the given resource ID, or with a
// Subsonic error.
func (s *Server) serveFile(w http.ResponseWriter, r *http.Request, id string, query url.Values) {
	if err := s.proxy.Serve(w, r, id, query); err != nil {
		s.writeError(w, r, err)
	}
}

// Download is the non-transcoded equivalent of Stream. Since we don't
// transcode anyway they share an implementation.
//
// (GET /rest/download)
func (s *Server) Download(w http.ResponseWriter, r *http.Request, params model.DownloadParams) {
	s.Stream(w, r, model.StreamParams{Id: params.Id})
}
