package subsonic

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/opencloud-eu/opencloud-music/internal/auth"
	"github.com/opencloud-eu/opencloud-music/internal/graph"
)

func TestAlbumCoverComesFromTheFirstTrack(t *testing.T) {
	var sortedBy []string
	opencloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				SortProperties []struct{ Name string }
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		for _, p := range body.Requests[0].SortProperties {
			sortedBy = append(sortedBy, p.Name)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[{"resource":{"id":"first"}}]}]}]}`))
	}))
	defer opencloud.Close()

	g, err := graph.New(opencloud.URL, false)
	if err != nil {
		t.Fatal(err)
	}
	ctx := auth.WithCredentials(context.Background(), auth.Credentials{Username: "alan", Password: "token"})

	item, err := NewServer(log.NopLogger(), g, nil).resolveCoverSource(ctx, albumID("Artist", "Album"))
	if err != nil {
		t.Fatal(err)
	}
	if item == nil || deref(item.Id) != "first" {
		t.Fatalf("cover source = %v, want the first hit", item)
	}
	if want := []string{"audio.disc", "audio.track"}; !reflect.DeepEqual(sortedBy, want) {
		t.Fatalf("sorted by %v, want %v", sortedBy, want)
	}
}
