// Package m3u converts M3U playlists to JSPF.
package m3u

import (
	"errors"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/charmap"

	"github.com/dschmidt/opencloud-music/internal/jspf"
)

// ErrStream is the error for an HTTP live stream, which has the same format and
// file extension.
var ErrStream = errors.New("m3u: the file is a stream")

// Parse reads a playlist. It takes a file that is not valid UTF-8 for
// Windows-1252.
func Parse(data []byte) (*jspf.Playlist, error) {
	text := strings.TrimPrefix(string(data), "\ufeff")
	if !utf8.ValidString(text) {
		text, _ = charmap.Windows1252.NewDecoder().String(text)
	}
	p := &jspf.Playlist{}
	var track jspf.Track
	for line := range strings.Lines(text) {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "#EXT-X-") {
			return nil, ErrStream
		}
		if info, ok := strings.CutPrefix(line, "#EXTINF:"); ok {
			track = describe(info)
		}
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if len(p.Tracks) == jspf.MaxTracks {
			return nil, jspf.ErrTooLong
		}
		track.Location = line
		p.Tracks = append(p.Tracks, track)
		track = jspf.Track{}
	}
	return p, nil
}

// describe reads "<seconds> <attributes>,<artist> - <title>".
func describe(info string) jspf.Track {
	length, label, _ := strings.Cut(info, ",")
	length, _, _ = strings.Cut(strings.TrimSpace(length), " ")
	seconds, _ := strconv.ParseFloat(length, 64)
	track := jspf.Track{Title: strings.TrimSpace(label), Milliseconds: int(max(seconds, 0) * 1000)}
	if artist, title, ok := strings.Cut(track.Title, " - "); ok {
		track.Creator, track.Title = artist, title
	}
	return track
}
