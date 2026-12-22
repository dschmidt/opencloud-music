package server

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/dschmidt/opencloud-music/internal/jspf"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
)

// playlistFolderExtension is our extension of the API: createPlaylist takes a
// musicFolderId.
const playlistFolderExtension = "playlistMusicFolder"

// writeAttempts is how often a change is applied to a file that others change at
// the same time.
const writeAttempts = 3

// maxNames is how many numbers a taken name gets before we give up.
const maxNames = 100

// indexTimeout is how long an answer waits for the search index.
const indexTimeout = 5 * time.Second

// playlistChange is what a request changes. What is nil stays.
type playlistChange struct {
	name, comment *string
	// songs replaces all songs.
	songs  *[]string
	add    []string
	remove []int
}

// createPlaylist writes a new playlist to the space of a folder, or to the
// personal space.
func (s *Server) createPlaylist(ctx context.Context, folderID, name string, songs []string) (*playlist, error) {
	space, _, _ := strings.Cut(folderID, "!")
	if space == "" {
		var err error
		if space, err = s.personalSpace(ctx); err != nil {
			return nil, err
		}
	}
	folder := strings.FieldsFunc(s.options.PlaylistsFolder, func(r rune) bool { return r == '/' })
	p := &playlist{name: name, changed: time.Now(), Playlist: &jspf.Playlist{}}
	p.SetTitle(name)
	if err := s.setSongs(ctx, p, songs); err != nil {
		return nil, err
	}
	err := freeName(name, func(name string) (err error) {
		p.id, err = s.opencloud.CreateFile(ctx, space, folder, name+playlistExtension, p.Bytes())
		if errors.Is(err, opencloud.ErrNotFound) {
			if err = s.opencloud.CreateFolder(ctx, space, folder); err == nil {
				p.id, err = s.opencloud.CreateFile(ctx, space, folder, name+playlistExtension, p.Bytes())
			}
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	s.awaitIndex(ctx, p.id, true)
	return p, nil
}

func (s *Server) personalSpace(ctx context.Context) (string, error) {
	spaces, err := s.opencloud.Spaces(ctx)
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(spaces, func(space opencloud.Space) bool { return space.DriveType == "personal" })
	if i < 0 {
		return "", opencloud.ErrNotFound
	}
	return spaces[i].ID, nil
}

// changePlaylist applies a change to a playlist. If someone else changed the file
// in the meantime, it starts over with the new content.
func (s *Server) changePlaylist(ctx context.Context, id string, change playlistChange) (*playlist, error) {
	var removed []string
	for attempt := 1; ; attempt++ {
		p, err := s.playlist(ctx, id)
		if err != nil {
			return nil, err
		}
		if p.readonly {
			return nil, opencloud.ErrForbidden
		}
		if attempt == 1 {
			removed = keysAt(p.Tracks, change.remove)
		}
		before := string(p.Bytes())
		renamed := change.name != nil && strings.TrimSpace(*change.name) != "" && *change.name != p.name
		if renamed {
			p.name = *change.name
			p.SetTitle(p.name)
		}
		if err := s.apply(ctx, p, change, removed); err != nil {
			return nil, err
		}
		if after := p.Bytes(); string(after) != before {
			err := s.opencloud.ReplaceFile(ctx, id, p.etag, after)
			if errors.Is(err, opencloud.ErrConflict) && attempt < writeAttempts {
				continue
			}
			if err != nil {
				return nil, err
			}
			p.changed = time.Now()
		}
		if renamed {
			s.renameFile(ctx, p)
		}
		return p, nil
	}
}

func (s *Server) apply(ctx context.Context, p *playlist, change playlistChange, removed []string) error {
	if change.comment != nil {
		p.SetComment(*change.comment)
	}
	if change.songs != nil {
		return s.setSongs(ctx, p, *change.songs)
	}
	gone := indexesOf(p.Tracks, change.remove, removed)
	var kept []jspf.Track
	for i, track := range p.Tracks {
		if !gone[i] {
			kept = append(kept, track)
		}
	}
	if len(kept)+len(change.add) > jspf.MaxTracks {
		return jspf.ErrTooLong
	}
	added, err := s.newTracks(ctx, change.add)
	p.Tracks = append(kept, added...)
	return err
}

// keysAt identifies the entries at the given indexes. It is empty for those that
// don't exist.
func keysAt(tracks []jspf.Track, indexes []int) []string {
	return convertAll(indexes, func(i int) string {
		if i < 0 || i >= len(tracks) {
			return ""
		}
		return missingID(tracks[i])
	})
}

// indexesOf finds the entries with the given keys. They are at the given indexes,
// unless someone else changed the playlist.
func indexesOf(tracks []jspf.Track, indexes []int, keys []string) map[int]bool {
	found := map[int]bool{}
	for n, i := range indexes {
		if keys[n] == "" {
			continue
		}
		if i >= len(tracks) || missingID(tracks[i]) != keys[n] {
			i = -1
			for j, track := range tracks {
				if !found[j] && missingID(track) == keys[n] {
					i = j
					break
				}
			}
		}
		if i >= 0 {
			found[i] = true
		}
	}
	return found
}

// setSongs replaces the songs of a playlist. Songs that it already has keep their
// entries.
func (s *Server) setSongs(ctx context.Context, p *playlist, ids []string) error {
	if len(ids) > jspf.MaxTracks {
		return jspf.ErrTooLong
	}
	files, err := s.songsOf(ctx, p.folder, p.Tracks)
	if err != nil {
		return err
	}
	present := map[string][]jspf.Track{}
	for i, track := range p.Tracks {
		id := missingID(track)
		if files[i] != nil {
			id = files[i].GetId()
		}
		present[id] = append(present[id], track)
	}
	added, err := s.newTracks(ctx, slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return present[id] != nil }))
	if err != nil {
		return err
	}
	p.Tracks = make([]jspf.Track, len(ids))
	for i, id := range ids {
		if known := present[id]; known != nil {
			p.Tracks[i] = known[0]
			if len(known) > 1 {
				present[id] = known[1:]
			}
		} else {
			p.Tracks[i], added = added[0], added[1:]
		}
	}
	return nil
}

// newTracks returns entries for songs, and for missing ones that a player hands
// back.
func (s *Server) newTracks(ctx context.Context, ids []string) ([]jspf.Track, error) {
	songs, err := s.songsByID(ctx, slices.DeleteFunc(slices.Clone(ids), func(id string) bool {
		return strings.HasPrefix(id, missingIDPrefix)
	}))
	if err != nil {
		return nil, err
	}
	tracks := make([]jspf.Track, 0, len(ids))
	for _, id := range ids {
		track, ok := missingTrack(id)
		if song := songs[id]; song != nil {
			audio := song.GetAudio()
			track, ok = jspf.Track{
				Location:     s.link(id),
				Title:        title(song),
				Creator:      audio.GetArtist(),
				Album:        audio.GetAlbum(),
				Milliseconds: int(audio.GetDuration()),
			}, true
		}
		if !ok {
			return nil, fmt.Errorf("song %s: %w", id, opencloud.ErrNotFound)
		}
		tracks = append(tracks, track)
	}
	return tracks, nil
}

// renameFile gives the file the name of its playlist. That is for those who look
// at the folder, the playlist has its name already.
func (s *Server) renameFile(ctx context.Context, p *playlist) {
	err := freeName(p.name, func(name string) error {
		if name == p.fileName {
			return nil
		}
		return s.opencloud.Rename(ctx, p.id, p.folderID, name+playlistExtension)
	})
	if err != nil {
		s.logger.Warn().Err(err).Str("id", p.id).Msg("the file of a playlist keeps its name")
	}
}

// freeName hands try the name for a file, with a number as long as it is taken.
func freeName(name string, try func(name string) error) error {
	base := fileName(name)
	name = base
	for n := 2; ; n++ {
		err := try(name)
		if !errors.Is(err, opencloud.ErrConflict) || n > maxNames {
			return err
		}
		name = fmt.Sprintf("%s (%d)", base, n)
	}
}

// fileName replaces what a file name cannot have.
func fileName(name string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < ' ' || r == '/' || r == '\\' {
			return '_'
		}
		return r
	}, name))
}

// awaitIndex waits until the search knows a new playlist, or that one is gone.
// Players ask for all playlists right after a change, and only the search has
// them.
func (s *Server) awaitIndex(ctx context.Context, id string, exists bool) {
	ctx, cancel := context.WithTimeout(ctx, indexTimeout)
	defer cancel()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		found, err := s.opencloud.Search(ctx, opencloud.Search{Query: "id:" + opencloud.Quote(id), Size: 1, Fresh: true})
		if err == nil && len(found.Files) > 0 == exists {
			return
		}
		select {
		case <-ctx.Done():
			s.logger.Warn().Str("id", id).Msg("the search index does not know the change of a playlist yet")
			return
		case <-ticker.C:
		}
	}
}
