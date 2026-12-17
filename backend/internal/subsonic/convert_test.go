package subsonic

import (
	"testing"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
)

func TestDriveItemToChildContentType(t *testing.T) {
	item := libregraph.NewDriveItem()
	item.File = &libregraph.OpenGraphFile{MimeType: ptr("audio/mpeg")}

	if got := deref(driveItemToChild(item).ContentType); got != "audio/mpeg" {
		t.Fatalf("contentType = %q, want audio/mpeg", got)
	}
	if got := driveItemToChild(libregraph.NewDriveItem()).ContentType; got != nil {
		t.Fatalf("contentType = %q without a mime type, want none", *got)
	}
}
