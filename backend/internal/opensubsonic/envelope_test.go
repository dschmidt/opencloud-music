package opensubsonic

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWriteXML(t *testing.T) {
	resp := map[string]any{
		"status": "ok",
		"genres": map[string]any{"genre": []any{map[string]any{"value": "R&B", "songCount": 12000000}}},
		"searchResult3": map[string]any{
			"album":  []any{map[string]any{"name": `"Best" <of>`, "year": nil}},
			"artist": []any{map[string]any{"name": "Ärzte"}},
			"song":   []any{},
		},
		"openSubsonicExtensions": []any{map[string]any{"name": "formPost", "versions": []int{1, 2}}},
	}
	want := `<?xml version="1.0" encoding="UTF-8"?>
<subsonic-response status="ok" xmlns="http://subsonic.org/restapi">` +
		`<genres><genre songCount="12000000">R&amp;B</genre></genres>` +
		`<openSubsonicExtensions name="formPost"><versions>1</versions><versions>2</versions></openSubsonicExtensions>` +
		`<searchResult3><artist name="Ärzte"></artist><album name="&#34;Best&#34; &lt;of&gt;"></album></searchResult3>` +
		`</subsonic-response>`
	var got strings.Builder
	if err := writeXML(&got, resp); err != nil {
		t.Fatal(err)
	}
	if got.String() != want {
		t.Errorf("\n got %s\nwant %s", got.String(), want)
	}
}

func TestFormats(t *testing.T) {
	const (
		json = `{"subsonic-response":{"license":{"valid":true},"openSubsonic":true,"serverVersion":"0.0.0-dev","status":"ok","type":"opencloud-music","version":"1.16.1"}}`
		xml  = `<subsonic-response openSubsonic="true" serverVersion="0.0.0-dev" status="ok" type="opencloud-music" version="1.16.1" xmlns="http://subsonic.org/restapi"><license valid="true"></license></subsonic-response>`
	)
	for query, want := range map[string]struct{ contentType, body string }{
		"":        {"text/xml; charset=utf-8", xml},
		"f=xml":   {"text/xml; charset=utf-8", xml},
		"f=json":  {"application/json", json},
		"f=jsonp": {"application/json", json},
	} {
		rec := httptest.NewRecorder()
		Write(rec, httptest.NewRequest("GET", "/rest/getLicense?"+query, nil), "license", map[string]any{"valid": true})
		if got := rec.Header().Get("Content-Type"); got != want.contentType {
			t.Errorf("%q: Content-Type %q, want %q", query, got, want.contentType)
		}
		if got := rec.Body.String(); !strings.Contains(got, want.body) {
			t.Errorf("%q:\n got %s\nwant %s", query, got, want.body)
		}
	}
}
