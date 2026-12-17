// Package stream serves files from OpenCloud to the player. It forwards range
// and conditional headers, so that players can seek and don't load unchanged
// files again.
package stream

import (
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/graph"
)

// Proxier fetches files over WebDAV.
type Proxier struct {
	client  *http.Client
	baseURL string
}

// New constructs a Proxier for the OpenCloud at baseURL. insecure accepts
// self-signed certificates.
func New(baseURL string, insecure bool) *Proxier {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	if insecure {
		tr.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec // opt-in for dev
	}
	return &Proxier{client: &http.Client{Transport: tr}, baseURL: strings.TrimRight(baseURL, "/")}
}

// Serve answers r with the file that has the given resource ID. query asks for
// something other than the file itself, like a preview. An error means that
// nothing has been written to w yet.
func (p *Proxier) Serve(w http.ResponseWriter, r *http.Request, id string, query url.Values) error {
	creds, ok := auth.FromContext(r.Context())
	if !ok {
		return errors.New("stream: no credentials on request context")
	}
	if !strings.Contains(id, "!") {
		return graph.ErrNotFound
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet,
		p.baseURL+"/dav/spaces/"+url.PathEscape(id)+"?"+query.Encode(), nil)
	if err != nil {
		return fmt.Errorf("stream: build request: %w", err)
	}
	if creds.IsBearer() {
		req.Header.Set("Authorization", "Bearer "+creds.BearerToken)
	} else {
		req.SetBasicAuth(creds.Username, creds.Password)
	}
	copyHeaders(req.Header, r.Header, "Range", "If-Range", "If-Modified-Since", "If-None-Match")

	resp, err := p.client.Do(req)
	if err != nil {
		return fmt.Errorf("stream: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	switch resp.StatusCode {
	case http.StatusOK, http.StatusPartialContent, http.StatusNotModified, http.StatusRequestedRangeNotSatisfiable:
	case http.StatusUnauthorized:
		return graph.ErrUnauthorized
	case http.StatusNotFound:
		return graph.ErrNotFound
	default:
		return fmt.Errorf("stream: OpenCloud answered %s", resp.Status)
	}

	copyHeaders(w.Header(), resp.Header,
		"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
	return nil
}

func copyHeaders(dst, src http.Header, names ...string) {
	for _, name := range names {
		if v := src.Get(name); v != "" {
			dst.Set(name, v)
		}
	}
}
