// Package googlecast talks to Cast devices: it finds them in the network and exchanges the
// messages of the Cast protocol with them, as a sender app does.
package googlecast

import (
	"encoding/binary"
	"errors"
	"io"

	"google.golang.org/protobuf/encoding/protowire"
)

const maxMessageSize = 1 << 20

// Message is the CastMessage of the protocol, with a text payload.
type Message struct {
	Source      string
	Destination string
	Namespace   string
	Payload     string
}

// Marshal frames the message as it goes over the connection.
func (m Message) Marshal() []byte {
	var body []byte
	body = protowire.AppendTag(body, 1, protowire.VarintType)
	body = protowire.AppendVarint(body, 0)
	body = protowire.AppendTag(body, 2, protowire.BytesType)
	body = protowire.AppendString(body, m.Source)
	body = protowire.AppendTag(body, 3, protowire.BytesType)
	body = protowire.AppendString(body, m.Destination)
	body = protowire.AppendTag(body, 4, protowire.BytesType)
	body = protowire.AppendString(body, m.Namespace)
	body = protowire.AppendTag(body, 5, protowire.VarintType)
	body = protowire.AppendVarint(body, 0)
	body = protowire.AppendTag(body, 6, protowire.BytesType)
	body = protowire.AppendString(body, m.Payload)
	framed := make([]byte, 4, 4+len(body))
	binary.BigEndian.PutUint32(framed, uint32(len(body)))
	return append(framed, body...)
}

// ReadMessage takes the next message off a connection.
func ReadMessage(r io.Reader) (Message, error) {
	var size [4]byte
	if _, err := io.ReadFull(r, size[:]); err != nil {
		return Message{}, err
	}
	length := binary.BigEndian.Uint32(size[:])
	if length > maxMessageSize {
		return Message{}, errors.New("googlecast: the message is too large")
	}
	body := make([]byte, length)
	if _, err := io.ReadFull(r, body); err != nil {
		return Message{}, err
	}
	var m Message
	for len(body) > 0 {
		number, kind, n := protowire.ConsumeTag(body)
		if n < 0 {
			return Message{}, protowire.ParseError(n)
		}
		body = body[n:]
		if kind != protowire.BytesType {
			if n = protowire.ConsumeFieldValue(number, kind, body); n < 0 {
				return Message{}, protowire.ParseError(n)
			}
			body = body[n:]
			continue
		}
		value, n := protowire.ConsumeBytes(body)
		if n < 0 {
			return Message{}, protowire.ParseError(n)
		}
		body = body[n:]
		switch number {
		case 2:
			m.Source = string(value)
		case 3:
			m.Destination = string(value)
		case 4:
			m.Namespace = string(value)
		case 6:
			m.Payload = string(value)
		}
	}
	return m, nil
}
