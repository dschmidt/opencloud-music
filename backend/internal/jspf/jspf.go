// Package jspf reads and writes playlists in JSPF, the JSON version of XSPF. It
// keeps the fields it does not know.
package jspf

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
)

// MaxTracks is how many entries a playlist can have. An entry takes far more
// memory than space in a file.
const MaxTracks = 10_000

// ErrTooLong is the error for a playlist with more than MaxTracks entries.
var ErrTooLong = errors.New("jspf: too many tracks")

// Playlist is the content of a file.
type Playlist struct {
	file, fields map[string]json.RawMessage
	Tracks       []Track
}

// Track is one entry of a playlist.
type Track struct {
	Location string
	Title    string
	Creator  string
	Album    string
	// Milliseconds is the duration.
	Milliseconds int
	// raw is the entry as it is in the file, unless it is a new one.
	raw json.RawMessage
}

type trackFields struct {
	Location     []string `json:"location,omitempty"`
	Title        string   `json:"title,omitempty"`
	Creator      string   `json:"creator,omitempty"`
	Album        string   `json:"album,omitempty"`
	Milliseconds int      `json:"duration,omitempty"`
}

// Parse reads a file.
func Parse(data []byte) (*Playlist, error) {
	p := &Playlist{}
	if err := json.Unmarshal(bytes.TrimPrefix(data, []byte("\ufeff")), &p.file); err != nil {
		return nil, fmt.Errorf("jspf: %w", err)
	}
	if err := json.Unmarshal(p.file["playlist"], &p.fields); err != nil || p.fields == nil {
		return nil, errors.New("jspf: the file has no playlist")
	}
	if raw := p.fields["track"]; raw != nil {
		return p, p.parseTracks(raw)
	}
	return p, nil
}

// parseTracks reads one entry after the other, so that a file with millions of
// them takes no memory.
func (p *Playlist) parseTracks(raw []byte) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	if start, err := decoder.Token(); err != nil || start != json.Delim('[') {
		return errors.New("jspf: track is no list")
	}
	for decoder.More() {
		if len(p.Tracks) == MaxTracks {
			return ErrTooLong
		}
		var track json.RawMessage
		if err := decoder.Decode(&track); err != nil {
			return fmt.Errorf("jspf: %w", err)
		}
		p.Tracks = append(p.Tracks, ParseTrack(track))
	}
	return nil
}

// ParseTrack reads a single entry. A field with an unexpected type stays empty.
func ParseTrack(raw []byte) Track {
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(raw, &fields)
	track := Track{raw: raw}
	var locations []string
	if json.Unmarshal(fields["location"], &locations) != nil {
		_ = json.Unmarshal(fields["location"], &track.Location)
	} else if len(locations) > 0 {
		track.Location = locations[0]
	}
	_ = json.Unmarshal(fields["title"], &track.Title)
	_ = json.Unmarshal(fields["creator"], &track.Creator)
	_ = json.Unmarshal(fields["album"], &track.Album)
	var duration float64
	_ = json.Unmarshal(fields["duration"], &duration)
	track.Milliseconds = int(max(duration, 0))
	return track
}

// Bytes returns the entry without the fields that Track does not have.
func (t Track) Bytes() []byte {
	fields := trackFields{Title: t.Title, Creator: t.Creator, Album: t.Album, Milliseconds: t.Milliseconds}
	if t.Location != "" {
		fields.Location = []string{t.Location}
	}
	return encode(fields, "")
}

// Bytes returns the content of the file.
func (p *Playlist) Bytes() []byte {
	tracks := make([]json.RawMessage, len(p.Tracks))
	for i, track := range p.Tracks {
		if tracks[i] = track.raw; tracks[i] == nil {
			tracks[i] = track.Bytes()
		}
	}
	p.set("track", tracks)
	if p.file == nil {
		p.file = map[string]json.RawMessage{}
	}
	p.file["playlist"] = encode(p.fields, "")
	return encode(p.file, "  ")
}

// Comment returns the description of the playlist.
func (p *Playlist) Comment() string {
	var comment string
	_ = json.Unmarshal(p.fields["annotation"], &comment)
	return comment
}

// SetComment changes the description. An empty one removes it.
func (p *Playlist) SetComment(comment string) {
	if comment == "" {
		delete(p.fields, "annotation")
		return
	}
	p.set("annotation", comment)
}

// Title returns the name of the playlist.
func (p *Playlist) Title() string {
	var title string
	_ = json.Unmarshal(p.fields["title"], &title)
	return title
}

// SetTitle changes the name of the playlist.
func (p *Playlist) SetTitle(title string) {
	p.set("title", title)
}

func (p *Playlist) set(field string, value any) {
	if p.fields == nil {
		p.fields = map[string]json.RawMessage{}
	}
	p.fields[field] = encode(value, "")
}

// encode writes what always has a JSON form.
func encode(value any, indent string) []byte {
	var b bytes.Buffer
	encoder := json.NewEncoder(&b)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", indent)
	_ = encoder.Encode(value)
	return b.Bytes()
}
