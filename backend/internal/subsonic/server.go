package subsonic

import (
	"errors"
	"net/http"
	"strings"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/stream"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// Server implements the generated ServerInterface.
type Server struct {
	logger log.Logger
	graph  *graph.Client
	proxy  *stream.Proxier
}

// NewServer constructs a Subsonic server handler.
func NewServer(logger log.Logger, g *graph.Client, p *stream.Proxier) *Server {
	return &Server{logger: logger, graph: g, proxy: p}
}

// quote turns a value into a KQL string.
func quote(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

// writeError answers with the Subsonic error for a failed call to OpenCloud.
func (s *Server) writeError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, graph.ErrUnauthorized):
		proto.WriteError(w, r, proto.ErrBadCredentials, "wrong username or app token")
	case errors.Is(err, graph.ErrNotFound):
		proto.WriteError(w, r, proto.ErrNotFound, "not found")
	default:
		s.logger.Warn().Err(err).Str("path", r.URL.Path).Msg("request failed")
		proto.WriteError(w, r, proto.ErrGeneric, "OpenCloud did not answer as expected")
	}
}
