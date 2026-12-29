package shell

import (
	"bytes"
	"context"
	"crypto/pbkdf2"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync"
	"time"
)

const castAPIPath = "/api/cast/"

// signedIn is who the player signed in as, and where.
type signedIn struct {
	ServerURL string `json:"serverUrl"`
	Username  string `json:"username"`
	Password  string `json:"password"`
	// Token is an access token in place of the password.
	Token string `json:"token"`

	signingKey string
}

func (s *signedIn) authorize(request *http.Request) {
	if s.Token != "" {
		request.Header.Set("Authorization", "Bearer "+s.Token)
		return
	}
	request.SetBasicAuth(s.Username, s.Password)
}

// cast hands the requests of the cast app to OpenCloud Cast on the server the player signed in
// to, with the credentials of that session. The page has neither: it only knows the shell.
type cast struct {
	origin string
	http   *http.Client

	mu      sync.Mutex
	session *signedIn
}

func (c *cast) routes(mux *http.ServeMux) {
	own := func(handler http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if origin := r.Header.Get("Origin"); origin != "" && origin != c.origin {
				http.Error(w, "foreign origin", http.StatusForbidden)
				return
			}
			handler(w, r)
		}
	}
	mux.HandleFunc("PUT /api/standalone/session", own(c.signIn))
	mux.HandleFunc("DELETE /api/standalone/session", own(c.signOut))
	mux.HandleFunc(castAPIPath, own(c.forward))
}

func (c *cast) signIn(w http.ResponseWriter, r *http.Request) {
	var session signedIn
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&session); err != nil {
		http.Error(w, "no session", http.StatusBadRequest)
		return
	}
	session.ServerURL = strings.TrimRight(session.ServerURL, "/")
	parsed, err := url.Parse(session.ServerURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		http.Error(w, "no server", http.StatusBadRequest)
		return
	}
	c.mu.Lock()
	c.session = &session
	c.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func (c *cast) signOut(w http.ResponseWriter, _ *http.Request) {
	c.mu.Lock()
	c.session = nil
	c.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func (c *cast) forward(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	session := c.session
	c.mu.Unlock()
	if session == nil {
		http.NotFound(w, r)
		return
	}
	server, _ := url.Parse(session.ServerURL)
	if r.Method == http.MethodPut && r.Body != nil {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "the request is too large", http.StatusRequestEntityTooLarge)
			return
		}
		body = c.withFiles(r.Context(), session, body)
		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
	}
	proxy := &httputil.ReverseProxy{
		Transport:     c.http.Transport,
		FlushInterval: -1,
		Rewrite: func(request *httputil.ProxyRequest) {
			request.SetURL(server)
			request.Out.Host = server.Host
			request.Out.Header.Del("Origin")
			request.Out.Header.Del("Referer")
			request.Out.Header.Del("Cookie")
			session.authorize(request.Out)
		},
	}
	proxy.ServeHTTP(w, r)
}

// withFiles puts the address of a file in OpenCloud in place of every address of a song that
// leads to the shell or carries the credentials of the player: OpenCloud Cast takes neither.
func (c *cast) withFiles(ctx context.Context, session *signedIn, body []byte) []byte {
	var request map[string]json.RawMessage
	var entries []map[string]any
	if json.Unmarshal(body, &request) != nil || json.Unmarshal(request["entries"], &entries) != nil {
		return body
	}
	changed := false
	for _, entry := range entries {
		address, _ := entry["url"].(string)
		id, ok := songOf(address)
		if !ok {
			continue
		}
		signed, err := c.sign(ctx, session, session.ServerURL+"/dav/spaces/"+url.PathEscape(id))
		if err != nil {
			continue
		}
		entry["url"] = signed
		changed = true
	}
	if !changed {
		return body
	}
	request["entries"], _ = json.Marshal(entries)
	rewritten, err := json.Marshal(request)
	if err != nil {
		return body
	}
	return rewritten
}

// songOf reads the ID of a song from the address that the Subsonic API streams it at.
func songOf(address string) (string, bool) {
	parsed, err := url.Parse(address)
	if err != nil || !strings.HasSuffix(parsed.Path, "/rest/stream") {
		return "", false
	}
	id := parsed.Query().Get("id")
	return id, id != ""
}

// sign makes an address that OpenCloud serves without credentials for 20 minutes, as OpenCloud
// Web does for media elements.
func (c *cast) sign(ctx context.Context, session *signedIn, address string) (string, error) {
	key, err := c.signingKey(ctx, session)
	if err != nil {
		return "", err
	}
	const iterations = 10000
	unsigned := address + "?OC-Credential=" + url.QueryEscape(session.Username) +
		"&OC-Date=" + url.QueryEscape(time.Now().UTC().Format("2006-01-02T15:04:05.000Z")) +
		"&OC-Expires=1200&OC-Verb=GET"
	hash, err := pbkdf2.Key(sha512.New, unsigned, []byte(key), iterations, 32)
	if err != nil {
		return "", err
	}
	return unsigned + "&OC-Algo=" + url.QueryEscape("PBKDF2/10000-SHA512") + "&OC-Signature=" + hex.EncodeToString(hash), nil
}

func (c *cast) signingKey(ctx context.Context, session *signedIn) (string, error) {
	c.mu.Lock()
	key := session.signingKey
	c.mu.Unlock()
	if key != "" {
		return key, nil
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, session.ServerURL+"/ocs/v1.php/cloud/user/signing-key?format=json", nil)
	if err != nil {
		return "", err
	}
	session.authorize(request)
	response, err := c.http.Do(request)
	if err != nil {
		return "", err
	}
	defer func() { _ = response.Body.Close() }()
	var answer struct {
		OCS struct {
			Data struct {
				SigningKey string `json:"signing-key"`
			} `json:"data"`
		} `json:"ocs"`
	}
	if response.StatusCode != http.StatusOK || json.NewDecoder(response.Body).Decode(&answer) != nil || answer.OCS.Data.SigningKey == "" {
		return "", errors.New("OpenCloud gave no signing key")
	}
	c.mu.Lock()
	session.signingKey = answer.OCS.Data.SigningKey
	c.mu.Unlock()
	return answer.OCS.Data.SigningKey, nil
}
