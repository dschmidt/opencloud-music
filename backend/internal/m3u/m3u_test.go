package m3u

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/jspf"
)

func TestParse(t *testing.T) {
	for name, tc := range map[string]struct {
		text string
		want []jspf.Track
	}{
		"VLC": {"#EXTM3U\n#EXTINF:215,Queen - Innuendo\n#EXTVLCOPT:network-caching=1000\n../Queen/01%20Innuendo.mp3\n" +
			"#EXTINF:-1,Radio\nhttp://radio.example.com/live\n", []jspf.Track{
			{Location: "../Queen/01%20Innuendo.mp3", Creator: "Queen", Title: "Innuendo", Milliseconds: 215000},
			{Location: "http://radio.example.com/live", Title: "Radio"},
		}},
		"foobar2000": {"\ufeff#EXTM3U\r\n#EXTINF:215,Queen - Innuendo\r\nD:\\Music\\01 Innuendo.mp3\r\n..\\b.flac\r\n", []jspf.Track{
			{Location: `D:\Music\01 Innuendo.mp3`, Creator: "Queen", Title: "Innuendo", Milliseconds: 215000},
			{Location: `..\b.flac`},
		}},
		"attributes and fractions": {"#EXTINF:12.5 logo=\"x\",T\nx.mp3", []jspf.Track{{Location: "x.mp3", Title: "T", Milliseconds: 12500}}},
		"Windows-1252":             {"Bj\xf6rk.mp3\n", []jspf.Track{{Location: "Björk.mp3"}}},
		"empty":                    {"", nil},
	} {
		if got, err := Parse([]byte(tc.text)); err != nil || !reflect.DeepEqual(got.Tracks, tc.want) {
			t.Errorf("%s: got %+v, %v", name, got, err)
		}
	}
	if _, err := Parse([]byte("#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:9,\nsegment.ts\n")); !errors.Is(err, ErrStream) {
		t.Errorf("stream: got %v", err)
	}
	if _, err := Parse([]byte(strings.Repeat("x\n", jspf.MaxTracks+1))); !errors.Is(err, jspf.ErrTooLong) {
		t.Errorf("too long: got %v", err)
	}
}
