// Package server serves the Subsonic API with the files of an OpenCloud.
package server

import (
	"maps"
	"net/http"
	"path"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/internal/auth"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// NewHandler returns the handler for all endpoints. Every answer of the API is a
// Subsonic envelope, players fail to parse anything else.
func NewHandler(client *opencloud.Client, logger log.Logger, options Options) http.Handler {
	r := chi.NewRouter()
	r.Use(secureHeaders, serveRadioPage, formToQuery, shortenPath, auth.Middleware, opencloud.ForwardInitiator, requireCredentials, allowEmptySearch)
	opensubsonic.HandlerWithOptions(&Server{opencloud: client, logger: logger, options: options}, opensubsonic.ChiServerOptions{
		BaseRouter: r,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, err.Error())
		},
	})
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		opensubsonic.WriteError(w, r, opensubsonic.ErrNotFound, "no such endpoint: "+r.URL.Path)
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "method not allowed for "+r.URL.Path)
	})
	return r
}

// secureHeaders keeps browsers from treating an answer as a page of OpenCloud Web, which
// has the same origin. The requests don't pass the proxy of OpenCloud, so its headers are missing.
func secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

// RadioPage is the empty page that OpenCloud Web reaches radio stations from: their streams,
// what they play and the pictures for it. The Content-Security-Policy of OpenCloud Web only
// allows its own origin, and the one of this page applies to what gets loaded in it.
func RadioPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; media-src https:; connect-src https:; img-src https:; frame-ancestors 'self'")
	w.Header().Set("Referrer-Policy", "no-referrer")
	_, _ = w.Write([]byte("<!doctype html><title>OpenCloud Music Radio</title>"))
}

func serveRadioPage(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/music/radio" {
			next.ServeHTTP(w, r)
			return
		}
		RadioPage(w, r)
	})
}

// formToQuery turns a POST request into the GET request with the same parameters.
func formToQuery(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			if err := r.ParseForm(); err != nil {
				opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "could not parse form body")
				return
			}
			params := r.URL.Query()
			maps.Copy(params, r.PostForm)
			r = r.Clone(r.Context())
			r.Method = http.MethodGet
			r.URL.RawQuery = params.Encode()
		}
		next.ServeHTTP(w, r)
	})
}

// shortenPath removes the prefix that OpenCloud Web uses, and the suffix from the
// original Subsonic API.
func shortenPath(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r = r.Clone(r.Context())
		r.URL.Path = strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/music"), ".view")
		r.URL.RawPath = ""
		next.ServeHTTP(w, r)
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
				opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, "u (username) and p (app token) are required")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// allowEmptySearch adds the query that some players leave out until the user
// types something.
func allowEmptySearch(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if params := r.URL.Query(); path.Base(r.URL.Path) == "search3" && !params.Has("query") {
			params.Set("query", "")
			r = r.Clone(r.Context())
			r.URL.RawQuery = params.Encode()
		}
		next.ServeHTTP(w, r)
	})
}
