package shell

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

// cloud is an OpenCloud with OpenCloud Cast behind it, which keeps what it was asked.
type cloud struct {
	*httptest.Server
	authorization string
	body          string
}

func startCloud(t *testing.T) *cloud {
	t.Helper()
	c := &cloud{}
	mux := http.NewServeMux()
	mux.HandleFunc("/ocs/v1.php/cloud/user/signing-key", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"ocs":{"data":{"user":"alan","signing-key":"secret"}}}`)
	})
	mux.HandleFunc("/api/cast/", func(w http.ResponseWriter, r *http.Request) {
		c.authorization = r.Header.Get("Authorization")
		body, _ := io.ReadAll(r.Body)
		c.body = string(body)
		_, _ = io.WriteString(w, `{"targets":[]}`)
	})
	c.Server = httptest.NewServer(mux)
	t.Cleanup(c.Close)
	return c
}

func startShell(t *testing.T) (http.Handler, string) {
	t.Helper()
	return newShell(t), "http://127.0.0.1:1234"
}

func ask(handler http.Handler, method, path, body string, header ...string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	for i := 0; i+1 < len(header); i += 2 {
		request.Header.Set(header[i], header[i+1])
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func TestCastIsOutOfReachUntilThePlayerSignedIn(t *testing.T) {
	handler, _ := startShell(t)

	if got := ask(handler, http.MethodGet, "/api/cast/targets", ""); got.Code != http.StatusNotFound {
		t.Errorf("got %d", got.Code)
	}
}

func TestCastRequestsGoToTheServerWithTheCredentialsOfTheSession(t *testing.T) {
	server := startCloud(t)
	handler, _ := startShell(t)
	session := `{"serverUrl":"` + server.URL + `/","username":"alan","password":"app-token"}`
	if got := ask(handler, http.MethodPut, "/api/standalone/session", session); got.Code != http.StatusNoContent {
		t.Fatalf("signing in answers %d", got.Code)
	}

	got := ask(handler, http.MethodGet, "/api/cast/targets", "", "Authorization", "Bearer of-the-shell", "Cookie", "a=b")

	if got.Code != http.StatusOK || got.Body.String() != `{"targets":[]}` {
		t.Errorf("got %d %s", got.Code, got.Body)
	}
	if server.authorization != "Basic YWxhbjphcHAtdG9rZW4=" {
		t.Errorf("the server got %q", server.authorization)
	}

	ask(handler, http.MethodDelete, "/api/standalone/session", "")
	if got := ask(handler, http.MethodGet, "/api/cast/targets", ""); got.Code != http.StatusNotFound {
		t.Errorf("signed out, got %d", got.Code)
	}
}

func TestATokenOfTheSessionGoesAlongInPlaceOfAPassword(t *testing.T) {
	server := startCloud(t)
	handler, _ := startShell(t)
	ask(handler, http.MethodPut, "/api/standalone/session", `{"serverUrl":"`+server.URL+`","username":"alan","token":"abc"}`)

	ask(handler, http.MethodGet, "/api/cast/targets", "")

	if server.authorization != "Bearer abc" {
		t.Errorf("the server got %q", server.authorization)
	}
}

func TestASongGoesToTheDeviceAsASignedFileOfOpenCloud(t *testing.T) {
	server := startCloud(t)
	handler, origin := startShell(t)
	ask(handler, http.MethodPut, "/api/standalone/session", `{"serverUrl":"`+server.URL+`","username":"alan","password":"app-token"}`)
	song := origin + "/opencloud/abc/rest/stream?id=space%24one%21file&u=alan&p=enc%3A6170702d746f6b656e"
	radio := "https://radio.example/stream"

	ask(handler, http.MethodPut, "/api/cast/targets/owntone/playback",
		`{"entries":[{"id":"1","url":"`+song+`"},{"id":"2","url":"`+radio+`"}],"autoplay":true}`)

	var sent struct {
		Entries  []struct{ ID, URL string }
		Autoplay bool
	}
	if err := json.Unmarshal([]byte(server.body), &sent); err != nil || len(sent.Entries) != 2 || !sent.Autoplay {
		t.Fatalf("the server got %s", server.body)
	}
	file, _ := url.Parse(sent.Entries[0].URL)
	query := file.Query()
	if !strings.HasPrefix(sent.Entries[0].URL, server.URL+"/dav/spaces/space$one%21file?OC-Credential=alan&") ||
		query.Get("OC-Algo") != "PBKDF2/10000-SHA512" || len(query.Get("OC-Signature")) != 64 || query.Get("p") != "" {
		t.Errorf("the song went out as %s", sent.Entries[0].URL)
	}
	if sent.Entries[1].URL != radio {
		t.Errorf("the station went out as %s", sent.Entries[1].URL)
	}
}

func TestAnotherPageCannotSignInOrReachCast(t *testing.T) {
	handler, _ := startShell(t)

	for _, got := range []*httptest.ResponseRecorder{
		ask(handler, http.MethodPut, "/api/standalone/session", `{}`, "Origin", "https://evil.example"),
		ask(handler, http.MethodGet, "/api/cast/targets", "", "Origin", "https://evil.example"),
	} {
		if got.Code != http.StatusForbidden {
			t.Errorf("got %d", got.Code)
		}
	}
}
