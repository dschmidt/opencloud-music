package subsonic

import (
	"maps"
	"net/http"
	"path"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// Mount registers the Subsonic endpoints. Every answer is a Subsonic envelope,
// players fail to parse anything else.
func Mount(r chi.Router, s *Server) {
	r.Use(formToQuery, stripViewSuffix, auth.Middleware, requireCredentials, fillSearch3Query)
	model.HandlerWithOptions(s, model.ChiServerOptions{
		BaseRouter: r,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			proto.WriteError(w, r, proto.ErrMissingParam, err.Error())
		},
	})
	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		proto.WriteError(w, req, proto.ErrNotFound, "no such endpoint: "+req.URL.Path)
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, req *http.Request) {
		proto.WriteError(w, req, proto.ErrGeneric, "method not allowed for "+req.URL.Path)
	})
}

// requireCredentials lets players look for a server without credentials, but
// nothing else.
func requireCredentials(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch path.Base(r.URL.Path) {
		case "ping", "getOpenSubsonicExtensions":
		default:
			if _, ok := auth.FromContext(r.Context()); !ok {
				proto.WriteError(w, r, proto.ErrMissingParam, "u (username) and p (app token) are required")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// formToQuery turns a POST request into the GET request with the same parameters.
func formToQuery(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}
		if err := r.ParseForm(); err != nil {
			proto.WriteError(w, r, proto.ErrGeneric, "could not parse form body")
			return
		}
		params := r.URL.Query()
		maps.Copy(params, r.PostForm)
		get := r.Clone(r.Context())
		get.Method = http.MethodGet
		get.URL.RawQuery = params.Encode()
		next.ServeHTTP(w, get)
	})
}

// fillSearch3Query tolerates Subsonic clients that omit the required
// `query` parameter on /rest/search3 (or send it empty). The spec
// marks it required but real clients — Substreamer notably — send
// either no `query` at all or `query=` until the user types
// something. oapi-codegen rejects both with a plain-text 400 ("Query
// argument query is required, but not found") before our handler
// runs; Substreamer then tries to parse that as JSON and trips on the
// leading `Q`. We inject `""` as a sentinel value that passes the
// generator's non-empty check, and Search3 recognises the sentinel
// and returns empty result buckets.
func fillSearch3Query(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/rest/search3") {
			next.ServeHTTP(w, r)
			return
		}
		q := r.URL.Query()
		if q.Get("query") != "" {
			next.ServeHTTP(w, r)
			return
		}
		q.Set("query", `""`)
		newURL := *r.URL
		newURL.RawQuery = q.Encode()
		clone := r.Clone(r.Context())
		clone.URL = &newURL
		next.ServeHTTP(w, clone)
	})
}

// stripViewSuffix rewrites `/rest/<endpoint>.view` → `/rest/<endpoint>`
// so the same handlers serve both the modern and the legacy URL shape.
// Only paths under `/rest/` are rewritten.
func stripViewSuffix(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/rest/") || !strings.HasSuffix(r.URL.Path, ".view") {
			next.ServeHTTP(w, r)
			return
		}
		newURL := *r.URL
		newURL.Path = strings.TrimSuffix(r.URL.Path, ".view")
		if r.URL.RawPath != "" {
			newURL.RawPath = strings.TrimSuffix(r.URL.RawPath, ".view")
		}
		clone := r.Clone(r.Context())
		clone.URL = &newURL
		next.ServeHTTP(w, clone)
	})
}
