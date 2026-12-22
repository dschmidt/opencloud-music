package server

import (
	"bytes"
	"encoding/json"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/jspf"
)

const listID = personal + "!l"

// jspfOf is the content of a playlist, with one track per line.
func jspfOf(fields string, tracks ...string) string {
	var b bytes.Buffer
	_ = json.Indent(&b, []byte(`{"playlist":{`+fields+`"track":[`+strings.Join(tracks, ",")+`]}}`), "", "  ")
	return b.String() + "\n"
}

// link is the entry that we write for a song.
func link(space, item, title string) string {
	return `{"location":["https://cloud.example.com/dav/spaces/` + space + "%21" + item + `"],"title":"` + title +
		`","creator":"Artist","album":"Album","duration":5000}`
}

const radio = `{"location":["http://radio.example.com/"],"title":"Radio","trackNum":7}`

func library(files ...*fakeFile) []*fakeFile {
	return append(files,
		song(personal+"!1", "/Music/one.mp3", "One"),
		song(personal+"!2", "/Music/two.mp3", "Two"),
		song(project+"!3", "/three.mp3", "Three"))
}

func TestCreatePlaylist(t *testing.T) {
	cloud := newFakeCloud(t, library()...)
	one, two, three := link(personal, "1", "One"), link(personal, "2", "Two"), link(project, "3", "Three")
	for _, tc := range []struct {
		params     url.Values
		name, path string
		content    string
	}{
		{url.Values{"name": {"A/B"}, "songId": {personal + "!2", project + "!3", personal + "!2"}},
			"A/B", personal + "/.apps/music/playlists/A_B.jspf", jspfOf(`"title":"A/B",`, two, three, two)},
		{url.Values{"name": {"A/B"}}, "A/B", personal + "/.apps/music/playlists/A_B (2).jspf", jspfOf(`"title":"A/B",`)},
		{url.Values{"name": {"Band"}, "musicFolderId": {project + "!folder"}, "songId": {personal + "!1"}},
			"Band", project + "/.apps/music/playlists/Band.jspf", jspfOf(`"title":"Band",`, one)},
		{url.Values{"name": {"All"}, "musicFolderId": {allSpaces}}, "All", personal + "/.apps/music/playlists/All.jspf", jspfOf(`"title":"All",`)},
	} {
		got := call(t, cloud.handler(), "createPlaylist", tc.params)
		if got.Playlist.Name != tc.name || !slices.Equal(got.ids(), tc.params["songId"]) || *got.Playlist.Owner != "alan" {
			t.Errorf("%v: got %+v", tc.params, got.Playlist)
			continue
		}
		file := cloud.byID(got.Playlist.Id)
		space, _, _ := strings.Cut(file.id, "!")
		if space+file.path != tc.path || file.content != tc.content {
			t.Errorf("%v: got %s with %s", tc.params, space+file.path, file.content)
		}
	}
	for code, params := range map[int]url.Values{10: {"name": {" "}}, 70: {"name": {"x"}, "songId": {"unknown"}}} {
		if got := call(t, cloud.handler(), "createPlaylist", params).Error.Code; got != code {
			t.Errorf("%v: got error %d, want %d", params, got, code)
		}
	}
}

func TestReplaceSongs(t *testing.T) {
	one := strings.Replace(link(personal, "1", "Old title"), "{", `{"trackNum":1,`, 1)
	cloud := newFakeCloud(t, library(list(listID, "/l.jspf", jspfOf(`"info":"x",`, one, radio)))...)
	songs := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {listID}}).ids()
	songs = []string{songs[1], songs[1], personal + "!2", songs[0]}

	got := call(t, cloud.handler(), "createPlaylist", url.Values{"playlistId": {listID}, "songId": songs})
	if !slices.Equal(got.ids(), songs) {
		t.Errorf("got %v, want %v", got.ids(), songs)
	}
	want := jspfOf(`"info":"x",`, radio, radio, link(personal, "2", "Two"), one)
	if got := cloud.contentOf(listID); got != want {
		t.Errorf("got %s, want %s", got, want)
	}
	if call(t, cloud.handler(), "createPlaylist", url.Values{"playlistId": {listID}}); cloud.contentOf(listID) != want {
		t.Errorf("without songs: got %s", cloud.contentOf(listID))
	}
}

func TestCopyM3U(t *testing.T) {
	cloud := newFakeCloud(t, library(list(listID, "/l.m3u8", "Music/one.mp3", "#EXTINF:9,Band - Gone", "gone.mp3"))...)
	songs := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {listID}}).ids()
	got := call(t, cloud.handler(), "createPlaylist", url.Values{"name": {"Copy"}, "songId": songs})
	if titles := got.titles(); !slices.Equal(titles, []string{"One", "Gone"}) || got.Playlist.Duration != 14 {
		t.Errorf("got %v with %d seconds", titles, got.Playlist.Duration)
	}
}

func TestUpdatePlaylist(t *testing.T) {
	one, two := link(personal, "1", "One"), link(personal, "2", "Two")
	content := jspfOf(`"title":"l",`, one, radio, two)
	for name, tc := range map[string]struct {
		params     url.Values
		path, want string
		writes     int
	}{
		"nothing": {url.Values{"public": {"true"}, "name": {"l"}, "comment": {""}}, "/l.jspf", content, 0},
		"remove and add": {url.Values{"songIndexToRemove": {"0", "1", "9", "-1"}, "songIdToAdd": {personal + "!1"}},
			"/l.jspf", jspfOf(`"title":"l",`, two, one), 1},
		"rename":     {url.Values{"name": {"new one"}}, "/new one.jspf", jspfOf(`"title":"new one",`, one, radio, two), 1},
		"taken name": {url.Values{"name": {"taken"}}, "/taken (2).jspf", jspfOf(`"title":"taken",`, one, radio, two), 1},
		"comment":    {url.Values{"comment": {"c"}}, "/l.jspf", jspfOf(`"annotation":"c","title":"l",`, one, radio, two), 1},
	} {
		cloud := newFakeCloud(t, library(
			&fakeFile{id: listID, path: "/l.jspf", content: content}, list(personal+"!t", "/taken.jspf"))...)
		tc.params.Set("playlistId", listID)
		if code := call(t, cloud.handler(), "updatePlaylist", tc.params).Error.Code; code != 0 {
			t.Errorf("%s: got error %d", name, code)
		}
		if file := cloud.byID(listID); file.path != tc.path || file.content != tc.want || cloud.writes != tc.writes {
			t.Errorf("%s: got %s with %s after %d writes", name, file.path, file.content, cloud.writes)
		}
	}
}

func TestUnindexedPlaylist(t *testing.T) {
	cloud := newFakeCloud(t, library(list(listID, "/l.jspf", jspfOf("")))...)
	cloud.unindexed = []string{listID}
	call(t, cloud.handler(), "updatePlaylist", url.Values{"playlistId": {listID}, "songIdToAdd": {personal + "!1"}})
	if got := call(t, cloud.handler(), "getPlaylist", url.Values{"id": {listID}}).titles(); !slices.Equal(got, []string{"One"}) {
		t.Errorf("got %v", got)
	}
}

func TestUpdateConflict(t *testing.T) {
	one, two := link(personal, "1", "One"), link(personal, "2", "Two")
	cloud := newFakeCloud(t, library(list(listID, "/l.jspf", jspfOf("", one, radio)))...)
	file := cloud.byID(listID)
	conflicts := 1
	cloud.beforeWrite = func() {
		if conflicts > 0 {
			conflicts--
			file.version++
			file.content = jspfOf("", two, one, radio)
		}
	}
	params := url.Values{"playlistId": {listID}, "songIndexToRemove": {"1"}}
	call(t, cloud.handler(), "updatePlaylist", params)
	if got := cloud.contentOf(listID); got != jspfOf("", two, one) {
		t.Errorf("got %s", got)
	}
	conflicts = 9
	if got := call(t, cloud.handler(), "updatePlaylist", params); got.Playlist.Id != "" || conflicts != 9-writeAttempts {
		t.Errorf("%d conflicts left", conflicts)
	}
}

func TestReadonlyPlaylist(t *testing.T) {
	shared := list(listID, "/l.jspf", jspfOf("", radio))
	shared.readonly = true
	cloud := newFakeCloud(t, library(shared, list(personal+"!m", "/old.m3u8", "Music/one.mp3"))...)
	for _, id := range []string{listID, personal + "!m"} {
		before := cloud.contentOf(id)
		for endpoint, params := range map[string]url.Values{
			"createPlaylist": {"playlistId": {id}, "songId": {personal + "!2"}},
			"updatePlaylist": {"playlistId": {id}, "songIndexToRemove": {"0"}},
			"deletePlaylist": {"id": {id}},
		} {
			if code := call(t, cloud.handler(), endpoint, params).Error.Code; code != 50 || cloud.contentOf(id) != before {
				t.Errorf("%s %s: got error %d", endpoint, id, code)
			}
		}
	}
}

func TestHugePlaylists(t *testing.T) {
	film := list(personal+"!film", "/film.jspf")
	film.size = 4 << 30
	full := jspfOf("", slices.Repeat([]string{"{}"}, jspf.MaxTracks)...)
	long := jspfOf("", slices.Repeat([]string{"{}"}, jspf.MaxTracks+1)...)
	cloud := newFakeCloud(t, library(film, list(listID, "/full.jspf", full), list(personal+"!long", "/long.jspf", long))...)

	got := call(t, cloud.handler(), "getPlaylists", nil).Playlists.Playlist
	if len(got) != 1 || got[0].Id != listID {
		t.Errorf("got %d playlists", len(got))
	}
	for _, id := range []string{film.id, personal + "!long"} {
		if call(t, cloud.handler(), "getPlaylist", url.Values{"id": {id}}).Playlist.Id != "" {
			t.Errorf("%s: opened", id)
		}
	}
	call(t, cloud.handler(), "updatePlaylist", url.Values{"playlistId": {listID}, "songIdToAdd": {personal + "!1"}})
	if cloud.writes != 0 {
		t.Error("filled a playlist until it cannot be opened")
	}
}

func TestDeletePlaylist(t *testing.T) {
	cloud := newFakeCloud(t, library(list(listID, "/l.jspf", jspfOf("")))...)
	if code := call(t, cloud.handler(), "deletePlaylist", url.Values{"id": {personal + "!1"}}).Error.Code; code != 70 {
		t.Errorf("a song: got error %d", code)
	}
	call(t, cloud.handler(), "deletePlaylist", url.Values{"id": {listID}})
	if cloud.byID(listID) != nil || cloud.byID(personal+"!1") == nil {
		t.Error("deleted the wrong file")
	}
}
