package auth

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMiddleware(t *testing.T) {
	alan := Credentials{Username: "alan", Password: "token"}
	for name, tc := range map[string]struct {
		query, header string
		want          Credentials
		found         bool
	}{
		"parameters":               {"u=alan&p=token", "", alan, true},
		"encoded password":         {"u=alan&p=enc:746f6b656e", "", alan, true},
		"broken encoded password":  {"u=alan&p=enc:xyz", "", Credentials{}, false},
		"basic auth":               {"", "Basic YWxhbjp0b2tlbg==", alan, true},
		"basic before parameters":  {"u=other&p=other", "Basic YWxhbjp0b2tlbg==", alan, true},
		"access token":             {"", "Bearer abc", Credentials{BearerToken: "abc"}, true},
		"access before parameters": {"u=alan&p=token", "Bearer abc", Credentials{BearerToken: "abc"}, true},
		"no password":              {"u=alan", "", Credentials{}, false},
		"nothing":                  {"", "", Credentials{}, false},
	} {
		t.Run(name, func(t *testing.T) {
			var got Credentials
			var found bool
			handler := Middleware(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
				got, found = FromContext(r.Context())
			}))
			r := httptest.NewRequest(http.MethodGet, "/rest/ping?"+tc.query, nil)
			r.Header.Set("Authorization", tc.header)
			handler.ServeHTTP(httptest.NewRecorder(), r)
			if got != tc.want || found != tc.found {
				t.Fatalf("got %+v (%t), want %+v (%t)", got, found, tc.want, tc.found)
			}
		})
	}
}

func TestSaltedHashIsRejected(t *testing.T) {
	handler := Middleware(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("the request got through")
	}))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/ping?f=json&u=alan&t=hash&s=salt", nil))
	if !strings.Contains(rec.Body.String(), `"code":42`) {
		t.Fatalf("got %s", rec.Body.String())
	}
}

func TestAuthorize(t *testing.T) {
	for want, c := range map[string]Credentials{
		"Bearer abc":             {BearerToken: "abc"},
		"Basic YWxhbjp0b2tlbg==": {Username: "alan", Password: "token"},
	} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		c.Authorize(r)
		if got := r.Header.Get("Authorization"); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}
