package subsonic

import (
	"strings"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/stream"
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
