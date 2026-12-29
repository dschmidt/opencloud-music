package shell

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func newShell(t *testing.T) http.Handler {
	t.Helper()
	handler, err := Handler("http://127.0.0.1:1234", Options{
		Web: fstest.MapFS{
			"index.html":    {Data: []byte("<html><head></head></html>")},
			"js/web.mjs":    {Data: []byte("web")},
			"manifest.json": {Data: []byte("{}")},
		},
		Music:     fstest.MapFS{"js/remoteEntry-abc.mjs": {Data: []byte("music")}},
		ServerURL: "https://navidrome.test",
	})
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func get(handler http.Handler, method, target string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(method, target, nil))
	return recorder
}

func TestConfigOffersTheMusicAppAsStandalonePlayer(t *testing.T) {
	var config struct {
		Server       string
		ExternalApps []struct {
			ID     string
			Path   string
			Config struct{ Standalone struct{ ServerURL string } }
		} `json:"external_apps"`
	}
	answer := get(newShell(t), http.MethodGet, "/config.json")
	if err := json.Unmarshal(answer.Body.Bytes(), &config); err != nil {
		t.Fatal(err)
	}
	app := config.ExternalApps[0]
	if config.Server != "http://127.0.0.1:1234/" || app.ID != "music" ||
		app.Path != "/assets/apps/music/js/remoteEntry-abc.mjs" ||
		app.Config.Standalone.ServerURL != "https://navidrome.test" {
		t.Errorf("unexpected config: %s", answer.Body)
	}
	if body := get(newShell(t), http.MethodGet, app.Path).Body.String(); body != "music" {
		t.Errorf("the entry of the Music app answers %q", body)
	}
}

func TestPagesOfWebGetABaseAndThePolicyOfTheShell(t *testing.T) {
	for _, path := range []string{"/music", "/music/connect", "/index.html"} {
		answer := get(newShell(t), http.MethodGet, path)
		if !strings.Contains(answer.Body.String(), `<head><base href="/">`) {
			t.Errorf("%s: %s", path, answer.Body)
		}
		if policy := answer.Header().Get("Content-Security-Policy"); !strings.Contains(policy, "connect-src 'self' blob: https: http:") {
			t.Errorf("%s: policy %q", path, policy)
		}
	}
	if body := get(newShell(t), http.MethodGet, "/js/web.mjs").Body.String(); body != "web" {
		t.Errorf("a file of Web answers %q", body)
	}
}

func TestUnknownRequestsFailAsAnAPIWould(t *testing.T) {
	for _, path := range []string{"/graph/v1.0/groups", "/dav/spaces/x", "/js/missing.mjs"} {
		if code := get(newShell(t), http.MethodGet, path).Code; code != http.StatusNotFound {
			t.Errorf("%s answers %d", path, code)
		}
	}
}

func TestSignInOnlyLeadsBackToTheShell(t *testing.T) {
	answer := get(newShell(t), http.MethodGet, "/idp/authorize?state=s&redirect_uri=http://elsewhere.test/oidc-callback.html")
	if answer.Code != http.StatusBadRequest {
		t.Errorf("a foreign redirect answers %d", answer.Code)
	}
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/idp/authorize?state=s&redirect_uri=http://127.0.0.1:1234/oidc-callback.html", nil)
	request.Host = "127.0.0.1:1234"
	newShell(t).ServeHTTP(recorder, request)
	if location := recorder.Header().Get("Location"); location != "http://127.0.0.1:1234/oidc-callback.html?code=shell&state=s" {
		t.Errorf("redirects to %q", location)
	}
}

func TestTheRadioPageHasItsOwnPolicy(t *testing.T) {
	answer := get(newShell(t), http.MethodGet, "/api/music/radio")
	if !strings.HasPrefix(answer.Header().Get("Content-Security-Policy"), "default-src 'none'; media-src https:") {
		t.Errorf("policy %q", answer.Header().Get("Content-Security-Policy"))
	}
}

func TestTheCastAppIsOfferedWhenTheBuildOfWebCarriesIt(t *testing.T) {
	handler, err := Handler("http://127.0.0.1:1234", Options{
		Web: fstest.MapFS{
			"index.html":                             {Data: []byte("<html><head></head></html>")},
			"assets/apps/cast/js/remoteEntry-xy.mjs": {Data: []byte("cast")},
		},
		Music: fstest.MapFS{"js/remoteEntry-abc.mjs": {Data: []byte("music")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	config := get(handler, http.MethodGet, "/config.json").Body.String()
	if !strings.Contains(config, `{"id":"cast","path":"/assets/apps/cast/js/remoteEntry-xy.mjs"}`) {
		t.Errorf("the config does not offer the Cast app: %s", config)
	}
	if config := get(newShell(t), http.MethodGet, "/config.json").Body.String(); strings.Contains(config, `"cast"`) {
		t.Errorf("a shell without the Cast app offers it: %s", config)
	}
}

func TestPagesGetThePresentationAPIOfTheShell(t *testing.T) {
	page := get(newShell(t), http.MethodGet, "/music").Body.String()
	if !strings.Contains(page, `<script src="/presentation.js"></script>`) {
		t.Errorf("the page does not load presentation.js: %s", page)
	}
	script := get(newShell(t), http.MethodGet, "/presentation.js")
	if script.Code != http.StatusOK || !strings.Contains(script.Body.String(), "PresentationRequest") {
		t.Errorf("presentation.js answers %d", script.Code)
	}
}
