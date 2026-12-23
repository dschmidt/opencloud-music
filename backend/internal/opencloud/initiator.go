package opencloud

import (
	"context"
	"net/http"
)

// initiatorHeader names the browser tab that sends a request. OpenCloud puts it
// into the events about what the request changed, so that the tab can tell its
// own changes from those of others.
const initiatorHeader = "Initiator-ID"

type initiatorKey struct{}

// ForwardInitiator passes the initiator of a request on to OpenCloud.
func ForwardInitiator(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if id := r.Header.Get(initiatorHeader); id != "" {
			r = r.WithContext(context.WithValue(r.Context(), initiatorKey{}, id))
		}
		next.ServeHTTP(w, r)
	})
}

func setInitiator(r *http.Request) {
	if id, ok := r.Context().Value(initiatorKey{}).(string); ok {
		r.Header.Set(initiatorHeader, id)
	}
}
