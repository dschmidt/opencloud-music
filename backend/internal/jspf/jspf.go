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
	// Identifier is a URI.
	Identifier string
	Location   string
	Title      string
	// Info is a web page about the track.
	Info string
	// Image is the URI of a picture.
	Image string
	// raw is the entry as it is in the file.
	raw json.RawMessage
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
		p.Tracks = append(p.Tracks, parseTrack(track))
	}
	return nil
}

// parseTrack reads a single entry. A field with an unexpected type stays empty.
func parseTrack(raw json.RawMessage) Track {
	fields := fieldsOf(raw)
	track := Track{raw: raw, Identifier: first(fields["identifier"]), Location: first(fields["location"])}
	_ = json.Unmarshal(fields["title"], &track.Title)
	_ = json.Unmarshal(fields["info"], &track.Info)
	_ = json.Unmarshal(fields["image"], &track.Image)
	return track
}

// first returns the first value of a list. Some programs write a single value.
func first(raw json.RawMessage) string {
	var list []string
	var value string
	if json.Unmarshal(raw, &list) == nil && len(list) > 0 {
		return list[0]
	}
	_ = json.Unmarshal(raw, &value)
	return value
}

func fieldsOf(raw json.RawMessage) map[string]json.RawMessage {
	fields := map[string]json.RawMessage{}
	_ = json.Unmarshal(raw, &fields)
	return fields
}

// encode returns the entry with the fields that changed.
func (t Track) encode() json.RawMessage {
	before, fields := parseTrack(t.raw), fieldsOf(t.raw)
	changed := t.raw == nil
	set := func(field, old, value string, encoded any) {
		if old == value {
			return
		}
		changed = true
		delete(fields, field)
		if value != "" {
			fields[field] = encode(encoded, "")
		}
	}
	set("identifier", before.Identifier, t.Identifier, []string{t.Identifier})
	set("location", before.Location, t.Location, []string{t.Location})
	set("title", before.Title, t.Title, t.Title)
	set("info", before.Info, t.Info, t.Info)
	set("image", before.Image, t.Image, t.Image)
	if !changed {
		return t.raw
	}
	return encode(fields, "")
}

// Bytes returns the content of the file.
func (p *Playlist) Bytes() []byte {
	tracks := make([]json.RawMessage, len(p.Tracks))
	for i, track := range p.Tracks {
		tracks[i] = track.encode()
	}
	if p.file == nil {
		p.file, p.fields = map[string]json.RawMessage{}, map[string]json.RawMessage{}
	}
	p.fields["track"] = encode(tracks, "")
	p.file["playlist"] = encode(p.fields, "")
	return encode(p.file, "  ")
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
