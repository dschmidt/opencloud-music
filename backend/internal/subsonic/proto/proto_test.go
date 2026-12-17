package proto

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWriteResponse(t *testing.T) {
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
	xml := `<?xml version="1.0" encoding="UTF-8"?>
<subsonic-response status="ok" xmlns="http://subsonic.org/restapi">` +
		`<genres><genre songCount="12000000">R&amp;B</genre></genres>` +
		`<openSubsonicExtensions name="formPost"><versions>1</versions><versions>2</versions></openSubsonicExtensions>` +
		`<searchResult3><artist name="Ärzte"></artist><album name="&#34;Best&#34; &lt;of&gt;"></album></searchResult3>` +
		`</subsonic-response>`
	for query, want := range map[string]struct{ contentType, body string }{
		"":       {"text/xml; charset=utf-8", xml},
		"f=xml":  {"text/xml; charset=utf-8", xml},
		"f=json": {"application/json", `{"subsonic-response":{"genres":`},
	} {
		rec := httptest.NewRecorder()
		WriteResponse(rec, httptest.NewRequest("GET", "/rest/ping?"+query, nil), resp)
		if got := rec.Header().Get("Content-Type"); got != want.contentType {
			t.Errorf("%q: Content-Type %q, want %q", query, got, want.contentType)
		}
		if got := rec.Body.String(); !strings.HasPrefix(got, want.body) {
			t.Errorf("%q:\n got %s\nwant %s", query, got, want.body)
		}
	}
}
