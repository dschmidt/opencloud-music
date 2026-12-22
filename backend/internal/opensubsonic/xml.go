package opensubsonic

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"maps"
	"slices"
)

// writeXML writes the XML that corresponds to the JSON of an envelope. Both
// formats have the same names: values are attributes, objects and the entries of
// lists are elements. Only "value" is the text of its element.
func writeXML(w io.Writer, resp any) error {
	body, err := json.Marshal(resp)
	if err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	var envelope map[string]any
	if err := dec.Decode(&envelope); err != nil {
		return err
	}
	envelope["xmlns"] = "http://subsonic.org/restapi"
	if _, err := io.WriteString(w, xml.Header); err != nil {
		return err
	}
	enc := xml.NewEncoder(w)
	if err := encodeElement(enc, "subsonic-response", envelope); err != nil {
		return err
	}
	return enc.Close()
}

func encodeElement(enc *xml.Encoder, name string, value any) error {
	start := xml.StartElement{Name: xml.Name{Local: name}}
	object, ok := value.(map[string]any)
	if !ok {
		return enc.EncodeElement(fmt.Sprint(value), start)
	}
	var text string
	children := map[string][]any{}
	for _, key := range slices.Sorted(maps.Keys(object)) {
		switch v := object[key].(type) {
		case nil:
		case []any:
			children[key] = v
		case map[string]any:
			children[key] = []any{v}
		default:
			if key == "value" {
				text = fmt.Sprint(v)
				continue
			}
			start.Attr = append(start.Attr, xml.Attr{Name: xml.Name{Local: key}, Value: fmt.Sprint(v)})
		}
	}
	if err := enc.EncodeToken(start); err != nil {
		return err
	}
	if err := enc.EncodeToken(xml.CharData(text)); err != nil {
		return err
	}
	names := slices.Sorted(maps.Keys(children))
	// The schema wants the artists of a search result first, and the songs beside
	// an index last.
	if i := slices.Index(names, "artist"); i > 0 {
		names = slices.Insert(slices.Delete(names, i, i+1), 0, "artist")
	}
	if i := slices.Index(names, "child"); i >= 0 {
		names = append(slices.Delete(names, i, i+1), "child")
	}
	for _, key := range names {
		for _, entry := range children[key] {
			if err := encodeElement(enc, key, entry); err != nil {
				return err
			}
		}
	}
	return enc.EncodeToken(start.End())
}
