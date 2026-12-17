// Package debug serves what an operator needs to watch the service: health and
// readiness probes, metrics and profiling.
package debug

import (
	"context"
	"net/http"

	"github.com/opencloud-eu/opencloud/pkg/checks"
	"github.com/opencloud-eu/opencloud/pkg/handlers"
	"github.com/opencloud-eu/opencloud/pkg/log"
	"github.com/opencloud-eu/opencloud/pkg/service/debug"

	"github.com/dschmidt/opencloud-music/pkg/config"
	"github.com/dschmidt/opencloud-music/pkg/version"
)

// NewServer returns the debug server. The service is healthy and ready while it
// answers requests. It stays ready without OpenCloud, because players expect a
// Subsonic error and not the one of a load balancer.
func NewServer(ctx context.Context, cfg *config.Config, logger log.Logger) *http.Server {
	answers := handlers.NewCheckHandler(
		handlers.NewCheckHandlerConfiguration().
			WithLogger(logger).
			WithCheck("http reachability", checks.NewHTTPCheck(cfg.HTTP.Addr)),
	)
	return debug.NewService(
		debug.Logger(logger),
		debug.Context(ctx),
		debug.Name(cfg.Service.Name),
		debug.Version(version.String),
		debug.Address(cfg.Debug.Addr),
		debug.Token(cfg.Debug.Token),
		debug.Pprof(cfg.Debug.Pprof),
		debug.Zpages(cfg.Debug.Zpages),
		debug.Health(answers),
		debug.Ready(answers),
		debug.CorsAllowedOrigins(cfg.HTTP.CORS.AllowedOrigins),
		debug.CorsAllowedMethods(cfg.HTTP.CORS.AllowedMethods),
		debug.CorsAllowedHeaders(cfg.HTTP.CORS.AllowedHeaders),
		debug.CorsAllowCredentials(cfg.HTTP.CORS.AllowCredentials),
	)
}
