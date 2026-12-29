package shell

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/dschmidt/opencloud-music/internal/googlecast/casttest"
)

type event struct{ name, data string }

// page is what presentation.js does: it reports a device, opens a connection and reads it.
type page struct {
	t      *testing.T
	shell  *httptest.Server
	events chan event
	id     string
}

func openPage(t *testing.T, device *casttest.Device) *page {
	t.Helper()
	mux := http.NewServeMux()
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	newPresentation(server.URL, server.Client()).routes(mux)
	p := &page{t: t, shell: server, events: make(chan event, 64)}
	p.do(http.MethodPut, "receivers/kitchen", fmt.Sprintf(`{"name":"Kitchen","addr":%q}`, device.Addr))

	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	query := url.Values{"receiver": {"kitchen"}, "url": {"cast:CC1AD845?clientId=1"}}
	request, _ := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+presentationPath+"connections?"+query.Encode(), nil)
	response, err := server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		defer func() { _ = response.Body.Close() }()
		defer close(p.events)
		lines := bufio.NewScanner(response.Body)
		lines.Buffer(nil, 1<<20)
		var name string
		for lines.Scan() {
			if rest, ok := strings.CutPrefix(lines.Text(), "event: "); ok {
				name = rest
			} else if rest, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
				p.events <- event{name, rest}
			}
		}
	}()
	p.id = p.next("open-connection")
	return p
}

func (p *page) do(method, path, body string) {
	p.t.Helper()
	request, _ := http.NewRequest(method, p.shell.URL+presentationPath+path, bytes.NewBufferString(body))
	response, err := p.shell.Client().Do(request)
	if err != nil {
		p.t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode >= 300 {
		p.t.Fatalf("%s %s answers %d", method, path, response.StatusCode)
	}
}

func (p *page) next(name string) string {
	p.t.Helper()
	select {
	case got, open := <-p.events:
		if !open {
			p.t.Fatalf("the connection closed, waiting for %s", name)
		}
		if got.name != name {
			p.t.Fatalf("got the event %s (%s), want %s", got.name, got.data, name)
		}
		return got.data
	case <-time.After(5 * time.Second):
		p.t.Fatalf("no event %s", name)
		return ""
	}
}

type received struct {
	Type           string
	SequenceNumber *int
	Message        struct {
		Type      string
		SessionID string
		Receiver  struct {
			FriendlyName string
			Volume       struct{ Level float64 }
		}
		Status []struct {
			PlayerState string
			Media       struct{ ContentID string }
		}
	}
}

func (p *page) message() received {
	p.t.Helper()
	var got received
	if err := json.Unmarshal([]byte(p.next("message")), &got); err != nil {
		p.t.Fatal(err)
	}
	return got
}

func (p *page) send(sequence int, message string) {
	p.t.Helper()
	p.do(http.MethodPost, "connections/"+p.id+"/messages",
		fmt.Sprintf(`{"type":"v2_message","sequenceNumber":%d,"message":%s}`, sequence, message))
}

func TestAConnectionStartsTheAppAndTellsThePageItsSession(t *testing.T) {
	device := casttest.Start(t)
	p := openPage(t, device)

	session := p.message()
	if session.Type != "new_session" || session.Message.SessionID != "session-1" ||
		session.Message.Receiver.FriendlyName != "Kitchen" || session.Message.Receiver.Volume.Level != 0.3 {
		t.Errorf("unexpected session: %+v", session)
	}
	if !device.Running() {
		t.Error("the app does not run")
	}
}

func TestADeviceFetchesMediaFromTheRelayAndThePageHearsItsOwnAddress(t *testing.T) {
	music := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("p") != "secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		http.ServeContent(w, r, "song.mp3", time.Time{}, strings.NewReader("0123456789"))
	}))
	t.Cleanup(music.Close)
	device := casttest.Start(t)
	p := openPage(t, device)
	p.message()
	song := music.URL + "/rest/stream?id=1&p=secret"

	p.send(7, fmt.Sprintf(`{"type":"LOAD","sessionId":"session-1","media":{"contentId":%q,"contentType":"audio/mpeg"},"autoplay":true,"currentTime":3}`, song))

	status := p.message()
	if status.SequenceNumber == nil || *status.SequenceNumber != 7 || status.Message.Type != "MEDIA_STATUS" ||
		status.Message.Status[0].PlayerState != "PLAYING" || status.Message.Status[0].Media.ContentID != song {
		t.Errorf("unexpected status: %+v", status)
	}
	ticket := device.Loaded()
	if strings.Contains(ticket, "secret") || strings.Contains(ticket, music.URL) {
		t.Fatalf("the device got %s", ticket)
	}
	request, _ := http.NewRequest(http.MethodGet, ticket, nil)
	request.Header.Set("Range", "bytes=2-4")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if response.StatusCode != http.StatusPartialContent || string(body) != "234" {
		t.Errorf("the relay answers %d %q", response.StatusCode, body)
	}
}

func TestMessagesOfThePageReachTheDeviceAsItNamesThem(t *testing.T) {
	device := casttest.Start(t)
	p := openPage(t, device)
	p.message()
	p.send(1, `{"type":"LOAD","media":{"contentId":"https://music.test/a.mp3"},"autoplay":false}`)
	p.message()

	p.send(2, `{"type":"PLAY","mediaSessionId":1}`)
	if got := p.message(); got.Message.Status[0].PlayerState != "PLAYING" || *got.SequenceNumber != 2 {
		t.Errorf("unexpected status after play: %+v", got)
	}
	p.send(3, `{"type":"STOP_MEDIA","mediaSessionId":1}`)
	if got := p.message(); len(got.Message.Status) != 0 || *got.SequenceNumber != 3 {
		t.Errorf("unexpected status after stop: %+v", got)
	}
	if got := strings.Join(device.Types(), " "); got != "LOAD PLAY STOP" {
		t.Errorf("the device got %s", got)
	}
}

func TestTheVolumeIsTheOneOfTheDevice(t *testing.T) {
	device := casttest.Start(t)
	p := openPage(t, device)
	p.message()

	p.send(4, `{"type":"SET_VOLUME","volume":{"level":0.1}}`)

	var update, answer *received
	for update == nil || answer == nil {
		got := p.message()
		if got.Type == "update_session" {
			update = &got
		} else {
			answer = &got
		}
	}
	if device.Level() != 0.1 || update.Message.Receiver.Volume.Level != 0.1 {
		t.Errorf("the device is at %v, the page heard %+v", device.Level(), update)
	}
	if answer.SequenceNumber == nil || *answer.SequenceNumber != 4 || answer.Message.Type != "" {
		t.Errorf("unexpected answer: %+v", answer)
	}
}

func TestTerminatingStopsTheAppAndClosesTheConnection(t *testing.T) {
	device := casttest.Start(t)
	p := openPage(t, device)
	p.message()

	p.do(http.MethodPost, "connections/"+p.id+"/terminate", "")

	select {
	case _, open := <-p.events:
		for open {
			_, open = <-p.events
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the connection stays open")
	}
	if device.Running() {
		t.Error("the app still runs")
	}
}

func TestAForeignPageGetsNothing(t *testing.T) {
	mux := http.NewServeMux()
	newPresentation("http://127.0.0.1:1234", http.DefaultClient).routes(mux)
	request := httptest.NewRequest(http.MethodGet, presentationPath+"receivers", nil)
	request.Header.Set("Origin", "https://elsewhere.test")
	recorder := httptest.NewRecorder()
	mux.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusForbidden {
		t.Errorf("a foreign page gets %d", recorder.Code)
	}
}
