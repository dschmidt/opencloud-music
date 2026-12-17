package subsonic

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"

	"github.com/opencloud-eu/opencloud-music/internal/graph"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// coverPreviewDefaultSize is the thumbnail edge we request from
// OpenCloud when the client doesn't supply one. 256px lines up with
// most Subsonic clients' default list-row heights at @2x.
const coverPreviewDefaultSize = 256

// GetCoverArt serves the picture embedded in a song. Artists and albums get
// the one of a representative song.
//
// (GET /rest/getCoverArt)
func (s *Server) GetCoverArt(w http.ResponseWriter, r *http.Request, params model.GetCoverArtParams) {
	size := coverPreviewDefaultSize
	if params.Size != nil && *params.Size > 0 {
		size = *params.Size
	}

	song, err := s.coverSong(r.Context(), params.Id)
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	if song == "" {
		proto.WriteError(w, r, proto.ErrNotFound, "no cover art for id")
		return
	}
	edge := strconv.Itoa(size)
	s.serveFile(w, r, song, url.Values{"preview": {"1"}, "x": {edge}, "y": {edge}})
}

// coverSong returns the ID of the song whose picture stands in for the given
// artist, album or song, or "" if there is none.
func (s *Server) coverSong(ctx context.Context, id string) (string, error) {
	var filters []string
	switch {
	case strings.HasPrefix(id, artistIDPrefix):
		name, err := decodeArtistID(id)
		if err != nil {
			return "", err
		}
		filters = []string{graph.Exactly("audio.artist", name)}
	case strings.HasPrefix(id, albumIDPrefix):
		artist, album, err := decodeAlbumID(id)
		if err != nil {
			return "", err
		}
		filters = []string{graph.Exactly("audio.artist", artist), graph.Exactly("audio.album", album)}
	default:
		return id, nil
	}
	// The index doesn't know which songs embed a picture. Some albums carry it
	// only in the first one.
	req := graph.NewRequest(kqlAudio, 0, 1)
	req.AggregationFilters = filters
	req.SortProperties = []libregraph.SortProperty{{Name: "audio.disc"}, {Name: "audio.track"}}
	hits, err := s.graph.Search(ctx, req)
	if err != nil || len(hits.Hits) == 0 {
		return "", err
	}
	return hits.Hits[0].Resource.GetId(), nil
}
