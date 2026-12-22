package command

import (
	"cmp"
	"context"
	"fmt"
	stdhttp "net/http"
	"os/signal"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/opencloud-eu/opencloud/pkg/config/configlog"
	"github.com/opencloud-eu/opencloud/pkg/cors"
	"github.com/opencloud-eu/opencloud/pkg/log"
	"github.com/opencloud-eu/opencloud/pkg/middleware"
	"github.com/opencloud-eu/opencloud/pkg/runner"
	"github.com/spf13/cobra"

	"github.com/dschmidt/opencloud-music/internal/debug"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/server"
	"github.com/dschmidt/opencloud-music/pkg/config"
	"github.com/dschmidt/opencloud-music/pkg/config/parser"
	"github.com/dschmidt/opencloud-music/pkg/version"
)

// Server is the entrypoint for the server command.
func Server(cfg *config.Config) *cobra.Command {
	return &cobra.Command{
		Use:   "server",
		Short: fmt.Sprintf("start the %s service without runtime (unsupervised mode)", cfg.Service.Name),
		PreRunE: func(cmd *cobra.Command, args []string) error {
			return configlog.ReturnError(parser.ParseConfig(cfg))
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			logger := log.Configure(cfg.Service.Name, cfg.Commons, cfg.LogLevel)

			var cancel context.CancelFunc
			if cfg.Context == nil {
				cfg.Context, cancel = signal.NotifyContext(context.Background(), runner.StopSignals...)
				defer cancel()
			}
			ctx := cfg.Context

			openCloudURL := cmp.Or(cfg.OpenCloud.InternalURL, cfg.OpenCloud.URL)

			client := opencloud.New(openCloudURL, cfg.OpenCloud.Insecure, logger)

			middlewares := chi.Chain(
				chimiddleware.RequestID,
				middleware.Version(cfg.Service.Name, version.String),
				middleware.Logger(logger),
				middleware.Cors(
					cors.Logger(logger),
					cors.AllowedOrigins(cfg.HTTP.CORS.AllowedOrigins),
					cors.AllowedMethods(cfg.HTTP.CORS.AllowedMethods),
					cors.AllowedHeaders(cfg.HTTP.CORS.AllowedHeaders),
					cors.AllowCredentials(cfg.HTTP.CORS.AllowCredentials),
				),
			)

			httpServer := &stdhttp.Server{
				Addr: cfg.HTTP.Addr,
				Handler: middlewares.Handler(server.NewHandler(client, logger, server.Options{
					PlaylistsFolder: cfg.PlaylistsFolder,
					PublicURL:       cfg.OpenCloud.URL,
				})),
			}

			gr := runner.NewGroup()
			gr.Add(runner.NewGolangHttpServerRunner(cfg.Service.Name+".http", httpServer))
			gr.Add(runner.NewGolangHttpServerRunner(cfg.Service.Name+".debug", debug.NewServer(ctx, cfg, logger)))

			logger.Info().
				Str("addr", cfg.HTTP.Addr).
				Str("opencloud_url", cfg.OpenCloud.URL).
				Str("opencloud_internal_url", openCloudURL).
				Bool("insecure", cfg.OpenCloud.Insecure).
				Msg("opencloud-music listening")

			grResults := gr.Run(ctx)

			for _, grResult := range grResults {
				if grResult.RunnerError != nil {
					return grResult.RunnerError
				}
			}
			return nil
		},
	}
}
