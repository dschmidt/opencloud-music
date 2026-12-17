// Package auth reads the credentials of a request, so that they can be passed on
// to OpenCloud. Nothing is checked here, that is up to OpenCloud.
//
// OpenCloud Web sends its OIDC access token. Players send a username with an app
// token as the password, by HTTP Basic auth or as the parameters u and p. The
// salted hash (t and s) of older Subsonic players can't work, because OpenCloud
// doesn't tell us the app token to compare it with.
package auth

import (
	"context"
	"encoding/hex"
	"net/http"
	"strings"

	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

// Credentials holds either an access token, or a username and an app token.
type Credentials struct {
	BearerToken string
	Username    string
	Password    string
}

// Authorize puts the credentials on a request to OpenCloud.
func (c Credentials) Authorize(r *http.Request) {
	if c.BearerToken != "" {
		r.Header.Set("Authorization", "Bearer "+c.BearerToken)
		return
	}
	r.SetBasicAuth(c.Username, c.Password)
}

func (c Credentials) valid() bool {
	return c.BearerToken != "" || c.Username != "" && c.Password != ""
}

type contextKey struct{}

// FromContext returns the credentials that Middleware found.
func FromContext(ctx context.Context) (Credentials, bool) {
	c, ok := ctx.Value(contextKey{}).(Credentials)
	return c, ok
}

// Middleware adds the credentials to the context of a request. It lets requests
// without credentials pass, but rejects those with a salted hash.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if params := r.URL.Query(); params.Get("t") != "" || params.Get("s") != "" {
			opensubsonic.WriteError(w, r, opensubsonic.ErrAuthNotSupported,
				"token+salt auth is not supported, use your OpenCloud app token as the password and turn on plain text or legacy auth in your player")
			return
		}
		if c := credentials(r); c.valid() {
			r = r.WithContext(context.WithValue(r.Context(), contextKey{}, c))
		}
		next.ServeHTTP(w, r)
	})
}

func credentials(r *http.Request) Credentials {
	if token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
		if token = strings.TrimSpace(token); token != "" {
			return Credentials{BearerToken: token}
		}
	}
	if user, password, ok := r.BasicAuth(); ok && user != "" && password != "" {
		return Credentials{Username: user, Password: password}
	}
	params := r.URL.Query()
	return Credentials{Username: params.Get("u"), Password: decodePassword(params.Get("p"))}
}

// decodePassword reads a plain password, or a hex encoded one with the prefix "enc:".
func decodePassword(p string) string {
	encoded, ok := strings.CutPrefix(p, "enc:")
	if !ok {
		return p
	}
	decoded, err := hex.DecodeString(encoded)
	if err != nil {
		return ""
	}
	return string(decoded)
}
