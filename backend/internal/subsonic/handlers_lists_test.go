package subsonic

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/graph"
)

func searchRouter(t *testing.T) http.Handler {
	t.Helper()

	type aggregation struct {
		Size            int
		SubAggregations []aggregation `json:"@libre.graph.subAggregations"`
	}
	opencloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				From, Size   int
				Aggregations []aggregation
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		w.Header().Set("Content-Type", "application/json")
		if len(req.Aggregations) > 0 {
			if req.Aggregations[0].Size < 1 || req.Aggregations[0].SubAggregations[0].Size < 1 {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
				{"key":"A","count":2,"@libre.graph.subAggregations":[{"field":"audio.album","buckets":[{"key":"A1","count":1},{"key":"A2","count":1}]}]},
				{"key":"B","count":1,"@libre.graph.subAggregations":[{"field":"audio.album","buckets":[{"key":"B1","count":1}]}]}]}]}]}]}`))
			return
		}
		hits := []string{`{"resource":{"id":"1","name":"S1.mp3"}}`, `{"resource":{"id":"2","name":"S2.mp3"}}`, `{"resource":{"id":"3","name":"S3.mp3"}}`}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[` + strings.Join(page(hits, req.From, req.Size), ",") + `]}]}]}`))
	}))
	t.Cleanup(opencloud.Close)

	g, err := graph.New(opencloud.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	router.Use(auth.Middleware)
	Mount(router, NewServer(log.NopLogger(), g, nil))
	return router
}

type searchResult struct{ Artists, Albums, Songs []string }

func search3(t *testing.T, router http.Handler, params string) searchResult {
	t.Helper()

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/search3?f=json&u=alan&p=token&query=x"+params, nil))

	type named struct{ Name, ID string }
	var got struct {
		Response struct {
			Status string
			Result struct{ Artist, Album, Song []named } `json:"searchResult3"`
		} `json:"subsonic-response"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Response.Status != "ok" {
		t.Fatalf("got %s", rec.Body.String())
	}
	var res searchResult
	for _, a := range got.Response.Result.Artist {
		res.Artists = append(res.Artists, a.Name)
	}
	for _, a := range got.Response.Result.Album {
		res.Albums = append(res.Albums, a.Name)
	}
	for _, s := range got.Response.Result.Song {
		res.Songs = append(res.Songs, s.ID)
	}
	return res
}

func TestSearch3Offsets(t *testing.T) {
	router := searchRouter(t)
	for params, want := range map[string]searchResult{
		"": {[]string{"A", "B"}, []string{"A1", "A2", "B1"}, []string{"1", "2", "3"}},
		"&artistCount=1&albumCount=2&songCount=2":                                             {[]string{"A"}, []string{"A1", "A2"}, []string{"1", "2"}},
		"&artistCount=1&artistOffset=1&albumCount=2&albumOffset=2&songCount=2&songOffset=2":   {[]string{"B"}, []string{"B1"}, []string{"3"}},
		"&artistCount=1&artistOffset=9&albumCount=2&albumOffset=9&songCount=2&songOffset=999": {},
	} {
		if got := search3(t, router, params); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", params, got, want)
		}
	}
}

func TestSearch3ZeroCounts(t *testing.T) {
	router := searchRouter(t)
	for params, want := range map[string]searchResult{
		"&artistCount=0&albumCount=0": {Songs: []string{"1", "2", "3"}},
		"&artistCount=0&songCount=0":  {Albums: []string{"A1", "A2", "B1"}},
		"&albumCount=0&songCount=0":   {Artists: []string{"A", "B"}},
	} {
		if got := search3(t, router, params); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", params, got, want)
		}
	}
}
