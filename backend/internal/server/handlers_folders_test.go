package server

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
)

func folderRouter(t *testing.T) http.Handler {
	t.Helper()
	answers := map[string]string{
		"/me/drives": `{"value":[
			{"id":"s$shares","name":"Shares","driveType":"virtual","root":{}},
			{"id":"s$old","name":"Old","driveType":"project","root":{"deleted":{"state":"trashed"}}},
			{"id":"s$fam","name":"family","driveType":"project","root":{}},
			{"id":"s$alan","name":"Alan","driveType":"personal","root":{}}]}`,
		"/drives/s$fam/items/s$fam": `{"id":"s$fam!fam","name":"family","root":{},"parentReference":{"id":"s$fam"}}`,
		"/drives/s$fam/items/s$fam/children": `{"value":[
			{"id":"s$fam!intro","name":"intro.mp3","audio":{"title":"Intro","artist":"A"}},
			{"id":"s$fam!memo","name":"memo.mp3","audio":{"title":"Memo"}},
			{"id":"s$fam!notes","name":"notes.txt"},
			{"id":"s$fam!hidden","name":".space","folder":{}},
			{"id":"s$fam!air","name":"air","folder":{}},
			{"id":"s$fam!abba","name":"ABBA","folder":{}}]}`,
		"/drives/s$fam/items/s$fam!abba":          `{"id":"s$fam!abba","name":"ABBA","folder":{},"parentReference":{"id":"s$fam!fam"}}`,
		"/drives/s$fam/items/s$fam!abba/children": `{"value":[]}`,
		"/drives/s$fam/items/s$fam!intro":         `{"id":"s$fam!intro","name":"intro.mp3","file":{}}`,
	}
	return handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		answer, ok := answers[strings.TrimPrefix(r.URL.Path, "/graph/v1.0")]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = w.Write([]byte(answer))
	})
}

func TestFolders(t *testing.T) {
	const (
		spaces = `<index name="A"><artist id="s$alan" name="Alan"></artist></index><index name="F"><artist id="s$fam" name="family"></artist></index>`
		intro  = `artist="A" artistId="ar-QQ" coverArt="s$fam!intro" id="s$fam!intro" isDir="false" isVideo="false" parent="s$fam" suffix="mp3" title="Intro" type="music"`
	)
	router := folderRouter(t)
	lastModified := regexp.MustCompile(` lastModified="\d+"`)
	for _, tc := range []struct{ endpoint, param, id, want string }{
		{"getMusicFolders", "", "", `<musicFolders><musicFolder id="s$alan" name="Alan"></musicFolder><musicFolder id="s$fam" name="family"></musicFolder></musicFolders>`},
		{"getIndexes", "", "", `<indexes ignoredArticles="">` + spaces + `</indexes>`},
		{"getIndexes", "musicFolderId", "1", `<indexes ignoredArticles="">` + spaces + `</indexes>`},
		{"getIndexes", "musicFolderId", "s$fam", `<indexes ignoredArticles=""><index name="A"><artist id="s$fam!abba" name="ABBA"></artist><artist id="s$fam!air" name="air"></artist></index><child ` + intro + `></child></indexes>`},
		{"getIndexes", "musicFolderId", "s$nope", `code="70"`},
		{"getMusicDirectory", "id", "s$fam", `<directory id="s$fam" name="family"><child id="s$fam!abba" isDir="true" parent="s$fam" title="ABBA"></child><child id="s$fam!air" isDir="true" parent="s$fam" title="air"></child><child ` + intro + `></child></directory>`},
		{"getMusicDirectory", "id", "s$fam!abba", `<directory id="s$fam!abba" name="ABBA" parent="s$fam!fam"></directory>`},
		{"getMusicDirectory", "id", "s$fam!intro", `code="70"`},
		{"getMusicDirectory", "id", "ar-QQ", `code="70"`},
	} {
		t.Run(tc.endpoint+" "+tc.id, func(t *testing.T) {
			params := url.Values{"u": {"alan"}, "p": {"token"}}
			if tc.param != "" {
				params.Set(tc.param, tc.id)
			}
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/"+tc.endpoint+"?"+params.Encode(), nil))
			if got := lastModified.ReplaceAllString(rec.Body.String(), ""); !strings.Contains(got, tc.want) {
				t.Errorf("got  %s\nwant %s", got, tc.want)
			}
		})
	}
}
