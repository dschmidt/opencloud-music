// Command libmusicshell builds the shell as a library with a C interface, which the desktop and
// mobile apps link against: go build -buildmode=c-archive
package main

import "C"

import (
	"os"

	"github.com/dschmidt/opencloud-music/internal/shell"
)

// MusicShellStart serves the shell on a free port of the loopback interface. It takes the Music
// app from the folder music, or from musicEntry when that is not empty. It answers with its
// address, or with an error that starts with "error: ". The caller frees the answer.
//
//export MusicShellStart
func MusicShellStart(web, music, musicEntry, serverURL *C.char) *C.char {
	// OC_INSECURE is for a server with a certificate of its own, as a stack for development has
	options := shell.Options{MusicEntry: C.GoString(musicEntry), ServerURL: C.GoString(serverURL), Insecure: os.Getenv("OC_INSECURE") == "true"}
	var err error
	if options.Web, err = shell.Dir("web", C.GoString(web)); err != nil {
		return C.CString("error: " + err.Error())
	}
	if options.MusicEntry == "" {
		if options.Music, err = shell.Dir("music", C.GoString(music)); err != nil {
			return C.CString("error: " + err.Error())
		}
	}
	origin, err := shell.Start("127.0.0.1:0", options)
	if err != nil {
		return C.CString("error: " + err.Error())
	}
	return C.CString(origin)
}

func main() {}
