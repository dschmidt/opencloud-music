package server

import (
	"errors"
	"net/http"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/internal/jspf"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// Server implements the generated ServerInterface.
type Server struct {
	opencloud *opencloud.Client
	logger    log.Logger
	options   Options
}

// Options are the settings of the Subsonic API.
type Options struct {
	// PlaylistsFolder is the path in a space where new playlists go.
	PlaylistsFolder string
	// PublicURL is the address of OpenCloud in links that others can open.
	PublicURL string
}

// writeError answers with the Subsonic error for a failed call to OpenCloud.
func (s *Server) writeError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, opencloud.ErrUnauthorized):
		opensubsonic.WriteError(w, r, opensubsonic.ErrBadCredentials, "wrong username or app token")
	case errors.Is(err, opencloud.ErrForbidden):
		opensubsonic.WriteError(w, r, opensubsonic.ErrNotAuthorized, "you may not change this")
	case errors.Is(err, opencloud.ErrTooLarge), errors.Is(err, jspf.ErrTooLong):
		opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "the playlist is too large")
	case errors.Is(err, opencloud.ErrNotFound):
		opensubsonic.WriteError(w, r, opensubsonic.ErrNotFound, "not found")
	default:
		s.logger.Warn().Err(err).Str("path", r.URL.Path).Msg("request failed")
		opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "OpenCloud did not answer as expected")
	}
}
