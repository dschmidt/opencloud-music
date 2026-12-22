package server

import (
	"context"
	"net/http"
	"strings"

	"golang.org/x/sync/errgroup"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// GetPlaylists returns the playlists in all spaces and received shares. Users can
// only ask for their own ones.
//
// (GET /rest/getPlaylists)
func (s *Server) GetPlaylists(w http.ResponseWriter, r *http.Request, params opensubsonic.GetPlaylistsParams) {
	username, err := s.opencloud.Username(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	if params.Username != nil && *params.Username != "" && *params.Username != username {
		opensubsonic.WriteError(w, r, opensubsonic.ErrNotAuthorized, "only your own playlists are available")
		return
	}
	playlists, err := s.playlists(r.Context(), username)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "playlists", opensubsonic.Playlists{Playlist: &playlists})
}

// GetPlaylist returns a playlist with its songs. An entry whose song is not there
// stays in the list, so that players count the entries as we do.
//
// (GET /rest/getPlaylist)
func (s *Server) GetPlaylist(w http.ResponseWriter, r *http.Request, params opensubsonic.GetPlaylistParams) {
	p, err := s.playlist(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writePlaylist(w, r, p)
}

func (s *Server) writePlaylist(w http.ResponseWriter, r *http.Request, p *playlist) {
	username, songs, err := s.contents(r.Context(), p)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	described := p.describe(username)
	described.Duration = 0
	for _, song := range songs {
		if song.Duration != nil {
			described.Duration += *song.Duration
		}
	}
	opensubsonic.Write(w, r, "playlist", struct {
		opensubsonic.Playlist
		Entry []opensubsonic.Child `json:"entry"`
	}{described, songs})
}

func (s *Server) contents(ctx context.Context, p *playlist) (username string, songs []opensubsonic.Child, err error) {
	group, ctx := errgroup.WithContext(ctx)
	group.Go(func() (err error) {
		username, err = s.opencloud.Username(ctx)
		return err
	})
	group.Go(func() error {
		files, err := s.songsOf(ctx, p.folder, p.Tracks)
		songs = make([]opensubsonic.Child, 0, len(files))
		for i, file := range files {
			if file == nil {
				songs = append(songs, toMissing(p.Tracks[i]))
			} else {
				songs = append(songs, toChild(file))
			}
		}
		return err
	})
	return username, songs, group.Wait()
}

// describe returns the playlist without its songs. The owner is the user who may
// change it, because some players go by that.
func (p *playlist) describe(username string) opensubsonic.Playlist {
	described := opensubsonic.Playlist{
		Id:        p.id,
		Name:      p.name,
		Public:    new(false),
		Readonly:  &p.readonly,
		Created:   p.changed,
		Changed:   p.changed,
		SongCount: len(p.Tracks),
	}
	for _, track := range p.Tracks {
		described.Duration += track.Milliseconds / 1000
	}
	if comment := p.Comment(); comment != "" {
		described.Comment = &comment
	}
	if !p.readonly {
		described.Owner = &username
	}
	return described
}

// CreatePlaylist creates a playlist, or replaces the songs of an existing one, if
// there are any in the request. A new one goes to the space of the music folder,
// if there is one, or to the personal space.
//
// (GET /rest/createPlaylist)
func (s *Server) CreatePlaylist(w http.ResponseWriter, r *http.Request, params opensubsonic.CreatePlaylistParams) {
	var p *playlist
	var err error
	switch {
	case params.PlaylistId != nil && *params.PlaylistId != "":
		p, err = s.changePlaylist(r.Context(), *params.PlaylistId, playlistChange{name: params.Name, songs: params.SongId})
	case params.Name == nil || strings.TrimSpace(*params.Name) == "":
		opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, "name is required for a new playlist")
		return
	default:
		var songs []string
		if params.SongId != nil {
			songs = *params.SongId
		}
		folder := r.URL.Query().Get("musicFolderId")
		p, err = s.createPlaylist(r.Context(), musicFolder(&folder), *params.Name, songs)
	}
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.writePlaylist(w, r, p)
}

// UpdatePlaylist changes a playlist.
//
// (GET /rest/updatePlaylist)
func (s *Server) UpdatePlaylist(w http.ResponseWriter, r *http.Request, params opensubsonic.UpdatePlaylistParams) {
	change := playlistChange{name: params.Name, comment: params.Comment}
	if params.SongIdToAdd != nil {
		change.add = *params.SongIdToAdd
	}
	if params.SongIndexToRemove != nil {
		change.remove = *params.SongIndexToRemove
	}
	if _, err := s.changePlaylist(r.Context(), params.PlaylistId, change); err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.WriteEmpty(w, r)
}

// DeletePlaylist moves the file of a playlist to the trash.
//
// (GET /rest/deletePlaylist)
func (s *Server) DeletePlaylist(w http.ResponseWriter, r *http.Request, params opensubsonic.DeletePlaylistParams) {
	p, err := s.playlist(r.Context(), params.Id)
	if err == nil && p.readonly {
		err = opencloud.ErrForbidden
	}
	if err == nil {
		err = s.opencloud.Delete(r.Context(), params.Id)
	}
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	s.awaitIndex(r.Context(), params.Id, false)
	opensubsonic.WriteEmpty(w, r)
}
