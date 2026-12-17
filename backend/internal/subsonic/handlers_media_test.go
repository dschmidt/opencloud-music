package subsonic

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/stream"
)

func TestServeFiles(t *testing.T) {
	const song = "storage$space!song"
	opencloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, password, _ := r.BasicAuth()
		switch {
		case password != "right":
			w.WriteHeader(http.StatusUnauthorized)
		case r.Method != http.MethodGet || r.URL.Path != "/dav/spaces/"+song:
			w.WriteHeader(http.StatusNotFound)
		case r.Header.Get("Range") != "":
			w.WriteHeader(http.StatusPartialContent)
			_, _ = io.WriteString(w, "part")
		default:
			_, _ = io.WriteString(w, "file "+r.URL.RawQuery)
		}
	}))
	defer opencloud.Close()

	router := chi.NewRouter()
	Mount(router, NewServer(log.NopLogger(), nil, stream.New(opencloud.URL, false)))

	for name, tc := range map[string]struct {
		method, endpoint, id, size, password, byteRange string
		status                                          int
		body                                            string
	}{
		"stream":          {"GET", "stream", song, "", "right", "", 200, "file "},
		"stream by POST":  {"POST", "stream", song, "", "right", "", 200, "file "},
		"part of a song":  {"GET", "stream", song, "", "right", "bytes=0-3", 206, "part"},
		"download":        {"GET", "download", song, "", "right", "", 200, "file "},
		"cover":           {"GET", "getCoverArt", song, "", "right", "", 200, "file preview=1&x=256&y=256"},
		"unknown song":    {"GET", "stream", "storage$space!other", "", "right", "", 200, `"code":70`},
		"malformed ID":    {"GET", "stream", "nonsense", "", "right", "", 200, `"code":70`},
		"no cover":        {"GET", "getCoverArt", "storage$space!other", "", "right", "", 200, `"code":70`},
		"wrong app token": {"GET", "stream", song, "", "wrong", "", 200, `"code":40`},
		"unsupported":     {"GET", "getPlaylist", song, "", "right", "", 200, `"code":70`},
		"missing ID":      {"POST", "stream", "", "", "right", "", 200, `"code":10`},
		"cover by POST":   {"POST", "getCoverArt", song, "32", "right", "", 200, "file preview=1&x=32&y=32"},
	} {
		t.Run(name, func(t *testing.T) {
			values := url.Values{"f": {"json"}, "u": {"alan"}, "p": {tc.password}}
			if tc.id != "" {
				values.Set("id", tc.id)
			}
			if tc.size != "" {
				values.Set("size", tc.size)
			}
			params := values.Encode()
			req := httptest.NewRequest(tc.method, "/rest/"+tc.endpoint+"?"+params, nil)
			if tc.method == http.MethodPost {
				req = httptest.NewRequest(tc.method, "/rest/"+tc.endpoint, strings.NewReader(params))
				req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			}
			if tc.byteRange != "" {
				req.Header.Set("Range", tc.byteRange)
			}
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.status || !strings.Contains(rec.Body.String(), tc.body) {
				t.Fatalf("got %d %q, want %d %q", rec.Code, rec.Body.String(), tc.status, tc.body)
			}
		})
	}
}
