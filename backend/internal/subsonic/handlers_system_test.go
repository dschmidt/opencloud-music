package subsonic

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/stream"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

func TestErrors(t *testing.T) {
	opencloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, password, _ := r.BasicAuth()
		status, _ := strconv.Atoi(password)
		w.WriteHeader(status)
	}))
	defer opencloud.Close()

	g, err := graph.New(opencloud.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	Mount(router, NewServer(log.NopLogger(), g, stream.New(opencloud.URL, false)))

	for _, endpoint := range []string{
		"getUser?username=alan", "tokenInfo", "getArtists", "getArtist?id=" + artistID("A"), "getAlbum?id=" + albumID("A", "B"),
		"getGenres", "getAlbumList2?type=random", "getRandomSongs", "getSongsByGenre?genre=G", "search3?query=x",
		"getSong?id=a!b", "stream?id=a!b", "download?id=a!b", "getCoverArt?id=a!b", "getCoverArt?id=" + artistID("A"),
	} {
		for credentials, code := range map[string]int{
			"":              proto.ErrMissingParam,
			"&u=alan&p=401": proto.ErrBadCredentials,
			"&u=alan&p=502": proto.ErrGeneric,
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
	opencloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch _, password, _ := r.BasicAuth(); password {
		case "right":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"displayName":"Alan","onPremisesSamAccountName":"alan"}`))
		case "down":
			w.WriteHeader(http.StatusBadGateway)
		default:
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer opencloud.Close()

	g, err := graph.New(opencloud.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	Mount(router, NewServer(log.NopLogger(), g, nil))

	for name, tc := range map[string]struct {
		query, status string
		code          int
	}{
		"right app token":     {"&u=alan&p=right", "ok", 0},
		"wrong app token":     {"&u=alan&p=wrong", "failed", proto.ErrBadCredentials},
		"OpenCloud is down":   {"&u=alan&p=down", "failed", proto.ErrGeneric},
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
