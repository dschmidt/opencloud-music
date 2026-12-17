package opensubsonic

import (
	"encoding/json"
	"net/http"

	"github.com/dschmidt/opencloud-music/pkg/version"
)

// apiVersion is the version of the Subsonic API that we support.
const apiVersion = "1.16.1"

// The error codes of the Subsonic API, see
// https://opensubsonic.github.io/docs/responses/error/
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

// Write answers with a payload, which has the given name in the envelope.
func Write(w http.ResponseWriter, r *http.Request, name string, payload any) {
	writeEnvelope(w, r, "ok", map[string]any{name: payload})
}

// WriteEmpty confirms a request that has no payload.
func WriteEmpty(w http.ResponseWriter, r *http.Request) {
	writeEnvelope(w, r, "ok", map[string]any{})
}

// WriteError answers with one of the error codes.
func WriteError(w http.ResponseWriter, r *http.Request, code int, message string) {
	writeEnvelope(w, r, "failed", map[string]any{"error": map[string]any{"code": code, "message": message}})
}

// writeEnvelope answers with status 200 for errors too, that is what players
// expect. Like in the specification, the format is XML unless the player asks
// for JSON.
func writeEnvelope(w http.ResponseWriter, r *http.Request, status string, envelope map[string]any) {
	envelope["status"] = status
	envelope["version"] = apiVersion
	envelope["type"] = "opencloud-music"
	envelope["serverVersion"] = version.String
	envelope["openSubsonic"] = true
	switch r.URL.Query().Get("f") {
	case "json", "jsonp":
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"subsonic-response": envelope})
	default:
		w.Header().Set("Content-Type", "text/xml; charset=utf-8")
		_ = writeXML(w, envelope)
	}
}
