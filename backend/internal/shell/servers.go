package shell

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/server"
)

const adapterPath = "/opencloud/"

// Detected is what the shell found at the address the user typed: a Subsonic server the player
// talks to directly, an OpenCloud with OpenCloud Music among them, or else an OpenCloud it
// reaches through the Subsonic API of the shell at API.
type Detected struct {
	Protocol string `json:"protocol,omitempty"`
	Name     string `json:"name,omitempty"`
	Version  string `json:"version,omitempty"`
	API      string `json:"api,omitempty"`
	// AppToken says that the password is an app token of OpenCloud.
	AppToken bool `json:"appToken,omitempty"`
}

// servers asks music servers on behalf of the player, a page may not read a foreign OpenCloud,
// and serves the Subsonic API for every OpenCloud it found.
type servers struct {
	insecure bool
	http     *http.Client
	logger   log.Logger
	mu       sync.Mutex
	adapters map[string]http.Handler
}

func newServers(insecure bool) *servers {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DialContext = dialer(insecure)
	transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec // verified in VerifyConnection
	transport.TLSClientConfig.VerifyConnection = func(state tls.ConnectionState) error {
		if insecure || isLocalhost(state.ServerName) {
			return nil
		}
		return verify(state)
	}
	return &servers{
		insecure: insecure,
		http:     &http.Client{Timeout: 10 * time.Second, Transport: transport},
		logger:   log.NopLogger(),
		adapters: map[string]http.Handler{},
	}
}

// isLocalhost tells a name under localhost, which only a stack for development has: its
// certificate is its own.
func isLocalhost(host string) bool {
	return strings.HasSuffix(host, ".localhost")
}

// verify checks the certificate of a connection as Go does by default.
func verify(state tls.ConnectionState) error {
	if len(state.PeerCertificates) == 0 {
		return errors.New("the server sent no certificate")
	}
	intermediates := x509.NewCertPool()
	for _, certificate := range state.PeerCertificates[1:] {
		intermediates.AddCert(certificate)
	}
	_, err := state.PeerCertificates[0].Verify(x509.VerifyOptions{DNSName: state.ServerName, Intermediates: intermediates})
	return err
}

// dialLocalhost reaches a name under localhost that resolves nowhere on the loopback interface,
// as browsers do: the player could reach it otherwise, but the shell could not tell what runs there.
func dialLocalhost(ctx context.Context, network, address string) (net.Conn, error) {
	return dialer(false)(ctx, network, address)
}

// dialer does the same for every name when the shell runs for development: an emulator knows
// no name of the machine it runs on, and a forwarded port of its loopback interface leads there.
func dialer(insecure bool) func(ctx context.Context, network, address string) (net.Conn, error) {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		dialer := &net.Dialer{Timeout: 10 * time.Second}
		conn, err := dialer.DialContext(ctx, network, address)
		var dnsError *net.DNSError
		if host, port, splitErr := net.SplitHostPort(address); errors.As(err, &dnsError) && splitErr == nil && (insecure || isLocalhost(host)) {
			return dialer.DialContext(ctx, network, net.JoinHostPort("127.0.0.1", port))
		}
		return conn, err
	}
}

func (s *servers) detect(w http.ResponseWriter, r *http.Request) {
	base := strings.TrimRight(strings.TrimSpace(r.URL.Query().Get("url")), "/")
	parsed, err := url.Parse(base)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		writeJSON(w, Detected{})
		return
	}
	if found, ok := s.subsonic(r.Context(), base); ok {
		writeJSON(w, found)
		return
	}
	found, _ := s.openCloud(r.Context(), base)
	writeJSON(w, found)
}

func (s *servers) getJSON(ctx context.Context, address string, value any) bool {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return false
	}
	request.Header.Set("Accept", "application/json")
	response, err := s.http.Do(request)
	if err != nil {
		return false
	}
	defer func() { _ = response.Body.Close() }()
	return response.StatusCode == http.StatusOK && json.NewDecoder(response.Body).Decode(value) == nil
}

func (s *servers) openCloud(ctx context.Context, base string) (Detected, bool) {
	var status struct {
		Product        string `json:"product"`
		ProductVersion string `json:"productversion"`
	}
	if !s.getJSON(ctx, base+"/status.php", &status) || status.Product != "OpenCloud" {
		return Detected{}, false
	}
	id := base64.RawURLEncoding.EncodeToString([]byte(base))
	s.mu.Lock()
	if s.adapters[id] == nil {
		client := opencloud.New(base, s.insecure || isLocalhost(hostname(base)), s.logger)
		client.DialWith(dialer(s.insecure))
		s.adapters[id] = http.StripPrefix(adapterPath+id, server.NewHandler(client, s.logger, server.Options{}))
	}
	s.mu.Unlock()
	return Detected{Protocol: "opencloud", Name: status.Product, Version: status.ProductVersion, API: adapterPath + id, AppToken: true}, true
}

func hostname(base string) string {
	parsed, err := url.Parse(base)
	if err != nil {
		return ""
	}
	return parsed.Hostname()
}

func (s *servers) subsonic(ctx context.Context, base string) (Detected, bool) {
	var ping struct {
		Response *struct {
			Type          string `json:"type"`
			ServerVersion string `json:"serverVersion"`
		} `json:"subsonic-response"`
	}
	if !s.getJSON(ctx, base+"/rest/ping?f=json&v=1.16.1&c=opencloud-music", &ping) || ping.Response == nil {
		return Detected{}, false
	}
	if ping.Response.Type == "opencloud-music" {
		return Detected{Protocol: "subsonic", Name: "OpenCloud Music", Version: ping.Response.ServerVersion, API: base, AppToken: true}, true
	}
	return Detected{Protocol: "subsonic", Name: ping.Response.Type, Version: ping.Response.ServerVersion, API: base}, true
}

// adapter serves the Subsonic API for an OpenCloud the shell found before, and for no other
// address: the shell would forward requests anywhere otherwise.
func (s *servers) adapter(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	handler := s.adapters[r.PathValue("server")]
	s.mu.Unlock()
	if handler == nil {
		http.NotFound(w, r)
		return
	}
	handler.ServeHTTP(w, r)
}
