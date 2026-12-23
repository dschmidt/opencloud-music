package shell

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func detect(t *testing.T, handler http.Handler, server string) Detected {
	t.Helper()
	var found Detected
	answer := get(handler, http.MethodGet, "/api/standalone/detect?"+url.Values{"url": {server}}.Encode())
	if err := json.Unmarshal(answer.Body.Bytes(), &found); err != nil {
		t.Fatalf("%v: %s", err, answer.Body)
	}
	return found
}

func TestDetectsASubsonicServerFirst(t *testing.T) {
	navidrome := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/rest/ping":
			_, _ = w.Write([]byte(`{"subsonic-response":{"status":"failed","type":"navidrome","serverVersion":"0.65.0"}}`))
		case "/status.php":
			_, _ = w.Write([]byte(`{"product":"OpenCloud","productversion":"9.3.0"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer navidrome.Close()

	found := detect(t, newShell(t), navidrome.URL+"/")
	if found != (Detected{Protocol: "subsonic", Name: "navidrome", Version: "0.65.0", API: navidrome.URL}) {
		t.Errorf("found %+v", found)
	}
}

func TestDetectsOpenCloudMusicAsSubsonicWithAppTokens(t *testing.T) {
	cloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"subsonic-response":{"status":"failed","type":"opencloud-music","serverVersion":"1.2.0"}}`))
	}))
	defer cloud.Close()

	found := detect(t, newShell(t), cloud.URL)
	if found != (Detected{Protocol: "subsonic", Name: "OpenCloud Music", Version: "1.2.0", API: cloud.URL, AppToken: true}) {
		t.Errorf("found %+v", found)
	}
}

func TestServesTheSubsonicAPIForAnOpenCloudItFound(t *testing.T) {
	var authorization string
	cloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/status.php":
			_, _ = w.Write([]byte(`{"product":"OpenCloud","productversion":"9.3.0"}`))
		case "/graph/v1.0/me":
			authorization = r.Header.Get("Authorization")
			_, _ = w.Write([]byte(`{"id":"1","onPremisesSamAccountName":"margaret"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer cloud.Close()
	shell := newShell(t)

	found := detect(t, shell, cloud.URL)
	if found.Protocol != "opencloud" || found.Name != "OpenCloud" || found.Version != "9.3.0" || !found.AppToken ||
		!strings.HasPrefix(found.API, "/opencloud/") {
		t.Fatalf("found %+v", found)
	}

	answer := get(shell, http.MethodGet, found.API+"/rest/ping?f=json&u=margaret&p=token")
	if !strings.Contains(answer.Body.String(), `"status":"ok"`) {
		t.Errorf("ping answers %s", answer.Body)
	}
	if user, password, _ := (&http.Request{Header: http.Header{"Authorization": {authorization}}}).BasicAuth(); user != "margaret" || password != "token" {
		t.Errorf("OpenCloud got %q", authorization)
	}
}

func TestServesTheSubsonicAPIForNoOtherAddress(t *testing.T) {
	answer := get(newShell(t), http.MethodGet, "/opencloud/aHR0cDovL2ludGVybmFs/rest/ping")
	if answer.Code != http.StatusNotFound {
		t.Errorf("an address the shell did not find answers %d", answer.Code)
	}
}

func TestFindsNothingWhereNoMusicServerAnswers(t *testing.T) {
	website := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`<!doctype html>`))
	}))
	defer website.Close()

	for _, server := range []string{website.URL, "ftp://navidrome.test", "navidrome"} {
		if found := detect(t, newShell(t), server); found != (Detected{}) {
			t.Errorf("found %+v at %s", found, server)
		}
	}
}
