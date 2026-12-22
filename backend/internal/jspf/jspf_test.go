package jspf

import (
	"bytes"
	"encoding/json"
	"errors"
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
	if one.Title != "One" || two.Title != "" || two.Location != "x.mp3" {
		t.Errorf("got %+v and %+v", one, two)
	}
}

func TestChange(t *testing.T) {
	p, err := Parse([]byte(`{"playlist":{"track":[{"title":"One","info":"x","image":"y","location":["a","b"]},{"title":"Two"}]}}`))
	if err != nil {
		t.Fatal(err)
	}
	p.Tracks[0].Title, p.Tracks[0].Info = "A & B", ""
	p.Tracks[1].Location = "c"
	p.Tracks = append(p.Tracks, Track{Identifier: "urn:x", Title: "Three"})
	var got bytes.Buffer
	_ = json.Compact(&got, p.Bytes())
	want := `{"playlist":{"track":[{"image":"y","location":["a","b"],"title":"A & B"},{"location":["c"],"title":"Two"},{"identifier":["urn:x"],"title":"Three"}]}}`
	if got.String() != want {
		t.Errorf("got %s", got.String())
	}
}

func TestTooLong(t *testing.T) {
	p := &Playlist{Tracks: make([]Track, MaxTracks+1)}
	if _, err := Parse(p.Bytes()); !errors.Is(err, ErrTooLong) {
		t.Errorf("got %v", err)
	}
}

func TestInvalid(t *testing.T) {
	for _, text := range []string{"", "null", "[]", "{}", `{"playlist":null}`, `{"playlist":{"track":{}}}`} {
		if _, err := Parse([]byte(text)); err == nil {
			t.Errorf("%q: no error", text)
		}
	}
}
