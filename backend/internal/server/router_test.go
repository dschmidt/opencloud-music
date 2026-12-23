package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSecurityHeaders(t *testing.T) {
	router := handlerFor(t, http.NotFound)
	for name, path := range map[string]string{
		"answer":           "/rest/ping",
		"web extension":    "/api/music/rest/ping",
		"no credentials":   "/rest/getArtists",
		"unknown endpoint": "/rest/nonsense?u=alan&p=right",
	} {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
			for header, want := range map[string]string{
				"Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
				"X-Content-Type-Options":  "nosniff",
			} {
				if got := rec.Header().Get(header); got != want {
					t.Errorf("%s: got %q, want %q", header, got, want)
				}
			}
		})
	}
}

func TestRadioPageAllowsStationsAndNeedsNoCredentials(t *testing.T) {
	router := handlerFor(t, func(_ http.ResponseWriter, r *http.Request) {
		t.Errorf("asked OpenCloud for %s", r.URL.Path)
	})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/music/radio", nil))

	if got := rec.Header().Get("Content-Type"); rec.Code != http.StatusOK || !strings.HasPrefix(got, "text/html") {
		t.Errorf("got %d %s", rec.Code, got)
	}
	for header, want := range map[string]string{
		"Content-Security-Policy": "default-src 'none'; media-src https:; connect-src https:; img-src https:; frame-ancestors 'self'",
		"Referrer-Policy":         "no-referrer",
		"X-Content-Type-Options":  "nosniff",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Errorf("%s: got %q, want %q", header, got, want)
		}
	}
}
