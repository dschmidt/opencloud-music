// Package proto holds the Subsonic response-envelope writer and the set
// of protocol error codes. It is kept separate from the parent
// `subsonic` package so that non-handler code paths (notably the auth
// middleware) can emit a Subsonic-formatted failure without depending
// on the handler package — and it's kept separate from the `model`
// sibling so that changing the envelope emission doesn't force a
// regeneration of the spec.
package proto

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/opencloud-eu/opencloud-music/internal/subsonic/model"
	"github.com/opencloud-eu/opencloud-music/pkg/version"
)

// Subsonic protocol constants advertised in every response envelope.
// Handlers pass these into the generated `*SuccessResponse` structs;
// exposing them here (rather than tucking them into the handler
// package) lets non-handler code fill in the envelope too.
const (
	APIVersion = "1.16.1"
	ServerType = "opencloud-music"
)

// ServerVersion is the version of this service in every response envelope.
var ServerVersion = version.String

// Subsonic error codes (see
// https://opensubsonic.netlify.app/docs/responses/error/). Every failure
// envelope must carry one of these codes.
const (
	ErrGeneric          = 0
	ErrMissingParam     = 10
	ErrClientVersionOld = 20
	ErrServerVersionOld = 30
	ErrBadCredentials   = 40
	ErrLDAPTokenAuth    = 41
	ErrAuthNotSupported = 42
	ErrConflictingAuth  = 43
	ErrInvalidAPIKey    = 44
	ErrNotAuthorized    = 50
	ErrTrialExpired     = 60
	ErrNotFound         = 70
)

// WriteResponse answers with the envelope resp, one of the generated
// `Get<Endpoint>SuccessResponse`, `SubsonicSuccessResponse` or
// `SubsonicFailureResponse` types. The status is 200 for errors too, that is
// what players expect. Like in the specification, the format is XML unless the
// player asks for JSON.
func WriteResponse(w http.ResponseWriter, r *http.Request, resp any) {
	switch r.URL.Query().Get("f") {
	case "json", "jsonp":
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"subsonic-response": resp})
	default:
		w.Header().Set("Content-Type", "text/xml; charset=utf-8")
		_ = writeXML(w, resp)
	}
}

// WriteError renders a failure envelope with the given Subsonic error
// code and message, using the generated SubsonicFailureResponse /
// SubsonicError types so the shape can't drift from the spec.
func WriteError(w http.ResponseWriter, r *http.Request, code int, msg string) {
	WriteResponse(w, r, model.SubsonicFailureResponse{
		Status:        model.Failed,
		Version:       APIVersion,
		Type:          ServerType,
		ServerVersion: ServerVersion,
		OpenSubsonic:  true,
		Error: model.SubsonicError{
			Code:    model.SubsonicErrorCode(code),
			Message: &msg,
		},
	})
}

// WriteJSONError is used for non-Subsonic HTTP errors (bad Content-Type,
// malformed request) that never reach the envelope layer.
func WriteJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"error":%q}`, msg)
}
