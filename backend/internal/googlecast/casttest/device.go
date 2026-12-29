// Package casttest is a Cast device for tests: it answers a sender as a device with a media
// app does, and plays nothing.
package casttest

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"math/big"
	"net"
	"sync"
	"testing"
	"time"

	"github.com/dschmidt/opencloud-music/internal/googlecast"
)

const (
	sessionID = "session-1"
	transport = "transport-1"
)

// Device is the fake, listening at Addr.
type Device struct {
	Addr string

	mu      sync.Mutex
	appID   string
	level   float64
	media   map[string]any
	state   string
	time    float64
	since   time.Time
	session int
	types   []string
}

// Start serves a device until the test ends.
func Start(t *testing.T) *Device {
	t.Helper()
	device, stop, err := Listen("127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(stop)
	return device
}

// Listen serves a device at addr until stop gets called.
func Listen(addr string) (device *Device, stop func(), err error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(1), NotAfter: time.Now().Add(24 * time.Hour)}
	certificate, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return nil, nil, err
	}
	listener, err := tls.Listen("tcp", addr, &tls.Config{
		Certificates: []tls.Certificate{{Certificate: [][]byte{certificate}, PrivateKey: key}},
		MinVersion:   tls.VersionTLS12,
	})
	if err != nil {
		return nil, nil, err
	}
	device = &Device{Addr: listener.Addr().String(), level: 0.3}
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go device.serve(conn)
		}
	}()
	return device, func() { _ = listener.Close() }, nil
}

// State is what the device does, for a look from outside.
type State struct {
	Running bool     `json:"running"`
	Level   float64  `json:"level"`
	Loaded  string   `json:"loaded"`
	Player  string   `json:"player"`
	Types   []string `json:"types"`
}

// State tells what the device does.
func (d *Device) State() State {
	d.mu.Lock()
	defer d.mu.Unlock()
	address, _ := d.media["contentId"].(string)
	state := State{Running: d.appID != "", Level: d.level, Loaded: address, Types: append([]string{}, d.types...)}
	if d.media != nil {
		state.Player = d.state
	}
	return state
}

// Loaded is the address of the media the device was asked to play last.
func (d *Device) Loaded() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	address, _ := d.media["contentId"].(string)
	return address
}

// Types are the media messages the device got, in their order.
func (d *Device) Types() []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return append([]string(nil), d.types...)
}

// Level is the volume of the device.
func (d *Device) Level() float64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.level
}

// Running tells whether the app runs.
func (d *Device) Running() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.appID != ""
}

func (d *Device) serve(conn net.Conn) {
	defer func() { _ = conn.Close() }()
	for {
		m, err := googlecast.ReadMessage(conn)
		if err != nil {
			return
		}
		var payload map[string]any
		if json.Unmarshal([]byte(m.Payload), &payload) != nil {
			continue
		}
		answer := d.answer(m.Namespace, payload)
		if answer == nil {
			continue
		}
		answer["requestId"] = payload["requestId"]
		data, _ := json.Marshal(answer)
		reply := googlecast.Message{Source: m.Destination, Destination: m.Source, Namespace: m.Namespace, Payload: string(data)}
		if _, err := conn.Write(reply.Marshal()); err != nil {
			return
		}
	}
}

func (d *Device) answer(namespace string, payload map[string]any) map[string]any {
	d.mu.Lock()
	defer d.mu.Unlock()
	kind, _ := payload["type"].(string)
	switch namespace {
	case "urn:x-cast:com.google.cast.tp.heartbeat":
		if kind == "PING" {
			return map[string]any{"type": "PONG"}
		}
	case "urn:x-cast:com.google.cast.receiver":
		switch kind {
		case "LAUNCH":
			d.appID, _ = payload["appId"].(string)
		case "STOP":
			d.appID, d.media = "", nil
		case "SET_VOLUME":
			volume, _ := payload["volume"].(map[string]any)
			if level, ok := volume["level"].(float64); ok {
				d.level = level
			}
		}
		return d.receiverStatus()
	case "urn:x-cast:com.google.cast.media":
		d.types = append(d.types, kind)
		switch kind {
		case "LOAD":
			d.media, _ = payload["media"].(map[string]any)
			d.session++
			d.time, _ = payload["currentTime"].(float64)
			d.state = "PAUSED"
			if autoplay, _ := payload["autoplay"].(bool); autoplay {
				d.state = "PLAYING"
			}
		case "PLAY":
			d.time, d.state = d.now(), "PLAYING"
		case "PAUSE":
			d.time, d.state = d.now(), "PAUSED"
		case "SEEK":
			d.time, _ = payload["currentTime"].(float64)
		case "STOP":
			d.media = nil
		}
		d.since = time.Now()
		return d.mediaStatus()
	}
	return nil
}

// now is where the media is: time passes while it plays.
func (d *Device) now() float64 {
	if d.state != "PLAYING" || d.since.IsZero() {
		return d.time
	}
	return d.time + time.Since(d.since).Seconds()
}

func (d *Device) receiverStatus() map[string]any {
	applications := []any{}
	if d.appID != "" {
		applications = append(applications, map[string]any{"appId": d.appID, "sessionId": sessionID, "transportId": transport})
	}
	return map[string]any{"type": "RECEIVER_STATUS", "status": map[string]any{
		"applications": applications,
		"volume":       map[string]any{"level": d.level, "muted": false},
	}}
}

func (d *Device) mediaStatus() map[string]any {
	statuses := []any{}
	if d.media != nil {
		statuses = append(statuses, map[string]any{
			"mediaSessionId": d.session,
			"playerState":    d.state,
			"currentTime":    d.now(),
			"media":          map[string]any{"contentId": d.media["contentId"]},
		})
	}
	return map[string]any{"type": "MEDIA_STATUS", "status": statuses}
}
