package debug

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/pkg/config/defaults"
)

func TestProbes(t *testing.T) {
	service := httptest.NewServer(http.NotFoundHandler())
	cfg := defaults.DefaultConfig()
	cfg.HTTP.Addr = strings.TrimPrefix(service.URL, "http://")
	debug := NewServer(context.Background(), cfg, log.NopLogger()).Handler

	probe := func(path string) int {
		rec := httptest.NewRecorder()
		debug.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		return rec.Code
	}
	for _, path := range []string{"/healthz", "/readyz"} {
		if got := probe(path); got != http.StatusOK {
			t.Errorf("%s: got %d while the service answers", path, got)
		}
	}

	cfg.HTTP.CORS.AllowedOrigins = []string{"https://cloud.example"}
	restricted := NewServer(context.Background(), cfg, log.NopLogger()).Handler
	for origin, want := range map[string]string{"https://cloud.example": "https://cloud.example", "https://other.example": ""} {
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		restricted.ServeHTTP(rec, req)
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != want {
			t.Errorf("origin %s: allowed %q, want %q", origin, got, want)
		}
	}

	service.Close()
	for _, path := range []string{"/healthz", "/readyz"} {
		if got := probe(path); got != http.StatusInternalServerError {
			t.Errorf("%s: got %d while the service is down", path, got)
		}
	}
}
