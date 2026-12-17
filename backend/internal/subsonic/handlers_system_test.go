package subsonic

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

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
	router.Use(auth.Middleware)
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
