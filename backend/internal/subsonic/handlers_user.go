package subsonic

import (
	"net/http"

	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/internal/subsonic/proto"
)

// TokenInfo is part of the OpenSubsonic apiKeyAuthentication extension,
// which we DO NOT advertise (see handlers_system.go). It is kept here
// so existing clients that still probe it get a well-formed envelope
// confirming their username rather than a 501 from the generated
// Unimplemented stub.
//
// (GET /rest/tokenInfo)
func (s *Server) TokenInfo(w http.ResponseWriter, r *http.Request) {
	user, err := s.graph.GetMe(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	proto.WriteResponse(w, r, model.GetTokenInfoSuccessResponse{
		Status:        model.GetTokenInfoSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		TokenInfo:     model.TokenInfo{Username: user.OnPremisesSamAccountName},
	})
}

// GetUser returns a minimal user descriptor. Subsonic clients use this
// to decide which features to surface (stream, download, share, …).
// Flags that depend on server state we don't manage yet (coverArtRole,
// playlistRole, scrobblingEnabled, …) are kept conservative for the
// MVP; tighten or loosen them as features land.
//
// (GET /rest/getUser)
func (s *Server) GetUser(w http.ResponseWriter, r *http.Request, params model.GetUserParams) {
	user, err := s.graph.GetMe(r.Context())
	if err != nil {
		s.writeError(w, r, err)
		return
	}
	// Subsonic's getUser lets admins look up other users. We only
	// honour lookups of the caller themselves — anything else is
	// answered with 50 ("not authorized") rather than trying to map
	// Subsonic-admin onto OpenCloud ACLs.
	if params.Username != "" && params.Username != user.OnPremisesSamAccountName {
		proto.WriteError(w, r, proto.ErrNotAuthorized, "only self-lookup supported")
		return
	}
	proto.WriteResponse(w, r, model.GetUserSuccessResponse{
		Status:        model.GetUserSuccessResponseStatusOk,
		Version:       proto.APIVersion,
		Type:          proto.ServerType,
		ServerVersion: proto.ServerVersion,
		OpenSubsonic:  true,
		User: model.User{
			Username:          user.OnPremisesSamAccountName,
			AdminRole:         false,
			SettingsRole:      true,
			StreamRole:        true,
			DownloadRole:      true,
			ShareRole:         false,
			PlaylistRole:      false,
			CoverArtRole:      false,
			CommentRole:       false,
			PodcastRole:       false,
			JukeboxRole:       false,
			UploadRole:        false,
			ScrobblingEnabled: false,
		},
	})
}
