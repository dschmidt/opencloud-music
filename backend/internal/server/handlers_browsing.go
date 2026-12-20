package server

import (
	"cmp"
	"maps"
	"math"
	"net/http"
	"slices"
	"strings"
	"unicode"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// allSpacesFolder is the ID of the one music folder, which stands for all spaces.
const allSpacesFolder = 1

// GetMusicFolders returns one folder, which stands for all spaces.
//
// (GET /rest/getMusicFolders)
func (s *Server) GetMusicFolders(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "musicFolders", opensubsonic.MusicFolders{
		MusicFolder: &[]opensubsonic.MusicFolder{{Id: allSpacesFolder, Name: new("Music")}},
	})
}

// GetArtists returns all artists, grouped by their first letter.
//
// (GET /rest/getArtists)
func (s *Server) GetArtists(w http.ResponseWriter, r *http.Request, _ opensubsonic.GetArtistsParams) {
	artists, err := s.artists(r.Context(), allSongs)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	slices.SortStableFunc(artists, func(a, b artist) int { return compareNames(a.name, b.name) })
	letters := map[string][]artist{}
	for _, a := range artists {
		letter := firstLetter(a.name)
		letters[letter] = append(letters[letter], a)
	}
	indexes := make([]opensubsonic.IndexID3, 0, len(letters))
	for _, letter := range slices.Sorted(maps.Keys(letters)) {
		indexes = append(indexes, opensubsonic.IndexID3{Name: letter, Artist: new(convertAll(letters[letter], artist.toID3))})
	}
	opensubsonic.Write(w, r, "artists", opensubsonic.ArtistsID3{IgnoredArticles: new(""), Index: &indexes})
}

// firstLetter skips punctuation, so that "Weird Al" in quotes is below W. Digits
// and names without any letter are below "#".
func firstLetter(name string) string {
	for _, r := range name {
		if unicode.IsLetter(r) {
			return strings.ToUpper(string(r))
		}
		if unicode.IsDigit(r) {
			break
		}
	}
	return "#"
}

func compareNames(a, b string) int {
	return cmp.Compare(strings.ToLower(a), strings.ToLower(b))
}

// GetArtist returns the albums of an artist.
//
// (GET /rest/getArtist)
func (s *Server) GetArtist(w http.ResponseWriter, r *http.Request, params opensubsonic.GetArtistParams) {
	name, err := decodeArtistID(params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	albums, err := s.albums(r.Context(), allSongs, opencloud.Exactly("audio.artist", name))
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	slices.SortStableFunc(albums, func(a, b album) int { return compareNames(a.name, b.name) })
	opensubsonic.Write(w, r, "artist", opensubsonic.ArtistWithAlbumsID3{
		Id:         params.Id,
		Name:       name,
		AlbumCount: new(len(albums)),
		CoverArt:   &params.Id,
		Album:      convertAll(albums, album.toID3),
	})
}

// GetAlbum returns an album with its songs.
//
// (GET /rest/getAlbum)
func (s *Server) GetAlbum(w http.ResponseWriter, r *http.Request, params opensubsonic.GetAlbumParams) {
	artist, name, err := decodeAlbumID(params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	found, err := s.opencloud.Search(r.Context(), opencloud.Search{
		Query:   allSongs,
		Size:    maxPage,
		Filters: []string{opencloud.Exactly("audio.artist", artist), opencloud.Exactly("audio.album", name)},
	})
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	songs := convertAll(albumTracks(found.Files), toChild)
	album := opensubsonic.AlbumID3WithSongs{
		Id:        params.Id,
		Name:      name,
		Artist:    &artist,
		ArtistId:  new(artistID(artist)),
		SongCount: len(songs),
		CoverArt:  &params.Id,
		Song:      songs,
	}
	for _, song := range songs {
		if song.Duration != nil {
			album.Duration += *song.Duration
		}
		if song.Year != nil && (album.Year == nil || *song.Year > *album.Year) {
			album.Year = song.Year
		}
	}
	if len(songs) > 0 {
		album.Genre = songs[0].Genre
	}
	opensubsonic.Write(w, r, "album", album)
}

// albumTracks puts the songs of an album in order. A song that exists in
// several spaces is listed once, with the highest bitrate.
func albumTracks(songs []*libregraph.DriveItem) []*libregraph.DriveItem {
	type key struct {
		disc, track int32
		title       string
	}
	best := map[key]*libregraph.DriveItem{}
	for _, song := range songs {
		k := key{song.Audio.GetDisc(), song.Audio.GetTrack(), title(song)}
		if other, ok := best[k]; !ok || song.Audio.GetBitrate() > other.Audio.GetBitrate() {
			best[k] = song
		}
	}
	return slices.SortedFunc(maps.Values(best), func(a, b *libregraph.DriveItem) int {
		return cmp.Or(
			cmp.Compare(a.Audio.GetDisc(), b.Audio.GetDisc()),
			cmp.Compare(trackOrLast(a), trackOrLast(b)),
			cmp.Compare(a.GetName(), b.GetName()),
			cmp.Compare(a.GetId(), b.GetId()),
		)
	})
}

func trackOrLast(song *libregraph.DriveItem) int32 {
	return cmp.Or(song.Audio.GetTrack(), math.MaxInt32)
}

// GetGenres returns all genres with the number of songs and albums.
//
// (GET /rest/getGenres)
func (s *Server) GetGenres(w http.ResponseWriter, r *http.Request) {
	found, err := s.opencloud.Search(r.Context(), opencloud.Search{
		Query:        withArtist(allSongs),
		Aggregations: []libregraph.AggregationOption{opencloud.Terms("audio.genre", opencloud.Terms("audio.album"))},
	})
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	genres := convertAll(opencloud.Buckets(found.Aggregations, "audio.genre"), func(b libregraph.SearchBucket) opensubsonic.Genre {
		return opensubsonic.Genre{
			Value:      b.GetKey(),
			SongCount:  int(b.GetCount()),
			AlbumCount: len(opencloud.Buckets(b.LibreGraphSubAggregations, "audio.album")),
		}
	})
	opensubsonic.Write(w, r, "genres", opensubsonic.Genres{Genre: &genres})
}

// GetSong returns a single song.
//
// (GET /rest/getSong)
func (s *Server) GetSong(w http.ResponseWriter, r *http.Request, params opensubsonic.GetSongParams) {
	item, err := s.opencloud.GetDriveItem(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "song", toChild(item))
}
