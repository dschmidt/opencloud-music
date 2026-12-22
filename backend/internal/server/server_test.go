package server

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
)

// handlerFor serves the Subsonic API on top of an OpenCloud that answers like
// handle.
func handlerFor(t *testing.T, handle http.HandlerFunc) http.Handler {
	t.Helper()
	server := httptest.NewServer(handle)
	t.Cleanup(server.Close)
	return NewHandler(opencloud.New(server.URL, false, log.NopLogger()), log.NopLogger(), Options{
		PlaylistsFolder: "/.apps/music/playlists", PublicURL: "https://cloud.example.com",
	})
}
