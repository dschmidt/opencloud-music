package command

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/pkg/config/defaults"
)

func TestHealth(t *testing.T) {
	status := http.StatusOK
	debug := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" {
			t.Errorf("asked for %s", r.URL.Path)
		}
		w.WriteHeader(status)
	}))
	cfg := defaults.DefaultConfig()
	cfg.Debug.Addr = strings.TrimPrefix(debug.URL, "http://")
	health := Health(cfg)

	if err := health.RunE(health, nil); err != nil {
		t.Errorf("healthy service: %v", err)
	}
	status = http.StatusInternalServerError
	if err := health.RunE(health, nil); err == nil {
		t.Error("no error for an unhealthy service")
	}
	debug.Close()
	if err := health.RunE(health, nil); err == nil {
		t.Error("no error without a debug server")
	}
}
