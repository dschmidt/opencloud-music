package server

import (
	"context"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// allSpaces is the ID of the one music folder that former versions had. Players
// may still send it.
const allSpaces = "1"

// musicFolder reads an optional music folder ID, which is empty for all spaces.
func musicFolder(id *string) string {
	if id == nil || *id == allSpaces {
		return ""
	}
	return *id
}

// songsIn is the KQL query for the audio files in a music folder, or in all
// spaces without one. Besides those of getMusicFolders it takes the ID of any
// folder in OpenCloud.
func songsIn(id *string) string {
	if folder := musicFolder(id); folder != "" {
		return allSongs + " AND scope:" + opencloud.Quote(folder)
	}
	return allSongs
}

// GetMusicFolders returns the spaces.
//
// (GET /rest/getMusicFolders)
func (s *Server) GetMusicFolders(w http.ResponseWriter, r *http.Request) {
	spaces, err := s.spaces(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "musicFolders", opensubsonic.MusicFolders{
		MusicFolder: new(convertAll(spaces, func(space opensubsonic.Artist) opensubsonic.MusicFolder {
			return opensubsonic.MusicFolder{Id: space.Id, Name: &space.Name}
		})),
	})
}

// GetIndexes returns the top level of a music folder: its folders, which the
// Subsonic API calls artists here, by their first letter, and its songs. Without
// a music folder the spaces take the place of the folders.
//
// (GET /rest/getIndexes)
func (s *Server) GetIndexes(w http.ResponseWriter, r *http.Request, params opensubsonic.GetIndexesParams) {
	var folders []opensubsonic.Artist
	songs := []opensubsonic.Child{}
	var err error
	if id := musicFolder(params.MusicFolderId); id == "" {
		folders, err = s.spaces(r.Context())
	} else {
		var items []*libregraph.DriveItem
		items, songs, err = s.children(r.Context(), id)
		folders = convertAll(items, func(item *libregraph.DriveItem) opensubsonic.Artist {
			return opensubsonic.Artist{Id: item.GetId(), Name: item.GetName()}
		})
	}
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	letters := map[string][]opensubsonic.Artist{}
	for _, folder := range folders {
		letter := firstLetter(folder.Name)
		letters[letter] = append(letters[letter], folder)
	}
	indexes := make([]opensubsonic.Index, 0, len(letters))
	for _, letter := range slices.Sorted(maps.Keys(letters)) {
		indexes = append(indexes, opensubsonic.Index{Name: letter, Artist: new(letters[letter])})
	}
	opensubsonic.Write(w, r, "indexes", opensubsonic.Indexes{
		Index:        &indexes,
		Child:        &songs,
		LastModified: int(time.Now().UnixMilli()),
	})
}

// GetMusicDirectory returns the folders and songs in a folder.
//
// (GET /rest/getMusicDirectory)
func (s *Server) GetMusicDirectory(w http.ResponseWriter, r *http.Request, params opensubsonic.GetMusicDirectoryParams) {
	folder, err := s.opencloud.GetFolder(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	folders, songs, err := s.children(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	directory := opensubsonic.Directory{
		Id:   params.Id,
		Name: folder.GetName(),
		Child: new(append(convertAll(folders, func(item *libregraph.DriveItem) opensubsonic.Child {
			return opensubsonic.Child{Id: item.GetId(), Parent: &params.Id, IsDir: true, Title: item.GetName()}
		}), songs...)),
	}
	if folder.Root == nil && folder.ParentReference != nil {
		directory.Parent = folder.ParentReference.Id
	}
	opensubsonic.Write(w, r, "directory", directory)
}

// spaces returns the spaces by name, as the Subsonic API describes a folder on
// the top level.
func (s *Server) spaces(ctx context.Context) ([]opensubsonic.Artist, error) {
	spaces, err := s.opencloud.Spaces(ctx)
	if err != nil {
		return nil, err
	}
	folders := make([]opensubsonic.Artist, 0, len(spaces))
	for _, space := range spaces {
		folders = append(folders, opensubsonic.Artist{Id: space.ID, Name: space.Name})
	}
	slices.SortStableFunc(folders, func(a, b opensubsonic.Artist) int { return compareNames(a.Name, b.Name) })
	return folders, nil
}

// children returns the folders and songs in a folder by name, without the hidden
// ones. Like in the library, a song is an audio file with an artist.
func (s *Server) children(ctx context.Context, id string) ([]*libregraph.DriveItem, []opensubsonic.Child, error) {
	items, err := s.opencloud.Children(ctx, id)
	if err != nil {
		return nil, nil, err
	}
	slices.SortStableFunc(items, func(a, b libregraph.DriveItem) int { return compareNames(a.GetName(), b.GetName()) })
	var folders []*libregraph.DriveItem
	songs := []opensubsonic.Child{}
	for i := range items {
		item := &items[i]
		switch {
		case strings.HasPrefix(item.GetName(), "."):
		case item.Folder != nil:
			folders = append(folders, item)
		case item.Audio.GetArtist() != "":
			song := toChild(item)
			song.Parent = &id
			songs = append(songs, song)
		}
	}
	return folders, songs, nil
}
