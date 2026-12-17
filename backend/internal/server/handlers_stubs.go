package server

import (
	"net/http"

	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// Players call these endpoints even if GetUser says that the feature is off. They
// get an empty answer, and nothing is stored.

func (s *Server) Star(w http.ResponseWriter, r *http.Request, _ opensubsonic.StarParams) {
	opensubsonic.WriteEmpty(w, r)
}

func (s *Server) Unstar(w http.ResponseWriter, r *http.Request, _ opensubsonic.UnstarParams) {
	opensubsonic.WriteEmpty(w, r)
}

func (s *Server) SetRating(w http.ResponseWriter, r *http.Request, _ opensubsonic.SetRatingParams) {
	opensubsonic.WriteEmpty(w, r)
}

func (s *Server) Scrobble(w http.ResponseWriter, r *http.Request, _ opensubsonic.ScrobbleParams) {
	opensubsonic.WriteEmpty(w, r)
}

func (s *Server) GetNowPlaying(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "nowPlaying", opensubsonic.NowPlaying{Entry: []opensubsonic.NowPlayingEntry{}})
}

func (s *Server) GetPlaylists(w http.ResponseWriter, r *http.Request, _ opensubsonic.GetPlaylistsParams) {
	opensubsonic.Write(w, r, "playlists", opensubsonic.Playlists{Playlist: &[]opensubsonic.Playlist{}})
}

func (s *Server) GetPodcasts(w http.ResponseWriter, r *http.Request, _ opensubsonic.GetPodcastsParams) {
	opensubsonic.Write(w, r, "podcasts", opensubsonic.Podcasts{Channel: &[]opensubsonic.PodcastChannel{}})
}

func (s *Server) GetNewestPodcasts(w http.ResponseWriter, r *http.Request, _ opensubsonic.GetNewestPodcastsParams) {
	opensubsonic.Write(w, r, "newestPodcasts", opensubsonic.NewestPodcasts{Episode: &[]opensubsonic.PodcastEpisode{}})
}

func (s *Server) GetInternetRadioStations(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "internetRadioStations", opensubsonic.InternetRadioStations{InternetRadioStation: &[]opensubsonic.InternetRadioStation{}})
}

func (s *Server) GetChatMessages(w http.ResponseWriter, r *http.Request, _ opensubsonic.GetChatMessagesParams) {
	opensubsonic.Write(w, r, "chatMessages", opensubsonic.ChatMessages{ChatMessage: &[]opensubsonic.ChatMessage{}})
}

func (s *Server) GetBookmarks(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "bookmarks", opensubsonic.Bookmarks{Bookmark: &[]opensubsonic.Bookmark{}})
}
