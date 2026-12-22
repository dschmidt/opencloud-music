package server

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"path"
	"slices"
	"strings"
	"time"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
	"golang.org/x/sync/errgroup"

	"github.com/dschmidt/opencloud-music/internal/jspf"
	"github.com/dschmidt/opencloud-music/internal/m3u"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// allPlaylists is the KQL query for every playlist the user has access to.
const allPlaylists = `(name:"*.jspf" OR name:"*.m3u8" OR name:"*.m3u")`

// playlistExtension is what we write. The others are only read.
const playlistExtension = ".jspf"

// missingIDPrefix marks the ID of an entry whose song is not there. The rest is
// the entry itself, so that a player can hand it back.
const missingIDPrefix = "missing-"

// freshPage is the size of a page that leaves room for Search.Fresh in maxPage.
const freshPage = 400

// parallelReads is how many playlists are read at once.
const parallelReads = 8

// writeAction is the permission to change the content of a file.
const writeAction = "libre.graph/driveItem/upload/create"

// playlist is a file with a playlist. Its ID is the one of the file. Its name is
// the title in the file, or the name of the file if there is none.
type playlist struct {
	id, name string
	// fileName has no extension.
	fileName string
	folder   place
	folderID string
	changed  time.Time
	readonly bool
	etag     string
	*jspf.Playlist
}

// place is where a file is: the path of its folder in a space.
type place struct{ space, path string }

func placeOf(item *libregraph.DriveItem) place {
	space, _, _ := strings.Cut(item.GetId(), "!")
	parent, share := item.GetParentReference(), item.GetRemoteItem()
	// The search starts the path of a file in a received share at the share.
	return place{space, path.Join("/", share.GetPath(), parent.GetPath())}
}

// playlists describes all playlists by name. It keeps none of the files in memory.
func (s *Server) playlists(ctx context.Context, username string) ([]opensubsonic.Playlist, error) {
	files, err := s.allFiles(ctx, allPlaylists)
	if err != nil {
		return nil, err
	}
	described := make([]*opensubsonic.Playlist, len(files))
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(parallelReads)
	for i, file := range files {
		group.Go(func() error {
			p, err := s.readPlaylist(ctx, file, slices.Contains(file.LibreGraphPermissionsActionsAllowedValues, writeAction))
			switch {
			case errors.Is(err, opencloud.ErrUnauthorized), ctx.Err() != nil:
				return err
			case err != nil:
				s.logger.Debug().Err(err).Str("id", file.GetId()).Msg("skipped a playlist")
			default:
				described[i] = new(p.describe(username))
			}
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}
	described = slices.DeleteFunc(described, func(p *opensubsonic.Playlist) bool { return p == nil })
	slices.SortStableFunc(described, func(a, b *opensubsonic.Playlist) int { return compareNames(a.Name, b.Name) })
	return convertAll(described, func(p *opensubsonic.Playlist) opensubsonic.Playlist { return *p }), nil
}

// playlist returns the playlist with the given ID. It doesn't search, because the
// index learns of a new file too late.
func (s *Server) playlist(ctx context.Context, id string) (*playlist, error) {
	var file *libregraph.DriveItem
	var mayWrite bool
	group, groupCtx := errgroup.WithContext(ctx)
	group.Go(func() (err error) {
		file, err = s.opencloud.GetDriveItem(groupCtx, id)
		return err
	})
	group.Go(func() (err error) {
		mayWrite, err = s.opencloud.MayWrite(groupCtx, id)
		return err
	})
	if err := group.Wait(); err != nil {
		return nil, err
	}
	return s.readPlaylist(ctx, file, mayWrite)
}

func (s *Server) readPlaylist(ctx context.Context, file *libregraph.DriveItem, mayWrite bool) (*playlist, error) {
	ext := path.Ext(file.GetName())
	parse := jspf.Parse
	switch strings.ToLower(ext) {
	case playlistExtension:
	case ".m3u8", ".m3u":
		parse, mayWrite = m3u.Parse, false
	default:
		return nil, opencloud.ErrNotFound
	}
	if file.GetSize() > opencloud.MaxFileSize {
		return nil, opencloud.ErrTooLarge
	}
	content, etag, err := s.opencloud.ReadFile(ctx, file.GetId())
	if err != nil {
		return nil, err
	}
	parsed, err := parse(content)
	if errors.Is(err, m3u.ErrStream) {
		err = opencloud.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	parent := file.GetParentReference()
	fileName := strings.TrimSuffix(file.GetName(), ext)
	return &playlist{
		id:       file.GetId(),
		name:     cmp.Or(strings.TrimSpace(parsed.Title()), fileName),
		fileName: fileName,
		folder:   placeOf(file),
		folderID: parent.GetId(),
		changed:  file.GetLastModifiedDateTime(),
		readonly: !mayWrite,
		etag:     etag,
		Playlist: parsed,
	}, nil
}

// allFiles returns every file that matches the query, by name.
func (s *Server) allFiles(ctx context.Context, query string) ([]*libregraph.DriveItem, error) {
	var files []*libregraph.DriveItem
	for len(files) < maxFiles {
		found, err := s.opencloud.Search(ctx, opencloud.Search{
			Query: query, From: len(files), Size: freshPage, Fresh: true, SortBy: []string{"name"},
		})
		if err != nil {
			return nil, err
		}
		files = append(files, found.Files...)
		if len(found.Files) == 0 || len(files) >= found.Total {
			break
		}
	}
	return files, nil
}

// songsOf returns the files of the entries, nil for those that are not there. Our
// entries link to the file ID, those of others have its path.
func (s *Server) songsOf(ctx context.Context, folder place, tracks []jspf.Track) ([]*libregraph.DriveItem, error) {
	byID, err := s.songsByID(ctx, convertAll(tracks, func(t jspf.Track) string { return linkedID(t.Location) }))
	if err != nil {
		return nil, err
	}
	songs := make([]*libregraph.DriveItem, len(tracks))
	paths := make([]string, len(tracks))
	var names []string
	for i, track := range tracks {
		if songs[i] = byID[linkedID(track.Location)]; songs[i] != nil {
			continue
		}
		if file, ok := below(folder.path, track.Location); ok {
			paths[i] = file
			names = append(names, path.Base(file))
		}
	}
	byPath := map[string]*libregraph.DriveItem{}
	for chunk := range slices.Chunk(unique(names), maxPage) {
		files, err := s.allFiles(ctx, anyOf("name", chunk))
		if err != nil {
			return nil, err
		}
		for _, file := range files {
			if at := placeOf(file); at.space == folder.space && isSong(file) {
				byPath[path.Join(at.path, file.GetName())] = file
			}
		}
	}
	for i, file := range paths {
		if file != "" {
			songs[i] = byPath[file]
		}
	}
	return songs, nil
}

func (s *Server) songsByID(ctx context.Context, ids []string) (map[string]*libregraph.DriveItem, error) {
	songs := map[string]*libregraph.DriveItem{}
	ids = slices.DeleteFunc(unique(ids), func(id string) bool { return id == "" })
	for chunk := range slices.Chunk(ids, maxPage) {
		found, err := s.opencloud.Search(ctx, opencloud.Search{Query: anyOf("id", chunk), Size: maxPage})
		if err != nil {
			return nil, err
		}
		for _, file := range found.Files {
			if isSong(file) {
				songs[file.GetId()] = file
			}
		}
	}
	return songs, nil
}

// isSong tells whether a playlist can hold the file. Unlike the library it takes
// recordings without an artist.
func isSong(file *libregraph.DriveItem) bool {
	kind := file.GetFile()
	return strings.HasPrefix(kind.GetMimeType(), "audio/") && !strings.Contains(kind.GetMimeType(), "mpegurl")
}

// below returns the path of a location in a playlist, unless it is a URL or
// outside of the space.
func below(folder, location string) (string, bool) {
	location = strings.TrimSpace(strings.ReplaceAll(location, `\`, "/"))
	if path.IsAbs(location) || strings.Contains(location, ":/") {
		return "", false
	}
	relative := path.Join(strings.TrimPrefix(folder, "/"), location)
	if relative == ".." || strings.HasPrefix(relative, "../") {
		return "", false
	}
	return "/" + relative, true
}

// anyOf is a KQL query for the files whose field has one of the values.
func anyOf(field string, values []string) string {
	terms := convertAll(values, func(value string) string { return field + ":" + opencloud.Quote(value) })
	return "(" + strings.Join(terms, " OR ") + ")"
}

func unique(values []string) []string {
	return slices.Compact(slices.Sorted(slices.Values(values)))
}

// toMissing describes an entry whose song is not there. Without a title it gets
// the name of the file.
func toMissing(track jspf.Track) opensubsonic.Child {
	child := opensubsonic.Child{
		Id:       missingID(track),
		Type:     new(opensubsonic.Music),
		IsVideo:  new(false),
		Title:    track.Title,
		Duration: new(track.Milliseconds / 1000),
	}
	if child.Title == "" {
		name := path.Base(strings.ReplaceAll(track.Location, `\`, "/"))
		child.Title = strings.TrimSuffix(name, path.Ext(name))
	}
	if track.Creator != "" {
		child.Artist = &track.Creator
	}
	if track.Album != "" {
		child.Album = &track.Album
	}
	return child
}

func missingID(track jspf.Track) string {
	return missingIDPrefix + base64.RawURLEncoding.EncodeToString(track.Bytes())
}

func missingTrack(id string) (jspf.Track, bool) {
	encoded, ok := strings.CutPrefix(id, missingIDPrefix)
	data, err := base64.RawURLEncoding.DecodeString(encoded)
	if !ok || err != nil || !json.Valid(data) {
		return jspf.Track{}, false
	}
	return jspf.ParseTrack(data), true
}

const davSpaces = "/dav/spaces/"

// link returns the WebDAV link of a file.
func (s *Server) link(id string) string {
	return s.options.PublicURL + davSpaces + url.PathEscape(id)
}

// linkedID returns the file ID in a WebDAV link, whatever the host is, so that a
// playlist survives a new address of OpenCloud.
func linkedID(location string) string {
	link, err := url.Parse(location)
	if err != nil || link.Host == "" {
		return ""
	}
	_, id, _ := strings.Cut(link.Path, davSpaces)
	if strings.Contains(id, "/") {
		return ""
	}
	return id
}
