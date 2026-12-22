package defaults

import (
	"strings"

	"github.com/dschmidt/opencloud-music/pkg/config"
	"github.com/opencloud-eu/opencloud/pkg/shared"
)

// FullDefaultConfig returns the full default config.
func FullDefaultConfig() *config.Config {
	cfg := DefaultConfig()
	EnsureDefaults(cfg)
	Sanitize(cfg)
	return cfg
}

// DefaultConfig returns the default configuration.
func DefaultConfig() *config.Config {
	return &config.Config{
		Commons: &shared.Commons{
			Log: &shared.Log{},
		},
		Debug: config.Debug{
			Addr: "127.0.0.1:9268",
		},
		Service: config.Service{
			Name: "music",
		},
		HTTP: config.HTTP{
			Addr: "0.0.0.0:9111",
			CORS: config.CORS{
				AllowedOrigins:   []string{"*"},
				AllowedMethods:   []string{"GET", "POST", "HEAD"},
				AllowedHeaders:   []string{"Authorization", "Origin", "Content-Type", "Accept", "Range", "X-API-Key", "X-Request-Id"},
				AllowCredentials: false,
			},
		},
		OpenCloud: config.OpenCloud{
			URL: "https://host.docker.internal:9200",
		},
		AdminRoleID: "71881883-1768-46bd-a24d-a356a2afdf7f",
	}
}

// EnsureDefaults runs before the environment variables are read.
func EnsureDefaults(_ *config.Config) {}

// Sanitize runs after the environment variables have been read.
func Sanitize(cfg *config.Config) {
	cfg.OpenCloud.URL = strings.TrimRight(cfg.OpenCloud.URL, "/")
	cfg.OpenCloud.InternalURL = strings.TrimRight(cfg.OpenCloud.InternalURL, "/")
}
