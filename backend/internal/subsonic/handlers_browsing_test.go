package subsonic

import (
	"reflect"
	"testing"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
)

func TestAlbumTracks(t *testing.T) {
	song := func(name, title string, track *int32, bitrate int64) libregraph.SearchHit {
		return libregraph.SearchHit{Resource: &libregraph.DriveItem{
			Name:  ptr(name),
			Audio: &libregraph.Audio{Title: ptr(title), Track: track, Bitrate: ptr(bitrate)},
		}}
	}
	hits := []libregraph.SearchHit{
		song("z.mp3", "Z", nil, 128),
		song("2.mp3", "Two", ptr(int32(2)), 128),
		song("2.flac", "Two", ptr(int32(2)), 900),
		song("1b.mp3", "Other One", ptr(int32(1)), 128),
		song("1a.mp3", "One", ptr(int32(1)), 128),
		song("a.mp3", "A", nil, 128),
		{Resource: &libregraph.DriveItem{Name: ptr("untagged.mp3")}},
	}

	var got []string
	for _, item := range albumTracks(hits) {
		got = append(got, item.GetName())
	}
	if want := []string{"1a.mp3", "1b.mp3", "2.flac", "a.mp3", "untagged.mp3", "z.mp3"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}
