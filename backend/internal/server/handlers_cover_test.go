package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
)

func TestAlbumCoverComesFromTheFirstTrack(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			_, _ = w.Write([]byte(r.URL.Path))
			return
		}
		var body struct {
			Requests []struct {
				AggregationFilters []string
				SortProperties     []struct{ Name string }
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		if want := []struct{ Name string }{{"audio.disc"}, {"audio.track"}}; !reflect.DeepEqual(req.SortProperties, want) {
			t.Errorf("sorted by %v, want %v", req.SortProperties, want)
		}
		want := []string{opencloud.Exactly("audio.artist", "Artist"), opencloud.Exactly("audio.album", "Album")}
		if !reflect.DeepEqual(req.AggregationFilters, want) {
			t.Errorf("filtered by %v, want %v", req.AggregationFilters, want)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[{"resource":{"id":"space!first"}}]}]}]}`))
	})

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getCoverArt?u=alan&p=token&id="+albumID("Artist", "Album"), nil))
	if got := rec.Body.String(); got != "/dav/spaces/space!first" {
		t.Fatalf("got %q, want the cover of the first song", got)
	}
}
