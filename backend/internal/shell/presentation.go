package shell

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dschmidt/opencloud-music/internal/googlecast"
)

const (
	presentationPath = "/api/presentation/"
	deviceLifetime   = 45 * time.Second
	launchTimeout    = 60 * time.Second
	commandTimeout   = 10 * time.Second
)

// presentation is the other end of presentation.js: the Presentation API for cast: URLs in a
// web view that has none. It finds the Cast devices, talks to them as the browser would, and
// speaks the messages a page exchanges with the browser over such a connection.
type presentation struct {
	origin string
	media  *relay

	mu          sync.Mutex
	discovering bool
	devices     map[string]*knownDevice
	watchers    map[chan struct{}]struct{}
	connections map[string]*connection
}

type knownDevice struct {
	googlecast.Device
	seen time.Time
	// reported by the system, which also tells when the device is gone
	reported bool
}

func newPresentation(origin string, client *http.Client) *presentation {
	return &presentation{
		origin:      origin,
		media:       &relay{client: client, targets: map[string]string{}},
		devices:     map[string]*knownDevice{},
		watchers:    map[chan struct{}]struct{}{},
		connections: map[string]*connection{},
	}
}

func (p *presentation) routes(mux *http.ServeMux) {
	own := func(handler http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			// only the page of the shell and the app around it, no other page that is open in a browser
			if origin := r.Header.Get("Origin"); origin != "" && origin != p.origin {
				http.Error(w, "foreign origin", http.StatusForbidden)
				return
			}
			handler(w, r)
		}
	}
	mux.HandleFunc("GET "+presentationPath+"receivers", own(p.receivers))
	mux.HandleFunc("PUT "+presentationPath+"receivers/{id}", own(p.report))
	mux.HandleFunc("DELETE "+presentationPath+"receivers/{id}", own(p.forget))
	mux.HandleFunc("GET "+presentationPath+"connections", own(p.connect))
	mux.HandleFunc("POST "+presentationPath+"connections/{id}/messages", own(p.message))
	mux.HandleFunc("POST "+presentationPath+"connections/{id}/terminate", own(p.terminate))
}

func (p *presentation) discover() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.discovering {
		return
	}
	p.discovering = true
	go googlecast.Discover(context.Background(), func(device googlecast.Device) {
		p.keep(device, false)
	})
	go func() {
		for range time.Tick(deviceLifetime / 3) {
			p.mu.Lock()
			gone := false
			for id, device := range p.devices {
				if !device.reported && time.Since(device.seen) > deviceLifetime {
					delete(p.devices, id)
					gone = true
				}
			}
			p.mu.Unlock()
			if gone {
				p.changed()
			}
		}
	}()
}

func (p *presentation) keep(device googlecast.Device, reported bool) {
	if device.ID == "" || device.Addr == "" {
		return
	}
	p.mu.Lock()
	known := p.devices[device.ID]
	isNew := known == nil || known.Device != device
	p.devices[device.ID] = &knownDevice{Device: device, seen: time.Now(), reported: reported || (known != nil && known.reported)}
	p.mu.Unlock()
	if isNew {
		p.changed()
	}
}

func (p *presentation) changed() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for watcher := range p.watchers {
		select {
		case watcher <- struct{}{}:
		default:
		}
	}
}

func (p *presentation) list() []googlecast.Device {
	p.mu.Lock()
	defer p.mu.Unlock()
	list := make([]googlecast.Device, 0, len(p.devices))
	for _, device := range p.devices {
		list = append(list, device.Device)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	return list
}

type stream struct {
	w       http.ResponseWriter
	flusher http.Flusher
}

func openStream(w http.ResponseWriter) (*stream, bool) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "no stream", http.StatusInternalServerError)
		return nil, false
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()
	return &stream{w: w, flusher: flusher}, true
}

func (s *stream) send(event, data string) {
	_, _ = fmt.Fprintf(s.w, "event: %s\ndata: %s\n\n", event, strings.ReplaceAll(data, "\n", " "))
	s.flusher.Flush()
}

func (p *presentation) receivers(w http.ResponseWriter, r *http.Request) {
	p.discover()
	events, ok := openStream(w)
	if !ok {
		return
	}
	watcher := make(chan struct{}, 1)
	p.mu.Lock()
	p.watchers[watcher] = struct{}{}
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		delete(p.watchers, watcher)
		p.mu.Unlock()
	}()
	for {
		data, _ := json.Marshal(p.list())
		events.send("receivers", string(data))
		select {
		case <-r.Context().Done():
			return
		case <-watcher:
		}
	}
}

// report takes a device the system found, where the shell cannot look for devices itself.
func (p *presentation) report(w http.ResponseWriter, r *http.Request) {
	var device googlecast.Device
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&device); err != nil || device.Addr == "" {
		http.Error(w, "a device needs an address", http.StatusBadRequest)
		return
	}
	device.ID = r.PathValue("id")
	p.keep(device, true)
	w.WriteHeader(http.StatusNoContent)
}

func (p *presentation) forget(w http.ResponseWriter, r *http.Request) {
	p.mu.Lock()
	delete(p.devices, r.PathValue("id"))
	p.mu.Unlock()
	p.changed()
	w.WriteHeader(http.StatusNoContent)
}

// connection is one PresentationConnection of the page.
type connection struct {
	session *googlecast.Session
	name    string
	out     chan string
	media   *relay

	mu sync.Mutex
	// the number the page counts a request by, by the one the device counts it by
	asked map[int]int
	// what the page calls the media that the device fetches from the relay
	handed map[string]string
}

type envelope struct {
	Type           string         `json:"type"`
	Message        map[string]any `json:"message,omitempty"`
	SequenceNumber *int           `json:"sequenceNumber,omitempty"`
}

func (c *connection) emit(value any) {
	data, _ := json.Marshal(value)
	select {
	case c.out <- string(data):
	default:
	}
}

func (c *connection) sessionMessage(kind string) {
	volume := c.session.Volume()
	c.emit(map[string]any{"type": kind, "message": map[string]any{
		"sessionId": c.session.ID,
		"receiver":  map[string]any{"friendlyName": c.name, "volume": volume},
	}})
}

func (p *presentation) connect(w http.ResponseWriter, r *http.Request) {
	p.mu.Lock()
	device := p.devices[r.URL.Query().Get("receiver")]
	p.mu.Unlock()
	events, ok := openStream(w)
	if !ok {
		return
	}
	appID, _, _ := strings.Cut(strings.TrimPrefix(r.URL.Query().Get("url"), "cast:"), "?")
	if device == nil || appID == "" {
		events.send("refused", "The device is not there")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), launchTimeout)
	session, err := googlecast.Launch(ctx, device.Addr, appID)
	cancel()
	if err != nil {
		events.send("refused", err.Error())
		return
	}
	defer session.Close()
	random := make([]byte, 16)
	_, _ = rand.Read(random)
	id := hex.EncodeToString(random)
	c := &connection{
		session: session,
		name:    device.Name,
		out:     make(chan string, 256),
		media:   p.media,
		asked:   map[int]int{},
		handed:  map[string]string{},
	}
	session.Handle(c.onMedia, func(googlecast.Volume) { c.sessionMessage("update_session") })
	p.mu.Lock()
	p.connections[id] = c
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		delete(p.connections, id)
		p.mu.Unlock()
		c.mu.Lock()
		defer c.mu.Unlock()
		for ticket := range c.handed {
			p.media.forget(ticket)
		}
	}()
	events.send("open-connection", id)
	c.sessionMessage("new_session")
	for {
		select {
		case data := <-c.out:
			events.send("message", data)
		case <-r.Context().Done():
			return
		case <-session.Done():
			return
		}
	}
}

func (p *presentation) connection(r *http.Request) *connection {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.connections[r.PathValue("id")]
}

func (p *presentation) terminate(w http.ResponseWriter, r *http.Request) {
	if c := p.connection(r); c != nil {
		ctx, cancel := context.WithTimeout(r.Context(), commandTimeout)
		defer cancel()
		_ = c.session.Stop(ctx)
		c.session.Close()
	}
	w.WriteHeader(http.StatusNoContent)
}

// mediaTypes are the messages for the media that the browser names differently than the device.
var mediaTypes = map[string]string{"STOP_MEDIA": "STOP", "MEDIA_GET_STATUS": "GET_STATUS", "MEDIA_SET_VOLUME": "SET_VOLUME"}

func (p *presentation) message(w http.ResponseWriter, r *http.Request) {
	c := p.connection(r)
	var sent envelope
	if c == nil || json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&sent) != nil {
		http.Error(w, "no such connection", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
	if sent.Type != "v2_message" || sent.Message == nil {
		return
	}
	kind, _ := sent.Message["type"].(string)
	_, forMedia := sent.Message["mediaSessionId"]
	answered := func(err error) {
		if err != nil {
			c.emit(envelope{Type: "v2_message", Message: map[string]any{"type": "INVALID_REQUEST", "reason": err.Error()}, SequenceNumber: sent.SequenceNumber})
			return
		}
		// the browser answers what it handles by itself with an empty message
		c.emit(envelope{Type: "v2_message", SequenceNumber: sent.SequenceNumber})
	}
	ctx, cancel := context.WithTimeout(context.Background(), commandTimeout)
	defer cancel()
	switch {
	case kind == "SET_VOLUME" && !forMedia:
		volume, _ := sent.Message["volume"].(map[string]any)
		answered(c.session.SetVolume(ctx, volume))
	case kind == "STOP":
		answered(c.session.Stop(ctx))
	default:
		c.toMedia(kind, sent)
	}
}

func (c *connection) toMedia(kind string, sent envelope) {
	if renamed, ok := mediaTypes[kind]; ok {
		sent.Message["type"] = renamed
	}
	if kind == "LOAD" {
		if media, ok := sent.Message["media"].(map[string]any); ok {
			c.relay(media, "contentId", true)
			if metadata, ok := media["metadata"].(map[string]any); ok {
				images, _ := metadata["images"].([]any)
				for _, image := range images {
					if image, ok := image.(map[string]any); ok {
						c.relay(image, "url", false)
					}
				}
			}
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	id, err := c.session.Media(sent.Message)
	if err != nil {
		return
	}
	if sent.SequenceNumber != nil {
		c.asked[id] = *sent.SequenceNumber
	}
}

// relay puts the address of the relay in place of the one of a media: a device reaches neither
// the shell nor what only this machine reaches, and gets no credentials of a music server.
func (c *connection) relay(holder map[string]any, key string, remember bool) {
	address, _ := holder[key].(string)
	if !strings.HasPrefix(address, "http://") && !strings.HasPrefix(address, "https://") {
		return
	}
	ticket, err := c.media.ticket(c.session.LocalIP, address)
	if err != nil {
		return
	}
	holder[key] = ticket
	c.mu.Lock()
	defer c.mu.Unlock()
	if remember {
		c.handed[ticket] = address
	} else {
		c.handed[ticket] = ""
	}
}

func (c *connection) onMedia(payload json.RawMessage) {
	var received map[string]any
	if json.Unmarshal(payload, &received) != nil {
		return
	}
	out := envelope{Type: "v2_message", Message: received}
	c.mu.Lock()
	if id, ok := received["requestId"].(float64); ok {
		if sequence, ok := c.asked[int(id)]; ok {
			delete(c.asked, int(id))
			out.SequenceNumber = &sequence
		}
	}
	statuses, _ := received["status"].([]any)
	for _, status := range statuses {
		status, _ := status.(map[string]any)
		media, _ := status["media"].(map[string]any)
		ticket, _ := media["contentId"].(string)
		if address := c.handed[ticket]; address != "" {
			media["contentId"] = address
		}
	}
	c.mu.Unlock()
	c.emit(out)
}

// relay hands media to the devices: it serves on every network of this machine, under addresses
// nobody can guess, what the page asked a device to play.
type relay struct {
	client *http.Client

	mu       sync.Mutex
	listener net.Listener
	targets  map[string]string
}

func (m *relay) ticket(local net.IP, target string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.listener == nil {
		listener, err := net.Listen("tcp", ":0")
		if err != nil {
			return "", err
		}
		m.listener = listener
		go func() { _ = http.Serve(listener, http.HandlerFunc(m.serve)) }()
	}
	random := make([]byte, 24)
	_, _ = rand.Read(random)
	token := hex.EncodeToString(random)
	port := m.listener.Addr().(*net.TCPAddr).Port
	ticket := (&url.URL{Scheme: "http", Host: net.JoinHostPort(local.String(), strconv.Itoa(port)), Path: "/" + token}).String()
	m.targets[token] = target
	return ticket, nil
}

func (m *relay) forget(ticket string) {
	if parsed, err := url.Parse(ticket); err == nil {
		m.mu.Lock()
		delete(m.targets, strings.TrimPrefix(parsed.Path, "/"))
		m.mu.Unlock()
	}
}

var relayedRequestHeaders = []string{"Range", "If-Range", "Icy-MetaData"}
var relayedResponseHeaders = []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag"}

func (m *relay) serve(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	target, ok := m.targets[strings.TrimPrefix(r.URL.Path, "/")]
	m.mu.Unlock()
	if !ok || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
		http.NotFound(w, r)
		return
	}
	request, err := http.NewRequestWithContext(r.Context(), r.Method, target, nil)
	if err != nil {
		http.Error(w, "bad target", http.StatusBadGateway)
		return
	}
	for _, name := range relayedRequestHeaders {
		if value := r.Header.Get(name); value != "" {
			request.Header.Set(name, value)
		}
	}
	response, err := m.client.Do(request)
	if err != nil {
		http.Error(w, "the media is out of reach", http.StatusBadGateway)
		return
	}
	defer func() { _ = response.Body.Close() }()
	for _, name := range relayedResponseHeaders {
		if value := response.Header.Get(name); value != "" {
			w.Header().Set(name, value)
		}
	}
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(response.StatusCode)
	_, _ = io.Copy(w, response.Body)
}
