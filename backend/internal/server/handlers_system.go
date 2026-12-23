package server

import (
	"net/http"
	"slices"

	"github.com/dschmidt/opencloud-music/internal/auth"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// Ping answers with the version. Players use it to check the sign-in, so
// credentials are verified when there are any.
//
// (GET /rest/ping)
func (s *Server) Ping(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.FromContext(r.Context()); ok {
		if _, err := s.opencloud.Username(r.Context()); err != nil {
			s.writeError(w, r, err)
			return
		}
	}
	opensubsonic.WriteEmpty(w, r)
}

// GetLicense reports a valid license, because some players insist on one.
//
// (GET /rest/getLicense)
func (s *Server) GetLicense(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "license", opensubsonic.License{Valid: true})
}

// opencloudServer is our extension that tells a player it talks to OpenCloud:
// IDs are the ones of files, and the radio stations are in a file of the user.
const opencloudServer = "opencloudServer"

// GetOpenSubsonicExtensions lists the extensions of the API that we support.
// apiKeyAuthentication is not one of them: it wants a key without a username,
// and OpenCloud accepts app tokens only together with one.
//
// (GET /rest/getOpenSubsonicExtensions)
func (s *Server) GetOpenSubsonicExtensions(w http.ResponseWriter, r *http.Request) {
	opensubsonic.Write(w, r, "openSubsonicExtensions", []opensubsonic.OpenSubsonicExtension{
		{Name: "formPost", Versions: []int{1}},
		{Name: opencloudServer, Versions: []int{1}},
		{Name: radioCoverArt, Versions: []int{1}},
	})
}

// TokenInfo returns the name of the current user.
//
// (GET /rest/tokenInfo)
func (s *Server) TokenInfo(w http.ResponseWriter, r *http.Request) {
	username, err := s.opencloud.Username(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	opensubsonic.Write(w, r, "tokenInfo", opensubsonic.TokenInfo{Username: username})
}

// GetUser tells players which features they can offer. Users can only ask for
// themselves.
//
// (GET /rest/getUser)
func (s *Server) GetUser(w http.ResponseWriter, r *http.Request, params opensubsonic.GetUserParams) {
	username, roles, err := s.opencloud.Roles(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	if params.Username != "" && params.Username != username {
		opensubsonic.WriteError(w, r, opensubsonic.ErrNotAuthorized, "only your own user is available")
		return
	}
	opensubsonic.Write(w, r, "user", opensubsonic.User{
		Username:     username,
		AdminRole:    slices.Contains(roles, s.options.AdminRoleID),
		SettingsRole: true,
		StreamRole:   true,
		DownloadRole: true,
	})
}
