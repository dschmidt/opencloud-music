package server

import (
	"cmp"
	"context"
	"errors"
	"net/url"
	"slices"
	"strings"

	"github.com/dschmidt/opencloud-music/internal/jspf"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
)

// radioFolder and radioFile are where a user has the radio stations.
var radioFolder = []string{".apps", "music", "radio"}

const radioFile = "stations.jspf"

// writeAttempts is how often a change is applied to a file that others change at
// the same time.
const writeAttempts = 3

// stationID is the stream for a station that someone wrote into the file without
// an identifier.
func stationID(station jspf.Track) string {
	return cmp.Or(station.Identifier, station.Location)
}

func stationIndex(stations []jspf.Track, id string) int {
	return slices.IndexFunc(stations, func(t jspf.Track) bool { return stationID(t) == id })
}

// isWebURL keeps links like javascript: out, because players open what they get.
func isWebURL(address string) bool {
	parsed, err := url.Parse(address)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != ""
}

// stations reads the radio stations of the user from a space. Without a file it
// returns an empty list and no ETag.
func (s *Server) stations(ctx context.Context, space string) (list *jspf.Playlist, etag string, err error) {
	content, etag, err := s.opencloud.ReadFile(ctx, space, append(radioFolder, radioFile)...)
	if errors.Is(err, opencloud.ErrNotFound) {
		return &jspf.Playlist{}, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	list, err = jspf.Parse(content)
	return list, etag, err
}

// changeStations applies a change to the radio stations. If the file changed in
// the meantime, it starts over with the new content.
func (s *Server) changeStations(ctx context.Context, change func(space opencloud.Space, stations []jspf.Track) ([]jspf.Track, error)) error {
	space, err := s.personalSpace(ctx)
	if err != nil {
		return err
	}
	for attempt := 1; ; attempt++ {
		list, etag, err := s.stations(ctx, space.ID)
		if err != nil {
			return err
		}
		if list.Tracks, err = change(space, list.Tracks); err != nil {
			return err
		}
		if len(list.Tracks) > jspf.MaxTracks {
			return jspf.ErrTooLong
		}
		if etag == "" {
			err = s.createStations(ctx, space.ID, list.Bytes())
		} else {
			err = s.opencloud.ReplaceFile(ctx, etag, list.Bytes(), space.ID, append(radioFolder, radioFile)...)
		}
		if !errors.Is(err, opencloud.ErrConflict) || attempt == writeAttempts {
			return err
		}
	}
}

func (s *Server) createStations(ctx context.Context, space string, content []byte) error {
	_, err := s.opencloud.CreateFile(ctx, space, radioFolder, radioFile, content)
	if !errors.Is(err, opencloud.ErrNotFound) {
		return err
	}
	if err := s.opencloud.CreateFolder(ctx, space, radioFolder); err != nil {
		return err
	}
	_, err = s.opencloud.CreateFile(ctx, space, radioFolder, radioFile, content)
	return err
}

func (s *Server) personalSpace(ctx context.Context) (opencloud.Space, error) {
	spaces, err := s.opencloud.Spaces(ctx)
	if err != nil {
		return opencloud.Space{}, err
	}
	i := slices.IndexFunc(spaces, func(space opencloud.Space) bool { return space.DriveType == "personal" })
	if i < 0 {
		return opencloud.Space{}, opencloud.ErrNotFound
	}
	return spaces[i], nil
}

const davSpaces = "/dav/spaces/"

func isFileID(id string) bool {
	return strings.Contains(id, "!") && !strings.Contains(id, "/")
}

// fileLink returns the WebDAV link of a file. The space tells the public address
// of OpenCloud.
func fileLink(space opencloud.Space, id string) string {
	address, _, _ := strings.Cut(space.Root.WebDavURL, davSpaces)
	return address + davSpaces + url.PathEscape(id)
}

// linkedID returns the file ID in a WebDAV link, whatever the host is, so that it
// survives a new address of OpenCloud.
func linkedID(location string) string {
	link, err := url.Parse(location)
	if err != nil || link.Host == "" {
		return ""
	}
	_, id, _ := strings.Cut(link.Path, davSpaces)
	if !isFileID(id) {
		return ""
	}
	return id
}
