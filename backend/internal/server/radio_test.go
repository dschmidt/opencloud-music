package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/dschmidt/opencloud-music/internal/opencloud"
	"github.com/dschmidt/opencloud-music/internal/opensubsonic"
)

const stationsPath = "/dav/spaces/s$personal/.apps/music/radio/" + radioFile

// fakeSpace is an OpenCloud whose personal space has the file with the stations.
type fakeSpace struct {
	content string
	version int
	folders []string
	// processing is how many reads get refused after a write.
	processing int
	refuse     int
	// beforeWrite runs in front of a write.
	beforeWrite func()
}

func (f *fakeSpace) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	etag := fmt.Sprintf(`"%d"`, f.version)
	switch {
	case r.URL.Path == "/graph/v1.0/me/drives":
		_, _ = io.WriteString(w, `{"value":[{"id":"s$project","driveType":"project"},{"id":"s$personal","driveType":"personal","root":{"webDavUrl":"https://cloud.example.com/dav/spaces/s$personal"}}]}`)
	case r.Method == "MKCOL":
		f.folders = append(f.folders, r.URL.Path)
		w.WriteHeader(http.StatusCreated)
	case r.URL.Path != stationsPath, r.Method != http.MethodPut && f.version == 0:
		w.WriteHeader(http.StatusNotFound)
	case r.Method != http.MethodPut && f.refuse > 0:
		f.refuse--
		w.WriteHeader(http.StatusTooEarly)
	case r.Method != http.MethodPut:
		w.Header().Set("ETag", etag)
		_, _ = io.WriteString(w, f.content)
	case f.version == 0 && len(f.folders) < len(radioFolder):
		w.WriteHeader(http.StatusConflict)
	default:
		if f.beforeWrite != nil {
			f.beforeWrite()
		}
		if r.Header.Get("If-Match") != "" && r.Header.Get("If-Match") != fmt.Sprintf(`"%d"`, f.version) {
			w.WriteHeader(http.StatusPreconditionFailed)
			return
		}
		content, _ := io.ReadAll(r.Body)
		f.content = string(content)
		f.version++
		f.refuse = f.processing
		w.WriteHeader(http.StatusCreated)
	}
}

// radio calls an endpoint and returns the error code and the stations.
func radio(t *testing.T, cloud *fakeSpace, endpoint string, params url.Values) (int, []opensubsonic.InternetRadioStation) {
	t.Helper()
	rec := httptest.NewRecorder()
	handlerFor(t, cloud.ServeHTTP).ServeHTTP(rec, httptest.NewRequest(http.MethodGet,
		"/rest/"+endpoint+"InternetRadioStation"+map[bool]string{true: "s"}[endpoint == "get"]+"?f=json&u=alan&p=token&"+params.Encode(), nil))
	var got struct {
		Response struct {
			Status                string
			Error                 struct{ Code int }
			InternetRadioStations struct {
				InternetRadioStation []opensubsonic.InternetRadioStation
			}
		} `json:"subsonic-response"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Response.Status == "failed" {
		return got.Response.Error.Code, nil
	}
	return -1, got.Response.InternetRadioStations.InternetRadioStation
}

func rows(t *testing.T, cloud *fakeSpace) []string {
	t.Helper()
	_, stations := radio(t, cloud, "get", nil)
	return convertAll(stations, func(s opensubsonic.InternetRadioStation) string {
		homepage := ""
		if s.HomePageUrl != nil {
			homepage = *s.HomePageUrl
		}
		return s.Name + " " + s.StreamUrl + " " + homepage
	})
}

func TestRadioStations(t *testing.T) {
	cloud := &fakeSpace{}
	if got := rows(t, cloud); len(got) != 0 {
		t.Fatalf("without a file: got %v", got)
	}
	for range 2 {
		radio(t, cloud, "create", url.Values{"name": {"One"}, "streamUrl": {"http://one.example.com"}, "homepageUrl": {"https://example.com"}})
	}
	_, stations := radio(t, cloud, "get", nil)
	if len(stations) != 2 || stations[0].Id == stations[1].Id || !strings.HasPrefix(stations[0].Id, "urn:uuid:") {
		t.Fatalf("got %+v", stations)
	}
	second := stations[1].Id
	radio(t, cloud, "update", url.Values{"id": {second}, "name": {"Two"}, "streamUrl": {"https://two.example.com"}})
	want := []string{"One http://one.example.com https://example.com", "Two https://two.example.com https://example.com"}
	if got := rows(t, cloud); !slices.Equal(got, want) {
		t.Errorf("got %q", got)
	}
	radio(t, cloud, "update", url.Values{"id": {second}, "name": {"Two"}, "streamUrl": {"https://two.example.com"}, "homepageUrl": {""}})
	radio(t, cloud, "delete", url.Values{"id": {stations[0].Id}})
	if got := rows(t, cloud); !slices.Equal(got, []string{"Two https://two.example.com "}) {
		t.Errorf("got %q", got)
	}
}

func TestStationsWaitForOpenCloudToProcessTheFile(t *testing.T) {
	cloud := &fakeSpace{processing: 2}
	for range 2 {
		if code, _ := radio(t, cloud, "create", url.Values{"name": {"One"}, "streamUrl": {"http://one.example.com"}}); code != -1 {
			t.Fatalf("create: got error %d", code)
		}
	}
	if got := rows(t, cloud); len(got) != 2 {
		t.Errorf("got %v", got)
	}
}

func TestHandwrittenStations(t *testing.T) {
	cloud := &fakeSpace{version: 1, content: `{"playlist":{"track":[
		{"location":["http://one.example.com"],"image":"x","info":"javascript:alert(1)"},{"title":"none"},{"location":["javascript:alert(1)"]}]}}`}
	if got := rows(t, cloud); !slices.Equal(got, []string{"http://one.example.com http://one.example.com "}) {
		t.Errorf("got %q", got)
	}
	radio(t, cloud, "update", url.Values{"id": {"http://one.example.com"}, "name": {"One"}, "streamUrl": {"http://one.example.com"}})
	if got := rows(t, cloud); !slices.Equal(got, []string{"One http://one.example.com "}) || !strings.Contains(cloud.content, `"image"`) {
		t.Errorf("got %q with %s", got, cloud.content)
	}
}

func TestStationErrors(t *testing.T) {
	stream := []string{"http://one.example.com"}
	for name, tc := range map[string]struct {
		endpoint string
		params   url.Values
		content  string
		code     int
	}{
		"no name":         {"create", url.Values{"name": {" "}, "streamUrl": stream}, "", 10},
		"no stream":       {"create", url.Values{"name": {"x"}}, "", 10},
		"script":          {"create", url.Values{"name": {"x"}, "streamUrl": {"javascript:alert(1)"}}, "", 0},
		"script homepage": {"create", url.Values{"name": {"x"}, "streamUrl": stream, "homepageUrl": {"javascript:alert(1)"}}, "", 0},
		"unknown update":  {"update", url.Values{"id": {"x"}, "name": {"x"}, "streamUrl": stream}, "", 70},
		"unknown delete":  {"delete", url.Values{"id": {"x"}}, "", 70},
		"broken file":     {"create", url.Values{"name": {"x"}, "streamUrl": stream}, "{", 0},
		"huge file":       {"get", nil, strings.Repeat(" ", opencloud.MaxFileSize+1), 0},
	} {
		cloud := &fakeSpace{content: tc.content, version: len(tc.content)}
		if code, _ := radio(t, cloud, tc.endpoint, tc.params); code != tc.code || cloud.content != tc.content {
			t.Errorf("%s: got error %d", name, code)
		}
	}
}

func TestStationConflict(t *testing.T) {
	cloud := &fakeSpace{version: 1, content: `{"playlist":{}}`}
	conflicts := 1
	cloud.beforeWrite = func() {
		if conflicts > 0 {
			conflicts--
			cloud.version++
			cloud.content = `{"playlist":{"track":[{"title":"Other","location":["http://other.example.com"]}]}}`
		}
	}
	params := url.Values{"name": {"Mine"}, "streamUrl": {"http://mine.example.com"}}
	radio(t, cloud, "create", params)
	if got := rows(t, cloud); !slices.Equal(got, []string{"Other http://other.example.com ", "Mine http://mine.example.com "}) {
		t.Errorf("got %q", got)
	}
	conflicts = 9
	if code, _ := radio(t, cloud, "create", params); code != 0 || conflicts != 9-writeAttempts {
		t.Errorf("got error %d, %d conflicts left", code, conflicts)
	}
}

func TestStationCovers(t *testing.T) {
	cloud := &fakeSpace{}
	cover := func() string {
		t.Helper()
		_, stations := radio(t, cloud, "get", nil)
		if len(stations) != 1 {
			t.Fatalf("got %+v", stations)
		}
		if stations[0].CoverArt == nil {
			return ""
		}
		return *stations[0].CoverArt
	}
	const picture = "s$personal!picture"
	const link = "https://cloud.example.com/dav/spaces/s$personal%21picture"
	station := url.Values{"name": {"One"}, "streamUrl": {"http://one.example.com"}, "coverArt": {picture}}
	radio(t, cloud, "create", station)
	if got := cover(); got != picture || !strings.Contains(cloud.content, `"image": "`+link+`"`) {
		t.Errorf("got %q with %s", got, cloud.content)
	}
	_, stations := radio(t, cloud, "get", nil)
	station.Set("id", stations[0].Id)

	for _, test := range []struct {
		change       func()
		cover, image string
	}{
		{func() { station.Del("coverArt") }, picture, link},
		{func() { station.Set("coverArt", "al-one") }, picture, link},
		{func() { station.Set("coverArt", "s$personal!picture/../other") }, picture, link},
		{func() { station.Set("coverArt", "") }, "", ""},
	} {
		test.change()
		radio(t, cloud, "update", station)
		if got := cover(); got != test.cover || strings.Contains(cloud.content, `"image"`) != (test.image != "") || !strings.Contains(cloud.content, test.image) {
			t.Errorf("%v: got %q with %s", station, got, cloud.content)
		}
	}
}

func TestInitiatorReachesOpenCloud(t *testing.T) {
	for _, want := range []string{"tab-1", ""} {
		var got []string
		handler := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
			got = append(got, r.Header.Get("Initiator-ID"))
			(&fakeSpace{}).ServeHTTP(w, r)
		})
		r := httptest.NewRequest(http.MethodGet, "/rest/getInternetRadioStations?u=alan&p=token", nil)
		r.Header.Set("Initiator-ID", want)
		handler.ServeHTTP(httptest.NewRecorder(), r)
		if !slices.Equal(got, []string{want, want}) {
			t.Errorf("got %q, want %q on every request", got, want)
		}
	}
}
