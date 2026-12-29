// Package shell serves OpenCloud Web around the Music app without an OpenCloud: Web starts
// against it as if it were one, and every visitor is the same placeholder user. The player
// signs in to a music server of its own.
package shell

import (
	"cmp"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"

	"github.com/dschmidt/opencloud-music/internal/server"
)

//go:embed standalone.css presentation.js
var own embed.FS

// Options says what the shell serves.
type Options struct {
	// Web is a build of OpenCloud Web.
	Web fs.FS
	// Music is a build of the Music app. Leave it out for MusicEntry.
	Music fs.FS
	// MusicEntry is the URL of the remote entry of a Music app served elsewhere, such as the
	// dev server of the extension.
	MusicEntry string
	// Cast is a build of the Cast app, which offers the devices to play on. Leave it out for
	// CastEntry, for a build of Web that has it among its apps, or for a player without it.
	Cast fs.FS
	// CastEntry is the URL of the remote entry of a Cast app served elsewhere.
	CastEntry string
	// ServerURL is filled in on the sign-in page, empty leaves it to the user.
	ServerURL string
	// URL is where the shell is reached, when a proxy sits in front of it.
	URL string
	// Insecure skips the verification of the certificates of music servers, for self-signed ones in dev.
	Insecure bool
}

const (
	userID    = "listener"
	musicPath = "/assets/apps/music/"
	castPath  = "/assets/apps/cast/"
)

// Start serves the shell on addr, such as 127.0.0.1:0 for a free port, until the process ends,
// and answers with its address.
func Start(addr string, options Options) (string, error) {
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return "", err
	}
	origin := cmp.Or(strings.TrimRight(options.URL, "/"), "http://"+listener.Addr().String())
	handler, err := Handler(origin, options)
	if err != nil {
		_ = listener.Close()
		return "", err
	}
	go func() { _ = http.Serve(listener, handler) }()
	return origin, nil
}

// Handler answers for the shell at origin.
func Handler(origin string, options Options) (http.Handler, error) {
	entry, err := musicEntry(options)
	if err != nil {
		return nil, err
	}
	s := &shell{origin: origin, entry: entry, castEntry: castEntry(options), options: options}
	servers := newServers(options.Insecure)
	mux := http.NewServeMux()
	newPresentation(origin, &http.Client{Transport: servers.http.Transport}).routes(mux)
	(&cast{origin: origin, http: servers.http}).routes(mux)
	mux.HandleFunc("GET /api/standalone/detect", servers.detect)
	mux.HandleFunc(adapterPath+"{server}/{path...}", servers.adapter)
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/music", http.StatusFound)
	})
	mux.HandleFunc("GET /api/music/radio", server.RadioPage)
	mux.HandleFunc("GET /config.json", s.config)
	mux.HandleFunc("GET /.well-known/webfinger", s.webfinger)
	mux.HandleFunc("GET /.well-known/openid-configuration", s.openIDConfiguration)
	mux.HandleFunc("GET /idp/authorize", s.authorize)
	mux.HandleFunc("POST /idp/token", s.token)
	mux.HandleFunc("GET /idp/logout", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/", http.StatusFound)
	})
	for route, answer := range fixedAnswers {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) { writeJSON(w, answer) })
	}
	mux.HandleFunc("/", s.file)
	return mux, nil
}

func musicEntry(options Options) (string, error) {
	if options.MusicEntry != "" {
		return options.MusicEntry, nil
	}
	if options.Music == nil {
		return "", errors.New("the shell needs a build of the Music app or the URL of one")
	}
	entries, _ := fs.Glob(options.Music, "js/remoteEntry*.mjs")
	if len(entries) == 0 {
		return "", errors.New("the build of the Music app holds no remote entry")
	}
	return musicPath + entries[0], nil
}

func castEntry(options Options) string {
	if options.CastEntry != "" {
		return options.CastEntry
	}
	if options.Cast != nil {
		if entries, _ := fs.Glob(options.Cast, "js/remoteEntry*.mjs"); len(entries) > 0 {
			return castPath + entries[0]
		}
	}
	// the apps carry it among the apps of their build of Web
	if entries, _ := fs.Glob(options.Web, strings.TrimPrefix(castPath, "/")+"js/remoteEntry*.mjs"); len(entries) > 0 {
		return "/" + entries[0]
	}
	return ""
}

type shell struct {
	origin    string
	entry     string
	castEntry string
	options   Options
}

// contentSecurityPolicy lets the player reach any music server, the one to sign in to is up
// to the user.
func (s *shell) contentSecurityPolicy() string {
	scripts := "'self' 'unsafe-inline'"
	for _, entry := range []string{s.entry, s.castEntry} {
		if u, err := url.Parse(entry); err == nil && u.Host != "" {
			scripts += " " + u.Scheme + "://" + u.Host
		}
	}
	return strings.Join([]string{
		"default-src 'none'",
		"script-src " + scripts,
		"style-src 'self' 'unsafe-inline' blob:",
		"font-src 'self'",
		"connect-src 'self' blob: https: http: wss: ws:",
		"media-src 'self' blob: https: http:",
		"img-src 'self' data: blob: https: http:",
		"frame-src 'self' blob:",
		"child-src 'self'",
		"manifest-src 'self'",
		"frame-ancestors 'self'",
	}, "; ")
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

type object = map[string]any

func (s *shell) config(w http.ResponseWriter, _ *http.Request) {
	apps := []object{{
		"id":     "music",
		"path":   s.entry,
		"config": object{"standalone": object{"serverUrl": s.options.ServerURL}},
	}}
	if s.castEntry != "" {
		apps = append(apps, object{"id": "cast", "path": s.castEntry})
	}
	writeJSON(w, object{
		"server": s.origin + "/",
		"theme":  s.origin + "/themes/opencloud/theme.json",
		"openIdConnect": object{
			"metadata_url":  s.origin + "/.well-known/openid-configuration",
			"authority":     s.origin,
			"client_id":     "web",
			"response_type": "code",
			"scope":         "openid profile email",
		},
		"apps":          []string{},
		"options":       object{"defaultAppId": "music"},
		"external_apps": apps,
		"styles":        []object{{"href": s.origin + "/standalone.css"}},
	})
}

func (s *shell) webfinger(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, object{
		"subject": s.origin,
		"links":   []object{{"rel": "http://openid.net/specs/connect/1.0/issuer", "href": s.origin}},
		"properties": object{
			"http://opencloud.eu/ns/oidc/client_id": "web",
			"http://opencloud.eu/ns/oidc/scopes":    []string{"openid", "profile", "email"},
		},
	})
}

func (s *shell) openIDConfiguration(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, object{
		"issuer":                                s.origin,
		"authorization_endpoint":                s.origin + "/idp/authorize",
		"token_endpoint":                        s.origin + "/idp/token",
		"userinfo_endpoint":                     s.origin + "/idp/userinfo",
		"end_session_endpoint":                  s.origin + "/idp/logout",
		"jwks_uri":                              s.origin + "/idp/jwks",
		"response_types_supported":              []string{"code"},
		"grant_types_supported":                 []string{"authorization_code", "refresh_token"},
		"subject_types_supported":               []string{"public"},
		"id_token_signing_alg_values_supported": []string{"none"},
		"code_challenge_methods_supported":      []string{"S256"},
	})
}

func (s *shell) authorize(w http.ResponseWriter, r *http.Request) {
	back, err := url.Parse(r.URL.Query().Get("redirect_uri"))
	if err != nil || back.Host != r.Host {
		http.Error(w, "unknown redirect_uri", http.StatusBadRequest)
		return
	}
	query := back.Query()
	query.Set("code", "shell")
	query.Set("state", r.URL.Query().Get("state"))
	back.RawQuery = query.Encode()
	http.Redirect(w, r, back.String(), http.StatusFound)
}

func (s *shell) token(w http.ResponseWriter, _ *http.Request) {
	lifetime := int64((365 * 24 * time.Hour).Seconds())
	now := time.Now().Unix()
	part := func(value object) string {
		data, _ := json.Marshal(value)
		return base64.RawURLEncoding.EncodeToString(data)
	}
	idToken := part(object{"alg": "none", "typ": "JWT"}) + "." +
		part(object{"iss": s.origin, "sub": userID, "aud": "web", "iat": now, "exp": now + lifetime}) + ".x"
	writeJSON(w, object{
		"access_token":  "shell",
		"token_type":    "Bearer",
		"expires_in":    lifetime,
		"id_token":      idToken,
		"refresh_token": "shell",
		"scope":         "openid profile email",
	})
}

// fixedAnswers are what Web asks OpenCloud for on its start, for a user who may do nothing.
var fixedAnswers = map[string]any{
	"GET /idp/userinfo": object{"sub": userID, "name": "Listener", "preferred_username": userID},
	"GET /idp/jwks":     object{"keys": []any{}},
	"GET /ocs/v1.php/cloud/capabilities": object{"ocs": object{
		"meta": object{"status": "ok", "statuscode": 100, "message": "OK"},
		"data": object{
			"capabilities": object{"core": object{}, "files": object{}, "dav": object{}, "files_sharing": object{}, "spaces": object{}},
			"version":      object{"major": 0, "minor": 0, "micro": 0, "string": "0.0.0", "edition": "", "product": "OpenCloud Music", "productversion": "0.0.0"},
		},
	}},
	"GET /graph/v1.0/me": object{
		"id": userID, "onPremisesSamAccountName": userID, "displayName": "Listener",
		"mail": "", "memberOf": []any{}, "preferredLanguage": "en",
	},
	"GET /graph/v1beta1/roleManagement/permissions/roleDefinitions": []any{},
	"GET /graph/v1.0/me/drives":                                     object{"value": []any{}},
	"GET /graph/v1beta1/me/drives":                                  object{"value": []any{}},
	"GET /graph/v1.0/drives":                                        object{"value": []any{}},
	"GET /graph/v1beta1/drives":                                     object{"value": []any{}},
	"POST /api/v0/settings/roles-list": object{"bundles": []object{{
		"id": "user", "name": "user", "type": "TYPE_ROLE", "displayName": "User", "settings": []any{},
	}}},
	"POST /api/v0/settings/assignments-list": object{"assignments": []object{{
		"id": "assignment", "accountUuid": userID, "roleId": "user",
	}}},
	"POST /api/v0/settings/permissions-list": object{"permissions": []any{}},
	"POST /api/v0/settings/values-list":      object{"values": []any{}},
	"POST /api/v0/settings/bundles-list":     object{"bundles": []any{}},
}

var apiPrefixes = []string{"/graph/", "/ocs/", "/api/", "/dav/", "/remote.php/", "/idp/", "/.well-known/"}

func (s *shell) file(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if rest, ok := strings.CutPrefix(r.URL.Path, musicPath); ok && s.options.Music != nil {
		s.serve(w, r, s.options.Music, path.Clean(rest))
		return
	}
	if rest, ok := strings.CutPrefix(r.URL.Path, castPath); ok && s.options.Cast != nil {
		s.serve(w, r, s.options.Cast, path.Clean(rest))
		return
	}
	for _, files := range []fs.FS{own, s.options.Web} {
		if info, err := fs.Stat(files, name); err == nil && !info.IsDir() {
			s.serve(w, r, files, name)
			return
		}
	}
	isAPI := false
	for _, prefix := range apiPrefixes {
		isAPI = isAPI || strings.HasPrefix(r.URL.Path, prefix)
	}
	if r.Method != http.MethodGet || isAPI || path.Ext(name) != "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte("{}"))
		return
	}
	s.serve(w, r, s.options.Web, "index.html")
}

func (s *shell) serve(w http.ResponseWriter, r *http.Request, files fs.FS, name string) {
	if path.Ext(name) != ".html" {
		http.ServeFileFS(w, r, files, name)
		return
	}
	page, err := fs.ReadFile(files, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	// OpenCloud adds the base, without one Web routes by hash
	page = []byte(strings.Replace(string(page), "<head>", `<head><base href="/"><script src="/presentation.js"></script>`, 1))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", s.contentSecurityPolicy())
	_, _ = w.Write(page)
}

// Dir is a folder on disk, or an error that names the variable it was asked for by.
func Dir(variable, folder string) (fs.FS, error) {
	if info, err := os.Stat(folder); err != nil || !info.IsDir() {
		return nil, fmt.Errorf("%s: %s is no folder", variable, folder)
	}
	return os.DirFS(folder), nil
}
