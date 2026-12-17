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
	service.Close()
	for _, path := range []string{"/healthz", "/readyz"} {
		if got := probe(path); got != http.StatusInternalServerError {
			t.Errorf("%s: got %d while the service is down", path, got)
		}
	}
}
