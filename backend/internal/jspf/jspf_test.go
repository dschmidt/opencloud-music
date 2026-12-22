package jspf

import (
	"reflect"
	"testing"
)

const foreign = `{
  "other": 12345678901234567890,
  "playlist": {
    "annotation": "Mine",
    "extension": {
      "https://example.com": [
        1.50
      ]
    },
    "track": [
      {
        "identifier": [
          "https://example.com/<1>"
        ],
        "title": "One"
      },
      {
        "location": "x.mp3",
        "title": 7,
        "creator": "B",
        "duration": 1500.5
      }
    ]
  }
}
`

func TestForeignFile(t *testing.T) {
	p, err := Parse([]byte("\ufeff" + foreign))
	if err != nil {
		t.Fatal(err)
	}
	if got := string(p.Bytes()); got != foreign {
		t.Errorf("got %s", got)
	}
	one, two := p.Tracks[0], p.Tracks[1]
	if one.Title != "One" || two.Title != "" || two.Creator != "B" || two.Location != "x.mp3" || two.Milliseconds != 1500 || p.Comment() != "Mine" {
		t.Errorf("got %+v and %+v", one, two)
	}
}

func TestNewPlaylist(t *testing.T) {
	p := &Playlist{}
	p.SetTitle("A & B")
	p.SetComment("gone")
	p.SetComment("")
	track := Track{Location: "https://example.com/1", Title: "One", Creator: "A", Album: "X", Milliseconds: 5000}
	p.Tracks = []Track{track}
	again, err := Parse(p.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	again.Tracks[0].raw = nil
	if !reflect.DeepEqual(again.Tracks, p.Tracks) || again.Title() != "A & B" || len(again.fields) != 2 {
		t.Errorf("got %s", p.Bytes())
	}
}

func TestInvalid(t *testing.T) {
	for _, text := range []string{"", "null", "[]", "{}", `{"playlist":null}`, `{"playlist":{"track":{}}}`} {
		if _, err := Parse([]byte(text)); err == nil {
			t.Errorf("%q: no error", text)
		}
	}
}
