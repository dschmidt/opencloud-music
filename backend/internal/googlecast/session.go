package googlecast

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"sync"
	"time"
)

const (
	connectionNamespace = "urn:x-cast:com.google.cast.tp.connection"
	heartbeatNamespace  = "urn:x-cast:com.google.cast.tp.heartbeat"
	receiverNamespace   = "urn:x-cast:com.google.cast.receiver"
	mediaNamespace      = "urn:x-cast:com.google.cast.media"

	platform       = "receiver-0"
	heartbeatEvery = 5 * time.Second
	silenceLimit   = 20 * time.Second
)

// Volume is the one of the device, not of a media.
type Volume struct {
	Level float64 `json:"level"`
	Muted bool    `json:"muted"`
}

// Session is an app that runs on a device, with the sender connected to it.
type Session struct {
	ID string
	// LocalIP is the address of this machine in the network of the device.
	LocalIP net.IP

	conn      net.Conn
	sender    string
	appID     string
	transport string

	writing sync.Mutex
	mu      sync.Mutex
	nextID  int
	waiting map[int]chan json.RawMessage
	volume  Volume

	onMedia  func(payload json.RawMessage)
	onVolume func(Volume)

	done     chan struct{}
	closing  sync.Once
	closeErr error
}

type receiverStatus struct {
	RequestID int    `json:"requestId"`
	Type      string `json:"type"`
	Reason    string `json:"reason"`
	Status    struct {
		Applications []struct {
			AppID       string `json:"appId"`
			SessionID   string `json:"sessionId"`
			TransportID string `json:"transportId"`
		} `json:"applications"`
		Volume *Volume `json:"volume"`
	} `json:"status"`
}

// Launch connects to the device at addr and starts the app there, or joins it when it runs.
func Launch(ctx context.Context, addr, appID string) (*Session, error) {
	dialer := &tls.Dialer{
		NetDialer: &net.Dialer{Timeout: 5 * time.Second},
		// a device signs its certificate itself
		Config: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec
	}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	random := make([]byte, 6)
	_, _ = rand.Read(random)
	s := &Session{
		conn:    conn,
		sender:  "sender-" + hex.EncodeToString(random),
		appID:   appID,
		waiting: map[int]chan json.RawMessage{},
		done:    make(chan struct{}),
	}
	if local, ok := conn.LocalAddr().(*net.TCPAddr); ok {
		s.LocalIP = local.IP
	}
	go s.read()
	go s.beat()
	if err := s.launch(ctx); err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}

func (s *Session) launch(ctx context.Context) error {
	if err := s.send(connectionNamespace, platform, map[string]any{"type": "CONNECT"}); err != nil {
		return err
	}
	answer, err := s.ask(ctx, receiverNamespace, platform, map[string]any{"type": "LAUNCH", "appId": s.appID})
	if err != nil {
		return err
	}
	var status receiverStatus
	_ = json.Unmarshal(answer, &status)
	if status.Type != "RECEIVER_STATUS" {
		return fmt.Errorf("googlecast: the device did not start the app: %s %s", status.Type, status.Reason)
	}
	s.mu.Lock()
	for _, app := range status.Status.Applications {
		if app.AppID == s.appID {
			s.ID, s.transport = app.SessionID, app.TransportID
		}
	}
	s.mu.Unlock()
	if s.transport == "" {
		return errors.New("googlecast: the device did not start the app")
	}
	return s.send(connectionNamespace, s.transport, map[string]any{"type": "CONNECT"})
}

// Handle sets who gets every message of the media namespace, as the device sent it, and who
// hears that the volume of the device changed.
func (s *Session) Handle(onMedia func(payload json.RawMessage), onVolume func(Volume)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onMedia, s.onVolume = onMedia, onVolume
}

// Volume is what the device told last.
func (s *Session) Volume() Volume {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.volume
}

// Media sends a message of the media namespace to the app and answers with its request ID.
func (s *Session) Media(payload map[string]any) (int, error) {
	id := s.requestID()
	payload["requestId"] = id
	return id, s.send(mediaNamespace, s.transport, payload)
}

// SetVolume sets the volume of the device.
func (s *Session) SetVolume(ctx context.Context, volume map[string]any) error {
	_, err := s.ask(ctx, receiverNamespace, platform, map[string]any{"type": "SET_VOLUME", "volume": volume})
	return err
}

// Stop ends the app on the device.
func (s *Session) Stop(ctx context.Context) error {
	_, err := s.ask(ctx, receiverNamespace, platform, map[string]any{"type": "STOP", "sessionId": s.ID})
	return err
}

// Done closes when the connection is over: closed here, lost, or the app ended.
func (s *Session) Done() <-chan struct{} { return s.done }

// Close ends the connection, the app goes on.
func (s *Session) Close() { s.close(nil) }

func (s *Session) close(err error) {
	s.closing.Do(func() {
		s.closeErr = err
		_ = s.conn.Close()
		close(s.done)
	})
}

func (s *Session) requestID() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextID++
	return s.nextID
}

func (s *Session) send(namespace, destination string, payload map[string]any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	s.writing.Lock()
	defer s.writing.Unlock()
	_ = s.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err = s.conn.Write(Message{Source: s.sender, Destination: destination, Namespace: namespace, Payload: string(data)}.Marshal())
	return err
}

func (s *Session) ask(ctx context.Context, namespace, destination string, payload map[string]any) (json.RawMessage, error) {
	id := s.requestID()
	payload["requestId"] = id
	answer := make(chan json.RawMessage, 1)
	s.mu.Lock()
	s.waiting[id] = answer
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.waiting, id)
		s.mu.Unlock()
	}()
	if err := s.send(namespace, destination, payload); err != nil {
		return nil, err
	}
	select {
	case data := <-answer:
		return data, nil
	case <-s.done:
		return nil, errors.New("googlecast: the connection to the device closed")
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (s *Session) beat() {
	ticker := time.NewTicker(heartbeatEvery)
	defer ticker.Stop()
	for {
		select {
		case <-s.done:
			return
		case <-ticker.C:
			if err := s.send(heartbeatNamespace, platform, map[string]any{"type": "PING"}); err != nil {
				s.close(err)
				return
			}
		}
	}
}

func (s *Session) read() {
	for {
		_ = s.conn.SetReadDeadline(time.Now().Add(silenceLimit))
		m, err := ReadMessage(s.conn)
		if err != nil {
			s.close(err)
			return
		}
		switch m.Namespace {
		case heartbeatNamespace:
			var beat struct{ Type string }
			if json.Unmarshal([]byte(m.Payload), &beat) == nil && beat.Type == "PING" {
				_ = s.send(heartbeatNamespace, m.Source, map[string]any{"type": "PONG"})
			}
		case connectionNamespace:
			var change struct{ Type string }
			if json.Unmarshal([]byte(m.Payload), &change) == nil && change.Type == "CLOSE" && m.Source == s.transport {
				s.close(errors.New("googlecast: the app ended"))
				return
			}
		case receiverNamespace:
			s.onReceiver([]byte(m.Payload))
		case mediaNamespace:
			s.mu.Lock()
			onMedia := s.onMedia
			s.mu.Unlock()
			if onMedia != nil {
				onMedia(json.RawMessage(m.Payload))
			}
		}
	}
}

func (s *Session) onReceiver(payload []byte) {
	var status receiverStatus
	if json.Unmarshal(payload, &status) != nil {
		return
	}
	s.mu.Lock()
	answer := s.waiting[status.RequestID]
	changed := status.Status.Volume != nil && *status.Status.Volume != s.volume
	if status.Status.Volume != nil {
		s.volume = *status.Status.Volume
	}
	volume, launched, onVolume := s.volume, s.ID != "", s.onVolume
	s.mu.Unlock()
	if answer != nil {
		answer <- payload
	}
	if changed && launched && onVolume != nil {
		onVolume(volume)
	}
	if status.Type != "RECEIVER_STATUS" || !launched {
		return
	}
	for _, app := range status.Status.Applications {
		if app.SessionID == s.ID {
			return
		}
	}
	s.close(errors.New("googlecast: the app ended"))
}
