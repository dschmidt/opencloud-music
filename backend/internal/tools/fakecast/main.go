// Command fakecast is a Cast device that plays nothing, for the tests of the apps: it answers
// at -addr as a device does, and tells at -http what it was asked to do.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/dschmidt/opencloud-music/internal/googlecast/casttest"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8009", "address the device listens on")
	status := flag.String("http", "127.0.0.1:8010", "address that tells what the device does")
	flag.Parse()
	device, _, err := casttest.Listen(*addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(device.Addr)
	server := &http.Server{
		Addr:              *status,
		ReadHeaderTimeout: 5 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(device.State())
		}),
	}
	log.Fatal(server.ListenAndServe())
}
