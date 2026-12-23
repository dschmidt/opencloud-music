package server

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestBrowsersDoNotRenderFiles(t *testing.T) {
	const page = "storage$space!page"
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		if r.URL.Query().Has("preview") {
			w.Header().Set("Content-Disposition", `inline; filename="page.html"`)
		} else if r.Header.Get("Range") == "" {
			w.Header().Set("Content-Disposition", `attachment; filename="page.html"`)
		}
		_, _ = io.WriteString(w, "<script>alert(document.domain)</script>")
	})

	for name, tc := range map[string]struct {
		endpoint, byteRange, disposition string
	}{
		"stream":                {"stream", "", `attachment; filename="page.html"`},
		"download":              {"download", "", `attachment; filename="page.html"`},
		"no disposition":        {"stream", "bytes=0-3", "attachment"},
		"inline from OpenCloud": {"getCoverArt", "", "attachment"},
	} {
		t.Run(name, func(t *testing.T) {
			params := url.Values{"u": {"alan"}, "p": {"right"}, "id": {page}}
			req := httptest.NewRequest(http.MethodGet, "/rest/"+tc.endpoint+"?"+params.Encode(), nil)
			if tc.byteRange != "" {
				req.Header.Set("Range", tc.byteRange)
			}
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			for header, want := range map[string]string{
				"Content-Type":            "text/html",
				"Content-Disposition":     tc.disposition,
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

func TestCoverWaitsForOpenCloudToProcessTheFile(t *testing.T) {
	refuse := 2
	router := handlerFor(t, func(w http.ResponseWriter, _ *http.Request) {
		if refuse > 0 {
			refuse--
			w.WriteHeader(http.StatusTooEarly)
			return
		}
		w.Header().Set("Content-Type", "image/png")
	})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getCoverArt?u=alan&p=right&id=storage$space!cover", nil))
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Errorf("got %q", got)
	}
}

func TestServeFiles(t *testing.T) {
	const song = "storage$space!song"
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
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
	})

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
