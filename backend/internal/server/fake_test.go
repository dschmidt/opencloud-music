package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
)

const (
	personal = "s$personal"
	project  = "s$project"
)

// fakeFile is a file in fakeCloud. path is the one in the space, share is the
// folder of a received share.
type fakeFile struct {
	id, share, path, mime string
	title                 string
	content               string
	size                  int
	version               int
	readonly              bool
}

// fakeCloud is an OpenCloud with files in memory.
type fakeCloud struct {
	t     *testing.T
	mu    sync.Mutex
	files []*fakeFile
	dirs  map[string]bool
	// beforeWrite runs in front of a write to an existing file.
	beforeWrite func()
	writes      int
	// unindexed are the IDs of the files that the search doesn't know yet.
	unindexed []string
}

func newFakeCloud(t *testing.T, files ...*fakeFile) *fakeCloud {
	return &fakeCloud{t: t, files: files, dirs: map[string]bool{}}
}

func song(id, path, title string) *fakeFile {
	return &fakeFile{id: id, path: path, mime: "audio/mpeg", title: title}
}

func list(id, path string, lines ...string) *fakeFile {
	return &fakeFile{id: id, path: path, mime: "application/vnd.apple.mpegurl", content: strings.Join(lines, "\n") + "\n"}
}

func (c *fakeCloud) byID(id string) *fakeFile {
	i := slices.IndexFunc(c.files, func(f *fakeFile) bool { return f.id == id })
	if i < 0 {
		return nil
	}
	return c.files[i]
}

func (c *fakeCloud) contentOf(id string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if f := c.byID(id); f != nil {
		return f.content
	}
	return "gone"
}

func (c *fakeCloud) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	defer c.mu.Unlock()
	id := path.Base(r.URL.Path)
	space, _, _ := strings.Cut(id, "!")
	switch r.URL.Path {
	case "/graph/v1.0/me":
		_, _ = io.WriteString(w, `{"onPremisesSamAccountName":"alan"}`)
	case "/graph/v1.0/me/drives":
		_, _ = fmt.Fprintf(w, `{"value":[{"id":%q,"driveType":"project"},{"id":%q,"driveType":"personal"}]}`, project, personal)
	case "/graph/v1beta1/search/query":
		c.search(w, r)
	case "/graph/v1.0/drives/" + space + "/items/" + id:
		file := c.byID(id)
		if file == nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(file.item())
	default:
		c.webDAV(w, r)
	}
}

func (f *fakeFile) item() map[string]any {
	space, _, _ := strings.Cut(f.id, "!")
	return map[string]any{
		"id": f.id, "name": path.Base(f.path), "size": max(f.size, len(f.content)), "file": map[string]any{"mimeType": f.mime},
		"parentReference": map[string]any{"id": space + "!folder", "path": path.Dir(f.path)},
	}
}

var term = regexp.MustCompile(`\b(id|name):"((?:[^"]|"")*)"`)

func (c *fakeCloud) search(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Requests []struct {
			Query      struct{ QueryString string }
			From, Size int
		}
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		c.t.Error(err)
	}
	terms := map[string][]string{}
	for _, m := range term.FindAllStringSubmatch(body.Requests[0].Query.QueryString, -1) {
		terms[m[1]] = append(terms[m[1]], strings.ReplaceAll(m[2], `""`, `"`))
	}
	hits := []any{}
	for _, f := range c.files {
		named := func(pattern string) bool { ok, _ := path.Match(pattern, path.Base(f.path)); return ok }
		if terms["id"] != nil && !slices.Contains(terms["id"], f.id) ||
			terms["name"] != nil && !slices.ContainsFunc(terms["name"], named) ||
			slices.Contains(c.unindexed, f.id) {
			continue
		}
		item := f.item()
		if f.title != "" {
			item["audio"] = map[string]any{"title": f.title, "artist": "Artist", "album": "Album", "duration": 5000}
		}
		if f.share != "" {
			item["remoteItem"] = map[string]any{"path": f.share}
			item["parentReference"] = map[string]any{"path": path.Join("/", strings.TrimPrefix(path.Dir(f.path), f.share))}
		}
		if !f.readonly {
			item["@libre.graph.permissions.actions.allowedValues"] = []string{writeAction}
		}
		hits = append(hits, map[string]any{"resource": item})
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"value": []any{map[string]any{"hitsContainers": []any{map[string]any{
		"hits": page(hits, body.Requests[0].From, body.Requests[0].Size), "total": len(hits),
	}}}}})
}

func (c *fakeCloud) webDAV(w http.ResponseWriter, r *http.Request) {
	id, below, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/dav/spaces/"), "/")
	file := c.byID(id)
	if below != "" {
		i := slices.IndexFunc(c.files, func(f *fakeFile) bool { return strings.HasPrefix(f.id, id+"!") && f.path == "/"+below })
		if i >= 0 {
			file = c.files[i]
		}
	}
	etag := func(f *fakeFile) string { return fmt.Sprintf(`"%d"`, f.version) }
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		if file == nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if file.size > 0 {
			c.t.Errorf("read %s", file.path)
		}
		w.Header().Set("ETag", etag(file))
		_, _ = io.WriteString(w, file.content)
	case "PROPFIND":
		if file == nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		permissions := "RDNVWZP"
		if file.readonly {
			permissions = ""
		}
		w.WriteHeader(http.StatusMultiStatus)
		_, _ = fmt.Fprintf(w, `<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:propstat><d:prop>`+
			`<oc:permissions>%s</oc:permissions></d:prop></d:propstat></d:response></d:multistatus>`, permissions)
	case "MKCOL":
		if c.dirs[id+"/"+below] {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		c.dirs[id+"/"+below] = true
		w.WriteHeader(http.StatusCreated)
	case http.MethodPut:
		if file == nil {
			if !c.dirs[id+"/"+path.Dir(below)] {
				w.WriteHeader(http.StatusConflict)
				return
			}
			file = list(fmt.Sprintf("%s!new%d", id, len(c.files)), "/"+below)
			c.files = append(c.files, file)
		} else if c.beforeWrite != nil {
			c.beforeWrite()
		}
		if match := r.Header.Get("If-Match"); match != "" && match != etag(file) {
			w.WriteHeader(http.StatusPreconditionFailed)
			return
		}
		content, _ := io.ReadAll(r.Body)
		file.content = string(content)
		file.version++
		c.writes++
		w.Header().Set("OC-FileId", file.id)
		w.WriteHeader(http.StatusCreated)
	case "MOVE":
		name, _ := url.PathUnescape(path.Base(r.Header.Get("Destination")))
		target := path.Join(path.Dir(file.path), name)
		if slices.ContainsFunc(c.files, func(f *fakeFile) bool { return f.path == target }) {
			w.WriteHeader(http.StatusPreconditionFailed)
			return
		}
		file.path = target
		w.WriteHeader(http.StatusCreated)
	case http.MethodDelete:
		c.files = slices.DeleteFunc(c.files, func(f *fakeFile) bool { return f == file })
		w.WriteHeader(http.StatusNoContent)
	}
}

func (c *fakeCloud) handler() http.Handler { return handlerFor(c.t, c.ServeHTTP) }
