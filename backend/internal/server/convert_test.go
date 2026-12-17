package server

import (
	"testing"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
)

func TestContentType(t *testing.T) {
	item := libregraph.NewDriveItem()
	item.File = &libregraph.OpenGraphFile{MimeType: new("audio/mpeg")}

	if got := toChild(item).ContentType; got == nil || *got != "audio/mpeg" {
		t.Fatalf("contentType = %v, want audio/mpeg", got)
	}
	if got := toChild(libregraph.NewDriveItem()).ContentType; got != nil {
		t.Fatalf("contentType = %q without a mime type, want none", *got)
	}
}
