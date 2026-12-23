package server

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/dschmidt/opencloud-music/internal/jspf"
	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// radioCoverArt is our extension of the API: createInternetRadioStation and
// updateInternetRadioStation take the ID of a picture as coverArt, an empty
// one removes it.
const radioCoverArt = "opencloudRadioCoverArt"

// GetInternetRadioStations returns the radio stations of the user.
//
// (GET /rest/getInternetRadioStations)
func (s *Server) GetInternetRadioStations(w http.ResponseWriter, r *http.Request) {
	list := &jspf.Playlist{}
	space, err := s.personalSpace(r.Context())
	if err == nil {
		list, _, err = s.stations(r.Context(), space.ID)
	}
	if err != nil && !errors.Is(err, opencloud.ErrNotFound) {
		s.writeError(w, r, err)
		return
	}
	stations := []opensubsonic.InternetRadioStation{}
	for _, track := range list.Tracks {
		if !isWebURL(track.Location) {
			continue
		}
		station := opensubsonic.InternetRadioStation{Id: stationID(track), Name: track.Title, StreamUrl: track.Location}
		if station.Name == "" {
			station.Name = track.Location
		}
		if isWebURL(track.Info) {
			station.HomePageUrl = &track.Info
		}
		if picture := linkedID(track.Image); picture != "" {
			station.CoverArt = &picture
		}
		stations = append(stations, station)
	}
	opensubsonic.Write(w, r, "internetRadioStations", opensubsonic.InternetRadioStations{InternetRadioStation: &stations})
}

// CreateInternetRadioStation adds a radio station. The API leaves that to admins,
// but here everyone has their own stations.
//
// (GET /rest/createInternetRadioStation)
func (s *Server) CreateInternetRadioStation(w http.ResponseWriter, r *http.Request, params opensubsonic.CreateInternetRadioStationParams) {
	created := jspf.Track{Identifier: uuid.New().URN()}
	s.saveStation(w, r, params.Name, params.StreamUrl, params.HomepageUrl, func(stations []jspf.Track) ([]jspf.Track, int) {
		return append(stations, created), len(stations)
	})
}

// UpdateInternetRadioStation changes a radio station.
//
// (GET /rest/updateInternetRadioStation)
func (s *Server) UpdateInternetRadioStation(w http.ResponseWriter, r *http.Request, params opensubsonic.UpdateInternetRadioStationParams) {
	s.saveStation(w, r, params.Name, params.StreamUrl, params.HomepageUrl, func(stations []jspf.Track) ([]jspf.Track, int) {
		return stations, stationIndex(stations, params.Id)
	})
}

// saveStation changes the station at the index that find returns.
func (s *Server) saveStation(w http.ResponseWriter, r *http.Request, name, streamURL string, homepage *string,
	find func(stations []jspf.Track) ([]jspf.Track, int),
) {
	name, streamURL = strings.TrimSpace(name), strings.TrimSpace(streamURL)
	if name == "" {
		opensubsonic.WriteError(w, r, opensubsonic.ErrMissingParam, "name is required")
		return
	}
	query := r.URL.Query()
	cover := query.Get("coverArt")
	if !isWebURL(streamURL) || homepage != nil && *homepage != "" && !isWebURL(*homepage) {
		opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "an address has to start with http:// or https://")
		return
	}
	if cover != "" && !isFileID(cover) {
		opensubsonic.WriteError(w, r, opensubsonic.ErrGeneric, "coverArt has to be the ID of a file in OpenCloud")
		return
	}
	s.answerChange(w, r, func(space opencloud.Space, stations []jspf.Track) ([]jspf.Track, error) {
		stations, i := find(stations)
		if i < 0 {
			return nil, opencloud.ErrNotFound
		}
		stations[i].Title, stations[i].Location = name, streamURL
		if homepage != nil {
			stations[i].Info = *homepage
		}
		if query.Has("coverArt") {
			stations[i].Image = ""
			if cover != "" {
				stations[i].Image = fileLink(space, cover)
			}
		}
		return stations, nil
	})
}

// DeleteInternetRadioStation removes a radio station.
//
// (GET /rest/deleteInternetRadioStation)
func (s *Server) DeleteInternetRadioStation(w http.ResponseWriter, r *http.Request, params opensubsonic.DeleteInternetRadioStationParams) {
	s.answerChange(w, r, func(_ opencloud.Space, stations []jspf.Track) ([]jspf.Track, error) {
		i := stationIndex(stations, params.Id)
		if i < 0 {
			return nil, opencloud.ErrNotFound
		}
		return slices.Delete(stations, i, i+1), nil
	})
}

func (s *Server) answerChange(w http.ResponseWriter, r *http.Request, change func(opencloud.Space, []jspf.Track) ([]jspf.Track, error)) {
	if err := s.changeStations(r.Context(), change); err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.WriteEmpty(w, r)
}
