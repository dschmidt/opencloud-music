package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
)

func searchRouter(t *testing.T) http.Handler {
	t.Helper()

	type aggregation struct {
		Size            *int
		SubAggregations []aggregation `json:"@libre.graph.subAggregations"`
	}
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				From, Size   int
				Aggregations []aggregation
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		w.Header().Set("Content-Type", "application/json")
		if len(req.Aggregations) > 0 {
			if req.Aggregations[0].Size != nil || req.Aggregations[0].SubAggregations[0].Size != nil {
				t.Error("the aggregations are limited")
			}
			_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
				{"key":"A","count":2,"@libre.graph.subAggregations":[{"field":"audio.album","buckets":[{"key":"A1","count":1},{"key":"A2","count":1}]}]},
				{"key":"B","count":1,"@libre.graph.subAggregations":[{"field":"audio.album","buckets":[{"key":"B1","count":1}]}]}]}]}]}]}`))
			return
		}
		hits := []string{`{"resource":{"id":"1","name":"S1.mp3"}}`, `{"resource":{"id":"2","name":"S2.mp3"}}`, `{"resource":{"id":"3","name":"S3.mp3"}}`}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[` + strings.Join(page(hits, req.From, req.Size), ",") + `]}]}]}`))
	})
	return router
}

type searchResult struct{ Artists, Albums, Songs []string }

func search3(t *testing.T, router http.Handler, params string) searchResult {
	t.Helper()

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/search3?f=json&u=alan&p=token&query=x"+params, nil))

	type named struct{ Name, ID string }
	var got struct {
		Response struct {
			Status string
			Result struct{ Artist, Album, Song []named } `json:"searchResult3"`
		} `json:"subsonic-response"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Response.Status != "ok" {
		t.Fatalf("got %s", rec.Body.String())
	}
	var res searchResult
	for _, a := range got.Response.Result.Artist {
		res.Artists = append(res.Artists, a.Name)
	}
	for _, a := range got.Response.Result.Album {
		res.Albums = append(res.Albums, a.Name)
	}
	for _, s := range got.Response.Result.Song {
		res.Songs = append(res.Songs, s.ID)
	}
	return res
}

func TestSearch3Offsets(t *testing.T) {
	router := searchRouter(t)
	for params, want := range map[string]searchResult{
		"": {[]string{"A", "B"}, []string{"A1", "A2", "B1"}, []string{"1", "2", "3"}},
		"&artistCount=1&albumCount=2&songCount=2":                                             {[]string{"A"}, []string{"A1", "A2"}, []string{"1", "2"}},
		"&artistCount=1&artistOffset=1&albumCount=2&albumOffset=2&songCount=2&songOffset=2":   {[]string{"B"}, []string{"B1"}, []string{"3"}},
		"&artistCount=1&artistOffset=9&albumCount=2&albumOffset=9&songCount=2&songOffset=999": {},
	} {
		if got := search3(t, router, params); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", params, got, want)
		}
	}
}

func TestMusicFolder(t *testing.T) {
	var queries []string
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct{ Query struct{ QueryString string } }
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		queries = append(queries, body.Requests[0].Query.QueryString)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
			{"key":"A","@libre.graph.subAggregations":[{"field":"audio.album","buckets":[{"key":"A1"}]}]}]}]}]}]}`))
	})
	for list, searches := range map[string]int{
		"getAlbumList2?type=newest":                           2,
		"getAlbumList2?type=byGenre&genre=g":                  1,
		"getAlbumList2?type=byYear&fromYear=1990&toYear=2000": 1,
		"getArtists?":             1,
		"getRandomSongs?genre=g":  2,
		"getSongsByGenre?genre=g": 1,
		"search3?query=x":         2,
	} {
		for params, scope := range map[string]string{
			"":                         "",
			"&musicFolderId=":          "",
			"&musicFolderId=1":         "",
			"&musicFolderId=a$b":       ` AND scope:"a$b"`,
			"&musicFolderId=a$b!c":     ` AND scope:"a$b!c"`,
			"&musicFolderId=x%22+OR+y": ` AND scope:"x"" OR y"`,
		} {
			queries = nil
			router.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/rest/"+list+"&f=json&u=alan&p=token"+params, nil))
			if len(queries) != searches {
				t.Errorf("%s%s: got %d searches, want %d", list, params, len(queries), searches)
			}
			for _, query := range queries {
				if !strings.HasPrefix(query, allSongs+scope) || scope == "" && strings.Contains(query, "scope:") {
					t.Errorf("%s%s: asks for %s", list, params, query)
				}
			}
		}
	}
}

func TestSearch3ZeroCounts(t *testing.T) {
	router := searchRouter(t)
	for params, want := range map[string]searchResult{
		"&artistCount=0&albumCount=0": {Songs: []string{"1", "2", "3"}},
		"&artistCount=0&songCount=0":  {Albums: []string{"A1", "A2", "B1"}},
		"&albumCount=0&songCount=0":   {Artists: []string{"A", "B"}},
	} {
		if got := search3(t, router, params); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", params, got, want)
		}
	}
}

func TestNewestAlbums(t *testing.T) {
	const albums, songs = 700, 1400 // two songs each, the last album is the newest
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				From, Size     int
				Aggregations   []any
				SortProperties []struct {
					Name         string
					IsDescending bool
				}
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		w.Header().Set("Content-Type", "application/json")
		if len(req.Aggregations) > 0 {
			buckets := make([]string, albums)
			for i := range buckets {
				buckets[i] = fmt.Sprintf(`{"key":"Album %d","count":2}`, i+1)
			}
			_, _ = fmt.Fprintf(w, `{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
				{"key":"A","@libre.graph.subAggregations":[{"field":"audio.album","buckets":[%s]}]}]}]}]}]}`, strings.Join(buckets, ","))
			return
		}
		if len(req.SortProperties) != 1 || req.SortProperties[0].Name != "lastModifiedDateTime" || !req.SortProperties[0].IsDescending {
			t.Errorf("sorted by %v", req.SortProperties)
		}
		hits := make([]string, songs)
		for i := range hits {
			hits[i] = fmt.Sprintf(`{"resource":{"id":"%d","name":"S.mp3","audio":{"artist":"A","album":"Album %d"}}}`, i, albums-i/2)
		}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[` + strings.Join(page(hits, req.From, req.Size), ",") + `]}]}]}`))
	})

	for params, want := range map[string][]string{
		"&size=2":              {"Album 700", "Album 699"},
		"&size=2&offset=400":   {"Album 300", "Album 299"},
		"&size=500&offset=698": {"Album 2", "Album 1"},
	} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getAlbumList2?f=json&u=alan&p=token&type=newest"+params, nil))
		var got struct {
			Response struct {
				List struct{ Album []struct{ Name string } } `json:"albumList2"`
			} `json:"subsonic-response"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		var names []string
		for _, a := range got.Response.List.Album {
			names = append(names, a.Name)
		}
		if !reflect.DeepEqual(names, want) {
			t.Errorf("%s: got %v, want %v", params, names, want)
		}
	}
}

func TestAlbumsByYear(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, _ *http.Request) {
		album := func(name string, year int) string {
			return fmt.Sprintf(`{"key":"%s","count":1,"@libre.graph.subAggregations":[
				{"field":"audio.year","@libre.graph.metric":{"kind":"max","value":%d}}]}`, name, year)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
			{"key":"A","@libre.graph.subAggregations":[{"field":"audio.album","buckets":[%s,%s]}]},
			{"key":"B","@libre.graph.subAggregations":[{"field":"audio.album","buckets":[%s,%s]}]}]}]}]}]}`,
			album("Old", 1990), album("Young", 2010), album("Middle", 2000), album("Twin", 2000))
	})

	for params, want := range map[string][]string{
		"&fromYear=1980&toYear=2020": {"Old", "Middle", "Twin", "Young"},
		"&fromYear=2020&toYear=1980": {"Young", "Middle", "Twin", "Old"},
	} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getAlbumList2?f=json&u=alan&p=token&type=byYear"+params, nil))
		var got struct {
			Response struct {
				List struct{ Album []struct{ Name string } } `json:"albumList2"`
			} `json:"subsonic-response"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		var names []string
		for _, a := range got.Response.List.Album {
			names = append(names, a.Name)
		}
		if !reflect.DeepEqual(names, want) {
			t.Errorf("%s: got %v, want %v", params, names, want)
		}
	}
}

func TestRandomSongs(t *testing.T) {
	const artists, songsPerArtist = 120, 100
	library := artists * songsPerArtist
	var from, narrowed, start, end int
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				From, Size         int
				Query              struct{ QueryString string }
				Aggregations       []any
				AggregationFilters []string
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		if req.Query.QueryString != "mediatype:audio AND NOT (NOT audio.artist:*)" {
			t.Errorf("asks for %s", req.Query.QueryString)
		}
		w.Header().Set("Content-Type", "application/json")
		if len(req.Aggregations) > 0 {
			if req.Size != 0 {
				t.Errorf("counts the songs with %d hits", req.Size)
			}
			buckets := make([]string, artists)
			for i := range buckets {
				buckets[i] = fmt.Sprintf(`{"key":"%d","count":%d,"aggregationFilterToken":"t%d"}`, i, songsPerArtist, i)
			}
			_, _ = fmt.Fprintf(w, `{"value":[{"hitsContainers":[{"total":%d,"aggregations":[{"field":"audio.artist","buckets":[%s]}]}]}]}`,
				library, strings.Join(buckets, ","))
			return
		}
		songs := library
		if len(req.AggregationFilters) == 1 {
			narrowed++
			tokens := strings.Split(strings.TrimSuffix(strings.TrimPrefix(req.AggregationFilters[0], "audio.artist:or("), ")"), ",")
			songs = len(tokens) * songsPerArtist
		}
		if req.From+req.Size > min(songs, 10000) {
			t.Errorf("hits %d to %d of %d", req.From, req.From+req.Size, songs)
		}
		from = max(from, req.From)
		if req.From == 0 {
			start++
		}
		if req.From+req.Size == songs {
			end++
		}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[{"resource":{"id":"1","name":"S.mp3"}}]}]}]}`))
	})
	play := func() {
		for range 600 {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/getRandomSongs?f=json&u=alan&p=token", nil))
			if !strings.Contains(rec.Body.String(), `"id":"1"`) {
				t.Fatalf("got %s", rec.Body.String())
			}
		}
	}

	play()
	if narrowed != 600 || from < 2000 {
		t.Errorf("%d times by artist, up to hit %d", narrowed, from)
	}

	library, from, narrowed, start, end = 9000, 0, 0, 0, 0
	play()
	if narrowed != 0 || from < 5000 {
		t.Errorf("small library: %d times narrowed, up to hit %d", narrowed, from)
	}
	if start < 3 || end < 3 {
		t.Errorf("the first song played %d times, the last one %d times", start, end)
	}
}

func TestSongsHaveAnArtist(t *testing.T) {
	var queries []string
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				Query        struct{ QueryString string }
				Aggregations []struct{ Field string }
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		if len(req.Aggregations) == 0 || req.Aggregations[0].Field == "audio.genre" {
			queries = append(queries, req.Query.QueryString)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"total":1,"hits":[{"resource":{"id":"1","name":"S.mp3"}}]}]}]}`))
	})
	for _, list := range []string{"search3?query=", "search3?query=x", "getSongsByGenre?genre=g", "getRandomSongs?size=1", "getGenres?"} {
		queries = nil
		router.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/rest/"+list+"&f=json&u=alan&p=token", nil))
		if len(queries) == 0 {
			t.Errorf("%s: no search", list)
		}
		for _, query := range queries {
			if !strings.HasSuffix(query, " AND NOT (NOT audio.artist:*)") {
				t.Errorf("%s: asks for %s", list, query)
			}
		}
	}
}

func TestAlbumYear(t *testing.T) {
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct{ Aggregations []any }
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		w.Header().Set("Content-Type", "application/json")
		if len(body.Requests[0].Aggregations) == 0 {
			_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[
				{"resource":{"id":"1","name":"1.mp3","audio":{"track":1}}},
				{"resource":{"id":"2","name":"2.mp3","audio":{"track":2,"year":1999}}}]}]}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"aggregations":[{"field":"audio.artist","buckets":[
			{"key":"A","@libre.graph.subAggregations":[{"field":"audio.album","buckets":[
				{"key":"Dated","count":2,"@libre.graph.subAggregations":[
					{"field":"audio.duration","@libre.graph.metric":{"kind":"sum","value":90000}},
					{"field":"audio.year","@libre.graph.metric":{"kind":"max","value":1999}}]},
				{"key":"Undated","count":1,"@libre.graph.subAggregations":[
					{"field":"audio.year","@libre.graph.metric":{"kind":"max"}}]}]}]}]}]}]}]}`))
	})
	type album struct {
		ID, Name string
		Year     int
	}
	var got struct {
		Response struct {
			List  struct{ Album []album } `json:"albumList2"`
			Album album
		} `json:"subsonic-response"`
	}
	get := func(endpoint string) string {
		t.Helper()
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/rest/"+endpoint+"&f=json&u=alan&p=token", nil))
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		return rec.Body.String()
	}

	body := get("getAlbumList2?type=alphabeticalByName")
	albums := got.Response.List.Album
	if len(albums) != 2 || albums[0].Year != 1999 || strings.Count(body, `"year"`) != 1 {
		t.Fatalf("got %s", body)
	}
	if body = get("getAlbum?id=" + albums[0].ID); got.Response.Album.Year != 1999 {
		t.Fatalf("got %s", body)
	}
}

func TestSearch3ManySongs(t *testing.T) {
	// The library in the order of the list, a song has its place as ID: 200
	// artists, then 400 songs without an artist. Artist 100 has 9800 songs, and
	// artist 150 has 40 albums of 300 songs and 2500 songs without an album.
	type song struct{ artist, album string }
	var library []song
	add := func(songs int, artist, album string) {
		for range songs {
			library = append(library, song{artist, album})
		}
	}
	for i := range 200 {
		artist := fmt.Sprintf("%03d", i)
		switch i {
		case 100:
			add(9800, artist, "a")
		case 150:
			for album := range 40 {
				add(300, artist, fmt.Sprintf("%02d", album))
			}
			add(2500, artist, "")
		default:
			add(29, artist, "a")
		}
	}
	add(400, "", "")
	values := map[string]func(song) string{
		"audio.artist": func(s song) string { return s.artist },
		"audio.album":  func(s song) string { return s.album },
	}
	var sortedBy []string
	router := handlerFor(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				From, Size         int
				Query              struct{ QueryString string }
				Aggregations       []struct{ Field string }
				AggregationFilters []string
				SortProperties     []struct{ Name string }
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		req := body.Requests[0]
		if req.Size > 500 || req.From+req.Size > 10000 {
			http.Error(w, "beyond the page or the result window", http.StatusBadRequest)
			return
		}
		var ids []int
		for id, s := range library {
			found := true
			for field, value := range values {
				if strings.Contains(req.Query.QueryString, "NOT "+field+":* AND ") && value(s) != "" {
					found = false
				}
				for _, filter := range req.AggregationFilters {
					tokens, ok := strings.CutPrefix(strings.TrimSuffix(filter, ")"), field+":or(")
					if ok && !slices.Contains(strings.Split(tokens, ","), "t"+value(s)) {
						found = false
					}
				}
			}
			if found {
				ids = append(ids, id)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		if len(req.Aggregations) > 0 {
			field := req.Aggregations[0].Field
			var buckets []string
			count := 0
			for i, id := range ids {
				count++
				key := values[field](library[id])
				if i < len(ids)-1 && values[field](library[ids[i+1]]) == key {
					continue
				}
				if key != "" {
					buckets = append(buckets, fmt.Sprintf(`{"key":%q,"count":%d,"aggregationFilterToken":"t%s"}`, key, count, key))
				}
				count = 0
			}
			_, _ = fmt.Fprintf(w, `{"value":[{"hitsContainers":[{"total":%d,"aggregations":[{"field":%q,"buckets":[%s]}]}]}]}`,
				len(ids), field, strings.Join(buckets, ","))
			return
		}
		sortedBy = nil
		for _, property := range req.SortProperties {
			sortedBy = append(sortedBy, property.Name)
		}
		var hits []string
		for _, id := range page(ids, req.From, req.Size) {
			hits = append(hits, fmt.Sprintf(`{"resource":{"id":"%d","name":"S.mp3"}}`, id))
		}
		_, _ = w.Write([]byte(`{"value":[{"hitsContainers":[{"hits":[` + strings.Join(hits, ",") + `]}]}]}`))
	})
	songs := func(params string) []string {
		t.Helper()
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet,
			"/rest/search3?f=json&u=alan&p=token&artistCount=0&albumCount=0"+params, nil))
		var got struct {
			Response struct {
				Result struct{ Song []struct{ ID string } } `json:"searchResult3"`
			} `json:"subsonic-response"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		var ids []string
		for _, song := range got.Response.Result.Song {
			ids = append(ids, song.ID)
		}
		return ids
	}

	for _, c := range []struct {
		params       string
		first, count int
	}{
		{"&query=&songCount=501", 0, 501},
		{"&query=&songCount=1200&songOffset=300", 300, 1200},
		{"&query=&songCount=500&songOffset=12500", 12500, 500},
		{"&query=&songCount=500&songOffset=23900", 23900, 500},
		{"&query=&songCount=500&songOffset=24100", 24100, 500},
		{"&query=&songCount=500&songOffset=28400", 28400, 500},
		{"&query=&songCount=500&songOffset=29900", 29900, 500},
		{"&query=&songCount=700&songOffset=30200", 30200, 242},
		{"&query=&songCount=20000", 0, 10000},
		{"&query=&songCount=20000&songOffset=7000", 7000, 10000},
		{"&query=&songCount=20000&songOffset=21000", 21000, 9442},
		{"&query=&songCount=10&songOffset=30442", 0, 0},
	} {
		got := songs(c.params)
		for i, id := range got {
			if id != strconv.Itoa(c.first+i) {
				t.Errorf("%s: song %d is %s", c.params, c.first+i, id)
				break
			}
		}
		if len(got) != c.count {
			t.Errorf("%s: got %d songs, want %d", c.params, len(got), c.count)
		}
	}
	if want := []string{"audio.artist", "audio.album", "audio.disc", "audio.track", "name"}; !reflect.DeepEqual(sortedBy, want) {
		t.Errorf("the library is sorted by %v", sortedBy)
	}
	if songs("&query=x"); sortedBy != nil {
		t.Errorf("a search is sorted by %v", sortedBy)
	}
}
