package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

type playlistAnswer struct {
	Error    struct{ Code int }
	Playlist struct {
		opensubsonic.Playlist
		Entry []opensubsonic.Child
	}
	Playlists struct{ Playlist []opensubsonic.Playlist }
}

func (a playlistAnswer) titles() []string {
	return convertAll(a.Playlist.Entry, func(c opensubsonic.Child) string { return c.Title })
}

func (a playlistAnswer) ids() []string {
	return convertAll(a.Playlist.Entry, func(c opensubsonic.Child) string { return c.Id })
}

func call(t *testing.T, handler http.Handler, endpoint string, params url.Values) playlistAnswer {
	t.Helper()
	query := "/rest/" + endpoint + "?f=json&u=alan&p=token&" + params.Encode()
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, query, nil))
	var got struct {
		Response playlistAnswer `json:"subsonic-response"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("%s: %v", rec.Body.String(), err)
	}
	return got.Response
}

func TestGetPlaylists(t *testing.T) {
	stream := list(personal+"!4", "/stream.m3u8", "#EXTM3U", "#EXT-X-VERSION:3", "x.ts")
	legacy := list(personal+"!3", "/a.m3u", "x.mp3")
	shared := list("s$other!2", "/shared.m3u8", "#EXTINF:3,X", "x.mp3")
	shared.share, shared.readonly = "/", true
	cloud := newFakeCloud(t, song(personal+"!1", "/x.mp3", "X"), shared, legacy, stream,
		list(personal+"!6", "/broken.jspf", "{"),
		list(project+"!5", "/.apps/music/playlists/Band.jspf",
			`{"playlist":{"annotation":"Ours","track":[{"title":"X","duration":3000},{"title":"Y"}]}}`))

	type row struct {
		name, owner, comment string
		songs, seconds       int
		readonly             bool
	}
	var got []row
	for _, p := range call(t, cloud.handler(), "getPlaylists", nil).Playlists.Playlist {
		r := row{name: p.Name, songs: p.SongCount, seconds: p.Duration, readonly: *p.Readonly}
		if p.Owner != nil {
			r.owner = *p.Owner
		}
		if p.Comment != nil {
			r.comment = *p.Comment
		}
		got = append(got, r)
	}
	want := []row{{"a", "", "", 1, 0, true}, {"Band", "alan", "Ours", 2, 3, false}, {"shared", "", "", 1, 3, true}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	if code := call(t, cloud.handler(), "getPlaylists", url.Values{"username": {"grace"}}).Error.Code; code != 50 {
		t.Errorf("playlists of someone else: got error %d", code)
	}
}

func TestGetPlaylist(t *testing.T) {
	inShare := song("s$other!s", "/Outer/Share/Music/one.mp3", "Shared One")
	inShare.share = "/Outer/Share"
	shared := list("s$other!l", "/Outer/Share/Lists/shared.m3u8", "../Music/one.mp3")
	shared.share = "/Outer/Share"
	cloud := newFakeCloud(t, inShare, shared,
		song(personal+"!1", "/Music/one.mp3", "One"),
		song(personal+"!2", "/Music/two #1.mp3", "Two"),
		song(project+"!3", "/three.mp3", "Three"),
		list(personal+"!l", "/Lists/l.m3u8",
			"../Music/one.mp3",
			`..\Music\two #1.mp3`,
			"https://other.example.com/dav/spaces/s$project%213",
			"#EXTINF:9,Band - Gone", "../Music/gone.mp3",
			"../three.mp3",
			"../../Music/one.mp3",
			"/Music/one.mp3",
			"l.m3u8"))

	got := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {personal + "!l"}})
	if want := []string{"One", "Two", "Three", "Gone", "three", "one", "one", "l"}; !reflect.DeepEqual(got.titles(), want) {
		t.Errorf("got %v, want %v", got.titles(), want)
	}
	if got.Playlist.Duration != 3*5+9 || got.Playlist.SongCount != 8 {
		t.Errorf("got %d songs with %d seconds", got.Playlist.SongCount, got.Playlist.Duration)
	}
	if gone := got.Playlist.Entry[3]; !strings.HasPrefix(gone.Id, missingIDPrefix) || *gone.Artist != "Band" {
		t.Errorf("got %+v", gone)
	}
	if got := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {"s$other!l"}}).titles(); !reflect.DeepEqual(got, []string{"Shared One"}) {
		t.Errorf("in a share: got %v", got)
	}
	for _, id := range []string{"nonsense", personal + "!gone", personal + "!1"} {
		if code := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {id}}).Error.Code; code != 70 {
			t.Errorf("%s: got error %d", id, code)
		}
	}
}

func TestManyPlaylists(t *testing.T) {
	var files []*fakeFile
	for i := range 2*freshPage + 1 {
		files = append(files, list(fmt.Sprintf("%s!%d", personal, i), fmt.Sprintf("/%d.m3u8", i)))
	}
	seen := map[string]bool{}
	for _, p := range call(t, newFakeCloud(t, files...).handler(), "getPlaylists", nil).Playlists.Playlist {
		seen[p.Id] = true
	}
	if len(seen) != len(files) {
		t.Errorf("got %d playlists, want %d", len(seen), len(files))
	}
}
