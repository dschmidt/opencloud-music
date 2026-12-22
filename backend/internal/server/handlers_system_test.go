package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

func TestErrors(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		_, password, _ := r.BasicAuth()
		status, _ := strconv.Atoi(password)
		w.WriteHeader(status)
	})

	for _, endpoint := range []string{
		"getUser?username=alan", "tokenInfo", "getArtists", "getArtist?id=" + artistID("A"), "getAlbum?id=" + albumID("A", "B"),
		"getGenres", "getAlbumList2?type=random", "getRandomSongs", "getSongsByGenre?genre=G", "search3?query=x",
		"getSong?id=a!b", "stream?id=a!b", "download?id=a!b", "getCoverArt?id=a!b", "getCoverArt?id=" + artistID("A"),
	} {
		for credentials, code := range map[string]int{
			"":              opensubsonic.ErrMissingParam,
			"&u=alan&p=401": opensubsonic.ErrBadCredentials,
			"&u=alan&p=502": opensubsonic.ErrGeneric,
		} {
			endpoint, params, _ := strings.Cut(endpoint, "?")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/"+endpoint+"?f=json&"+params+credentials, nil))
			if want := fmt.Sprintf(`"code":%d,`, code); !strings.Contains(rec.Body.String(), want) {
				t.Errorf("%s with %q: got %s, want %s", endpoint, credentials, rec.Body.String(), want)
			}
		}
	}
}

func TestPingChecksTheCredentials(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		switch _, password, _ := r.BasicAuth(); password {
		case "right":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"displayName":"Alan","onPremisesSamAccountName":"alan"}`))
		case "down":
			w.WriteHeader(http.StatusBadGateway)
		default:
			w.WriteHeader(http.StatusUnauthorized)
		}
	})

	for name, tc := range map[string]struct {
		query, status string
		code          int
	}{
		"right app token":     {"&u=alan&p=right", "ok", 0},
		"wrong app token":     {"&u=alan&p=wrong", "failed", opensubsonic.ErrBadCredentials},
		"OpenCloud is down":   {"&u=alan&p=down", "failed", opensubsonic.ErrGeneric},
		"without credentials": {"", "ok", 0},
	} {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/ping?f=json"+tc.query, nil))

			var got struct {
				Response struct {
					Status string
					Error  struct{ Code int }
				} `json:"subsonic-response"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			if got.Response.Status != tc.status || got.Response.Error.Code != tc.code {
				t.Fatalf("got %s", rec.Body.String())
			}
		})
	}
}

func TestPaths(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"onPremisesSamAccountName":"alan","value":[]}`))
	})
	for _, prefix := range []string{"/rest/", "/api/music/rest/"} {
		for _, endpoint := range []string{"tokenInfo", "tokenInfo.view", "search3", "search3.view"} {
			for _, method := range []string{http.MethodGet, http.MethodPost} {
				rec := httptest.NewRecorder()
				router.ServeHTTP(rec, httptest.NewRequest(method, prefix+endpoint+"?f=json&u=alan&p=token", nil))
				if !strings.Contains(rec.Body.String(), `"status":"ok"`) {
					t.Errorf("%s %s: got %s", method, prefix+endpoint, rec.Body.String())
				}
			}
		}
	}
}

func TestAdminRole(t *testing.T) {
	for roles, want := range map[string]bool{
		`[{"appRoleId":"user-role"},{"appRoleId":"admin-role"}]`: true,
		`[{"appRoleId":"user-role"}]`:                            false,
		`[]`:                                                     false,
	} {
		router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("$expand") == "appRoleAssignments" {
				_, _ = fmt.Fprintf(w, `{"onPremisesSamAccountName":"alan","appRoleAssignments":%s}`, roles)
			}
		})
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getUser?f=json&username=alan&u=alan&p=token", nil))
		if !strings.Contains(rec.Body.String(), fmt.Sprintf(`"adminRole":%t`, want)) {
			t.Errorf("%s: got %s", roles, rec.Body.String())
		}
	}
}
